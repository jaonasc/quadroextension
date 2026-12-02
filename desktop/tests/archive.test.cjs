const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { zip } = require('./fixtures/zip-builder.cjs');

async function run(t, entries, options = {}, extension = '.zip', callback) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'quadro-zip-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, `chapter${extension}`);
  await fs.writeFile(file, Buffer.isBuffer(entries) ? entries : zip(entries));
  const images = [];
  const { readArchive } = require('../archive-import.cjs');
  const result = await readArchive(file, options, async image => {
    if (callback) await callback(image);
    images.push(image);
  });
  return { ...result, received: images };
}

test('imports stored and deflated CBZ pages in natural full-path order and awaits callbacks', async t => {
  const seen = [];
  const result = await run(t, [
    { name: 'chapter/10.PNG', bytes: 'ten', method: 8 },
    { name: 'chapter\\2.jpg', bytes: 'two' },
    { name: 'chapter/1.webp', bytes: 'one' },
  ], {}, '.cbz', async image => { await new Promise(resolve => setTimeout(resolve, 1)); seen.push(image.relativePath); });
  assert.deepEqual(seen, ['chapter/1.webp', 'chapter/2.jpg', 'chapter/10.PNG']);
  assert.deepEqual(result.received.map(i => i.bytes.toString()), ['one', 'two', 'ten']);
  assert.equal(result.received[2].name, '10.PNG');
  assert.equal(result.images, 3); assert.deepEqual(result.errors, []);
});

test('skips hidden metadata, directories, links, unknown files and nested archives', async t => {
  const result = await run(t, ['folder/', '__MACOSX/a.png', 'folder/.hidden/a.jpg', '.a.png', 'notes.txt', 'nested.zip', 'link.png', 'page.bmp'].map(name => ({ name, mode: name === 'link.png' ? 0o120777 : 0o100644 })));
  assert.deepEqual(result.received.map(i => i.name), ['page.bmp']);
  assert.deepEqual(result.errors, []);
});
test('bounds hostile entry names without retaining large error strings',async t=>{
  const result=await run(t,[{name:'a'.repeat(2000)+'.png'},{name:'ok.png'}]);
  assert.equal(result.images,1);assert.equal(result.errors.length,1);
  assert.ok(result.errors[0].name.length<=1024);
});

test('reports unsafe paths and encrypted pages while retaining valid pages', async t => {
  const result = await run(t, [
    ...['../bad.png', '/bad.png', 'C:\\bad.png', 'foo/../bad.png', 'bad\0.png'].map(name => ({ name })),
    { name: 'locked.png', flags: 1 }, { name: 'ok.gif' },
  ]);
  assert.equal(result.images, 1); assert.equal(result.errors.length, 6);
  assert.match(result.errors.find(e => e.name === 'locked.png').error, /senha|criptograf/i);
});

test('rejects CRC corruption per page and continues subsequent imports', async t => {
  const result = await run(t, [{ name: '1.png' }, { name: '2.png', crc: 0 }, { name: '3.png', method: 8 }]);
  assert.deepEqual(result.received.map(i => i.name), ['1.png', '3.png']);
  assert.match(result.errors[0].error, /CRC|corrompid/i);
});

test('reports unsupported compression and broken local headers without dropping later pages', async t => {
  const unsupported = await run(t, [{ name: '1.png', method: 99 }, { name: '2.png' }]);
  assert.deepEqual(unsupported.received.map(i => i.name), ['2.png']);
  assert.match(unsupported.errors[0].error, /compressão.*suportado/i);
  const broken = zip([{ name: '1.png' }, { name: '2.png' }]);
  broken.writeUInt32LE(0, 0);
  const result = await run(t, broken);
  assert.deepEqual(result.received.map(i => i.name), ['2.png']);
  assert.match(result.errors[0].error, /corrompido|incompleto/i);
});

test('returns consumer validation failures per image and keeps subsequent callbacks sequential', async t => {
  const result = await run(t, [{ name: '1.png' }, { name: '2.png' }], {}, '.zip', async image => {
    if (image.name === '1.png') throw new Error('Formato de imagem inválido.');
  });
  assert.equal(result.images, 1);
  assert.deepEqual(result.received.map(i => i.name), ['2.png']);
  assert.deepEqual(result.errors, [{ name: '1.png', error: 'Formato de imagem inválido.' }]);
});

test('enforces image count and declared per-image byte limits without importing excess', async t => {
  const counted = await run(t, [{ name: '1.png' }, { name: '2.png' }], { maxImages: 1 });
  assert.equal(counted.images, 1); assert.equal(counted.errors.length, 1);
  const sized = await run(t, [{ name: '1.png', bytes: '123456' }, { name: '2.png', bytes: '12' }], { maxImageBytes: 3 });
  assert.deepEqual(sized.received.map(i => i.name), ['2.png']); assert.equal(sized.errors.length, 1);
});

test('bounds global inflated bytes and catches dishonest decompressed sizes', async t => {
  const result = await run(t, [{ name: '1.png', bytes: '1234' }, { name: '2.png', bytes: '1234' }], { maxTotalBytes: 6 });
  assert.equal(result.images, 1); assert.equal(result.errors.length, 1);
  const dishonest = await run(t, [{ name: '1.png', bytes: 'a'.repeat(10000), size: 1, method: 8 }, { name: '2.png' }], { maxImageBytes: 100 });
  assert.deepEqual(dishonest.received.map(i => i.name), ['2.png']); assert.equal(dishonest.errors.length, 1);
});

test('rejects archive and metadata entry limits before callbacks', async t => {
  await assert.rejects(run(t, [{ name: '1.png' }], { maxArchiveBytes: 10 }), /limite|tamanho/i);
  await assert.rejects(run(t, [{ name: '1.png' }, { name: 'notes.txt' }], { maxEntries: 1 }), /limite|entradas/i);
});

test('explains empty, unsupported, truncated and multidisk archives in Portuguese', async t => {
  await assert.rejects(run(t, []), /imagens|vazio/i);
  await assert.rejects(run(t, [{ name: 'notes.txt' }]), /imagens/i);
  await assert.rejects(run(t, Buffer.from('not a ZIP')), /arquivo|ZIP/i);
  await assert.rejects(run(t, zip([{ name: '1.png' }]).subarray(0, 40)), /arquivo|ZIP/i);
  await assert.rejects(run(t, zip([{ name: '1.png' }], { disk: 1 })), /disco|volume|ZIP/i);
});

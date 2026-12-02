'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { resolveAsset, validateEndpoint, fetchRemote, createStore, parseOutput, createModelCache } = require('../main.cjs');
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGbcAAAAASUVORK5CYII=';

test('internal protocol contains decoded paths inside app/engine', () => {
  const root = path.resolve('quadro-test');
  assert.equal(resolveAsset('quadro://app/app/index.html', root), path.join(root, 'app', 'index.html'));
  assert.equal(resolveAsset('quadro://app/engine/vendor/ocr.wasm', root), path.join(root, 'engine', 'vendor', 'ocr.wasm'));
  for (const url of ['file:///app/index.html', 'quadro://other/app/index.html', 'quadro://app/app/%2e%2e%5csecret', 'quadro://app/app/%00secret', 'quadro://app/app/%2e%2e%2f%2e%2e%2fsecret', 'quadro://app/secret']) {
    assert.throws(() => resolveAsset(url, root), undefined, url);
  }
});

test('endpoint accepts custom HTTPS/local HTTP and rejects privileged protocols and URL credentials', () => {
  assert.equal(validateEndpoint('http://127.0.0.1:11434/api/chat'), 'http://127.0.0.1:11434/api/chat');
  assert.equal(validateEndpoint('https://example.com/v1'), 'https://example.com/v1');
  for (const url of ['file:///etc/passwd', 'https://user:secret@example.com/', 'quadro://app/app/index.html', 'data:text/plain,hello']) assert.throws(() => validateEndpoint(url));
});

test('remote fetch parses JSON, returns HTTP errors and strips authentication across origins', async () => {
  let calls = 0;
  const result = await fetchRemote('https://api.example/v1', { method: 'POST', headers: { Authorization: 'Bearer private' }, body: '{}' }, false, async (url, options) => {
    calls++;
    if (calls === 1) { assert.equal(options.headers.get('authorization'), 'Bearer private'); return new Response(null, { status: 302, headers: { location: 'https://second.example/v1' } }); }
    assert.equal(url, 'https://second.example/v1');
    assert.equal(options.headers.get('authorization'), null);
    assert.equal(options.method, 'GET');
    return new Response('{"message":"ok"}', { status: 200 });
  });
  assert.deepEqual(result, { ok: true, status: 200, data: { message: 'ok' }, error: null });
  const failure = await fetchRemote('file:///secret', {}, false, () => { throw new Error('must not fetch'); });
  assert.equal(failure.ok, false);
  assert.match(failure.error, /HTTP/);
  const binary = await fetchRemote('https://model.example/model', {}, true, async () => new Response(Buffer.from([1,2,3])));
  assert.equal(binary.base64, 'AQID');
});

test('image store preserves original, stores result, settings, and exports without overwrite', async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'quadro-main-test-'));
  try {
    const source = path.join(folder, 'página.png');
    const sourceBytes = Buffer.from(png.split(',')[1], 'base64');
    await fs.writeFile(source, sourceBytes);
    const store = await createStore(path.join(folder, 'profile'));
    const [{ id, name }] = await store.importPaths([source]);
    assert.equal(name, 'página.png');
    assert.deepEqual(await store.readImage(id), { name, dataURL: png });
    await store.saveSettings({ endpoint: 'http://localhost:11434', apiKey: 'private' });
    assert.deepEqual(await store.loadSettings(), { endpoint: 'http://localhost:11434', apiKey: 'private' });
    await store.savePage({ id, dataURL: png, boxes: [] });
    assert.equal(await store.readTranslated(id), png);
    const restored = await createStore(path.join(folder, 'profile'));
    assert.deepEqual(await restored.listPages(), [{ id, name, translated: true }]);
    assert.deepEqual(await restored.readImage(id), { name, dataURL: png });
    assert.equal(await restored.readTranslated(id), png);
    const destination = path.join(folder, 'export');
    await fs.mkdir(destination);
    assert.equal((await store.exportTo([id], destination)).count, 1);
    assert.equal((await store.exportTo([id], destination)).count, 1);
    assert.deepEqual((await fs.readdir(destination)).sort(), ['página-traduzido-1.png', 'página-traduzido.png']);
    assert.deepEqual(await fs.readFile(source), sourceBytes);
    await assert.rejects(store.readImage('../settings'));
    await assert.rejects(store.savePage({ id: '../escape', dataURL: png }));
    assert.throws(() => parseOutput('data:image/png;base64,YWJj'));
    const bad = path.join(folder, 'fake.png');
    await fs.writeFile(bad, 'fake');
    assert.equal((await store.importPaths([bad])).errors.length, 1);
    const mixed = await store.importPaths([source, bad, source]);
    assert.equal(mixed.pages.length, 2);
    assert.equal(mixed.errors.length, 1);
  } finally { await fs.rm(folder, { recursive: true, force: true }); }
});

test('model cache persists successful downloads across restart and rejects untrusted URLs', async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'quadro-model-test-'));
  const url = 'https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.4.0/onnx/arabic.onnx';
  let calls = 0;
  try {
    const downloader = async () => { calls++; return new Response(Buffer.from([4,5,6])); };
    const first = await createModelCache(folder, downloader);
    assert.equal((await first(url)).base64, 'BAUG');
    const restarted = await createModelCache(folder, downloader);
    assert.equal((await restarted(url)).cached, true);
    assert.equal(calls, 1);
    assert.equal((await restarted('http://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/a.onnx')).ok, false);
    assert.equal((await restarted('https://evil.example/model.onnx')).ok, false);
    const failed = await createModelCache(folder, async () => { calls++; return new Response('no', { status: 500 }); });
    const failureURL = url.replace('arabic', 'missing');
    assert.equal((await failed(failureURL)).status, 500);
    assert.equal((await failed(failureURL)).status, 500);
    assert.equal(calls, 3);
  } finally { await fs.rm(folder, { recursive: true, force: true }); }
});

test('catalog restore rejects paths outside profile and untrusted identifiers', async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'quadro-catalog-test-'));
  try {
    const profile = path.join(folder, 'profile');
    await createStore(profile);
    await fs.writeFile(path.join(profile, 'catalog.json'), JSON.stringify([{ id: '../../escape', name: 'outside.png', extension: '.png', mime: 'image/png' }]));
    const restored = await createStore(profile);
    assert.deepEqual(await restored.listPages(), []);
  } finally { await fs.rm(folder, { recursive: true, force: true }); }
});

test('deleting pages removes only library copies and persists across restart', async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'quadro-delete-test-'));
  try {
    const source = path.join(folder, 'original.png');
    const bytes = Buffer.from(png.split(',')[1], 'base64');
    await fs.writeFile(source, bytes);
    const profile = path.join(folder, 'profile');
    const store = await createStore(profile);
    const [first, second] = await store.importPaths([source, source]);
    await store.savePage({ id: first.id, dataURL: png, boxes: [] });
    await assert.rejects(store.deletePages([first.id, '../escape']));
    await assert.rejects(store.deletePages([first.id, '00000000-0000-0000-0000-000000000000']));
    await assert.rejects(store.deletePages('all'));
    assert.equal((await store.listPages()).length, 2);
    assert.equal(await store.readTranslated(first.id), png);
    await store.deletePages([first.id, first.id]);
    assert.deepEqual(await fs.readFile(source), bytes);
    assert.deepEqual(await fs.readdir(path.join(profile, 'imports')), [second.id + '.png']);
    assert.deepEqual(await fs.readdir(path.join(profile, 'results')), []);
    await assert.rejects(store.readImage(first.id));
    await assert.rejects(store.readTranslated(first.id));
    await assert.rejects(store.exportTo([first.id], folder));
    const restored = await createStore(profile);
    assert.deepEqual(await restored.listPages(), [{ ...second, translated: false }]);
    await restored.deletePages([second.id]);
    assert.deepEqual(await (await createStore(profile)).listPages(), []);
  } finally { await fs.rm(folder, { recursive: true, force: true }); }
});

test('failed catalog removal preserves pages and their copies', async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'quadro-delete-failure-'));
  try {
    const source = path.join(folder, 'original.png');
    await fs.writeFile(source, Buffer.from(png.split(',')[1], 'base64'));
    const profile = path.join(folder, 'profile');
    const store = await createStore(profile);
    const [page] = await store.importPaths([source]);
    await store.savePage({ id: page.id, dataURL: png });
    await fs.rename(path.join(profile, 'catalog.json'), path.join(profile, 'saved-catalog.json'));
    await fs.mkdir(path.join(profile, 'catalog.json'));
    await assert.rejects(store.deletePages([page.id]));
    assert.deepEqual(await store.listPages(), [{ ...page, translated: true }]);
    assert.equal((await store.readImage(page.id)).dataURL, png);
    assert.equal(await store.readTranslated(page.id), png);
  } finally { await fs.rm(folder, { recursive: true, force: true }); }
});

test('saved translation metadata survives restart unchanged including OCR lines and empty pages', async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'quadro-metadata-test-'));
  try {
    const source = path.join(folder, 'original.png');
    await fs.writeFile(source, Buffer.from(png.split(',')[1], 'base64'));
    const profile = path.join(folder, 'profile');
    const store = await createStore(profile);
    const [page, empty] = await store.importPaths([source, source]);
    const boxes = [
      { target: 'Tradução já pronta', source: 'Original', geometry: { X: 0, Y: 5, width: 20, height: 10 }, lines: [{ text: 'Original', confidence: 0.95, geometry: { X: 1, Y: 6, width: 18, height: 8 } }], extra: { language: 'ja' } },
      { target: 'Outra tradução', geometry: { x: 2, y: 3, Width: 4, Height: 5 }, lines: [] },
      { target: '', geometry: {} }
    ];
    await store.savePage({ id: page.id, dataURL: png, boxes });
    await store.savePage({ id: empty.id, dataURL: png, boxes: [] });
    const metadata = path.join(profile, 'results', page.id + '.json');
    const before = await fs.readFile(metadata);
    assert.deepEqual(await store.readTranslation(page.id), { boxes });
    const restarted = await createStore(profile);
    const restored = await restarted.readTranslation(page.id);
    assert.deepEqual(restored, { boxes });
    restored.boxes[0].target = 'changed by caller';
    assert.deepEqual(await restarted.readTranslation(page.id), { boxes });
    assert.deepEqual(await restarted.readTranslation(empty.id), { boxes: [] });
    assert.deepEqual(await fs.readFile(metadata), before);
    assert.equal(await restarted.readTranslated(page.id), png);
  } finally { await fs.rm(folder, { recursive: true, force: true }); }
});

test('unusable or unauthorized saved metadata fails without modifying the last image', async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'quadro-metadata-errors-'));
  try {
    const source = path.join(folder, 'original.png');
    await fs.writeFile(source, Buffer.from(png.split(',')[1], 'base64'));
    const profile = path.join(folder, 'profile');
    const store = await createStore(profile);
    const [page, untranslated] = await store.importPaths([source, source]);
    await store.savePage({ id: page.id, dataURL: png });
    const metadata = path.join(profile, 'results', page.id + '.json');
    const actionable = /traduza .*novamente/i;
    await assert.rejects(store.readTranslation(page.id), actionable);
    for (const id of ['../escape', '00000000-0000-0000-0000-000000000000', null, untranslated.id]) {
      await assert.rejects(store.readTranslation(id));
    }
    for (const raw of ['{broken', '{}', 'null', '[null]', '[{}]', '[{"target":5,"geometry":{}}]', '[{"target":"texto"}]', '[{"target":"texto","geometry":{"X":0,"Y":0,"width":0,"height":2}}]', '[{"target":"texto","geometry":{"X":"0","Y":0,"width":2,"height":2}}]', '[{"target":"texto","geometry":{"X":0,"Y":0,"width":2,"height":1e400}}]']) {
      await fs.writeFile(metadata, raw);
      await assert.rejects(store.readTranslation(page.id), actionable, raw);
      assert.equal(await store.readTranslated(page.id), png);
      assert.equal(await fs.readFile(metadata, 'utf8'), raw);
    }
    const handle = await fs.open(metadata, 'w');
    try { await handle.truncate(16 * 1024 * 1024 + 1); } finally { await handle.close(); }
    await assert.rejects(store.readTranslation(page.id), actionable);
    assert.equal(await store.readTranslated(page.id), png);
    assert.equal((await store.readImage(page.id)).dataURL, png);
  } finally { await fs.rm(folder, { recursive: true, force: true }); }
});

test('translation metadata cannot be read through a results directory outside the profile', async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'quadro-metadata-path-'));
  try {
    const source = path.join(folder, 'original.png');
    await fs.writeFile(source, Buffer.from(png.split(',')[1], 'base64'));
    const profile = path.join(folder, 'profile');
    const store = await createStore(profile);
    const [page] = await store.importPaths([source]);
    await store.savePage({ id: page.id, dataURL: png, boxes: [] });
    const outside = path.join(folder, 'outside');
    await fs.rename(path.join(profile, 'results'), outside);
    await fs.symlink(outside, path.join(profile, 'results'), 'junction');
    await assert.rejects(store.readTranslation(page.id), /traduza .*novamente/i);
    assert.equal(await fs.readFile(path.join(outside, page.id + '.json'), 'utf8'), '[]');
  } finally { await fs.rm(folder, { recursive: true, force: true }); }
});

test('failed saves preserve the previous output and metadata including after restart', async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'quadro-save-rollback-'));
  try {
    const source = path.join(folder, 'original.png');
    await fs.writeFile(source, Buffer.from(png.split(',')[1], 'base64'));
    const profile = path.join(folder, 'profile');
    const store = await createStore(profile);
    const [page] = await store.importPaths([source]);
    const boxes = [{ target: 'Salvo', geometry: { X: 0, Y: 0, width: 5, height: 5 }, lines: [{ text: 'original' }] }];
    await store.savePage({ id: page.id, dataURL: png, boxes });
    const changed = 'data:image/png;base64,' + Buffer.concat([Buffer.from(png.split(',')[1], 'base64'), Buffer.from('changed')]).toString('base64');
    const metadata = path.join(profile, 'results', page.id + '.json');
    const originalMetadata = await fs.readFile(metadata);
    await assert.rejects(store.savePage({ id: page.id, dataURL: changed, boxes: { invalid: true } }));
    assert.equal(await store.readTranslated(page.id), png);
    assert.deepEqual(await fs.readFile(metadata), originalMetadata);
    await fs.rename(path.join(profile, 'catalog.json'), path.join(profile, 'saved-catalog.json'));
    await fs.mkdir(path.join(profile, 'catalog.json'));
    await assert.rejects(store.savePage({ id: page.id, dataURL: changed, boxes: [] }));
    assert.equal(await store.readTranslated(page.id), png);
    assert.deepEqual(await store.readTranslation(page.id), { boxes });
    assert.deepEqual(await fs.readFile(metadata), originalMetadata);
    await fs.rmdir(path.join(profile, 'catalog.json'));
    await fs.rename(path.join(profile, 'saved-catalog.json'), path.join(profile, 'catalog.json'));
    const restarted = await createStore(profile);
    assert.equal(await restarted.readTranslated(page.id), png);
    assert.deepEqual(await restarted.readTranslation(page.id), { boxes });
    await restarted.savePage({ id: page.id, dataURL: changed, boxes: [] });
    const committed = await createStore(profile);
    assert.equal(await committed.readTranslated(page.id), changed);
    assert.deepEqual(await committed.readTranslation(page.id), { boxes: [] });
    assert.deepEqual((await fs.readdir(path.join(profile, 'results'))).sort(), [page.id + '.json', page.id + '.png'].sort());
  } finally { await fs.rm(folder, { recursive: true, force: true }); }
});

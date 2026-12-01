const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
function api() {
  const context = { Uint8ClampedArray, Uint8Array, Float64Array, Math };
  const filename = path.join(__dirname, '../extensao/quadro-inpaint.js');
  if (fs.existsSync(filename)) vm.runInNewContext(fs.readFileSync(filename, 'utf8'), context);
  return context.QuadroInpaint;
}
function fixture(texture = false) {
  const width = 80, height = 60, data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const value = 160 + x / 2 + y / 2 + (texture ? ((x % 4 < 2) === (y % 4 < 2) ? 18 : -18) : 0);
    const i = (y * width + x) * 4;
    data.set([value, value, value, 255], i);
  }
  const clean = new Uint8ClampedArray(data);
  // Separate thick glyph strokes over a known gradient/periodic screen tone.
  const ink = [];
  for (let y = 25; y < 35; y++) for (const start of [31, 42]) for (let x = start; x < start + 3; x++) {
    const i = (y * width + x) * 4;
    ink.push(i); data[i] = data[i + 1] = data[i + 2] = 12;
  }
  // A balloon border crossing the expanded OCR region must survive.
  for (let y = 0; y < height; y++) data.set([0, 0, 0, 255], (y * width + 25) * 4);
  return { image: { width, height, data }, clean, ink,
    boxes: [{ target: 'Traduzido', geometry: { X: 25, Y: 20, width: 25, height: 22 },
      sourceOCR: { lines: [{ geometry: { X: 28, Y: 23, width: 19, height: 14 } }] } }] };
}
test('rebuilds glyph pixels from a gradient while leaving the balloon border and other pixels intact', () => {
  const module = api(); assert.ok(module, 'local inpainting module must be available');
  const f = fixture(); const original = new Uint8ClampedArray(f.image.data);
  const result = module.repair(f.image, f.boxes);
  const error = f.ink.reduce((sum, i) => sum + Math.abs(result.data[i] - f.clean[i]), 0) / f.ink.length;
  assert.ok(error < 8, `gradient reconstruction error ${error}`);
  for (let y = 0; y < 60; y++) assert.equal(result.data[(y * 80 + 25) * 4], 0);
  assert.deepEqual(f.image.data, original, 'source pixels are immutable');
  for (let i = 0; i < result.mask.length; i++) if (!result.mask[i]) {
    assert.deepEqual(Array.from(result.data.slice(i * 4, i * 4 + 4)), Array.from(original.slice(i * 4, i * 4 + 4)));
  }
});
test('reconstructs screen tone with local texture instead of a solid rectangular fill', () => {
  const module = api(); assert.ok(module, 'local inpainting module must be available');
  const f = fixture(true); const result = module.repair(f.image, f.boxes);
  const values = f.ink.map(i => result.data[i]);
  const error = f.ink.reduce((sum, i) => sum + Math.abs(result.data[i] - f.clean[i]), 0) / f.ink.length;
  assert.ok(error < 12, `screen tone reconstruction error ${error}`);
  assert.ok(Math.max(...values) - Math.min(...values) > 25, 'screen tone variation survives');
});
test('leaves pixels unchanged without OCR lines or when the work budget is exhausted', () => {
  const module = api(); assert.ok(module, 'local inpainting module must be available');
  const f = fixture();
  assert.deepEqual(module.repair(f.image, [{ target: 'Traduzido', geometry: f.boxes[0].geometry }]).data, f.image.data);
  assert.deepEqual(module.repair(f.image, f.boxes, { maxArea: 1 }).data, f.image.data);
});
test('oversized and invalid rasters are skipped without reading or allocating pixel buffers', () => {
  const module = api();
  for (const [width, height] of [[5000, 5000], [0, 100], [-1, 100], [Infinity, 10], [1.5, 10]]) {
    const image = { width, height, get data() { throw new Error('pixel buffer was accessed'); } };
    const result = module.repair(image, []);
    assert.equal(result.repairedPixels, 0);
    assert.equal(result.skipped, true);
  }
  const source = new Uint8ClampedArray(4);
  assert.equal(module.repair({ width: 5000, height: 5000, data: source }, []).data, source,
    'an explicit request for skipped data reuses its original buffer');
});
test('canvas integration skips oversized and invalid dimensions before getImageData', () => {
  const src = fs.readFileSync(path.join(__dirname, '../extensao/getImage.js'), 'utf8');
  const start = src.indexOf('function repairLocalTextPixels(');
  const end = src.indexOf('async function renderTranslatedImageDOM(', start);
  const context = { textRepairMode: 'inpaint', QuadroInpaint: api(), console: { warn() {} } };
  vm.createContext(context); vm.runInContext(src.slice(start, end), context);
  for (const [width, height] of [[5000, 5000], [0, 100], [-1, 100], [Infinity, 10], [1.5, 10]]) {
    let reads = 0;
    context.repairLocalTextPixels({ canvas: { width, height }, getImageData() { reads++; throw new Error('readback'); } }, []);
    assert.equal(reads, 0, 'raster readback must not precede the dimension guard');
  }
});

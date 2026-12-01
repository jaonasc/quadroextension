const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const root = path.join(__dirname, '..', 'extensao');
const png = 'data:image/png;base64,aGVsbG8=';
const tick = () => new Promise(resolve => setTimeout(resolve, 15));
async function reader(options = {}) {
  const html = fs.existsSync(path.join(root, 'reader.html')) ? fs.readFileSync(path.join(root, 'reader.html'), 'utf8') : '<body></body>';
  const dom = new JSDOM(html, { url: `https://extension.test/reader.html${options.noId ? '' : '?id=session-1'}`, runScripts: 'outside-only' });
  const writes = []; const calls = []; const storage = options.storage || {};
  dom.window.HTMLElement.prototype.scrollIntoView = function () {};
  dom.window.confirm = () => options.confirm !== false;
  dom.window.browser = { runtime: { sendMessage: async msg => {
    calls.push(msg);
    if (options.error) return { ok: false, error: 'Leitura não encontrada.' };
    if (msg.action === 'quadroReader:meta') return { ok: true, metadata: { id: 'session-1', title: '<img src=x onerror=alert(1)>', sourceURL: 'https://example.org/chapter', pageCount: 3, createdAt: 1 } };
    if (msg.action === 'quadroReader:page') return { ok: true, page: { index: msg.index, width: 800, height: 1200, dataURL: options.badImage ? 'data:image/svg+xml;base64,PHN2Zz4=' : png } };
    if (msg.action === 'quadroReader:remove') return { ok: true };
    throw new Error('Unexpected message');
  } }, storage: { local: { get: async keys => Object.fromEntries(keys.filter(k => k in storage).map(k => [k, storage[k]])), set: async value => { writes.push(value); Object.assign(storage, value); }, remove: async key => { delete storage[key]; } } } };
  if (fs.existsSync(path.join(root, 'reader.js'))) dom.window.eval(fs.readFileSync(path.join(root, 'reader.js'), 'utf8'));
  await tick();
  return { dom, document: dom.window.document, window: dom.window, calls, writes, storage };
}
test('loads ordered raster pages sequentially and renders remote title as text', async t => {
  const r = await reader(); t.after(() => r.window.close());
  assert.equal(r.document.querySelectorAll('.reader-page img').length, 3);
  assert.deepEqual([...r.document.querySelectorAll('.reader-page')].map(el => el.dataset.index), ['0', '1', '2']);
  assert.equal(r.document.querySelector('#reader-title').textContent, '<img src=x onerror=alert(1)>');
  assert.equal(r.document.querySelector('#reader-title img'), null);
  assert.deepEqual(r.calls.filter(c => c.action === 'quadroReader:page').map(c => c.index), [0, 1, 2]);
  assert.match(r.document.querySelector('#reader-status').textContent, /3 páginas/);
});
test('navigates, switches mode, saves width and restores reading progress', async t => {
  const r = await reader(); t.after(() => r.window.close());
  r.document.querySelector('#next-page').click(); await tick();
  assert.equal(r.document.querySelector('#page-number').value, '2');
  const mode = r.document.querySelector('#reading-mode'); mode.value = 'single'; mode.dispatchEvent(new r.window.Event('change'));
  assert.equal(r.document.querySelectorAll('.reader-page:not([hidden])').length, 1);
  assert.equal(r.document.querySelector('.reader-page:not([hidden])').dataset.index, '1');
  r.window.dispatchEvent(new r.window.KeyboardEvent('keydown', { key: 'ArrowRight' })); await tick();
  assert.equal(r.document.querySelector('#page-number').value, '3');
  r.document.querySelector('#page-number').dispatchEvent(new r.window.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  assert.equal(r.document.querySelector('#page-number').value, '3');
  const width = r.document.querySelector('#reading-width'); width.value = '900'; width.dispatchEvent(new r.window.Event('input')); await tick();
  assert.equal(r.document.querySelector('#pages').style.getPropertyValue('--reading-width'), '900px');
  const restored = await reader({ storage: r.storage }); t.after(() => restored.window.close());
  assert.equal(restored.document.querySelector('#page-number').value, '3');
  assert.equal(restored.document.querySelector('#reading-mode').value, 'single');
  assert.equal(restored.document.querySelector('#reading-width').value, '900');
});
test('jump clamps page bounds and previous button returns to the beginning', async t => {
  const r = await reader(); t.after(() => r.window.close());
  const input = r.document.querySelector('#page-number'); input.value = '99'; input.dispatchEvent(new r.window.Event('change'));
  assert.equal(input.value, '3');
  r.document.querySelector('#previous-page').click(); r.document.querySelector('#previous-page').click();
  assert.equal(input.value, '1'); assert.equal(r.document.querySelector('#previous-page').disabled, true);
});
test('missing sessions and missing ids show accessible errors', async t => {
  for (const options of [{ error: true }, { noId: true }]) {
    const r = await reader(options); t.after(() => r.window.close());
    assert.match(r.document.querySelector('#reader-status').textContent, /encontrada|identificador/i);
    assert.equal(r.document.querySelectorAll('.reader-page img').length, 0);
    assert.equal(r.document.querySelector('#next-page').disabled, true);
  }
});
test('rejects unsafe image URLs and displays raster decode failures', async t => {
  const bad = await reader({ badImage: true }); t.after(() => bad.window.close());
  assert.equal(bad.document.querySelectorAll('img[src]').length, 0);
  assert.match(bad.document.querySelector('#reader-status').textContent, /imagem/i);
  const r = await reader(); t.after(() => r.window.close());
  r.document.querySelector('.reader-page img').dispatchEvent(new r.window.Event('error'));
  assert.match(r.document.querySelector('#reader-status').textContent, /imagem.*1/i);
});
test('deletion requires confirmation then empties the reader and stored progress', async t => {
  const cancelled = await reader({ confirm: false }); t.after(() => cancelled.window.close());
  cancelled.document.querySelector('#delete-reading').click(); await tick();
  assert.equal(cancelled.document.querySelectorAll('.reader-page').length, 3);
  const r = await reader(); t.after(() => r.window.close());
  r.document.querySelector('#next-page').click(); await tick();
  r.document.querySelector('#delete-reading').click(); await tick();
  assert.equal(r.document.querySelectorAll('.reader-page').length, 0);
  assert.match(r.document.querySelector('#reader-status').textContent, /excluída/i);
  assert.equal(r.document.querySelector('#next-page').disabled, true);
  assert.equal(r.storage['quadroReader:progress:session-1'], undefined);
});
test('continuous scrolling updates the counter and persists the visible page', async t => {
  const r = await reader(); t.after(() => r.window.close());
  r.document.querySelector('.reader-toolbar').getBoundingClientRect = () => ({ bottom: 70 });
  const figures = [...r.document.querySelectorAll('.reader-page')];
  figures[0].getBoundingClientRect = () => ({ top: -1400 });
  figures[1].getBoundingClientRect = () => ({ top: -200 });
  figures[2].getBoundingClientRect = () => ({ top: 1000 });
  r.window.dispatchEvent(new r.window.Event('scroll')); await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(r.document.querySelector('#page-number').value, '2');
  assert.equal(r.storage['quadroReader:progress:session-1'].page, 1);
});

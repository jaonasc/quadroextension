'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('../../node_modules/jsdom');
const app = path.resolve(__dirname, '../app');
const flush = () => new Promise(resolve => setImmediate(resolve));
async function setup(overrides = {}, engine = {}) {
  const dom = new JSDOM(fs.readFileSync(path.join(app, 'index.html'), 'utf8'), { runScripts: 'outside-only', url: 'https://quadro.local/' });
  const w = dom.window;
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
  w.QuadroCore = { prompt: 'Traduza {texts}', apiError: () => 'Erro API' };
  w.QuadroTranslation = { prompt: 'Traduza com contexto {texts}' };
  w.QuadroProviders = { infer: () => 'custom', presets: {}, migrateRetired: () => ({}), models: () => [] };
  w.quadroDesktop = { loadSettings: async () => ({}), listPages: async () => [], chooseImages: async () => [], readImage: async id => ({ dataURL: `data:image/png;base64,${id}`, name: id }), readTranslated: async id => `data:image/png;base64,translated-${id}`, saveSettings: async () => {}, savePage: async () => {}, exportPages: async () => ({}), ...overrides };
  w.QuadroEngine = { ready: async () => {}, translate: async dataURL => ({ dataURL: `${dataURL}-translated`, boxes: [] }), ...engine };
  w.eval(fs.readFileSync(path.join(app, 'app.js'), 'utf8'));
  await flush(); await flush();
  return { dom, w, $: id => w.document.getElementById(id), click: id => w.document.getElementById(id).click() };
}
test('restores translated library in natural order and shows saved translation', async () => {
  const t = await setup({ listPages: async () => [{ id: '10', name: '10.jpg', translated: true }, { id: '2', name: '2.jpg', translated: true }] });
  assert.deepEqual(Array.from(t.w.document.querySelectorAll('.page-name'), n => n.textContent), ['2.jpg', '10.jpg']);
  assert.equal(t.$('pagePosition').textContent, '1 / 2');
  assert.match(t.$('readerPages').querySelector('img').src, /translated-2/);
  assert.equal(t.$('exportButton').disabled, false);
  t.click('originalMode'); await flush();
  assert.equal(t.$('readerPages').querySelector('img').src, 'data:image/png;base64,2');
  t.dom.window.close();
});

test('quality defaults migrate legacy prompts and preserve custom instructions', async () => {
  for (const [stored, expected] of [[{}, 'Traduza com contexto {texts}'], [{ openaiPrompt: 'Traduza {texts}' }, 'Traduza com contexto {texts}'], [{ openaiPrompt: 'Minha instrução {texts}' }, 'Minha instrução {texts}']]) {
    const t = await setup({ loadSettings: async () => stored });
    t.click('settingsButton'); const f = t.$('settingsForm');
    assert.equal(f.elements.openaiPrompt.value, expected);
    assert.equal(f.elements.freeTranslationProvider.value, 'google');
    assert.equal(f.elements.aiReview.checked, true);
    t.dom.window.close();
  }
});

test('quality settings persist and free providers only appear in free mode', async () => {
  let saved;
  const t = await setup({ saveSettings: async value => { saved = value; } });
  t.click('settingsButton'); const f = t.$('settingsForm');
  assert.equal(t.$('freeSettings').hidden, false);
  assert.match(t.$('freeSettings').textContent, /experimental/);
  f.elements.freeTranslationProvider.value = 'mymemory'; f.elements.aiReview.checked = false;
  f.dispatchEvent(new t.w.Event('submit', { bubbles: true, cancelable: true })); await flush();
  assert.equal(saved.freeTranslationProvider, 'mymemory'); assert.equal(saved.aiReview, false);
  assert.equal(Object.hasOwn(saved, 'previousPages'), false);
  t.click('settingsButton');
  assert.equal(f.elements.freeTranslationProvider.value, 'mymemory'); assert.equal(f.elements.aiReview.checked, false);
  f.elements.translationMode.value = 'ai'; f.elements.translationMode.dispatchEvent(new t.w.Event('change'));
  assert.equal(t.$('freeSettings').hidden, true); assert.equal(t.$('aiSettings').hidden, false);
  t.dom.window.close();
});

test('batch context excludes failed and unsaved pages, stays bounded, and resets', async () => {
  const contexts = [];
  const pages = Array.from({ length: 7 }, (_, i) => ({ id: String(i + 1), name: `${i + 1}.jpg` }));
  const t = await setup({ listPages: async () => pages, loadSettings: async () => ({ openaiKey: 'secret-key' }), savePage: async page => { if (page.id === '3') throw Error('disco cheio'); } }, {
    translate: async (src, settings, progress, context) => {
      const id = src.split(',')[1]; contexts.push({ id, context });
      if (id === '2') throw Error('falha OCR');
      return { dataURL: src + '-translated', boxes: [{ sourceOCR: { text: `OCR ${id}` }, source: 'ignored', target: `PT ${id}` }, { source: `source ${id}`, target: `alvo ${id}` }, { text: `text ${id}` }] };
    }
  });
  t.click('translateButton'); for (let i = 0; i < 25; i++) await flush();
  const plain = value => JSON.parse(JSON.stringify(value));
  assert.deepEqual(contexts.map(call => plain(call.context.previousPages).map(page => page.sourceTexts[0])), [[], ['OCR 1'], ['OCR 1'], ['OCR 1'], ['OCR 1', 'OCR 4'], ['OCR 4', 'OCR 5'], ['OCR 5', 'OCR 6']]);
  assert.deepEqual(plain(contexts[1].context), { previousPages: [{ sourceTexts: ['OCR 1', 'source 1', 'text 1'], translations: ['PT 1', 'alvo 1', ''] }] });
  assert.ok(contexts.every(call => !JSON.stringify(call.context).includes('secret-key')));
  t.click('translateButton'); for (let i = 0; i < 25; i++) await flush();
  assert.deepEqual(plain(contexts[7].context), { previousPages: [] });
  t.dom.window.close();
});

test('translation warnings stay visible without making successful pages errors', async () => {
  const warning = 'Google indisponível; MyMemory usado. Revisão indisponível; tradução mantida.';
  const t = await setup({ listPages: async () => [{ id: '1', name: '1.jpg' }], loadSettings: async () => ({ openaiKey: 'secret-key' }) }, { translate: async src => ({ dataURL: src, boxes: [], warning: warning + ' secret-key' }) });
  t.click('translateButton'); for (let i = 0; i < 8; i++) await flush();
  const status = t.w.document.querySelector('.page-state');
  assert.equal(status.classList.contains('done'), true); assert.equal(status.classList.contains('error'), false);
  assert.match(status.textContent, /aviso/); assert.match(status.title, /MyMemory/); assert.doesNotMatch(status.title, /secret-key/);
  assert.match(t.$('readerPages').querySelector('figcaption').textContent, /Revisão indisponível/);
  assert.match(t.$('status').textContent, /1.*aviso/);
  assert.equal(t.$('exportButton').disabled, false);
  t.dom.window.close();
});
test('imports safe names, translates sequentially, continues after a page failure', async () => {
  let active = 0, maximum = 0; const saved = [];
  const t = await setup({ chooseImages: async () => [{ id: '1', name: '<img src=x onerror=alert(1)>' }, { id: '2', name: '2.jpg' }], savePage: async page => saved.push(page.id) }, { translate: async src => { active++; maximum = Math.max(maximum, active); await flush(); active--; if (src.endsWith(',1')) throw Error('OCR falhou'); return { dataURL: src + '-translated' }; } });
  t.click('importButton'); await flush();
  assert.equal(t.w.document.querySelectorAll('.page-name img').length, 0);
  t.click('translateButton'); for (let i = 0; i < 10; i++) await flush();
  assert.equal(maximum, 1); assert.deepEqual(saved, ['2']);
  assert.match(t.$('status').textContent, /1 traduzida\(s\) · 1 com erro/);
  assert.equal(t.$('translateButton').disabled, false);
  t.dom.window.close();
});
test('stop finishes the current page and leaves the next page pending', async () => {
  let finish; let calls = 0;
  const t = await setup({ chooseImages: async () => [{ id: '1', name: '1.jpg' }, { id: '2', name: '2.jpg' }] }, { translate: async src => { calls++; await new Promise(resolve => { finish = resolve; }); return { dataURL: src }; } });
  t.click('importButton'); await flush(); t.click('translateButton'); await flush();
  t.click('stopButton'); finish(); for (let i = 0; i < 5; i++) await flush();
  assert.equal(calls, 1); assert.match(t.$('status').textContent, /interrompido.*1 aguardando/);
  t.dom.window.close();
});
test('settings save persists changes and cancel keeps saved configuration', async () => {
  let saved;
  const t = await setup({ saveSettings: async settings => { saved = settings; } });
  t.click('settingsButton'); const f = t.$('settingsForm');
  f.elements.sourceLang.value = 'en';
  f.dispatchEvent(new t.w.Event('submit', { bubbles: true, cancelable: true })); await flush();
  assert.equal(saved.sourceLang, 'en'); assert.equal(saved.targetLang, 'pt-BR');
  t.click('settingsButton'); f.elements.sourceLang.value = 'ko'; t.click('cancelSettings'); t.click('settingsButton');
  assert.equal(f.elements.sourceLang.value, 'en');
  t.dom.window.close();
});

test('removes current page in continuous mode and bulk removal empties reader', async () => {
  const removed = [];
  const t = await setup({ listPages: async () => [{ id: '1', name: '1.jpg', translated: true }, { id: '2', name: '2.jpg', translated: true }, { id: '3', name: '3.jpg' }], deletePages: async ids => { removed.push(Array.from(ids)); return { ok: true }; } });
  t.click('nextPage'); t.click('continuousMode'); t.click('originalMode');
  t.w.document.querySelector('[data-remove-id="2"]').click(); await flush();
  assert.deepEqual(removed, [['2']]);
  assert.equal(t.$('currentName').textContent, '3.jpg');
  assert.equal(t.$('pagePosition').textContent, '2 / 2');
  assert.equal(t.$('originalMode').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(Array.from(t.$('readerPages').children, el => el.dataset.pageId), ['1', '3']);
  t.click('removeSelected'); await flush();
  assert.deepEqual(removed, [['2'], ['1', '3']]);
  assert.equal(t.$('readerPages').children.length, 0);
  assert.equal(t.$('emptyState').hidden, false);
  assert.equal(t.$('pagePosition').textContent, '0 / 0');
  assert.equal(t.$('exportButton').disabled, true);
  assert.equal(t.$('removeSelected').disabled, true);
  t.dom.window.close();
});

test('failed removal keeps pages and deletion is disabled during translation', async () => {
  let finish;
  const t = await setup({ listPages: async () => [{ id: '1', name: '1.jpg' }], deletePages: async () => { throw Error('disco indisponível'); } }, { translate: async src => { await new Promise(resolve => { finish = resolve; }); return { dataURL: src }; } });
  t.click('removeSelected'); await flush();
  assert.equal(t.$('pageCount').textContent, '1');
  assert.match(t.$('status').textContent, /disco indisponível/);
  t.click('translateButton'); await flush();
  assert.equal(t.$('removeSelected').disabled, true);
  assert.equal(t.w.document.querySelector('[data-remove-id="1"]').disabled, true);
  finish(); for (let i = 0; i < 5; i++) await flush();
  assert.equal(t.$('removeSelected').disabled, false);
  assert.equal(t.w.document.querySelector('[data-remove-id="1"]').disabled, false);
  t.dom.window.close();
});

test('reclean uses persisted translations for selected done pages without OCR or translation', async () => {
  const metadata = [], saved = [], calls = [];
  const boxes = [{ text: 'Olá', x: 1, y: 2 }];
  const t = await setup({
    listPages: async () => [{ id: '1', name: '1.jpg', translated: true }, { id: '2', name: '2.jpg' }, { id: '3', name: '3.jpg', translated: true }, { id: '4', name: '4.jpg', translated: true }],
    loadSettings: async () => ({ textRepairMode: 'background' }),
    readTranslation: async id => { metadata.push(id); return { boxes }; },
    savePage: async page => saved.push(page)
  }, {
    ready: async () => assert.fail('reclean must not load OCR'),
    translate: async () => assert.fail('reclean must not translate'),
    reclean: async (source, targets, settings, progress) => { calls.push({ source, targets, mode: settings.textRepairMode }); progress('Limpando…'); return { dataURL: `${source}-reclean`, boxes: targets }; }
  });
  const check = t.w.document.querySelector('[aria-label="Selecionar 4.jpg"]'); check.checked = false; check.dispatchEvent(new t.w.Event('change'));
  assert.ok(t.$('recleanButton'), 'bulk reclean control exists');
  t.click('recleanButton'); for (let i = 0; i < 8; i++) await flush();
  assert.deepEqual(metadata, ['1', '3']);
  assert.deepEqual(saved.map(page => page.id), ['1', '3']);
  assert.deepEqual(calls.map(call => call.source), ['data:image/png;base64,1', 'data:image/png;base64,3']);
  assert.ok(calls.every(call => call.targets === boxes && call.mode === 'background'));
  assert.ok(saved.every(page => page.boxes === boxes));
  assert.match(t.$('readerPages').querySelector('img').src, /1-reclean/);
  assert.equal(t.$('translateButton').disabled, false);
  t.dom.window.close();
});

test('reclean failure preserves saved output and exportability and releases locks', async () => {
  const exported = []; let attempts = 0;
  const t = await setup({ listPages: async () => [{ id: '1', name: '1.jpg', translated: true }], readTranslation: async () => ({ boxes: [] }), savePage: async () => { throw Error('disco cheio'); }, exportPages: async ids => { exported.push(Array.from(ids)); return {}; } }, { reclean: async () => { attempts++; return { dataURL: 'data:image/png;base64,new', boxes: [] }; } });
  const button = t.w.document.querySelector('[data-reclean-id="1"]');
  assert.ok(button, 'done page has accessible reclean action'); assert.match(button.getAttribute('aria-label'), /Refazer limpeza de 1.jpg/);
  button.click(); for (let i = 0; i < 6; i++) await flush();
  assert.match(t.$('status').textContent, /disco cheio/);
  assert.match(t.$('readerPages').querySelector('img').src, /translated-1/);
  assert.equal(t.w.document.querySelector('.page-state').classList.contains('done'), true);
  assert.equal(t.$('exportButton').disabled, false); t.click('exportButton'); await flush(); assert.deepEqual(exported, [['1']]);
  assert.equal(t.$('recleanButton').disabled, false); t.click('recleanButton'); for (let i = 0; i < 6; i++) await flush(); assert.equal(attempts, 2);
  t.dom.window.close();
});

test('reclean locks batch actions and stops after the current page', async () => {
  let finish, calls = 0;
  const t = await setup({ listPages: async () => [{ id: '1', name: '1.jpg', translated: true }, { id: '2', name: '2.jpg', translated: true }], readTranslation: async () => ({ boxes: [] }) }, { reclean: async (source, boxes, settings, progress) => { calls++; progress('Reconstruindo fundo…'); await new Promise(resolve => { finish = resolve; }); return { dataURL: source, boxes }; } });
  assert.ok(t.$('recleanButton')); t.click('recleanButton'); await flush();
  assert.match(t.$('status').textContent, /Reconstruindo fundo/);
  for (const id of ['translateButton', 'removeSelected', 'recleanButton']) assert.equal(t.$(id).disabled, true);
  for (const button of t.w.document.querySelectorAll('[data-remove-id], [data-reclean-id]')) assert.equal(button.disabled, true);
  t.click('recleanButton'); t.click('stopButton'); finish(); for (let i = 0; i < 6; i++) await flush();
  assert.equal(calls, 1); assert.match(t.$('status').textContent, /interrompido.*1 aguardando/);
  assert.equal(t.$('stopButton').hidden, true); assert.equal(t.$('recleanButton').disabled, false);
  t.dom.window.close();
});

test('reclean asks for a cleanup mode and missing metadata never triggers translation', async () => {
  let reads = 0, calls = 0;
  const t = await setup({ listPages: async () => [{ id: '1', name: '1.jpg', translated: true }], loadSettings: async () => ({ textRepairMode: 'none' }), readTranslation: async () => { reads++; return {}; } }, { reclean: async () => { calls++; }, translate: async () => assert.fail('must not retranslate') });
  assert.ok(t.$('recleanButton')); t.click('recleanButton'); await flush();
  assert.match(t.$('status').textContent, /[Ee]scolha.*[Rr]econstrução do fundo/); assert.equal(reads, 0);
  t.click('settingsButton'); const f = t.$('settingsForm'); f.elements.textRepairMode.value = 'white'; f.dispatchEvent(new t.w.Event('submit', { bubbles: true, cancelable: true })); await flush();
  t.click('recleanButton'); for (let i = 0; i < 6; i++) await flush();
  assert.equal(reads, 1); assert.equal(calls, 0); assert.match(t.$('status').textContent, /metadados.*tradução/i);
  assert.match(t.$('readerPages').querySelector('img').src, /translated-1/); assert.equal(t.$('recleanButton').disabled, false);
  t.dom.window.close();
});

test('per-page reclean ignores selection and rereads metadata after an engine failure', async () => {
  const reads = [], saved = []; let attempts = 0;
  const t = await setup({
    listPages: async () => [{ id: '1', name: '1.jpg', translated: true }, { id: '2', name: '2.jpg', translated: true }, { id: '3', name: '3.jpg' }],
    readTranslation: async id => { reads.push(id); return { boxes: [{ text: `versão ${reads.length}` }] }; },
    savePage: async page => saved.push(page)
  }, { reclean: async (source, boxes) => { if (++attempts === 1) throw Error('falha na limpeza'); return { dataURL: `${source}-reclean`, boxes }; } });
  const check = t.w.document.querySelector('[aria-label="Selecionar 1.jpg"]'); check.checked = false; check.dispatchEvent(new t.w.Event('change'));
  assert.equal(t.w.document.querySelector('[data-reclean-id="3"]'), null);
  t.w.document.querySelector('[data-reclean-id="1"]').click(); for (let i = 0; i < 6; i++) await flush();
  assert.match(t.$('readerPages').querySelector('img').src, /translated-1/); assert.match(t.$('status').textContent, /falha na limpeza/);
  t.w.document.querySelector('[data-reclean-id="1"]').click(); for (let i = 0; i < 6; i++) await flush();
  assert.deepEqual(reads, ['1', '1']); assert.equal(saved.length, 1); assert.equal(saved[0].boxes[0].text, 'versão 2');
  assert.match(t.$('readerPages').querySelector('img').src, /1-reclean/); assert.equal(t.$('stopButton').hidden, true);
  t.dom.window.close();
});

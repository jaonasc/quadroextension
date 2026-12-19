'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('../../node_modules/jsdom');
const app = path.resolve(__dirname, '../app');
const flush = () => new Promise(resolve => setImmediate(resolve));
async function setup(overrides = {}, engine = {}, prepare = () => {}) {
  const dom = new JSDOM(fs.readFileSync(path.join(app, 'index.html'), 'utf8'), { runScripts: 'outside-only', url: 'https://quadro.local/' });
  const w = dom.window;
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
  w.QuadroCore = { prompt: 'Traduza {texts}', apiError: () => 'Erro API' };
  w.QuadroTranslation = { prompt: 'Traduza com contexto {texts}' };
  w.QuadroProviders = { infer: () => 'custom', presets: {}, migrateRetired: () => ({}), models: () => [] };
  const persistedImages = new Map();
  w.quadroDesktop = { loadSettings: async () => ({}), listPages: async () => [], chooseImages: async () => [], readImage: async id => ({ dataURL: `data:image/png;base64,${id}`, name: id }), readTranslated: async id => persistedImages.get(id) || `data:image/png;base64,translated-${id}`, saveSettings: async () => {}, exportPages: async () => ({}), ...overrides,
    savePage: async page => { await overrides.savePage?.(page); persistedImages.set(page.id, page.dataURL); }
  };
  w.QuadroEngine = { ready: async () => {}, translate: async dataURL => ({ dataURL: `${dataURL}-translated`, boxes: [] }), ...engine };
  prepare(w);
  w.eval(fs.readFileSync(path.join(app, 'app.js'), 'utf8'));
  await flush(); await flush();
  const cards = [...w.document.querySelectorAll('.folder-card')];
  const active = JSON.parse(w.localStorage.getItem('quadro.folders.v1') || '{}').active || '';
  cards.find(c=>c.dataset.folder===active)?.click(); await flush(); await flush();
  return { dom, w, $: id => w.document.getElementById(id), click: id => w.document.getElementById(id).click() };
}

function fakeVisibility(w) {
  w.imageObservers = [];
  w.IntersectionObserver = class {
    constructor(callback, options) { this.callback = callback; this.root = options.root; this.targets = new Set(); w.imageObservers.push(this); }
    observe(target) { this.targets.add(target); }
    disconnect() { this.disconnected = true; this.targets.clear(); }
    show(target, isIntersecting = true) { this.callback([{ target, isIntersecting }]); }
  };
}

test('archive sort key preserves sibling path order on import and restore', async () => {
  const pages = [{ id: 'nested', name: 'Capítulo · a › 1.png', sortKey: 'Capítulo · a/1.png' }, { id: 'sibling', name: 'Capítulo · a.png', sortKey: 'Capítulo · a.png' }];
  for (const restoring of [true, false]) {
    const t = await setup({ listPages: async () => restoring ? pages : [], chooseImages: async () => pages });
    if (!restoring) { t.click('importButton'); await flush(); }
    assert.deepEqual(Array.from(t.w.document.querySelectorAll('.page-name'), el => el.textContent), [pages[1].name, pages[0].name]);
    t.dom.window.close();
  }
});

test('100 pages defer native reads until visible, limit reads to two, and discard stale queued jobs', async () => {
  const reads = [], finish = [];
  const t = await setup({
    listPages: async () => Array.from({ length: 100 }, (_, i) => ({ id: String(i), name: `${i}.png` })),
    readImage: id => { reads.push(id); return new Promise(resolve => finish.push(() => resolve({ dataURL: `data:image/png;base64,${id}` }))); }
  }, {}, fakeVisibility);
  t.click('continuousMode');
  assert.equal(reads.length, 0);
  const observer = t.w.imageObservers.findLast(o => o.root === t.$('queue'));
  const thumbs = Array.from(observer.targets);
  for (const target of thumbs) observer.show(target);
  await flush();
  assert.equal(reads.length, 2);
  t.click('selectAll');
  assert.equal(observer.disconnected, true);
  finish.splice(0).forEach(resolve => resolve());
  for (let i = 0; i < 5; i++) await flush();
  assert.equal(reads.length, 2, 'detached queued thumbnails must never read');
  assert.ok(thumbs.every(img => !img.hasAttribute('src')), 'detached active jobs must not attach images');
  const readerObserver = t.w.imageObservers.findLast(o => o.root === t.$('reader'));
  assert.equal(readerObserver.targets.size, 100);
  t.dom.window.close();
});

test('reader releases offscreen sources and uses a bounded three-entry image cache', async () => {
  const reads = [];
  const t = await setup({
    listPages: async () => Array.from({ length: 5 }, (_, i) => ({ id: String(i), name: `${i}.png` })),
    readImage: async id => { reads.push(id); return { dataURL: `data:image/png;base64,${id}` }; }
  }, {}, fakeVisibility);
  t.click('continuousMode');
  const observer = t.w.imageObservers.findLast(o => o.root === t.$('reader'));
  const images = Array.from(observer.targets);
  for (const img of images) {
    observer.show(img); await flush(); await flush();
    assert.ok(img.hasAttribute('src'));
    observer.show(img, false);
    assert.equal(img.hasAttribute('src'), false);
  }
  observer.show(images[4]); await flush();
  assert.equal(reads.length, 5, 'recent image is reused');
  observer.show(images[0]); await flush();
  assert.deepEqual(reads, ['0', '1', '2', '3', '4', '0'], 'oldest image was evicted');
  t.dom.window.close();
});
test('continuous reader keeps decoding inside the two-job limit',async()=>{
  const reads=[],finish=[];
  const t=await setup({listPages:async()=>Array.from({length:6},(_,i)=>({id:String(i),name:`${i}.png`})),readImage:async id=>{reads.push(id);return {dataURL:`data:image/png;base64,${id}`};}}, {},w=>{
    fakeVisibility(w);
    w.HTMLImageElement.prototype.decode=function(){return new Promise(resolve=>finish.push(resolve));};
  });
  t.click('continuousMode');
  const observer=t.w.imageObservers.findLast(o=>o.root===t.$('reader'));
  for(const img of observer.targets)observer.show(img);
  for(let i=0;i<4;i++)await flush();
  assert.equal(reads.length,2,'no extra full images read while two decodes are pending');
  assert.equal(finish.length,2);
  finish.shift()();for(let i=0;i<4;i++)await flush();
  assert.equal(reads.length,3);
  for(const img of observer.targets)observer.show(img,false);
  finish.splice(0).forEach(resolve=>resolve());await flush();await flush();
  t.dom.window.close();
});

test('decoded thumbnails use a small canvas rather than retaining full original sources', async () => {
  const canvases = [];
  const t = await setup({ listPages: async () => [{ id: '1', name: '1.png' }] }, {}, w => {
    fakeVisibility(w);
    w.Image.prototype.decode = async function () {
      Object.defineProperty(this, 'naturalWidth', { value: 1000 });
      Object.defineProperty(this, 'naturalHeight', { value: 2000 });
    };
    w.HTMLCanvasElement.prototype.getContext = function () { return { drawImage: () => { canvases.push([this.width, this.height]); } }; };
    w.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/webp;base64,small';
  });
  const observer = t.w.imageObservers.findLast(o => o.root === t.$('queue'));
  const img = Array.from(observer.targets)[0];
  observer.show(img); await flush(); await flush();
  assert.deepEqual(canvases, [[50, 100]]);
  assert.equal(img.src, 'data:image/webp;base64,small');
  t.dom.window.close();
});

test('image cache respects the byte budget and never caches an oversized image', async () => {
  const reads = [];
  const medium = `data:image/png;base64,${'a'.repeat(6 * 1024 * 1024)}`;
  const large = `data:image/png;base64,${'b'.repeat(17 * 1024 * 1024)}`;
  const t = await setup({
    listPages: async () => Array.from({ length: 4 }, (_, i) => ({ id: String(i), name: `${i}.png` })),
    readImage: async id => { reads.push(id); return { dataURL: id === '3' ? large : medium }; }
  }, {}, fakeVisibility);
  t.click('continuousMode');
  const observer = t.w.imageObservers.findLast(o => o.root === t.$('reader'));
  const images = Array.from(observer.targets);
  const visit = async index => { observer.show(images[index]); await flush(); await flush(); observer.show(images[index], false); };
  await visit(0); await visit(1); await visit(2); await visit(0);
  assert.deepEqual(reads, ['0', '1', '2', '0'], 'three medium strings exceed the 32 MiB estimate');
  await visit(3); await visit(3);
  assert.deepEqual(reads.slice(-2), ['3', '3'], 'an oversized source must always be refetched');
  t.dom.window.close();
});

function dropFiles(t, files) {
  const event = new t.w.Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: { files } });
  t.w.document.dispatchEvent(event);
}

test('chapter picker explains local archives and preserves chapter numeric order and safe names', async () => {
  const names = ['Capítulo 10 · 1.png', 'Capítulo 2 · Pasta › 10.png', 'Capítulo 2 · Pasta › 2.png', 'Capítulo 2 · <img src=x>.png'];
  const t = await setup({ chooseImages: async () => ({ pages: names.map((name, i) => ({ id: String(i), name })), errors: [{ error: 'ZIP protegido por senha' }] }) });
  assert.match(t.$('importButton').textContent, /Adicionar imagens ou capítulo/);
  assert.match(t.$('emptyState').textContent, /ZIP.*CBZ/);
  assert.match(t.$('emptyState').textContent, /localmente.*sem senha/);
  t.click('importButton'); await flush();
  assert.deepEqual(Array.from(t.w.document.querySelectorAll('.page-name'), n => n.textContent), [names[3], names[2], names[1], names[0]]);
  assert.equal(t.w.document.querySelectorAll('.page-name img').length, 0);
  assert.match(t.$('status').textContent, /4 imagem.*1 arquivo.*senha/);
  assert.equal(t.$('translateButton').disabled, false);
  t.dom.window.close();
});

test('chapter import displays busy state, blocks duplicate writes and keeps reader available', async () => {
  let finish, picks = 0, drops = 0, deleted = 0, saved = 0;
  const t = await setup({
    listPages: async () => [{ id: 'old', name: 'Página antiga.png', translated: true }, { id: 'old2', name: 'Página seguinte.png' }],
    chooseImages: async () => { picks++; return new Promise(resolve => { finish = resolve; }); },
    pathForFile: file => file.path,
    importPaths: async () => { drops++; return []; },
    deletePages: async () => { deleted++; return { ok: true }; }, saveSettings: async () => { saved++; }
  });
  t.click('importButton');
  assert.equal(t.$('status').textContent, 'Importando arquivos e capítulos…');
  assert.equal(t.$('statusDot').classList.contains('busy'), true);
  for (const id of ['importButton', 'emptyImportButton', 'translateButton', 'recleanButton', 'removeSelected', 'settingsButton', 'exportButton']) assert.equal(t.$(id).disabled, true, id);
  for (const button of t.w.document.querySelectorAll('[data-remove-id], [data-reclean-id]')) assert.equal(button.disabled, true);
  assert.equal(t.$('stopButton').hidden, true);
  t.click('emptyImportButton'); dropFiles(t, [{ path: 'C:\\chapters\\duplicate.cbz' }]);
  t.w.document.querySelector('[data-remove-id="old"]').click();
  t.$('settingsForm').dispatchEvent(new t.w.Event('submit', { cancelable: true }));
  t.click('nextPage'); await flush();
  assert.equal(t.$('currentName').textContent, 'Página seguinte.png');
  assert.equal(picks, 1); assert.equal(drops, 0); assert.equal(deleted, 0); assert.equal(saved, 0);
  finish([]); await flush();
  assert.equal(t.$('importButton').disabled, false);
  assert.equal(t.$('statusDot').classList.contains('busy'), false);
  assert.doesNotMatch(t.$('status').textContent, /Importando/);
  t.dom.window.close();
});

test('drop passes local ZIP and CBZ paths only to bridge and releases import lock after errors', async () => {
  const received = []; let attempts = 0;
  const t = await setup({
    pathForFile: file => file.path,
    importPaths: async paths => { received.push(Array.from(paths)); if (++attempts === 1) throw Error('Arquivo inválido'); return [{ id: 'chapter', name: 'Capítulo 2 · 2.png' }]; }
  });
  const files = [{ path: 'C:\\private\\Capítulo 2.zip' }, { path: 'C:\\private\\Capítulo 3.cbz' }];
  dropFiles(t, files); await flush();
  assert.match(t.$('status').textContent, /Arquivo inválido/);
  assert.equal(t.$('importButton').disabled, false);
  dropFiles(t, files); await flush();
  assert.deepEqual(received, [files.map(f => f.path), files.map(f => f.path)]);
  assert.equal(t.$('pageCount').textContent, '1');
  assert.doesNotMatch(t.w.document.body.textContent, /C:\\private/);
  assert.equal(t.$('translateButton').disabled, false);
  t.dom.window.close();
});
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
    assert.equal(f.elements.freeTranslationProvider.value, 'local');
    assert.equal(f.elements.aiReview.checked, true);
    t.dom.window.close();
  }
});

test('quality settings persist and free providers only appear in free mode', async () => {
  let saved;
  const t = await setup({ saveSettings: async value => { saved = value; } });
  t.click('settingsButton'); const f = t.$('settingsForm');
  assert.equal(t.$('freeSettings').hidden, false);
  assert.match(t.$('freeSettings').textContent, /sem internet/);
  assert.match(t.$('freeSettings').textContent, /limites de uso/);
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

test('folders persist across reloads, isolate imports, move pages and dissolve without deleting them', async () => {
  const first = { id:'a', name:'1.png', translated:true };
  const second = { id:'b', name:'2.png' };
  const t = await setup({ listPages:async()=>[first], chooseImages:async()=>[second] });
  t.click('newFolder');
  t.$('folderName').value='Volume 1';
  t.click('folderSave');
  assert.equal(t.$('pageCount').textContent,'0');
  t.click('importButton'); await flush();
  assert.equal(t.$('currentName').textContent,second.name);
  assert.equal(t.$('exportButton').disabled,true);
  t.click('renameFolder'); t.$('folderName').value='Capítulo 2'; t.click('folderSave');
  const saved=t.w.localStorage.getItem('quadro.folders.v1');
  t.w.close();
  const u=await setup({listPages:async()=>[first,second]}, {}, w=>w.localStorage.setItem('quadro.folders.v1',saved));
  assert.equal(u.$('folder').value,'Capítulo 2');
  assert.equal(u.$('currentName').textContent,second.name);
  u.click('movePages'); u.click('folderSave');
  assert.equal(u.$('pageCount').textContent,'2');
  u.click('movePages'); u.click('folderSave');
  u.click('deleteFolder'); u.click('folderSave');
  assert.equal(u.$('folder').options.length,1);
  assert.equal(u.$('pageCount').textContent,'2');
  assert.equal(u.$('exportButton').disabled,false);
  u.w.close();
});

test('hub hides translation tools until entering a folder and accepts drops on its cover', async () => {
  const t=await setup({pathForFile:f=>f.path,importPaths:async paths=>paths.map(name=>({id:name,name}))});
  t.click('backHub');
  assert.equal(t.$('workspace').hidden,true);
  t.click('hubCreate'); t.$('folderName').value='Mangá'; t.click('folderSave');
  assert.equal(t.$('workspace').hidden,false);
  t.click('backHub');
  const card=t.w.document.querySelector('[data-folder="Mangá"]');
  const drop=new t.w.Event('drop',{bubbles:true,cancelable:true});
  Object.defineProperty(drop,'dataTransfer',{value:{files:[{path:'page.png'}]}});
  card.dispatchEvent(drop);
  await flush();
  assert.equal(t.$('folder').value,'Mangá');
  assert.equal(t.$('currentName').textContent,'page.png');
  t.click('backHub');
  assert.match(t.$('folderGrid').textContent,/1 página/);
  t.w.document.querySelector('.folder-card').click();
  assert.equal(t.$('pageCount').textContent,'0');
  t.w.close();
});

test('reading mode hides workspace controls, restores zoom, and remembers the last page per folder', async()=>{
  const pages=[{id:'a',name:'1.jpg'},{id:'b',name:'2.jpg'}];
  const t=await setup({listPages:async()=>pages});
  const key=key=>t.w.document.dispatchEvent(new t.w.KeyboardEvent('keydown',{key,bubbles:true}));
  t.click('zoomIn');
  key('l');
  assert.ok(t.$('workspace').classList.contains('reading'));
  assert.equal(t.$('navigation').parentElement,t.$('readerTools'));
  assert.equal(t.$('workspace').dataset.fit,'comfort');
  key('1');
  assert.equal(t.$('workspace').dataset.fit,'page');
  key('3');
  assert.equal(t.$('workspace').dataset.fit,'width');
  key('ArrowRight');
  assert.equal(t.$('pagePosition').textContent,'2 / 2');
  key('Escape');
  assert.equal(t.$('navigation').parentElement,t.$('statusbar'));
  assert.equal(t.$('zoomLabel').textContent,'110%');
  t.click('backHub');
  t.w.document.querySelector('.folder-card').click();
  assert.equal(t.$('currentName').textContent,'2.jpg');
  t.click('readingMode');
  assert.equal(t.$('workspace').dataset.fit,'width');
  t.click('leaveReading');
  t.w.close();
});

test('empty folders and open settings do not enter reading mode',async()=>{
  const t=await setup();
  assert.equal(t.$('readingMode').disabled,true);
  t.w.document.dispatchEvent(new t.w.KeyboardEvent('keydown',{key:'l'}));
  assert.ok(!t.$('workspace').classList.contains('reading'));
  t.w.close();
  const u=await setup({listPages:async()=>[{id:'a',name:'1.jpg'}]});
  u.click('settingsButton');
  u.w.document.dispatchEvent(new u.w.KeyboardEvent('keydown',{key:'l'}));
  assert.ok(!u.$('workspace').classList.contains('reading'));
  u.w.close();
});

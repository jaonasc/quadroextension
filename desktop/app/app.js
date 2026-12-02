/* Local library and sequential translation controller. No credentials enter the DOM outside the settings form. */
(() => {
  'use strict';
  const api = window.quadroDesktop;
  const $ = id => document.getElementById(id);
  const form = $('settingsForm');
  const field = name => form.elements.namedItem(name);
  const defaults = {
    sourceLang: 'ja', targetLang: 'pt-BR', useOpenAI: false, freeTranslationProvider: 'google', aiReview: true,
    openaiURL: 'https://integrate.api.nvidia.com/v1', openaiKey: '',
    openaiModel: 'google/gemma-3-12b-it', openaiPrompt: window.QuadroTranslation?.prompt || window.QuadroCore?.prompt || '',
    openaiExtraParams: '{}', mangaOCR: false, useYOLOForJapanese: true,
    paddleExecutionProvider: 'wasm', paddleRecModel: 'small', textRepairMode: 'inpaint'
  };
  const state = { pages: [], current: null, settings: { ...defaults }, running: false, deleting: false, importing: false, stop: false, continuous: false, original: false, zoom: null };
  const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
  let queueImages = null;
  let readerImages = null;
  const imageCache = new Map();
  const imageReads = new Map();
  const imageJobs = [];
  let activeImageJobs = 0;
  let cachedBytes = 0;
  const maxCachedBytes = 32 * 1024 * 1024;
  let dragDepth = 0;
  let draftProfiles = {};
  let draftProvider = 'custom';
  function message(text) { $('status').textContent = String(text); }
  function errorText(error) {
    let text = error?.message || String(error || 'Erro desconhecido');
    const keys = [state.settings.openaiKey, field('openaiKey').value, ...Object.values(state.settings.apiProfiles || {}).map(p => p.openaiKey)];
    for (const key of keys) if (key) text = text.split(key).join('[chave oculta]');
    return text.slice(0, 600);
  }
  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }
  function cacheImage(key, source) {
    if (imageCache.has(key)) { cachedBytes -= imageCache.get(key).length * 2; imageCache.delete(key); }
    const bytes = source.length * 2;
    if (bytes > maxCachedBytes) return;
    while (imageCache.size >= 3 || cachedBytes + bytes > maxCachedBytes) {
      const oldest = imageCache.keys().next().value;
      cachedBytes -= imageCache.get(oldest).length * 2; imageCache.delete(oldest);
    }
    imageCache.set(key, source); cachedBytes += bytes;
  }
  function readImage(key, load) {
    if (imageCache.has(key)) {
      const source = imageCache.get(key);
      imageCache.delete(key); imageCache.set(key, source);
      return Promise.resolve(source);
    }
    if (imageReads.has(key)) return imageReads.get(key);
    const pending = Promise.resolve().then(load).then(source => {
      if (imageReads.get(key) === pending) cacheImage(key, source);
      return source;
    }).finally(() => { if (imageReads.get(key) === pending) imageReads.delete(key); });
    imageReads.set(key, pending);
    return pending;
  }
  function originalImage(page) { return readImage(`original:${page.id}`, async () => (await api.readImage(page.id)).dataURL); }
  function displayImage(page, original) {
    return !original && page.status === 'done' ? readImage(`translated:${page.id}`, () => api.readTranslated(page.id)) : originalImage(page);
  }
  function savedImage(page, source) {
    const key = `translated:${page.id}`;
    imageReads.delete(key); cacheImage(key, source);
  }
  function pumpImageJobs() {
    while (activeImageJobs < 2 && imageJobs.length) {
      const job = imageJobs.shift();
      if (!job.valid()) { job.resolve(); continue; }
      activeImageJobs++;
      Promise.resolve().then(job.work).then(job.resolve, job.reject).finally(() => { activeImageJobs--; pumpImageJobs(); });
    }
  }
  function imageJob(work, valid = () => true, priority = false) {
    return new Promise((resolve, reject) => {
      const job = { work, valid, resolve, reject };
      if (priority) imageJobs.unshift(job); else imageJobs.push(job);
      pumpImageJobs();
    });
  }
  async function thumbnail(source) {
    // The DOM-only test environment has no image decoder or canvas implementation.
    if (typeof Image.prototype.decode !== 'function') return source;
    const image = new Image();
    try {
      image.src = source; await image.decode();
      const scale = Math.min(1, 80 / image.naturalWidth, 100 / image.naturalHeight);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/webp', 0.75);
    } finally { image.removeAttribute('src'); }
  }
  function lazyImages(root) {
    let alive = true;
    const tasks = new Map();
    const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
      for (const entry of entries) {
        const task = tasks.get(entry.target);
        if (!task) continue;
        task.visible = entry.isIntersecting;
        if (task.visible) start(entry.target, task);
        else if (task.release) {
          const height = entry.target.parentElement.getBoundingClientRect().height;
          if (height) entry.target.parentElement.style.minHeight = `${height}px`;
          entry.target.removeAttribute('src');
        }
      }
    }, { root, rootMargin: '150px' }) : null;
    function start(img, task) {
      if (task.pending || img.hasAttribute('src')) return;
      const valid = () => alive && img.isConnected && task.visible;
      task.pending = true;
      imageJob(async () => {
        const source = await task.load();
        if (!valid()) return;
        const result = task.small ? await thumbnail(source) : source;
        if (valid()) {
          img.src = result;
          if(!task.small&&typeof img.decode==='function'){
            try{await img.decode();}
            catch(error){if(valid()&&img.getAttribute('src')===result)throw error;}
          }
        }
      }, valid, !task.small).catch(error => { if (valid()) task.error?.(error); }).finally(() => {
        task.pending = false;
        if(valid()&&!img.hasAttribute('src'))start(img,task);
      });
    }
    return {
      add(img, load, options = {}) { tasks.set(img, { load, ...options, visible: !observer, pending: false }); },
      observe() { for (const [img, task] of tasks) { if (observer) observer.observe(img); else start(img, task); } },
      disconnect() { alive = false; observer?.disconnect(); tasks.clear(); pumpImageJobs(); }
    };
  }
  function updateControls() {
    const locked = state.running || state.deleting || state.importing;
    const selected = state.pages.filter(p => p.selected).length;
    const index = state.pages.findIndex(p => p.id === state.current);
    $('pageCount').textContent = state.pages.length;
    $('selectionCount').textContent = selected ? `${selected} selecionada${selected === 1 ? '' : 's'}` : 'Nenhuma selecionada';
    $('translateButton').disabled = locked || !selected;
    $('recleanButton').disabled = locked || !state.pages.some(p => p.selected && p.status === 'done');
    $('removeSelected').disabled = locked || !selected;
    for (const button of document.querySelectorAll('[data-remove-id]')) button.disabled = locked;
    for (const button of document.querySelectorAll('[data-reclean-id]')) button.disabled = locked;
    for (const id of ['importButton', 'emptyImportButton']) $(id).disabled = locked;
    $('settingsButton').disabled = state.importing;
    for (const input of form.querySelectorAll('input, select, textarea, button')) input.disabled = state.importing;
    $('exportButton').disabled = state.importing || !state.pages.some(p => p.status === 'done');
    $('stopButton').hidden = !state.running;
    $('stopButton').disabled = state.stop;
    $('stopButton').textContent = state.stop ? 'Parando após esta…' : 'Parar após esta';
    $('statusDot').classList.toggle('busy', state.running || state.importing);
    $('previousPage').disabled = index <= 0;
    $('nextPage').disabled = index < 0 || index >= state.pages.length - 1;
    $('pagePosition').textContent = `${index < 0 ? 0 : index + 1} / ${state.pages.length}`;
    $('currentName').textContent = state.pages[index]?.name || 'Seu próximo capítulo começa aqui';
    $('emptyState').hidden = state.pages.length > 0;
    $('selectAll').textContent = selected && selected === state.pages.length ? 'Desmarcar tudo' : 'Selecionar tudo';
    for (const [id, active] of [['pageMode', !state.continuous], ['continuousMode', state.continuous], ['originalMode', state.original], ['translatedMode', !state.original]]) $(id).setAttribute('aria-pressed', String(active));
    $('zoomLabel').textContent = state.zoom === null ? 'Largura' : `${state.zoom}%`;
  }
  function renderQueue() {
    queueImages?.disconnect(); queueImages = lazyImages($('queue'));
    const fragment = document.createDocumentFragment();
    if (!state.pages.length) fragment.append(node('p', 'queue-empty', 'Suas páginas aparecem aqui. Importe imagens ou um capítulo ZIP/CBZ para começar.'));
    for (const page of state.pages) {
      const card = node('div', `page-card${page.id === state.current ? ' active' : ''}`);
      const check = document.createElement('input');
      check.type = 'checkbox'; check.checked = page.selected;
      check.setAttribute('aria-label', `Selecionar ${page.name}`);
      check.addEventListener('click', event => event.stopPropagation());
      check.addEventListener('change', () => { page.selected = check.checked; updateControls(); });
      const thumb = node('img', 'page-thumbnail'); thumb.alt = ''; thumb.loading = 'lazy';
      queueImages.add(thumb, () => originalImage(page), { small: true });
      const details = node('div', 'page-details');
      details.append(node('div', 'page-name', page.name));
      const status = node('span', `page-state ${page.status}`, page.noText ? 'Sem texto detectado · original mantido' : ({ pending: 'Pronta para traduzir', processing: 'Traduzindo…', done: '✓ Tradução pronta', error: 'Falha · selecione para tentar novamente' })[page.status]);
      if (page.cleaning) status.textContent = 'Refazendo limpeza…';
      if (page.warning && !page.cleaning) { status.textContent += ' · aviso'; status.classList.add('warning'); }
      if (page.error || page.warning) status.title = page.error || page.warning;
      const remove = node('button', 'icon-button remove-page', '×');
      remove.type = 'button'; remove.dataset.removeId = page.id;
      remove.setAttribute('aria-label', `Remover ${page.name} do Quadro`);
      remove.title = 'Remover do Quadro. O arquivo original é preservado.';
      remove.addEventListener('click', event => { event.stopPropagation(); removePages([page.id]); });
      details.append(status);
      if (page.status === 'done') {
        const reclean = node('button', 'text-button reclean-page', 'Refazer limpeza');
        reclean.type = 'button'; reclean.dataset.recleanId = page.id;
        reclean.setAttribute('aria-label', `Refazer limpeza de ${page.name}`);
        reclean.title = `Refazer limpeza de ${page.name} usando a tradução salva`;
        reclean.addEventListener('click', event => { event.stopPropagation(); recleanPages([page]); });
        details.append(reclean);
      }
      card.append(check, thumb, details, remove);
      card.tabIndex = 0; card.setAttribute('role', 'button'); card.setAttribute('aria-label', `Ler ${page.name}`);
      card.addEventListener('click', () => selectPage(page.id));
      card.addEventListener('keydown', event => { if (event.target === card && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); selectPage(page.id); } });
      fragment.append(card);
    }
    $('queue').replaceChildren(fragment); queueImages.observe(); updateControls();
  }
  async function renderReader() {
    readerImages?.disconnect(); readerImages = lazyImages($('reader'));
    const original = state.original;
    const pages = state.continuous ? state.pages : state.pages.filter(p => p.id === state.current);
    const fragment = document.createDocumentFragment();
    for (const page of pages) {
      const figure = node('figure', 'reader-page'); figure.dataset.pageId = page.id;
      figure.style.width = state.zoom === null ? '100%' : `${state.zoom}%`;
      figure.style.maxWidth = state.zoom === null ? '100%' : 'none';
      const img = node('img'); img.alt = page.name; img.loading = 'lazy';
      const caption = node('figcaption', page.warning ? 'page-warning' : '', page.error || (page.warning ? `${page.name} · ${page.warning}` : page.name));
      figure.append(img, caption); fragment.append(figure);
      readerImages.add(img, () => displayImage(page, original), { release: true, error: error => { caption.textContent = `Não foi possível abrir ${page.name}: ${errorText(error)}`; } });
    }
    $('readerPages').replaceChildren(fragment); readerImages.observe(); updateControls();
  }
  function selectPage(id) {
    state.current = id; renderQueue();
    if (state.continuous) {
      Array.from($('readerPages').children).find(el => el.dataset.pageId === id)?.scrollIntoView?.({ block: 'start' });
    } else { renderReader(); $('reader').scrollTop = 0; }
  }
  function addPages(result, restoring = false) {
    const pages = Array.isArray(result) ? result : result?.pages || [];
    let added = 0;
    const errors = [...(result?.errors || [])];
    for (const item of pages) {
      if (item.error) { errors.push(item); continue; }
      if (!item.id || state.pages.some(page => page.id === item.id)) continue;
      state.pages.push({ id: item.id, name: item.name || 'Imagem', sortKey: item.sortKey, selected: true, status: restoring && item.translated ? 'done' : 'pending' }); added++;
    }
    state.pages.sort((a, b) => collator.compare(a.sortKey || a.name, b.sortKey || b.name));
    if (!state.current) state.current = state.pages[0]?.id || null;
    renderQueue(); renderReader();
    if (errors.length) message(`${added} imagem(ns) adicionada(s). ${errors.length} arquivo(s) não importado(s): ${errorText(errors[0].error || errors[0])}`);
    else if (added) message(restoring ? `${added} imagem(ns) restaurada(s) da sua biblioteca.` : `${added} imagem(ns) adicionada(s). Selecione as páginas e clique em Traduzir.`);
  }
  async function importFiles(load) {
    if (state.running || state.deleting || state.importing) return;
    state.importing = true; updateControls(); message('Importando arquivos e capítulos…');
    try {
      const result = await load();
      const pages = Array.isArray(result) ? result : result?.pages || [];
      if (!pages.length && !result?.errors?.length) message('Nenhum arquivo importado.');
      else addPages(result);
    } catch (error) { message(`Falha ao importar: ${errorText(error)}`); }
    finally { state.importing = false; updateControls(); }
  }
  async function chooseImages() { return importFiles(() => api.chooseImages()); }
  async function removePages(ids) {
    if (state.running || state.deleting || state.importing || !ids.length) return;
    state.deleting = true; updateControls();
    try {
      const result = await api.deletePages(ids);
      if (!result?.ok) throw Error('Não foi possível remover as páginas.');
      const currentIndex = state.pages.findIndex(page => page.id === state.current);
      const removed = new Set(ids);
      state.pages = state.pages.filter(page => !removed.has(page.id));
      if (removed.has(state.current)) state.current = state.pages[Math.min(currentIndex, state.pages.length - 1)]?.id || null;
      renderQueue(); renderReader();
      message(`${ids.length} página(s) removida(s) do Quadro. Arquivos originais preservados.${result.cleanupFailed ? ' Algumas cópias locais não puderam ser apagadas do disco.' : ''}`);
    } catch (error) { message(`Falha ao remover: ${errorText(error)}`); }
    finally { state.deleting = false; updateControls(); }
  }
  async function translateSelected() {
    if (state.running || state.deleting || state.importing) return;
    const pages = state.pages.filter(p => p.selected);
    if (!pages.length) return;
    const settings = JSON.parse(JSON.stringify(state.settings));
    const previousPages = [];
    state.running = true; state.stop = false; updateControls();
    let completed = 0, failed = 0, warnings = 0;
    try {
      message('Preparando o mecanismo de tradução e os modelos de OCR…');
      await window.QuadroEngine.ready(settings);
      for (let index = 0; index < pages.length; index++) {
        if (state.stop) break;
        const page = pages[index]; page.status = 'processing'; page.error = ''; page.warning = ''; page.noText = false; renderQueue();
        const prefix = `${index + 1}/${pages.length} · ${page.name}`;
        try {
          message(`${prefix} · Abrindo imagem…`);
          const source = await imageJob(() => originalImage(page));
          const result = await window.QuadroEngine.translate(source, settings, progress => message(`${prefix} · ${String(progress)}`), { previousPages: JSON.parse(JSON.stringify(previousPages)) });
          await api.savePage({ id: page.id, dataURL: result.dataURL, boxes: result.boxes });
          savedImage(page, result.dataURL); page.status = 'done'; page.noText = !!result.noText; completed++;
          page.warning = result.warning ? errorText(result.warning) : '';
          if (page.warning) warnings++;
          const boxes = Array.isArray(result.boxes) ? result.boxes : [];
          previousPages.push({ sourceTexts: boxes.map(box => box.sourceOCR?.text || box.source || box.text || ''), translations: boxes.map(box => box.target || '') });
          if (previousPages.length > 2) previousPages.shift();
        } catch (error) { page.status = 'error'; page.error = errorText(error); failed++; }
        renderQueue(); renderReader();
      }
      const remaining = pages.length - completed - failed;
      message(`${state.stop ? 'Lote interrompido' : 'Lote concluído'} · ${completed} traduzida(s) · ${failed} com erro${warnings ? ` · ${warnings} com aviso` : ''}${remaining ? ` · ${remaining} aguardando` : ''}${failed ? '. Abra a página com erro para ver o motivo.' : ''}${warnings ? '. Abra a página com aviso para ver os detalhes.' : ''}`);
    } catch (error) { message(`Não foi possível iniciar: ${errorText(error)}`); }
    finally { state.running = false; state.stop = false; updateControls(); }
  }
  async function recleanPages(targets) {
    if (state.running || state.deleting || state.importing) return;
    const pages = targets.filter(page => page.status === 'done');
    if (!pages.length) return;
    const settings = JSON.parse(JSON.stringify(state.settings));
    if (settings.textRepairMode === 'none') {
      message('Escolha um modo de limpeza em Configurações → Reconstrução do fundo antes de refazer a limpeza.');
      return;
    }
    state.running = true; state.stop = false; updateControls();
    let completed = 0, failed = 0, firstError = '';
    try {
      for (let index = 0; index < pages.length; index++) {
        if (state.stop) break;
        const page = pages[index]; page.cleaning = true; renderQueue();
        const prefix = `${index + 1}/${pages.length} · ${page.name}`;
        try {
          message(`${prefix} · Abrindo tradução salva…`);
          const metadata = await api.readTranslation(page.id);
          if (!metadata || !Array.isArray(metadata.boxes)) throw Error('Metadados da tradução indisponíveis para refazer a limpeza desta página.');
          const source = await imageJob(() => originalImage(page));
          const result = await window.QuadroEngine.reclean(source, metadata.boxes, settings, progress => message(`${prefix} · ${String(progress)}`));
          await api.savePage({ id: page.id, dataURL: result.dataURL, boxes: metadata.boxes });
          savedImage(page, result.dataURL); page.noText = !!result.noText; page.error = ''; completed++;
        } catch (error) {
          page.error = `Falha ao refazer limpeza: ${errorText(error)}`;
          if (!firstError) firstError = page.error;
          failed++;
        } finally { page.cleaning = false; }
        renderQueue(); renderReader();
      }
      const remaining = pages.length - completed - failed;
      message(`${state.stop ? 'Lote interrompido' : 'Limpeza concluída'} · ${completed} refeita(s) · ${failed} com erro${remaining ? ` · ${remaining} aguardando` : ''}${firstError ? ` · ${firstError}` : ''}`);
    } catch (error) { message(`Falha ao refazer limpeza: ${errorText(error)}`); }
    finally { state.running = false; state.stop = false; updateControls(); }
  }
  function populateProvider() {
    const preset = window.QuadroProviders?.presets[field('provider').value];
    $('providerHelp').textContent = preset?.help || 'Use a URL base de uma API compatível com o formato de chat da OpenAI.';
    field('openaiKey').placeholder = preset?.placeholder || 'Chave da API';
    $('aiSettings').hidden = field('translationMode').value !== 'ai';
    $('freeSettings').hidden = field('translationMode').value === 'ai';
    field('openaiURL').required = field('translationMode').value === 'ai';
  }
  function profileFromForm() { return { openaiURL: field('openaiURL').value.trim(), openaiKey: field('openaiKey').value.trim(), openaiModel: field('openaiModel').value.trim() }; }
  function openSettings() {
    if (state.importing) return;
    for (const name of ['sourceLang', 'openaiURL', 'openaiKey', 'openaiModel', 'openaiPrompt', 'textRepairMode', 'freeTranslationProvider']) field(name).value = state.settings[name] ?? defaults[name];
    field('mangaOCR').checked = !!state.settings.mangaOCR;
    field('aiReview').checked = state.settings.aiReview !== false;
    field('translationMode').value = state.settings.useOpenAI ? 'ai' : 'free';
    draftProvider = window.QuadroProviders?.infer(state.settings.openaiURL) || 'custom';
    field('provider').value = draftProvider;
    draftProfiles = JSON.parse(JSON.stringify(state.settings.apiProfiles || {}));
    $('settingsError').textContent = ''; $('modelsStatus').textContent = ''; populateProvider();
    $('settingsDialog').showModal();
  }
  function closeSettings() { $('settingsDialog').close(); field('openaiKey').value = ''; }
  field('provider').addEventListener('change', () => {
    draftProfiles[draftProvider] = profileFromForm();
    draftProvider = field('provider').value;
    const preset = window.QuadroProviders?.presets[draftProvider];
    const profile = draftProfiles[draftProvider] || { openaiURL: preset?.url || '', openaiKey: '', openaiModel: preset?.model || '' };
    for (const key of ['openaiURL', 'openaiKey', 'openaiModel']) field(key).value = profile[key] || '';
    $('modelList').replaceChildren(); $('modelsStatus').textContent = ''; populateProvider();
  });
  field('translationMode').addEventListener('change', populateProvider);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (state.importing) return;
    const profile = profileFromForm();
    const useOpenAI = field('translationMode').value === 'ai';
    if (useOpenAI) {
      try { const url = new URL(profile.openaiURL); if (url.protocol !== 'https:' || url.username || url.password) throw Error(); }
      catch { $('settingsError').textContent = 'Informe uma URL HTTPS válida para a API.'; return; }
      if (!profile.openaiKey || !profile.openaiModel) { $('settingsError').textContent = 'Informe a chave e o modelo da API.'; return; }
      if (!field('openaiPrompt').value.includes('{texts}')) { $('settingsError').textContent = 'A instrução precisa conter {texts} para receber os balões.'; return; }
    }
    draftProfiles[draftProvider] = profile;
    const settings = { ...state.settings, ...profile, targetLang: 'pt-BR', sourceLang: field('sourceLang').value, useOpenAI, freeTranslationProvider: field('freeTranslationProvider').value, aiReview: field('aiReview').checked, openaiPrompt: field('openaiPrompt').value, textRepairMode: field('textRepairMode').value, mangaOCR: field('mangaOCR').checked, apiProfiles: draftProfiles };
    try { await api.saveSettings(settings); state.settings = settings; closeSettings(); message('Configurações salvas. Serão usadas no próximo lote.'); }
    catch (error) { $('settingsError').textContent = `Falha ao salvar: ${errorText(error)}`; }
  });
  $('refreshModels').addEventListener('click', async () => {
    const button = $('refreshModels'); const profile = profileFromForm();
    button.disabled = true; $('modelsStatus').textContent = 'Consultando modelos…';
    try {
      const url = new URL(profile.openaiURL);
      if (url.protocol !== 'https:' || url.username || url.password) throw Error('Informe uma URL HTTPS válida.');
      const response = await api.fetch(`${profile.openaiURL.replace(/\/+$/, '')}/models`, { method: 'GET', headers: { Authorization: `Bearer ${profile.openaiKey}` } });
      if (!response.ok) throw Error(window.QuadroCore?.apiError(response, profile.openaiURL, profile.openaiModel) || `HTTP ${response.status}`);
      const body = typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
      const models = window.QuadroProviders.models(field('provider').value, body);
      $('modelList').replaceChildren(...models.map(model => { const option = document.createElement('option'); option.value = model; return option; }));
      $('modelsStatus').textContent = models.length ? `${models.length} modelo(s) disponível(is). Escolha ou digite no campo Modelo.` : 'Nenhum modelo de texto disponível.';
    } catch (error) { $('modelsStatus').textContent = errorText(error); }
    finally { button.disabled = false; }
  });
  $('importButton').addEventListener('click', chooseImages); $('emptyImportButton').addEventListener('click', chooseImages);
  $('translateButton').addEventListener('click', translateSelected);
  $('recleanButton').addEventListener('click', () => recleanPages(state.pages.filter(page => page.selected)));
  $('removeSelected').addEventListener('click', () => removePages(state.pages.filter(page => page.selected).map(page => page.id)));
  $('stopButton').addEventListener('click', () => { state.stop = true; updateControls(); });
  $('selectAll').addEventListener('click', () => { const selected = !state.pages.every(p => p.selected); state.pages.forEach(p => { p.selected = selected; }); renderQueue(); });
  $('exportButton').addEventListener('click', async () => {
    if (state.importing) return;
    const done = state.pages.filter(p => p.status === 'done');
    const selected = done.filter(p => p.selected);
    try { const result = await api.exportPages((selected.length ? selected : done).map(p => p.id)); if (!result?.canceled) message('Exportação concluída.'); }
    catch (error) { message(`Falha ao exportar: ${errorText(error)}`); }
  });
  $('settingsButton').addEventListener('click', openSettings);
  $('closeSettings').addEventListener('click', closeSettings); $('cancelSettings').addEventListener('click', closeSettings);
  $('settingsDialog').addEventListener('close', () => { field('openaiKey').value = ''; });
  $('pageMode').addEventListener('click', () => { state.continuous = false; renderReader(); });
  $('continuousMode').addEventListener('click', () => { state.continuous = true; renderReader(); });
  $('originalMode').addEventListener('click', () => { state.original = true; renderReader(); });
  $('translatedMode').addEventListener('click', () => { state.original = false; renderReader(); });
  $('zoomIn').addEventListener('click', () => { state.zoom = Math.min(250, (state.zoom ?? 100) + 10); renderReader(); });
  $('zoomOut').addEventListener('click', () => { state.zoom = Math.max(30, (state.zoom ?? 100) - 10); renderReader(); });
  $('fitWidth').addEventListener('click', () => { state.zoom = null; renderReader(); });
  function navigate(direction) { const index = state.pages.findIndex(p => p.id === state.current); if (state.pages[index + direction]) selectPage(state.pages[index + direction].id); }
  $('previousPage').addEventListener('click', () => navigate(-1)); $('nextPage').addEventListener('click', () => navigate(1));
  document.addEventListener('keydown', event => { if ($('settingsDialog').open || /INPUT|SELECT|TEXTAREA/.test(event.target.tagName)) return; if (event.key === 'ArrowLeft') navigate(-1); if (event.key === 'ArrowRight') navigate(1); });
  document.addEventListener('dragenter', event => { event.preventDefault(); if (!state.running && !state.deleting && !state.importing && event.dataTransfer?.types?.includes('Files')) { dragDepth++; $('dropOverlay').hidden = false; } });
  document.addEventListener('dragover', event => { event.preventDefault(); });
  document.addEventListener('dragleave', event => { event.preventDefault(); if (--dragDepth <= 0) { dragDepth = 0; $('dropOverlay').hidden = true; } });
  document.addEventListener('drop', async event => {
    event.preventDefault(); dragDepth = 0; $('dropOverlay').hidden = true;
    await importFiles(() => {
      const paths = Array.from(event.dataTransfer?.files || []).map(file => api.pathForFile(file)).filter(Boolean);
      return paths.length ? api.importPaths(paths) : [];
    });
  });
  renderQueue();
  Promise.all([api.loadSettings(), api.listPages ? api.listPages() : Promise.resolve([])]).then(([settings, pages]) => {
    state.settings = { ...defaults, ...settings, ...(window.QuadroProviders?.migrateRetired(settings || {}) || {}) };
    if (settings?.openaiPrompt == null || settings.openaiPrompt === window.QuadroCore?.prompt) state.settings.openaiPrompt = defaults.openaiPrompt;
    addPages(pages, true);
  }).catch(error => message(`Falha ao carregar biblioteca ou configurações: ${errorText(error)}`));
})();

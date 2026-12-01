(() => {
  'use strict';
  const api = globalThis.browser;
  const $ = id => document.getElementById(id);
  const id = new URLSearchParams(location.search).get('id');
  const progressKey = `quadroReader:progress:${id}`;
  const preferencesKey = 'quadroReader:preferences';
  const pages = $('pages');
  let current = 0;
  let count = 0;
  let active = false;
  let mode = 'continuous';
  let writing = Promise.resolve();
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  function status(message, error = false) {
    $('reader-status').textContent = message;
    $('reader-status').dataset.error = String(error);
  }
  function store(value) {
    writing = writing.then(() => api.storage.local.set(value)).catch(() => {
      $('reader-hint').textContent = 'Não foi possível salvar o progresso neste navegador.';
    });
  }
  function preferences() {
    store({ [preferencesKey]: { mode, width: Number($('reading-width').value) } });
  }
  function updateControls() {
    $('page-number').value = String(current + 1);
    $('page-total').textContent = `/ ${count || '—'}`;
    $('previous-page').disabled = !active || current === 0;
    $('next-page').disabled = !active || current === count - 1;
    for (const name of ['page-number', 'reading-mode', 'reading-width', 'delete-reading']) $(name).disabled = !active;
    $('progress-fill').style.width = active ? `${((current + 1) / count) * 100}%` : '0%';
    $('end-note').hidden = !active || (mode === 'single' && current !== count - 1);
  }
  function goTo(index, scroll = true, persist = true) {
    if (!active) return;
    current = clamp(Number.isFinite(index) ? Math.round(index) : 0, 0, count - 1);
    for (const figure of pages.children) figure.hidden = mode === 'single' && Number(figure.dataset.index) !== current;
    updateControls();
    if (scroll) pages.children[current]?.scrollIntoView({ block: 'start', behavior: 'instant' });
    if (persist) store({ [progressKey]: { page: current, updatedAt: Date.now() } });
  }
  function changeWidth() {
    const width = clamp(Number($('reading-width').value) || 1000, 480, 1400);
    pages.style.setProperty('--reading-width', `${width}px`);
    $('width-value').textContent = `${width} px`;
  }
  async function message(action, extra = {}) {
    const response = await api.runtime.sendMessage({ action: `quadroReader:${action}`, id, ...extra });
    if (!response?.ok) throw new Error(response?.error || 'Não foi possível abrir esta leitura.');
    return response;
  }
  function imageError(figure, index) {
    figure.classList.add('image-error');
    figure.querySelector('img')?.remove();
    figure.querySelector('figcaption').textContent = `Não foi possível exibir a imagem da página ${index + 1}. Recarregue para tentar novamente.`;
    status(`Falha na imagem da página ${index + 1}. Recarregue a leitura para tentar novamente.`, true);
  }
  $('previous-page').addEventListener('click', () => goTo(current - 1));
  $('next-page').addEventListener('click', () => goTo(current + 1));
  $('page-number').addEventListener('change', () => goTo(Number($('page-number').value) - 1));
  $('reading-mode').addEventListener('change', () => {
    mode = $('reading-mode').value === 'single' ? 'single' : 'continuous';
    preferences(); goTo(current);
  });
  $('reading-width').addEventListener('input', () => { changeWidth(); preferences(); });
  window.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.target?.closest?.('input,select,textarea,button,[contenteditable="true"]')) return;
    if (active && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
      event.preventDefault(); goTo(current + (event.key === 'ArrowRight' ? 1 : -1));
    }
  });
  $('fullscreen').addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { $('reader-hint').textContent = 'A tela cheia não está disponível neste navegador.'; }
  });
  if (!document.documentElement.requestFullscreen) $('fullscreen').hidden = true;
  document.addEventListener('fullscreenchange', () => { $('fullscreen').textContent = document.fullscreenElement ? 'Sair da tela cheia' : 'Tela cheia'; });
  $('delete-reading').addEventListener('click', async () => {
    if (!active || !window.confirm('Excluir esta leitura salva? As páginas traduzidas serão removidas deste navegador.')) return;
    $('delete-reading').disabled = true;
    try {
      await message('remove');
      active = false; pages.replaceChildren(); count = 0; current = 0; updateControls();
      status('Leitura excluída.');
      $('reader-hint').textContent = 'Selecione e traduza novas páginas na extensão para começar outra leitura.';
      await writing;
      await api.storage.local.remove(progressKey);
    } catch (error) { status(error.message || 'Não foi possível excluir a leitura.', true); updateControls(); }
  });
  async function initialize() {
    if (!id) { status('Esta leitura está sem identificador. Abra o leitor pelo botão da extensão.', true); return; }
    try {
      const { metadata } = await message('meta');
      if (!metadata || !Number.isInteger(metadata.pageCount) || metadata.pageCount < 2) throw new Error('Esta leitura precisa ter pelo menos duas páginas disponíveis.');
      count = metadata.pageCount;
      $('reader-title').textContent = metadata.title || 'Leitura traduzida';
      document.title = `${metadata.title || 'Leitura traduzida'} · Quadro`;
      try {
        const source = new URL(metadata.sourceURL);
        if (source.protocol === 'http:' || source.protocol === 'https:') $('reader-source').textContent = `${source.hostname} · cópia local`;
      } catch { /* A leitura também funciona sem endereço de origem. */ }
      let saved = {};
      try { saved = await api.storage.local.get([preferencesKey, progressKey]); } catch { $('reader-hint').textContent = 'O progresso não pôde ser recuperado.'; }
      const preferences = saved[preferencesKey];
      mode = preferences?.mode === 'single' ? 'single' : 'continuous';
      $('reading-mode').value = mode;
      $('reading-width').value = String(clamp(Number(preferences?.width) || 1000, 480, 1400));
      changeWidth();
      current = clamp(Number.isInteger(saved[progressKey]?.page) ? saved[progressKey].page : 0, 0, count - 1);
      $('page-number').max = String(count);
      for (let index = 0; index < count; index++) {
        status(`Carregando página ${index + 1} de ${count}…`);
        const { page } = await message('page', { index });
        if (!page || page.index !== index || typeof page.dataURL !== 'string' || !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(page.dataURL)) throw new Error(`A imagem da página ${index + 1} não é um PNG, JPEG ou WebP válido.`);
        const figure = document.createElement('figure');
        figure.className = 'reader-page'; figure.dataset.index = String(index);
        figure.hidden = mode === 'single' && index !== current;
        const image = document.createElement('img');
        image.alt = `Página ${index + 1} traduzida`;
        image.decoding = 'async'; image.loading = index === current ? 'eager' : 'lazy';
        if (Number.isFinite(page.width) && page.width > 0 && Number.isFinite(page.height) && page.height > 0) { image.width = page.width; image.height = page.height; }
        image.addEventListener('error', () => imageError(figure, index), { once: true });
        const caption = document.createElement('figcaption'); caption.textContent = `Página ${index + 1} de ${count}`;
        figure.append(image, caption); pages.append(figure); image.src = page.dataURL;
      }
      active = true; goTo(current, true, false);
      if (!pages.querySelector('.image-error')) status(`${count} páginas · leitura salva neste navegador`);
      $('reader-hint').textContent = 'Continue de onde parou. Seu progresso fica salvo aqui.';
      let scheduled = false;
      window.addEventListener('scroll', () => {
        if (!active || mode !== 'continuous' || scheduled) return;
        scheduled = true;
        (window.requestAnimationFrame || (callback => setTimeout(callback, 16)))(() => {
          scheduled = false;
          if (!active || mode !== 'continuous') return;
          const boundary = document.querySelector('.reader-toolbar').getBoundingClientRect().bottom + 50;
          let visible = 0;
          for (const figure of pages.children) {
            if (figure.getBoundingClientRect().top <= boundary) visible = Number(figure.dataset.index);
            else break;
          }
          if (visible !== current) goTo(visible, false);
        });
      }, { passive: true });
    } catch (error) {
      active = false; pages.replaceChildren(); count = 0; updateControls();
      status(error.message || 'Não foi possível abrir esta leitura.', true);
      $('reader-hint').textContent = 'Abra uma leitura salva pelo botão da extensão ou recarregue para tentar novamente.';
    }
  }
  initialize();
})();

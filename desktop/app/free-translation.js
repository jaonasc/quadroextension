(function (root) {
  'use strict';

  const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
  const japaneseText = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}０-９]/u;
  const encoder = new TextEncoder();

  // Only soft OCR line wrapping is removed. A visible hyphen is retained:
  // "Spider-\nMan" is a name, while a discretionary soft hyphen is not text.
  function normalizeSource(value) {
    return String(value || '').replace(/\r\n?/g, '\n')
      .replace(/\u00ad[ \t]*\n[ \t]*/g, '').replace(/\u00ad/g, '')
      .split(/\n[ \t]*\n+/).map(paragraph => paragraph.split('\n')
        .map(line => line.trim()).filter(Boolean).reduce((text, line) => {
          if (!text) return line;
          const last = Array.from(text).at(-1);
          const first = Array.from(line)[0];
          const join = /[-‐‑「『（]$/.test(text) || /^[。、！？」』）]/.test(line) ||
            (japaneseText.test(last) && japaneseText.test(first)) ||
            (/[。！？、」』）]$/.test(text) && japaneseText.test(first)) ||
            (japaneseText.test(last) && /^[「『（]/.test(line));
          return text + (join ? '' : ' ') + line;
        }, '').replace(/[ \t]+/g, ' ').trim()).filter(Boolean).join('\n\n');
  }

  function splitText(text, maxBytes) {
    const chunks = [];
    let remaining = text;
    while (encoder.encode(remaining).length > maxBytes) {
      let bytes = 0;
      let offset = 0;
      let boundary = 0;
      let sentence = 0;
      for (const character of remaining) {
        const size = encoder.encode(character).length;
        if (bytes + size > maxBytes) break;
        bytes += size;
        offset += character.length;
        if (/\s/u.test(character) || cjk.test(character) || /[。！？、]/.test(character)) boundary = offset;
        if (/[.!?。！？]/.test(character) && (offset === remaining.length || /\s/u.test(remaining[offset]) || cjk.test(character))) sentence = offset;
      }
      const end = sentence || boundary;
      if (!end) throw new Error('Uma palavra excede o limite de tamanho do tradutor. Divida o texto antes de traduzir.');
      chunks.push(remaining.slice(0, end).trim());
      remaining = remaining.slice(end).trimStart();
    }
    if (remaining.trim()) chunks.push(remaining.trim());
    return chunks;
  }

  function failure(message, fallbackAllowed = false) {
    const error = new Error(message);
    error.fallbackAllowed = fallbackAllowed;
    return error;
  }

  async function request(url, fetcher) {
    let response;
    try { response = await fetcher(url, { method: 'GET' }); }
    catch (error) { throw failure(`Falha de rede na tradução: ${error.message || error}`, true); }
    if (!response || typeof response !== 'object') throw failure('Resposta inválida do tradutor.', true);
    if (!response.ok) {
      const status = Number(response.status) || 0;
      throw failure(`O tradutor está indisponível (HTTP ${status || 'rede'}). ${response.error || ''}`.trim(), status === 0 || status === 429 || status >= 500);
    }
    return response.data;
  }

  function parseGoogle(data) {
    if (!Array.isArray(data) || !Array.isArray(data[0]) || !data[0].length ||
      data[0].some(segment => !Array.isArray(segment) || typeof segment[0] !== 'string')) {
      throw failure('Resposta inválida do Google Tradutor.', true);
    }
    const text = data[0].map(segment => segment[0]).join('').trim();
    if (!text) throw failure('Resposta vazia do Google Tradutor.', true);
    return text;
  }

  function decodeEntities(text) {
    const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
    return String(text).replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (match, entity) => {
      if (entity[0] !== '#') return named[entity.toLowerCase()] || match;
      const point = /^#x/i.test(entity) ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
      return point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff) ? String.fromCodePoint(point) : match;
    });
  }

  function serviceWarning(text) {
    return /MYMEMORY WARNING|USED ALL AVAILABLE FREE TRANSLATIONS|QUERY LENGTH LIMIT|INVALID LANGUAGE PAIR|PLEASE SELECT TWO DISTINCT LANGUAGES|TOO MANY REQUESTS|DAILY (?:FREE )?LIMIT|TRANSLATION LIMIT|SERVICE UNAVAILABLE|REQUEST LIMIT|QUOTA (?:EXCEEDED|FINISHED)/i.test(text);
  }

  function parseMemory(data, source) {
    if (!data || typeof data !== 'object') throw failure('Resposta inválida do MyMemory.');
    if (data.quotaFinished || Number(data.responseStatus) === 429 || serviceWarning(String(data.responseDetails || ''))) {
      throw failure('O MyMemory atingiu o limite de traduções gratuitas. Tente novamente mais tarde.');
    }
    if (data.responseStatus != null && Number(data.responseStatus) !== 200) {
      throw failure(`O MyMemory recusou a tradução: ${data.responseDetails || data.responseStatus}.`);
    }
    const main = typeof data.responseData?.translatedText === 'string' ? decodeEntities(data.responseData.translatedText).trim() : '';
    if (serviceWarning(main)) throw failure('O MyMemory informou um limite ou erro de tradução.');
    const sameSource = text => normalizeSource(decodeEntities(text)).toLocaleLowerCase() === source.toLocaleLowerCase();
    const matches = Array.isArray(data.matches) ? data.matches : [];
    const exact = matches.filter(entry => typeof entry.segment === 'string' && sameSource(entry.segment) &&
      typeof entry.translation === 'string' && entry.translation.trim() && !serviceWarning(entry.translation))
      .sort((a, b) => (Number(b.quality) || 0) - (Number(a.quality) || 0));
    if (exact.length) return decodeEntities(exact[0].translation).trim();
    if (!main) throw failure('Resposta sem tradução válida do MyMemory.');
    if (matches.some(entry => typeof entry.segment === 'string' && !sameSource(entry.segment) &&
      typeof entry.translation === 'string' && decodeEntities(entry.translation).trim() === main)) {
      throw failure('O MyMemory retornou uma correspondência aproximada de outro texto. Tente outro tradutor.');
    }
    return main;
  }

  async function translateWith(provider, text, sourceLang, fetcher) {
    if (provider === 'mymemory' && sourceLang === 'auto') {
      throw failure('Selecione o idioma de origem para usar o MyMemory; a detecção automática não é aceita.');
    }
    const chunks = splitText(text, provider === 'google' ? 1500 : 480);
    const output = [];
    for (const chunk of chunks) {
      if (provider === 'google') {
        // Public web endpoint, without an official API availability guarantee.
        const url = new URL('https://translate.googleapis.com/translate_a/single');
        for (const [key, value] of Object.entries({ client: 'gtx', sl: sourceLang, tl: 'pt-BR', dt: 't', q: chunk })) url.searchParams.set(key, value);
        output.push(parseGoogle(await request(url.href, fetcher)));
      } else {
        const url = new URL('https://api.mymemory.translated.net/get');
        url.searchParams.set('q', chunk);
        url.searchParams.set('langpair', `${sourceLang}|pt-BR`);
        output.push(parseMemory(await request(url.href, fetcher), chunk));
      }
    }
    return output.join(' ').replace(/\s+([,.;:!?])/g, '$1').trim();
  }

  async function translate(value, sourceLang, options = {}, fetcher) {
    const text = normalizeSource(value);
    if (!text) return '';
    if (typeof fetcher !== 'function') throw new Error('O transporte de tradução não está disponível.');
    const language = String(sourceLang || 'auto').trim().toLowerCase() || 'auto';
    const provider = options.freeTranslationProvider || 'google';
    if (!['google', 'mymemory'].includes(provider)) throw new Error('Tradutor gratuito desconhecido.');
    try { return await translateWith(provider, text, language, fetcher); }
    catch (error) {
      if (provider !== 'google' || !error.fallbackAllowed) throw error;
      if (language === 'auto') throw failure(`${error.message} Selecione o idioma de origem para usar a alternativa MyMemory.`);
      if (typeof options.onFallback === 'function') {
        try { options.onFallback({ from: 'google', to: 'mymemory', reason: error.message }); } catch (_) { /* Notification must not cancel translation. */ }
      }
      try { return await translateWith('mymemory', text, language, fetcher); }
      catch (fallbackError) { throw failure(`${error.message} A alternativa MyMemory também falhou: ${fallbackError.message}`); }
    }
  }

  const api = { translate, normalizeSource, normalizeText: normalizeSource };
  root.QuadroFree = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* Local-only Marian inference. No remote model lookup or browser cache. */
globalThis.QuadroLocal = (() => {
  const pipelines = new Map();
  async function load(pair) {
    const { env, pipeline } = await import('../engine/local/transformers.min.js');
    env.allowRemoteModels = false;
    env.allowLocalModels = true;
    env.useBrowserCache = false;
    env.localModelPath = new URL('../engine/local/', location.href).href;
    env.backends.onnx.wasm.wasmPaths = env.localModelPath;
    env.backends.onnx.wasm.numThreads = 1;
    return pipeline('translation', 'Xenova/opus-mt-' + pair, {
      local_files_only: true, device: 'wasm', dtype: 'q8'
    });
  }
  async function run(pair, text) {
    if (!pipelines.has(pair)) pipelines.set(pair, load(pair).catch(error => {
      pipelines.delete(pair);
      throw error;
    }));
    const model = await pipelines.get(pair);
    const prompt = pair === 'en-ROMANCE' ? '>>pt_BR<< ' + text : text;
    const [result] = await model(prompt, { num_beams: 1, max_new_tokens: 192, no_repeat_ngram_size: 4 });
    const output = result?.translation_text?.trim();
    if (!output) throw Error('O modelo local não conseguiu traduzir uma fala.');
    return output;
  }
  async function translate(texts, language, progress) {
    if (!['en','ja'].includes(language)) throw Error('A tradução local aceita inglês e japonês. Escolha um provedor online para este idioma.');
    const results = [];
    const sentences = new Intl.Segmenter(language, { granularity: 'sentence' });
    for (const [i,text] of texts.entries()) {
      progress('Tradução local · fala ' + (i+1) + '/' + texts.length);
      const parts = [];
      const chunks = Array.from(sentences.segment(text), s => s.segment)
        .flatMap(s => s.match(/.{1,150}(?:\s+|$)|.{1,150}/gsu) || []);
      for (const chunk of chunks) {
        if (!chunk.trim()) continue;
        if (!/\p{L}/u.test(chunk)) { parts.push(chunk.trim()); continue; }
        const english = language === 'ja' && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(chunk)
          ? await run('ja-en', chunk.trim()) : chunk.trim();
        parts.push(await run('en-ROMANCE', english));
      }
      results.push(parts.join(' '));
    }
    return results;
  }
  return { translate };
})();

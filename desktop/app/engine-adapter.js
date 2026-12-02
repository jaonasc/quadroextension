/* Calls the unchanged Quadro OCR and image renderer, shared with Firefox. */
globalThis.QuadroEngine = (() => {
  async function ready(settings = {}) {
    await globalThis.QuadroSettingsReady;
    Object.assign(globalThis,settings,{
      targetLang:'pt-BR',ocrMethod:'paddleocr',translationMode:'local',
      renderTextInFrontend:true,textRenderMode:'canvas',sendRequestsViaBackground:true,
      paddleDetModel:'small',paddleRecModel:'small',paddleExecutionProvider:'wasm',
      showFloatingButton:false,addPinyinToSource:false,addFuriganaToSource:false
    });
  }
  async function translate(dataURL, settings = {}, onProgress = () => {}, context = {}) {
    await ready(settings);
    onProgress('Reconhecendo os textos na imagem…');
    await new Promise(resolve => setTimeout(resolve,30));
    const boxes = await paddleOCR(dataURL,globalThis.sourceLang);
    const texts = boxes.map(box => {
      const source = box.source || box.text || box.target || '';
      if (!box.sourceOCR) box.sourceOCR = {text:source};
      return QuadroFree.normalizeSource(source,globalThis.sourceLang);
    });
    if (!texts.some(text => text.trim())) {
      // Saved results use PNG/WebP. Normalize other imported formats through
      // the same renderer even when there are no text boxes to paint.
      const output = /^data:image\/(png|webp);base64,/.test(dataURL)
        ? dataURL : await renderTranslatedImage(dataURL,[]);
      return {dataURL:output,boxes:[],noText:true};
    }
    onProgress('Traduzindo as falas para português brasileiro…');
    if(texts.some(text=>text.includes('\uFFFD')))throw new Error('O OCR encontrou caracteres ilegíveis. Confira o idioma de origem e tente o perfil Manga OCR ou uma imagem de maior resolução.');
    const indices=texts.map((text,index)=>text.trim()?index:-1).filter(index=>index>=0);
    const active=indices.map(index=>texts[index]);
    let translated;const warnings=new Set();
    if (settings.useOpenAI) {
      translated=(await QuadroTranslation.translateAI(active,{...settings,sourceLang:globalThis.sourceLang},fetchViaBackground,context.previousPages,onProgress)).translations;
    } else {
      translated=await QuadroCore.mapLimit(active,3,text=>QuadroFree.translate(text,globalThis.sourceLang,{
        freeTranslationProvider:settings.freeTranslationProvider||'google',
        onFallback:()=>warnings.add('Google indisponível: esta página utilizou a alternativa MyMemory. Confira as falas antes de continuar.')
      },fetchViaBackground));
    }
    boxes.forEach(box=>{box.target='';});
    indices.forEach((index,i)=>{boxes[index].target=translated[i];});
    onProgress('Reconstruindo o fundo e ajustando as letras…');
    return {dataURL:await renderTranslatedImage(dataURL,boxes),boxes,warning:[...warnings].join(' ')};
  }
  async function reclean(dataURL, boxes, settings = {}, onProgress = () => {}) {
    if (!Array.isArray(boxes)) throw new Error('Não há balões salvos para refazer a limpeza.');
    for (const box of boxes) {
      if (!box || typeof box.target !== 'string') throw new Error('Os metadados dos balões salvos são inválidos.');
      if (!box.target.trim()) continue;
      const geo=box.geometry || {};
      const values=[geo.X ?? geo.x,geo.Y ?? geo.y,geo.width ?? geo.Width,geo.height ?? geo.Height].map(Number);
      if (!values.every(Number.isFinite) || values[2]<=0 || values[3]<=0)
        throw new Error('Os metadados dos balões salvos são inválidos.');
    }
    const mode=settings.textRepairMode || 'inpaint';
    if (!['inpaint','white','background'].includes(mode))
      throw new Error('Escolha um modo de limpeza nas configurações antes de refazer.');
    await ready({...settings,textRepairMode:mode});
    onProgress('Limpando o original e reaplicando as falas salvas…');
    await new Promise(resolve=>setTimeout(resolve,30));
    const saved=JSON.parse(JSON.stringify(boxes));
    return {dataURL:await renderTranslatedImage(dataURL,saved),boxes:saved,noText:!saved.some(box=>box.target.trim())};
  }
  return {ready,translate,reclean};
})();

/* Provider presets. Catalogs are loaded on demand; credentials stay local. */
globalThis.QuadroProviders = (() => {
  const presets = {
    nvidia: {name:'NVIDIA NIM',url:'https://integrate.api.nvidia.com/v1',model:'google/gemma-3-12b-it',keyURL:'https://build.nvidia.com',placeholder:'nvapi-…',publicModels:true,help:'Modelo anterior Llama 3.3 desativado. Use o catálogo atualizado. Disponibilidade e créditos dependem da sua conta NVIDIA.'},
    openrouter: {name:'OpenRouter · modelos grátis',url:'https://openrouter.ai/api/v1',model:'openrouter/free',keyURL:'https://openrouter.ai/settings/keys',placeholder:'sk-or-…',publicModels:true,help:'O padrão openrouter/free escolhe um modelo gratuito disponível. Atualizar modelos mostra apenas opções de texto com preço de entrada e saída zero. Existem limites de uso.'},
    groq: {name:'Groq',url:'https://api.groq.com/openai/v1',model:'openai/gpt-oss-20b',keyURL:'https://console.groq.com/keys',placeholder:'gsk_…',help:'Possui plano grátis com cotas. Modelo sugerido GPT-OSS 20B. Cole a chave e atualize os modelos disponíveis. Confira os limites da sua conta.'},
    gemini: {name:'Google Gemini',url:'https://generativelanguage.googleapis.com/v1beta/openai',model:'gemini-3.8-flash',keyURL:'https://aistudio.google.com/apikey',placeholder:'Chave do Google AI Studio',help:'Possui cota gratuita para modelos elegíveis, conforme conta e região. Modelo sugerido Gemini 3.8 Flash. Atualize a lista após colar sua chave; modelos pagos também podem aparecer.'}
  };
  function infer(url) {return Object.keys(presets).find(id=>String(url).replace(/\/+$/,'')===presets[id].url)||'custom';}
  function models(provider,body) {
    if(!Array.isArray(body?.data))throw Error('O provedor retornou um catálogo de modelos inválido.');
    const ids=body.data.filter(item=>typeof item.id==='string' && !/(?:embed|rerank|whisper|speech|tts|guard|safety|gliner|clip|detector|calibration|orpheus)/i.test(item.id))
      .filter(item=>!item.architecture?.output_modalities || item.architecture.output_modalities.includes('text'))
      .filter(item=>provider!=='openrouter' || ((item.id==='openrouter/free'||item.id.endsWith(':free')) && Number(item.pricing?.prompt)===0 && Number(item.pricing?.completion)===0))
      .map(item=>item.id);
    if(provider==='openrouter')ids.unshift('openrouter/free');
    return [...new Set(ids)].sort();
  }
  function migrateRetired(settings) {
    const old='meta/llama-3.3-70b-instruct',model=presets.nvidia.model,patch={};
    if(infer(settings.openaiURL)==='nvidia' && settings.openaiModel===old)patch.openaiModel=model;
    const profile=settings.apiProfiles?.nvidia;
    if(profile?.openaiModel===old)patch.apiProfiles={...settings.apiProfiles,nvidia:{...profile,openaiModel:model}};
    return patch;
  }
  return {presets,infer,models,migrateRetired};
})();

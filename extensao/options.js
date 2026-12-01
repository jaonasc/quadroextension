'use strict';
const $ = id => document.getElementById(id);
$('save-shortcut').onclick=async()=>{try{const shortcut=$('visible-shortcut').value.trim();if(!shortcut)throw Error('Informe uma combinação de teclas.');await browser.commands.update({name:'quadro-translate-visible',shortcut});await browser.storage.local.set({visibleShortcut:shortcut});const commands=await browser.commands.getAll();$('visible-shortcut').value=commands.find(command=>command.name==='quadro-translate-visible')?.shortcut||shortcut;$('shortcut-status').textContent='Atalho salvo.';}catch(e){$('shortcut-status').textContent='Não foi possível salvar o atalho: '+e.message;}};
if(browser.commands?.getAll)browser.commands.getAll().then(commands=>{const command=commands.find(item=>item.name==='quadro-translate-visible');if(command)$('visible-shortcut').value=command.shortcut;}).catch(()=>{});
const fields = ['openaiURL','openaiModel','openaiKey'];
const defaults = {sourceLang:'ja',useOpenAI:false,openaiURL:'',openaiKey:'',openaiModel:'',openaiPrompt:QuadroCore.prompt,paddleExecutionProvider:'wasm',useYOLOForJapanese:false,useTranslationCache:true,aiProvider:'',apiProfiles:{},mangaOCR:false,textRepairMode:'white'};
const drafts = new Map();
let activeProvider = 'custom';
function snapshot() {return Object.fromEntries(fields.map(id=>[id,$(id).value]));}
function status(text) {$('save-status').textContent=text;}
function providerUI() {
  const preset=QuadroProviders.presets[activeProvider];
  $('openaiURL').readOnly=!!preset;
  $('openaiKey').placeholder=preset?.placeholder || 'Sua chave';
  $('provider-description').textContent=preset?.help || 'Informe a URL base, a chave e um modelo compatível com Chat Completions.';
  $('provider-key-link').hidden=!preset;
  if(preset) {$('provider-key-link').href=preset.keyURL;$('provider-key-link').textContent='Obter chave · '+preset.name;}
  $('api-models').replaceChildren();$('models-status').textContent='';
}
function toggle() {
  const ai=$('engine').value==='ai';$('ai-section').hidden=!ai;
  for(const id of fields)$(id).required=ai;
}
$('engine').onchange=toggle;
$('aiProvider').onchange=()=>{
  drafts.set(activeProvider,snapshot());activeProvider=$('aiProvider').value;
  const preset=QuadroProviders.presets[activeProvider];
  const values=drafts.get(activeProvider)||{openaiURL:preset?.url||'',openaiModel:preset?.model||'',openaiKey:''};
  for(const id of fields)$(id).value=values[id]||'';
  providerUI();
};
$('refresh-models').onclick=async()=>{
  const provider=activeProvider,preset=QuadroProviders.presets[provider],base=$('openaiURL').value.trim().replace(/\/+$/,'');
  const button=$('refresh-models');
  try {
    if(!preset)throw Error('Selecione um provedor pronto para atualizar o catálogo. Na API personalizada, informe o modelo manualmente.');
    if(!preset.publicModels && !$('openaiKey').value.trim())throw Error('Cole a chave deste provedor antes de atualizar os modelos.');
    button.disabled=true;$('models-status').textContent='Consultando catálogo…';
    const options={method:'GET'};
    if(!preset.publicModels)options.headers={Authorization:'Bearer '+$('openaiKey').value.trim()};
    // Always use the known provider URL, never a user-edited destination for this key.
    const result=await browser.runtime.sendMessage({action:'proxyFetch',url:preset.url+'/models',options});
    if(activeProvider!==provider)return;
    if(!result?.ok)throw Error(QuadroCore.apiError(result||{status:0},base,''));
    const ids=QuadroProviders.models(provider,result.data);
    if(!ids.length)throw Error('Nenhum modelo de texto encontrado. Confira sua conta no provedor.');
    const nodes=ids.map(id=>{const option=document.createElement('option');option.value=id;return option;});
    $('api-models').replaceChildren(...nodes);
    $('models-status').textContent=`${ids.length} modelos carregados. Abra o campo Modelo para escolher.${ids.includes($('openaiModel').value)?'':' O modelo atual não aparece no catálogo; escolha outro antes de traduzir.'}`;
  } catch(e) {if(activeProvider===provider)$('models-status').textContent=e.message;}
  finally {button.disabled=false;}
};
$('reset-prompt').onclick=()=>{$('openaiPrompt').value=QuadroCore.prompt;};
$('settings').onsubmit=async event=>{
  event.preventDefault();
  try {
    const ai=$('engine').value==='ai',base=$('openaiURL').value.trim().replace(/\/+$/,'').replace(/\/chat\/completions$/,'');
    if(ai && (!$('openaiKey').value.trim()||!$('openaiModel').value.trim()))throw Error('Preencha a chave da API e o identificador do modelo.');
    if(ai) {
      const url=new URL(base);
      if(url.protocol!=='https:' && !(url.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)))throw Error('Use uma URL HTTPS, ou localhost para um servidor local.');
      if(!$('openaiPrompt').value.includes('{texts}'))throw Error('As instruções precisam conter {texts}.');
      if(activeProvider==='openrouter' && !($('openaiModel').value==='openrouter/free' || $('openaiModel').value.endsWith(':free')))throw Error('Neste perfil grátis do OpenRouter, use openrouter/free ou um modelo terminado em :free.');
    }
    drafts.set(activeProvider,{...snapshot(),openaiURL:base,openaiKey:$('openaiKey').value.trim(),openaiModel:$('openaiModel').value.trim()});
    await browser.storage.local.set({aiProvider:activeProvider,apiProfiles:Object.fromEntries(drafts),sourceLang:$('sourceLang').value,targetLang:'pt-BR',translationMode:'local',ocrMethod:'paddleocr',defaultPresetTranslation:'mymemory',useOpenAI:ai,openaiURL:base,openaiKey:$('openaiKey').value.trim(),openaiModel:$('openaiModel').value.trim(),openaiPrompt:$('openaiPrompt').value,openaiExtraParams:'{}',mangaOCR:$('quality').value==='manga',textRepairMode:$('textRepairMode').value,useYOLOForJapanese:['quality','manga'].includes($('quality').value),paddleExecutionProvider:$('paddleExecutionProvider').value,paddleDetModel:'small',paddleRecModel:'small',textRenderMode:'canvas',renderTextInFrontend:true,saveTranslationResult:$('cache').checked,useTranslationCache:$('cache').checked,sendRequestsViaBackground:true,uiLanguage:'pt_BR'});
    status('Salvo! A próxima tradução usa estas preferências.');
  } catch(e) {status(e.message);}
};
$('clear-cache').onclick=async()=>{try{const result=await browser.runtime.sendMessage({action:'clearTranslationCache'});if(!result?.ok)throw Error(result?.error||'Não foi possível limpar.');status('Traduções salvas removidas.');}catch(e){status(e.message);}};
(async()=>{
  try {
    const s=await browser.storage.local.get(defaults);
    for(const [id,value] of Object.entries(s.apiProfiles||{}))if(id==='custom'||QuadroProviders.presets[id])drafts.set(id,value);
    activeProvider=s.aiProvider==='custom'?'custom':QuadroProviders.presets[s.aiProvider]?s.aiProvider:QuadroProviders.infer(s.openaiURL);
    for(const id of ['sourceLang',...fields,'openaiPrompt','paddleExecutionProvider'])$(id).value=s[id];
    if(activeProvider==='nvidia' && s.openaiModel==='meta/llama-3.3-70b-instruct') {
      $('openaiModel').value=QuadroProviders.presets.nvidia.model;
      status('O modelo anterior foi desativado. Escolhemos um substituto; salve as preferências.');
    }
    drafts.set(activeProvider,snapshot());
    $('aiProvider').value=activeProvider;$('engine').value=s.useOpenAI?'ai':'free';$('quality').value=s.mangaOCR?'manga':s.useYOLOForJapanese?'quality':'balanced';$('textRepairMode').value=s.textRepairMode||'white';$('cache').checked=s.useTranslationCache;
    providerUI();toggle();
  } catch(e) {status(e.message);}
})();

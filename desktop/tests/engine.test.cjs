const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname,'../app/engine-adapter.js'),'utf8');
function engine(overrides = {}) {
  const calls = [];
  const context = vm.createContext({
    QuadroSettingsReady:Promise.resolve(),setTimeout:callback=>callback(),
    QuadroCore:{mapLimit:async(xs,n,fn)=>Promise.all(xs.map(fn)),prompt:'{sourceLang}: {texts}',parseTranslations:JSON.parse,apiError:r=>'HTTP '+r.status},
    paddleOCR:async()=>[{text:'Hello',x:2,y:3,w:40,h:20,sourceOCR:{text:'Hello',fontSize:13}}],
    translateUsingMyMemory:async text=>{calls.push(text);return 'Olá';},
    fetchViaBackground:async()=>{throw Error('unexpected network');},
    renderTranslatedImage:async(data,boxes)=>{calls.push(boxes);return 'data:image/png;base64,output';},
    ...overrides
  });
  context.QuadroFree={normalizeSource:text=>text,translate:async text=>context.translateUsingMyMemory(text)};
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../app/translation-quality.js'),'utf8'),context);
  vm.runInContext(source,context);
  return {context,api:context.QuadroEngine,calls};
}
test('reuses OCR geometry/source metrics and shared translator/renderer',async()=>{
  const {api,calls,context}=engine();
  const result=await api.translate('original',{sourceLang:'en',mangaOCR:true,textRepairMode:'inpaint'});
  assert.equal(result.dataURL,'data:image/png;base64,output');
  assert.equal(calls[0],'Hello');
  assert.equal(result.boxes[0].sourceOCR.fontSize,13);
  assert.equal(result.boxes[0].target,'Olá');
  assert.equal(result.boxes[0].x,2);
  assert.equal(context.textRenderMode,'canvas');
  assert.equal(context.mangaOCR,true);
});
test('empty OCR preserves original without sending translation requests',async()=>{
  const {api,calls}=engine({paddleOCR:async()=>[]});
  const result=await api.translate('data:image/png;base64,original',{sourceLang:'en'});
  assert.equal(result.noText,true);
  assert.equal(result.dataURL,'data:image/png;base64,original');
  assert.equal(calls.length,0);
});
test('textless JPEG is normalized to a supported output without translation',async()=>{
  const {api,calls}=engine({paddleOCR:async()=>[]});
  const result=await api.translate('data:image/jpeg;base64,original',{sourceLang:'en'});
  assert.equal(result.noText,true);
  assert.equal(result.dataURL,'data:image/png;base64,output');
  assert.equal(calls.length,1);
  assert.equal(calls[0].length,0);
});
test('API HTTP failures keep status and do not render or save a false result',async()=>{
  const {api,calls}=engine({fetchViaBackground:async()=>({ok:false,status:410,data:{}})});
  await assert.rejects(api.translate('original',{sourceLang:'ja',useOpenAI:true,openaiURL:'https://example.test/v1',openaiModel:'retired'}),/HTTP 410/);
  assert.equal(calls.length,0);
});
test('API receives whole scene and strictly parsed translations',async()=>{
  let request;
  const {api}=engine({fetchViaBackground:async(url,options)=>{
    request={url,...JSON.parse(options.body)};
    return {ok:true,status:200,data:{choices:[{message:{content:'["Olá"]'}}]}};
  }});
  const result=await api.translate('original',{sourceLang:'en',useOpenAI:true,aiReview:false,openaiURL:'https://example.test/v1/',openaiModel:'test',openaiPrompt:'CUSTOM {sourceLang}: {texts}'});
  assert.equal(request.url,'https://example.test/v1/chat/completions');
  assert.match(request.messages[1].content,/CUSTOM en: \["Hello"\]/);
  assert.equal(result.boxes[0].target,'Olá');
});
test('reclean reuses saved dialogue and original pixels with OCR, translation and network forbidden',async()=>{
  const forbidden=()=>{throw Error('OCR/translation/network must not run');};
  let rendered;
  const {api,context}=engine({paddleOCR:forbidden,translateUsingMyMemory:forbidden,fetchViaBackground:forbidden,fetch:forbidden,
    renderTranslatedImage:async(data,boxes)=>{rendered={data,boxes};return 'new-clean-image';}});
  const boxes=[{target:'A fala que já gostei!',geometry:{X:10,Y:20,width:100,height:30},sourceOCR:{text:'Hello',lines:[{geometry:{X:10,Y:20,width:100,height:30}}]}}];
  const before=JSON.stringify(boxes);
  const result=await api.reclean('original-pixels',boxes,{useOpenAI:true,textRepairMode:'inpaint'});
  assert.equal(rendered.data,'original-pixels');
  assert.equal(rendered.boxes[0].target,'A fala que já gostei!');
  assert.equal(result.dataURL,'new-clean-image');
  assert.equal(JSON.stringify(boxes),before);
  assert.equal(JSON.stringify(result.boxes),before);
  assert.equal(context.textRepairMode,'inpaint');
});
test('reclean refuses missing dialogue and disabled cleanup without rendering',async()=>{
  const {api,calls}=engine();
  await assert.rejects(api.reclean('original',null,{}),/salv|metadados/i);
  await assert.rejects(api.reclean('original',[{target:'Olá'}],{}),/bal|metadados/i);
  await assert.rejects(api.reclean('original',[],{textRepairMode:'none'}),/limpeza/i);
  assert.equal(calls.length,0);
});

test('local translation recognizes Latin text with default Japanese setting and makes no web requests', async()=>{
  let localCalls=0;
  const {api}=engine({
    paddleOCR:async(_,lang)=>{assert.equal(lang,'en');return [{source:'Hello! How are you?'}];},
    QuadroLocal:{translate:async(texts,lang)=>{
      localCalls++;assert.equal(lang,'en');assert.equal(texts[0],'Hello! How are you?');
      return ['Olá! Como vai?'];
    }},
    translateUsingMyMemory:async()=>{throw Error('unexpected online request');}
  });
  const output=await api.translate('image',{sourceLang:'ja',freeTranslationProvider:'local'});
  assert.equal(output.boxes[0].target,'Olá! Como vai?');
  assert.equal(localCalls,1);
});
test('free provider failures fall back to local translation, with a visible warning',async()=>{
  const {api}=engine({
    translateUsingMyMemory:async()=>{throw Error('HTTP 429');},
    QuadroLocal:{translate:async()=>['Olá!']}
  });
  const output=await api.translate('image',{sourceLang:'en',freeTranslationProvider:'google'});
  assert.equal(output.boxes[0].target,'Olá!');
  assert.match(output.warning,/localmente/);
});

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
function core(){const ctx={setTimeout,URL};vm.createContext(ctx);const p='extensao/quadro-core.js';if(fs.existsSync(p))vm.runInContext(fs.readFileSync(p,'utf8'),ctx);assert.ok(ctx.QuadroCore,'O módulo de tradução deve estar disponível');return ctx.QuadroCore;}
test('resposta da IA mantém exatamente um texto por balão e rejeita falas ausentes',()=>{
 const c=core();assert.equal(c.parseTranslations('```json\n["Oi!","Tudo bem?"]\n```',2)[1],'Tudo bem?');
 assert.throws(()=>c.parseTranslations('["Oi!"]',2),/balões/);
 assert.throws(()=>c.parseTranslations('["Oi!",null]',2),/texto/);
 assert.throws(()=>c.parseTranslations('["Oi!",""]',2),/vazio/);
});
test('cache separa idioma, modo, modelo e instruções sem incluir chave',()=>{const c=core();const s={sourceLang:'ja',targetLang:'pt-BR',useOpenAI:false,openaiKey:'SEGREDO'};const a=c.signature(s);assert.notEqual(a,c.signature({...s,sourceLang:'en'}));assert.notEqual(a,c.signature({...s,useOpenAI:true}));assert.notEqual(c.signature({...s,useOpenAI:true,openaiPrompt:'a'}),c.signature({...s,useOpenAI:true,openaiPrompt:'b'}));assert.ok(!a.includes('SEGREDO'));});
test('traduções grátis limitam concorrência e preservam ordem',async()=>{const c=core();let active=0,max=0;const out=await c.mapLimit([1,2,3,4,5],3,async n=>{active++;max=Math.max(max,active);await new Promise(r=>setTimeout(r,5));active--;return n*2;});assert.equal(JSON.stringify(out),'[2,4,6,8,10]');assert.equal(max,3);await assert.rejects(c.mapLimit([1],3,async()=>{throw Error('limite');}),/limite/);});
test('troca do detector de mangá invalida a tradução salva',()=>{const c=core();assert.notEqual(c.signature({useYOLOForJapanese:false}),c.signature({useYOLOForJapanese:true}));});
test('modo grátis evita trechos de legenda com falas extras quando há alternativa equivalente',()=>{const c=core();const response={responseData:{translatedText:'Tudo bem?&#10;# HOMEM: TUDO CERTO.',match:0.99},matches:[{segment:'HOW ARE YOU?',translation:'Tudo bem?&#10;# HOMEM: TUDO CERTO.',match:0.99},{segment:'HOW ARE YOU?',translation:'TUDO BEM?',match:0.99}]};assert.equal(c.chooseMemoryTranslation(response,'HOW ARE YOU?'),'TUDO BEM?');});
test('ponte pública do OCR só baixa pesos do repositório de modelos conhecido',()=>{const c=core();assert.equal(c.isModelURL('https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.4.0/onnx/model.onnx'),true);assert.equal(c.isModelURL('http://localhost/private.txt'),false);assert.equal(c.isModelURL('https://evil.example/private.onnx'),false);assert.equal(c.isModelURL('https://www.modelscope.cn/account/private.txt'),false);});
test('HTTP 410 informa modelo NVIDIA desativado e o caminho para trocar',()=>{const c=core();const msg=c.apiError({status:410,data:{detail:'End of life'}},'https://integrate.api.nvidia.com/v1','modelo-antigo');assert.match(msg,/NVIDIA/);assert.match(msg,/desativado/);assert.match(msg,/Atualizar modelos/);assert.doesNotMatch(msg,/OpenAI/);});

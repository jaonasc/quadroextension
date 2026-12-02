const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
function load(){const scope={};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../extensao/quadro-core.js'),'utf8'),scope);vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../app/translation-quality.js'),'utf8'),scope);return scope.QuadroTranslation;}
const settings={openaiURL:'https://example.test/v1',openaiModel:'test',openaiKey:'fake-test',sourceLang:'en'};
test('quality mode compares a draft with the original and returns only the revised dialogue',async()=>{
  const api=load(),requests=[];
  const result=await api.translateAI(['I am happy today.','Do not open that door!'],settings,async(url,options)=>{
    const body=JSON.parse(options.body);requests.push(body);
    return {ok:true,status:200,data:{choices:[{message:{content:JSON.stringify(requests.length===1?['Porque estou feliz hoje.','Abra aquela porta!']:['Estou feliz hoje.','Não abra aquela porta!'])}}]}};
  },[{sourceTexts:['Who is Akira?'],translations:['Quem é Akira?']}]);
  assert.deepEqual(Array.from(result.translations),['Estou feliz hoje.','Não abra aquela porta!']);
  assert.equal(requests.length,2);
  assert.match(requests[1].messages.map(m=>m.content).join('\n'),/I am happy today/);
  assert.match(requests[1].messages.map(m=>m.content).join('\n'),/Porque estou feliz hoje/);
  assert.match(requests[0].messages.map(m=>m.content).join('\n'),/Akira/);
  assert.match(requests[0].messages[0].content,/negaç/i);
});
test('fast mode performs one request, honors safe extra parameters and preserves custom instructions',async()=>{
  const api=load();let calls=0;
  await api.translateAI(['Hello.'],{...settings,aiReview:false,openaiPrompt:'Meu estilo {texts}',openaiExtraParams:'{"temperature":0.1,"max_tokens":1000}'},async(url,options)=>{
    calls++;const body=JSON.parse(options.body);assert.equal(body.temperature,0.1);assert.equal(body.max_tokens,1000);assert.match(body.messages.map(m=>m.content).join('\n'),/Meu estilo/);
    return {ok:true,status:200,data:{choices:[{message:{content:'["Olá."]'}}]}};
  });assert.equal(calls,1);
});
test('failed or incomplete review never silently falls back to an unreviewed draft',async()=>{
  const api=load();let calls=0;
  await assert.rejects(api.translateAI(['Hello.'],settings,async()=>{
    calls++;return calls===1?{ok:true,data:{choices:[{message:{content:'["Olá."]'}}]}}:{ok:false,status:429,data:{}};
  }),/limite|429/i);assert.equal(calls,2);
  await assert.rejects(api.translateAI(['Hello.'],settings,async()=>({ok:true,data:{choices:[{message:{content:'[]'}}]}})),/balões/i);
});
test('context is bounded, ignores extraneous fields and cannot leak a saved API key',()=>{
  const api=load();const context=api.context([{sourceTexts:['OLD '.repeat(4000)],translations:['ANTIGO '.repeat(4000)],openaiKey:'secret'},{sourceTexts:['NOVA FALA'],translations:['NOVA TRADUÇÃO']}]);
  assert.ok(JSON.stringify(context).length<=6000);
  assert.ok(JSON.stringify(context).includes('NOVA FALA'));
  assert.ok(!JSON.stringify(context).includes('secret'));
});
test('truncated generations and provider failures remain explicit errors',async()=>{
  const api=load();
  await assert.rejects(api.translateAI(['Hello.'],settings,async()=>({ok:true,data:{choices:[{finish_reason:'length',message:{content:'["Olá."]'}}]}})),/trunc|limite|cort/i);
  await assert.rejects(api.translateAI(['Hello.'],settings,async()=>({ok:false,status:410,data:{}})),/desativado/i);
});
test('literal replacement tokens and context placeholders inside dialogue are never rewritten',async()=>{
  const api=load();const original="It costs $& $` $' and {context} today.";
  await api.translateAI([original],{...settings,aiReview:false},async(url,options)=>{
    const body=JSON.parse(options.body);
    assert.ok(body.messages[1].content.includes(JSON.stringify([original])));
    return {ok:true,data:{choices:[{message:{content:'["Fala traduzida."]'}}]}};
  });
});

/* Small live semantic regressions; these samples do not guarantee every page. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const translator=require('../app/free-translation.js');
const {fetchRemote}=require('../main.cjs');
const samples=[
  ['en','I am happy today.',text=>/feliz/i.test(text)&&!/^porque\b/i.test(text)],
  ['en','Do not open that door!',text=>/não/i.test(text)&&/porta/i.test(text)],
  ['en','He is not my brother.',text=>/não/i.test(text)&&/irmão/i.test(text)],
  ['en','You have got to be kidding me!',text=>/brinc|piada/i.test(text)],
  ['ja','彼は私の兄ではありません。',text=>/não/i.test(text)&&/irmão/i.test(text)],
  ['ja','絶対にそのドアを開けないで！',text=>/não|nunca/i.test(text)&&/porta/i.test(text)],
  ['ja','ありがとう。でも、まだ終わっていない。',text=>/obrigad/i.test(text)&&/ainda/i.test(text)],
  ['ja','もう一度言ってくれる？',text=>/novamente|repetir|novo|vez/i.test(text)]
];
(async()=>{
  const results=[];
  for(const [language,source,check]of samples){
    let fallback=false;
    const translation=await translator.translate(source,language,{freeTranslationProvider:'google',onFallback:()=>{fallback=true;}},fetchRemote);
    const passed=check(translation);
    results.push({language,source,translation,fallback,passed});
    console.log(JSON.stringify(results.at(-1)));
  }
  const result={at:new Date().toISOString(),passed:results.every(row=>row.passed&&!row.fallback),samples:results};
  fs.mkdirSync(path.resolve(__dirname,'../artifacts'),{recursive:true});
  fs.writeFileSync(path.resolve(__dirname,'../artifacts/translation-live-result.json'),JSON.stringify(result,null,2));
  assert.ok(result.passed,'Inspect samples: negation, basic meaning, or provider fallback regression');
})().catch(error=>{console.error(error);process.exitCode=1;});

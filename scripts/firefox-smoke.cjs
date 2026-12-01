const {Builder,By}=require('selenium-webdriver');const firefox=require('selenium-webdriver/firefox');const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
process.env.MOZ_REMOTE_ALLOW_SYSTEM_ACCESS='1';
(async()=>{
 let previewState;
 const server=http.createServer((req,res)=>{
  if(req.url==='/preview'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(fs.readFileSync('extensao/popup.html','utf8').replace('<script src="popup.js">','<script src="/preview-api.js"></script><script src="popup.js">'));return;}
  if(req.url==='/preview-api.js'){res.setHeader('Content-Type','text/javascript');res.end(`globalThis.browser={tabs:{query:async()=>[{id:1,url:'https://hq-de-teste.example/capitulo'}],sendMessage:async()=>(${JSON.stringify(previewState)})},runtime:{openOptionsPage(){}},storage:{local:{get:async()=>({sourceLang:'en',useOpenAI:false})}}};`);return;}
  if(['/popup.js','/quadro-ui.css'].includes(req.url)){res.setHeader('Content-Type',req.url.endsWith('.js')?'text/javascript':'text/css');res.end(fs.readFileSync('extensao'+req.url));return;}
  res.setHeader('Content-Type','text/html; charset=utf-8');res.end(`<!doctype html><title>Teste Quadro</title><body style="background:#ccc"><h1>HQ de teste</h1><picture><source srcset=""><img id="comic" width="800" height="500"></picture><script>const c=document.createElement('canvas');c.width=800;c.height=500;const x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,800,500);x.fillStyle='black';x.font='bold 52px Arial';x.fillText('HELLO WORLD!',90,180);x.fillText('HOW ARE YOU?',90,290);document.getElementById('comic').src=c.toDataURL();</script>`);});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const port=server.address().port;let driver;
 try{
  const opts=new firefox.Options().setBinary('C:/Program Files/Mozilla Firefox/firefox.exe').addArguments('-headless','--allow-system-access');
  driver=await new Builder().forBrowser('firefox').setFirefoxOptions(opts).build();await driver.manage().setTimeouts({script:180000});
  const version=JSON.parse(fs.readFileSync('extensao/manifest.json','utf8')).version;
  const zip=fs.readdirSync('dist').find(x=>x.endsWith(`-${version}.zip`));const id=await driver.installAddon(path.resolve('dist',zip),true);console.log('ADDON',id);
  await driver.setContext('chrome');const uuid=await driver.executeScript("return JSON.parse(Services.prefs.getStringPref('extensions.webextensions.uuids'))['quadro-ptbr@local.extension'];");await driver.setContext('content');
  await driver.get(`http://127.0.0.1:${port}/comic`);await driver.wait(()=>driver.findElement(By.id('comic')).getAttribute('src').then(Boolean),10000);
  await driver.switchTo().newWindow('tab');await driver.get(`moz-extension://${uuid}/options.html`);
  await driver.executeAsyncScript(`const done=arguments[arguments.length-1];browser.storage.local.set({sourceLang:'en',targetLang:'pt-BR',useOpenAI:false,useYOLOForJapanese:false,paddleExecutionProvider:'wasm',paddleRecModel:'small',useTranslationCache:true}).then(()=>done(true),e=>done({error:e.message}));`);
  const call=async(action,extra={})=>driver.executeAsyncScript(`const [action,extra,port,done]=arguments;browser.tabs.query({}).then(tabs=>{const tab=tabs.find(t=>t.url?.startsWith('http://127.0.0.1:'+port+'/'));return browser.tabs.sendMessage(tab.id,{action,...extra});}).then(done,e=>done({error:e.message}));`,action,extra,port);
  const initial=await call('quadro:list');console.log('INVENTORY',initial.images?.length, initial.error || '');if(!initial.images?.length)throw Error('Inventário vazio');
  await call('quadro:translate',{ids:[initial.images[0].id]});console.log('QUEUE started');
  let state;await driver.wait(async()=>{state=await call('quadro:list');return state.images?.some(im=>['done','error'].includes(im.status));},160000,'OCR/tradução não terminou',1000);
  fs.writeFileSync('firefox-smoke-result.json',JSON.stringify(state,null,2));console.log('RESULT',JSON.stringify(state.images.map(({status,error,width,height})=>({status,error,width,height}))));
  if(state.images[0].status!=='done')throw Error(state.images[0].error);
  fs.mkdirSync('artifacts',{recursive:true});
  const cache=await driver.executeAsyncScript(`const done=arguments[0];browser.runtime.sendMessage({action:'listTranslationCache'}).then(r=>done(r.entries?.map(e=>({signature:e.record.configSignature,boxes:e.record.imgMap?.boxes?.map(b=>({source:b.source,target:b.target}))}))));`);
  console.log('CACHE',JSON.stringify(cache));
  const handles=await driver.getAllWindowHandles();await driver.switchTo().window(handles[0]);fs.writeFileSync('artifacts/translated-page.png',await driver.takeScreenshot(),'base64');await driver.switchTo().window(handles[1]);
  console.log('RESTORE',JSON.stringify((await call('quadro:restore',{ids:[initial.images[0].id]})).images.map(x=>({status:x.status}))));
  const context=await driver.executeAsyncScript(`const [port,src,done]=arguments;browser.tabs.query({}).then(tabs=>browser.tabs.sendMessage(tabs.find(t=>t.url?.startsWith('http://127.0.0.1:'+port+'/')).id,{message:'translateWithMenu',info:{srcUrl:src}})).then(done,e=>done({error:e.message}));`,port,initial.images[0].src);
  console.log('CONTEXT',JSON.stringify(context));
  await driver.wait(async()=>{state=await call('quadro:list');return state.images?.[0]?.status==='done';},15000,'Contexto não concluiu com cache',300);
  console.log('CONTEXT cache success');
  await driver.manage().window().setRect({width:1000,height:1000});fs.writeFileSync('artifacts/options.png',await driver.takeScreenshot(),'base64');
  // Visual fixture uses the real popup assets and state captured from the installed extension.
  previewState=state;await driver.get(`http://127.0.0.1:${port}/preview`);await driver.wait(()=>driver.findElements(By.css('.image-card')).then(x=>x.length>0),10000);
  await driver.findElement(By.css('.thumbnail input')).click();if(!await driver.findElement(By.id('translate')).isEnabled())throw Error('Seleção do popup não habilitou tradução');
  fs.writeFileSync('artifacts/popup.png',await driver.findElement(By.css('body')).takeScreenshot(),'base64');
 }finally{if(driver)await driver.quit();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});


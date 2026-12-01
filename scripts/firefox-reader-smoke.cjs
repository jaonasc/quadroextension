const {Builder,By,Key}=require('selenium-webdriver'),firefox=require('selenium-webdriver/firefox');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
process.env.MOZ_REMOTE_ALLOW_SYSTEM_ACCESS='1';
(async()=>{
  const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(`<!doctype html><title>Capítulo de teste · Quadro</title><body style="background:#bbb"><h1>HQ de teste</h1><img id="p1" width="800" height="500"><img id="p2" width="800" height="500"><script>for(let i=0;i<2;i++){const c=document.createElement('canvas');c.width=800;c.height=500;const x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,800,500);x.strokeStyle='#111';x.lineWidth=5;x.strokeRect(15,15,770,470);x.fillStyle='black';x.font='bold 52px Arial';x.fillText(i?'THANK YOU!':'HELLO WORLD!',95,180);x.font='24px Arial';x.fillText(i?'PAGE TWO':'PAGE ONE',95,300);document.getElementById('p'+(i+1)).src=c.toDataURL();}</script>`);});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const port=server.address().port;let driver;
  try {
    driver=await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().setBinary('C:/Program Files/Mozilla Firefox/firefox.exe').addArguments('-headless')).build();
    await driver.manage().setTimeouts({script:180000});
    const version=JSON.parse(fs.readFileSync('extensao/manifest.json','utf8')).version,zip=fs.readdirSync('dist').find(file=>file.endsWith(`-${version}.zip`));
    assert.ok(zip);await driver.installAddon(path.resolve('dist',zip),true);
    await driver.setContext('chrome');const uuid=await driver.executeScript("return JSON.parse(Services.prefs.getStringPref('extensions.webextensions.uuids'))['quadro-ptbr@local.extension'];");await driver.setContext('content');
    await driver.get(`http://127.0.0.1:${port}/chapter`);const sourceHandle=await driver.getWindowHandle();
    await driver.wait(()=>driver.findElement(By.id('p2')).getAttribute('src').then(src=>src?.startsWith('data:image/')),10000);
    await driver.switchTo().newWindow('tab');const controlHandle=await driver.getWindowHandle();await driver.get(`moz-extension://${uuid}/options.html`);
    await driver.executeAsyncScript(`const [enhanced,done]=arguments;browser.storage.local.set({sourceLang:'en',targetLang:'pt-BR',useOpenAI:false,useYOLOForJapanese:enhanced,mangaOCR:enhanced,textRepairMode:enhanced?'inpaint':'white',paddleExecutionProvider:'wasm',paddleRecModel:'small'}).then(()=>done(true));`,process.argv.includes('--enhanced'));
    const call=(action,extra={})=>driver.executeAsyncScript(`const [port,action,extra,done]=arguments;browser.tabs.query({}).then(tabs=>browser.tabs.sendMessage(tabs.find(tab=>tab.url?.startsWith('http://127.0.0.1:'+port+'/')).id,{action,...extra})).then(done,e=>done({error:e.message}));`,port,action,extra);
    let state=await call('quadro:list');assert.equal(state.images.length,2);assert.equal(state.reader.ready,false);
    if(process.argv.includes('--enhanced')){
      await driver.executeAsyncScript(`const done=arguments[0];browser.commands.update({name:'quadro-translate-visible',shortcut:'Alt+Shift+Q'}).then(()=>browser.storage.local.set({visibleShortcut:'Alt+Shift+Q'})).then(()=>done(true));`);
      await driver.switchTo().window(sourceHandle);await driver.actions().keyDown(Key.ALT).keyDown(Key.SHIFT).sendKeys('q').keyUp(Key.SHIFT).keyUp(Key.ALT).perform();
      await driver.wait(()=>driver.executeScript("return document.body.classList.contains('imagetrans-wait') || [...document.images].some(img=>img.hasAttribute('target-src'));"),10000,'Atalho não iniciou na aba ativa');
      await driver.switchTo().window(controlHandle);
      await driver.wait(async()=>{const current=await call('quadro:list');return current.images.some(im=>im.status!=='idle');},10000,'Atalho não iniciou tradução visível');
      console.log('SHORTCUT real Alt+Shift+Q started visible image');
    }
    const selectedIds=state.images.map(im=>im.id).reverse();
    for(const id of selectedIds)await call('quadro:translate',{ids:[id]});
    console.log('READER_BATCH translating two real OCR pages separately');
    await driver.wait(async()=>{state=await call('quadro:list');return state.images.every(im=>im.status==='done') || state.images.some(im=>im.status==='error');},180000,'Lote não terminou',1000);
    assert.equal(state.reader.ready,false);state=await call('quadro:reader-select',{ids:selectedIds});
    if(!state.reader.ready)throw Error(state.images.find(im=>im.error)?.error||'Lote incompleto');
    assert.ok(JSON.stringify(state).length<250000,'Popup deve receber apenas metadados/miniaturas');
    await driver.switchTo().window(sourceHandle);const expected=await driver.executeScript("return [...document.images].map(img=>img.getAttribute('target-src'));");await driver.switchTo().window(controlHandle);
    assert.equal((await call('quadro:open-reader')).ok,true);
    const handles=await driver.getAllWindowHandles(),readerHandle=handles.find(handle=>handle!==sourceHandle&&handle!==controlHandle);assert.ok(readerHandle);await driver.switchTo().window(readerHandle);
    await driver.wait(()=>driver.findElements(By.css('#pages img')).then(imgs=>imgs.length===2),20000);assert.match(await driver.getCurrentUrl(),new RegExp('^moz-extension://'+uuid+'/reader.html'));
    const actual=await driver.executeScript("return [...document.querySelectorAll('#pages img')].map(img=>img.src);");assert.deepEqual(actual,expected);console.log('READER_ORDER correct despite reversed selection');
    await driver.switchTo().window(sourceHandle);await driver.close();await driver.switchTo().window(readerHandle);await driver.navigate().refresh();
    await driver.wait(()=>driver.findElements(By.css('#pages img')).then(imgs=>imgs.length===2),20000);console.log('READER_PERSIST source closed and reader reloaded');
    await driver.manage().window().setRect({width:1280,height:1000});
    await driver.findElement(By.css('#reading-mode option[value="single"]')).click();await driver.findElement(By.id('next-page')).click();
    await driver.wait(()=>driver.findElement(By.id('page-number')).getAttribute('value').then(value=>value==='2'),5000);
    await driver.wait(()=>driver.executeAsyncScript(`const done=arguments[0];const id=new URLSearchParams(location.search).get('id');browser.storage.local.get('quadroReader:progress:'+id).then(s=>done(s['quadroReader:progress:'+id]?.page===1));`),5000);
    await driver.navigate().refresh();await driver.wait(()=>driver.findElement(By.id('page-number')).getAttribute('value').then(value=>value==='2'),15000);
    fs.mkdirSync('artifacts',{recursive:true});fs.writeFileSync('artifacts/reader.png',await driver.takeScreenshot(),'base64');
    const result={pages:2,ordered:true,sourceClosed:true,reloadSucceeded:true,restoredPage:2};fs.writeFileSync('artifacts/reader-smoke-result.json',JSON.stringify(result,null,2));console.log('READER_SUCCESS',JSON.stringify(result));
  } finally {if(driver)await driver.quit();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});

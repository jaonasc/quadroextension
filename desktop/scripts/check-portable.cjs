const path = require('node:path');
const fs = require('node:fs');
const {spawn} = require('node:child_process');
const assert = require('node:assert/strict');
const {chromium} = require('../../node_modules/playwright');
const root=path.resolve(__dirname,'..');
const exe=path.join(root,`dist/Quadro-Desktop-${require('../package.json').version}.exe`);
(async()=>{
  const port=9226;
  const child=spawn(exe,['--smoke','--smoke-profile=portable-'+Date.now(),'--remote-debugging-port='+port],{windowsHide:true,stdio:'ignore'});
  child.on('error',error=>{throw error;});
  let browser;
  try {
    const deadline=Date.now()+120000;
    while(Date.now()<deadline){
      try{const response=await fetch('http://127.0.0.1:'+port+'/json/version');if(response.ok)break;}catch{}
      await new Promise(resolve=>setTimeout(resolve,500));
    }
    await new Promise(resolve=>setTimeout(resolve,3500));
    browser=await chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:60000});
    let page;
    while(Date.now()<deadline){
      page=browser.contexts()[0]?.pages()[0];if(page)break;
      await new Promise(resolve=>setTimeout(resolve,300));
    }
    assert.ok(page,'The portable EXE must create its real application window');
    await page.waitForFunction(()=>typeof QuadroEngine==='object'&&typeof quadroDesktop==='object');
    await page.click('.folder-card');
    const info=await page.evaluate(()=>({url:location.href,title:document.title,require:typeof require,pages:typeof quadroDesktop.listPages,cleanup:typeof QuadroCleanup,deletePages:typeof quadroDesktop.deletePages,reclean:typeof QuadroEngine.reclean,readTranslation:typeof quadroDesktop.readTranslation,freeTranslator:typeof QuadroFree.translate,qualityTranslator:typeof QuadroTranslation.translateAI}));
    assert.equal(info.url,'quadro://app/app/index.html');
    assert.equal(info.require,'undefined');
    assert.equal(info.cleanup,'object');
    assert.equal(info.deletePages,'function');
    assert.equal(info.reclean,'function');
    assert.equal(info.readTranslation,'function');
    assert.equal(info.freeTranslator,'function');
    assert.equal(info.qualityTranslator,'function');
    const file=path.join(root,'artifacts/pagina-2.png');
    const recognized=await page.evaluate(async source=>{
      const previous=window.fetchViaBackground;
      window.fetchViaBackground=()=>{throw Error('Online translation forbidden');};
      let boxes;
      try {
        ({boxes}=await QuadroEngine.translate(source,{sourceLang:'ja',useYOLOForJapanese:true,
          freeTranslationProvider:'local',textRepairMode:'inpaint'}));
        const translations=boxes.map(b=>b.target).join(' ');
        if (!/olá/i.test(translations)||!/feliz/i.test(translations))
          throw Error('Unexpected local result: '+translations);
      } finally { window.fetchViaBackground=previous; }
      return boxes.map(b=>b.source||b.text||b.target).join(' ');
    },'data:image/png;base64,'+fs.readFileSync(file).toString('base64'));
    console.log('OCR:',recognized);
    assert.match(recognized,/hello/i);
    const imported=await page.evaluate(file=>quadroDesktop.importPaths([file]),file);
    assert.equal(imported.length,1);
    await page.reload(); await page.click('.folder-card');
    await page.waitForFunction(()=>document.querySelectorAll('.page-card').length===1);
    await page.locator('#newFolder').click();
    await page.fill('#folderName','Volume 1');
    await page.click('#folderSave');
    assert.equal(await page.locator('.page-card').count(),0);
    await page.selectOption('#folder','');
    await page.click('#movePages');
    await page.click('#folderSave');
    await page.reload(); await page.click('[data-folder="Volume 1"]');
    await page.waitForFunction(()=>document.querySelector('#folder').value==='Volume 1' && document.querySelectorAll('.page-card').length===1);
    const sample=await page.evaluate(async()=>{
      const c=document.createElement('canvas'); c.width=900;c.height=1200;
      const ctx=c.getContext('2d');
      const [{id}]=await quadroDesktop.listPages();
      const {dataURL}=await quadroDesktop.readImage(id);
      const boxes=['Como você está?', 'Hoje estou feliz!'].map((target,i)=>({target,geometry:{X:230,Y:245+i*45,width:440,height:35}}));
      const calls=[];
      const draw=CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText=function(...args){calls.push([args[0],args[2],parseFloat(this.font.match(/[0-9.]+px/)[0])]);return draw.apply(this,args);};
      try {
        const out=await QuadroEngine.reclean(dataURL,boxes,{textRepairMode:'inpaint'});
        await quadroDesktop.savePage({id,...out});
        return {calls,image:out.dataURL};
      } finally { CanvasRenderingContext2D.prototype.fillText=draw; }
    });
    assert.equal(sample.calls.map(c=>c[0]).join(' '),'Como você está? Hoje estou feliz!');
    assert.ok(sample.calls.every(c=>c[2]>=24),JSON.stringify(sample.calls));
    assert.equal(new Set(sample.calls.map(c=>c[1])).size,sample.calls.length);
    fs.writeFileSync(path.join(root,'artifacts/portable-text.webp'),Buffer.from(sample.image.split(',')[1],'base64'));
    await page.reload(); await page.click('[data-folder="Volume 1"]');
    await page.setViewportSize({width:1366,height:768});
    await page.click('#readingMode');
    await page.waitForFunction(()=>document.querySelector('.reader-page img')?.naturalWidth===900);
    assert.equal(await page.isVisible('#translateButton'),false);
    assert.equal(await page.locator('#reader').evaluate(el=>el.clientHeight),722);
    await page.locator('#reader').focus();
    await page.screenshot({path:path.join(root,'artifacts/leitura-notebook.png')});
    await page.keyboard.press('1');
    assert.equal(await page.locator('.reader-page img').evaluate(el=>el.clientHeight),722);
    await page.keyboard.press('Escape');
    assert.equal(await page.isVisible('#translateButton'),true);
    await page.click('.transcript summary');
    await page.waitForFunction(()=>document.querySelectorAll('.transcript p').length===2);
    await page.locator('[data-remove-id]').click();
    await page.waitForFunction(()=>document.querySelectorAll('.page-card').length===0);
    await page.reload(); await page.click('.folder-card');
    await page.waitForFunction(()=>document.querySelector('#emptyState')?.hidden===false);
    assert.equal(await page.locator('.page-card').count(),0);
    assert.ok(fs.existsSync(file));
    const settings=await page.evaluate(()=>quadroDesktop.loadSettings());
    assert.ok(!settings.openaiKey,'Distributed EXE must not include a real API key');
    const result={passed:true,exe,bytes:fs.statSync(exe).size,info,at:new Date().toISOString()};
    fs.writeFileSync(path.join(root,'artifacts/portable-result.json'),JSON.stringify(result,null,2));
    console.log('PASS portable EXE startup, local OCR and translation, cleanup integration, image import, removal and persisted empty library');
  }finally{
    if(browser){try{await (await browser.newBrowserCDPSession()).send('Browser.close');}catch{}await browser.close().catch(()=>{});}
    if(child.exitCode==null)child.kill();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});

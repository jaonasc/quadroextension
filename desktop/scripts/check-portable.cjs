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
    browser=await chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:60000});
    let page;
    while(Date.now()<deadline){
      page=browser.contexts()[0]?.pages()[0];if(page)break;
      await new Promise(resolve=>setTimeout(resolve,300));
    }
    assert.ok(page,'The portable EXE must create its real application window');
    await page.waitForFunction(()=>typeof QuadroEngine==='object'&&typeof quadroDesktop==='object');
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
    const imported=await page.evaluate(file=>quadroDesktop.importPaths([file]),file);
    assert.equal(imported.length,1);
    await page.reload();
    await page.waitForFunction(()=>document.querySelectorAll('.page-card').length===1);
    await page.locator('[data-remove-id]').click();
    await page.waitForFunction(()=>document.querySelectorAll('.page-card').length===0);
    await page.reload();
    await page.waitForFunction(()=>document.querySelector('#emptyState')?.hidden===false);
    assert.equal(await page.locator('.page-card').count(),0);
    assert.ok(fs.existsSync(file));
    const settings=await page.evaluate(()=>quadroDesktop.loadSettings());
    assert.ok(!settings.openaiKey,'Distributed EXE must not include a real API key');
    const result={passed:true,exe,bytes:fs.statSync(exe).size,info,at:new Date().toISOString()};
    fs.writeFileSync(path.join(root,'artifacts/portable-result.json'),JSON.stringify(result,null,2));
    console.log('PASS portable EXE startup, cleanup integration, image import, removal and persisted empty library');
  }finally{
    if(browser){try{await (await browser.newBrowserCDPSession()).send('Browser.close');}catch{}await browser.close().catch(()=>{});}
    if(child.exitCode==null)child.kill();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});

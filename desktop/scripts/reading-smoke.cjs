const path=require('node:path');
const assert=require('node:assert/strict');
const { _electron }=require('playwright');
const root=path.resolve(__dirname,'..');
(async()=>{
  const args=['--smoke','--smoke-profile=reading-'+Date.now(),'--force-device-scale-factor=1'];
  const app=await _electron.launch({executablePath:process.env.QUADRO_EXE||require('electron'),args:process.env.QUADRO_EXE?args:[root,...args]});
  try{
    const p=await app.firstWindow();
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.waitForSelector('.folder-card');
    await p.evaluate(files=>quadroDesktop.importPaths(files),['pagina-2.png','pagina-10.png'].map(f=>path.join(root,'artifacts',f)));
    await p.reload();
    await p.click('.folder-card');
    await p.waitForSelector('#readerPages img[src]');
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].showInactive());
    await p.click('#readingMode');
    for(const [width,height] of [[1366,768],[1280,720],[1024,650]]){
      await p.setViewportSize({width,height});
      await p.click('#comfort');
      await p.locator('#reader').evaluate(r=>r.scrollTop=0);
      await p.waitForFunction(()=>document.querySelector('#readerPages img').naturalWidth>0);
      const info=await p.evaluate(()=>{
        const tools=document.querySelector('#readerTools'),r=document.querySelector('#reader');
        return {height:r.clientHeight,controls:tools.scrollWidth-tools.clientWidth,overflow:r.scrollWidth-r.clientWidth,
          page:document.querySelector('.reader-page img').clientWidth,screen:innerHeight};
      });
      console.log(width,info);
      await p.screenshot({path:path.join(root,'artifacts/reading-'+width+'.png')});
      assert.equal(info.controls,0);
      assert.equal(info.overflow,0);
      assert.equal(info.height,info.screen-46);
      assert.equal(info.page,850);
      await p.keyboard.press('1');
      assert.equal(await p.locator('.reader-page img').evaluate(i=>i.clientHeight),info.height);
      await p.keyboard.press('3');
      await p.keyboard.press('PageDown');
      assert.ok(await p.locator('#reader').evaluate(r=>r.scrollTop>0));
    }
    await p.keyboard.press('ArrowRight');
    await p.waitForSelector('#readerPages img[src]');
    assert.equal(await p.textContent('#pagePosition'),'2 / 2');
    await p.click('#continuousMode');
    await p.waitForFunction(()=>document.querySelectorAll('.reader-page').length===2);
    await p.keyboard.press('ArrowLeft');
    assert.equal(await p.textContent('#pagePosition'),'1 / 2');
    await p.click('#pageMode');
    await p.keyboard.press('ArrowRight');
    await p.click('#fullScreen');
    console.log(await p.textContent('#fullScreen'));
    await p.waitForFunction(()=>!!document.fullscreenElement,null,{timeout:5000});
    await p.click('#fullScreen');
    await p.waitForFunction(()=>!document.fullscreenElement);
    await p.keyboard.press('Escape');
    assert.ok(await p.isVisible('#backHub'));
    await p.reload();await p.click('.folder-card');
    assert.equal(await p.textContent('#pagePosition'),'2 / 2');
    assert.deepEqual(errors,[]);
    console.log('PASS notebook reader, fits, scrolling, navigation, fullscreen, bookmark');
  }finally{await app.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

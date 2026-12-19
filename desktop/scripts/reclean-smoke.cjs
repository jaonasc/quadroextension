/* Real-window regression: restored legacy translations can be cleaned offline. */
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {_electron}=require('../../node_modules/playwright');
const root=path.resolve(__dirname,'..');
const output=path.join(root,'artifacts');
(async()=>{
  const args=['--smoke','--smoke-profile=reclean-'+Date.now()];
  const launch=()=>_electron.launch({executablePath:process.env.QUADRO_EXE||require('../node_modules/electron'),args:process.env.QUADRO_EXE?args:[root,...args],timeout:60000});
  let app=await launch();
  try{
    let page=await app.firstWindow({timeout:60000}); await page.click('.folder-card');
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].showInactive());
    await page.waitForFunction(()=>typeof globalThis.QuadroEngine?.reclean==='function');
    const saved=[{target:'A MESMA FALA EM PORTUGUÊS!',geometry:{X:220,Y:235,width:460,height:95},sourceOCR:{text:'HELLO! HOW ARE YOU? I AM HAPPY TODAY.',lines:[{geometry:{X:230,Y:245,width:440,height:35}},{geometry:{X:260,Y:290,width:380,height:35}}]}}];
    const files=['pagina-2.png','pagina-10.png'].map(name=>path.join(output,name));
    const entries=await page.evaluate(async({files,saved})=>{
      const entries=await quadroDesktop.importPaths(files);
      for(const entry of entries){const original=await quadroDesktop.readImage(entry.id);await quadroDesktop.savePage({id:entry.id,dataURL:original.dataURL,boxes:saved});}
      await quadroDesktop.saveSettings({sourceLang:'en',textRepairMode:'inpaint',useOpenAI:true,openaiURL:'https://invalid.test/v1',openaiModel:'offline-test'});
      return entries;
    },{files,saved});
    // Fully restart so metadata comes from disk, as it does on an old library.
    await app.close();
    app=await launch();
    page=await app.firstWindow({timeout:60000}); await page.click('.folder-card');
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].showInactive());
    await page.waitForFunction(()=>document.querySelectorAll('.page-state.done').length===2);
    await app.evaluate(({net})=>{
      globalThis.__networkCalls=0;
      globalThis.fetch=()=>{globalThis.__networkCalls++;throw Error('network forbidden during reclean');};
      const native=net.fetch.bind(net);
      net.fetch=(url,options)=>{
        if(/^https?:/i.test(String(url))){globalThis.__networkCalls++;throw Error('network forbidden during reclean');}
        return native(url,options);
      };
    });
    await page.route(/^https?:\/\//,route=>route.abort());
    await page.evaluate(()=>{
      window.__forbiddenCalls=0;
      const forbid=()=>{window.__forbiddenCalls++;throw Error('OCR/translation/network forbidden');};
      window.paddleOCR=window.translateUsingMyMemory=window.fetchViaBackground=window.fetch=forbid;
    });
    await page.locator('#recleanButton').click();
    await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Limpeza concluída'),{},{timeout:60000});
    assert.match(await page.locator('#status').textContent(),/2 refeita\(s\) · 0 com erro/);
    for(const entry of entries){
      const state=await page.evaluate(async id=>({metadata:await quadroDesktop.readTranslation(id),image:await quadroDesktop.readTranslated(id)}),entry.id);
      assert.deepEqual(state.metadata.boxes,saved);
      assert.ok(state.image.startsWith('data:image/webp'));
    }
    await page.locator('[data-reclean-id]').first().click();
    await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Limpeza concluída'));
    assert.match(await page.locator('#status').textContent(),/1 refeita\(s\) · 0 com erro/);
    const rendererCalls=await page.evaluate(()=>window.__forbiddenCalls);
    const mainCalls=await app.evaluate(()=>globalThis.__networkCalls);
    assert.equal(rendererCalls,0);assert.equal(mainCalls,0);
    await page.screenshot({path:path.join(output,'reclean.png')});
    const result={passed:true,rendererNetworkOCRTranslationCalls:rendererCalls,mainNetworkCalls:mainCalls,dialogueUnchanged:true,persistedMetadata:true,bulk:true,single:true,executable:process.env.QUADRO_EXE||'development',at:new Date().toISOString()};
    fs.writeFileSync(path.join(output,'reclean-result.json'),JSON.stringify(result,null,2));
    console.log('PASS saved dialogue + original image + bulk/single reclean; zero OCR, translation or network calls');
  }finally{await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});

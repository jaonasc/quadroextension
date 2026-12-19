/* Local-only real Electron check with generated ZIP/CBZ chapters. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {_electron}=require('../../node_modules/playwright');
const {makeZip}=require('../tests/fixtures/zip-builder.cjs');
const root=path.resolve(__dirname,'..'),stamp=Date.now();
const directory=path.join(root,'artifacts','archive-smoke-'+stamp);fs.mkdirSync(directory,{recursive:true});
(async()=>{
  const args=['--smoke','--smoke-profile=archive-'+stamp];
  const launch=()=>_electron.launch({executablePath:process.env.QUADRO_EXE||require('../node_modules/electron'),args:process.env.QUADRO_EXE?args:[root,...args],timeout:60000});
  let app=await launch();
  try{
    let page=await app.firstWindow(); await page.click('.folder-card');
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].showInactive());
    await page.waitForFunction(()=>typeof globalThis.QuadroEngine==='object'&&!!document.querySelector('#queue .queue-empty'));
    const png=await page.evaluate(()=>{
      const c=document.createElement('canvas');c.width=300;c.height=400;const x=c.getContext('2d');
      x.fillStyle='white';x.fillRect(0,0,c.width,c.height);x.strokeStyle='black';x.lineWidth=3;x.strokeRect(12,12,276,376);
      x.font='24px Arial';x.fillStyle='black';x.fillText('Página de teste',45,130);
      return c.toDataURL('image/png');
    });
    const bytes=Buffer.from(png.split(',')[1],'base64');
    const chapter2=path.join(directory,'Capítulo 2.cbz'),chapter10=path.join(directory,'Capítulo 10.zip');
    const zip2=makeZip([{name:'10.png',data:bytes,method:8},{name:'2.png',data:bytes},{name:'1.png',data:bytes},{name:'a/1.png',data:bytes},{name:'a.png',data:bytes},{name:'ComicInfo.xml',data:Buffer.from('<ComicInfo/>')},{name:'__MACOSX/._1.png',data:bytes}]);
    const zip10=makeZip([{name:'1.png',data:bytes,method:8}]);
    fs.writeFileSync(chapter2,zip2);fs.writeFileSync(chapter10,zip10);
    await app.evaluate(({dialog},files)=>{dialog.showOpenDialog=async(_window,options)=>{globalThis.__chapterPicker=options;return{canceled:false,filePaths:files};};},[chapter10,chapter2]);
    await page.locator('#importButton').click();
    await page.waitForFunction(()=>document.querySelectorAll('.page-card').length===6);
    const expected=['Capítulo 2 · 1.png','Capítulo 2 · 2.png','Capítulo 2 · 10.png','Capítulo 2 · a.png','Capítulo 2 · a › 1.png','Capítulo 10 · 1.png'];
    assert.deepEqual(await page.locator('.page-name').allTextContents(),expected);
    const filter=await app.evaluate(()=>globalThis.__chapterPicker.filters.flatMap(item=>item.extensions));
    assert.ok(filter.includes('zip')&&filter.includes('cbz'));
    assert.equal(await page.locator('#translateButton').isEnabled(),true);
    await page.locator('#continuousMode').click();
    await page.waitForFunction(()=>document.querySelectorAll('.reader-page').length===6);
    await page.locator('.reader-page').last().scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>{const image=document.querySelector('.reader-page:last-child img');return image?.complete&&image.naturalWidth===300;});
    assert.deepEqual(fs.readFileSync(chapter2),zip2);assert.deepEqual(fs.readFileSync(chapter10),zip10);
    fs.unlinkSync(chapter2);fs.unlinkSync(chapter10);
    await app.close();app=await launch();page=await app.firstWindow(); await page.click('.folder-card');
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].showInactive());
    await page.waitForFunction(()=>document.querySelectorAll('.page-card').length===6);
    assert.deepEqual(await page.locator('.page-name').allTextContents(),expected);
    await page.waitForFunction(()=>{const image=document.querySelector('.reader-page img');return image?.complete&&image.naturalWidth===300;});
    const entries=await page.evaluate(()=>quadroDesktop.listPages());
    assert.equal(entries.length,6);assert.ok(entries.every(entry=>entry.sortKey));
    fs.writeFileSync(path.join(root,'artifacts/archive-result.json'),JSON.stringify({passed:true,pages:6,cbz:true,zip:true,nativePicker:true,numericAndPathOrder:true,restartWithoutSourceArchive:true,originalArchivesPreservedBeforeTestRemoval:true,executable:process.env.QUADRO_EXE||'development',at:new Date().toISOString()},null,2));
    console.log('PASS ZIP/CBZ native import, nested natural order, continuous reader, packaged dependencies and restart without source archives');
  }finally{await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});

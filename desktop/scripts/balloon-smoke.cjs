/* Real renderer regression using a procedural test image. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {_electron}=require('../../node_modules/playwright');
const root=path.resolve(__dirname,'..');
(async()=>{
  const {data,...meta}=require('../tests/fixtures/synthetic-balloon.cjs')();
  const bytes=Array.from(data);
  const args=['--smoke','--smoke-profile=outlined-balloon-'+Date.now()];
  const app=await _electron.launch({executablePath:process.env.QUADRO_EXE||require('../node_modules/electron'),args:process.env.QUADRO_EXE?args:[root,...args],timeout:60000});
  try{
    const page=await app.firstWindow();
    await page.waitForFunction(()=>typeof globalThis.QuadroEngine?.reclean==='function');
    const result=await page.evaluate(async({meta,bytes})=>{
      let forbiddenCalls=0;
      const forbid=()=>{forbiddenCalls++;throw Error('translation/OCR forbidden');};
      window.paddleOCR=window.fetchViaBackground=window.translateUsingMyMemory=forbid;
      const original=new ImageData(new Uint8ClampedArray(bytes),meta.width,meta.height);
      const box=JSON.parse(JSON.stringify(meta.box));
      box.target='Olá, este é um teste.';
      const source=document.createElement('canvas');source.width=meta.width;source.height=meta.height;
      source.getContext('2d').putImageData(original,0,0);
      const clean=QuadroCleanup.repair(original,[box],QuadroInpaint.repair);
      const cleaned=document.createElement('canvas');cleaned.width=meta.width;cleaned.height=meta.height;
      cleaned.getContext('2d').putImageData(new ImageData(clean.data,meta.width,meta.height),0,0);
      let residual=0,unchanged=0;
      const outline=new Set(meta.outline);
      for(let y=meta.safeRect.top;y<meta.safeRect.bottom;y++)for(let x=meta.safeRect.left;x<meta.safeRect.right;x++){
        const p=(y*meta.width+x)*4;
        if(Math.min(clean.data[p],clean.data[p+1],clean.data[p+2])<200)residual++;
      }
      for(let y=0;y<meta.height;y++)for(let x=0;x<meta.width;x++)if(outline.has(y*meta.width+x)||x<meta.workRect.left||x>=meta.workRect.right||y<meta.workRect.top||y>=meta.workRect.bottom){
        const p=(y*meta.width+x)*4;
        if([0,1,2,3].some(c=>clean.data[p+c]!==original.data[p+c]))unchanged++;
      }
      const translated=await QuadroEngine.reclean(source.toDataURL('image/png'),[box],{sourceLang:'en',textRepairMode:'inpaint',useOpenAI:true});
      return{residual,outlineChanges:unchanged,forbiddenCalls,target:translated.boxes[0].target,cleaned:cleaned.toDataURL('image/png'),translated:translated.dataURL};
    },{meta,bytes});
    assert.equal(result.residual,0,'no old dark lettering in the safe interior');
    assert.equal(result.outlineChanges,0,'outline/outside work area must be preserved');
    assert.equal(result.forbiddenCalls,0);
    assert.equal(result.target,'Olá, este é um teste.');
    const dir=path.join(root,'artifacts');fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'balloon-cleaned.png'),Buffer.from(result.cleaned.split(',')[1],'base64'));
    fs.writeFileSync(path.join(dir,'balloon-translated.webp'),Buffer.from(result.translated.split(',')[1],'base64'));
    delete result.cleaned;delete result.translated;
    fs.writeFileSync(path.join(dir,'balloon-result.json'),JSON.stringify({passed:true,...result,executable:process.env.QUADRO_EXE||'development',at:new Date().toISOString()},null,2));
    console.log('PASS synthetic bubble: zero old-letter residual; outline unchanged; saved dialogue reapplied without OCR/API');
  }finally{await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});

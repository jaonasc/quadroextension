// Optional integration check: node tests/typography-browser.cjs
// Uses Firefox's real font metrics/layout and production html-to-image rendering.
const {Builder}=require('selenium-webdriver');
const firefox=require('selenium-webdriver/firefox');
const fs=require('node:fs');const assert=require('node:assert/strict');
(async()=>{
  let driver;
  try{
    driver=await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().setBinary('C:/Program Files/Mozilla Firefox/firefox.exe').addArguments('-headless')).build();
    await driver.manage().setTimeouts({script:60000});await driver.get('about:blank');
    const src=fs.readFileSync('extensao/getImage.js','utf8');
    await driver.executeScript('window.eval(arguments[0]);',`var minFontSize=14,renderTextCSS='font-family:Arial;text-align:center;',textRepairMode='background',sourceLang='en',targetLang='pt-BR';\n`+src.slice(src.indexOf('function parseFontCSS('),src.indexOf('function isSupportWebp(')));
    await driver.executeScript('window.eval(arguments[0]);',fs.readFileSync('extensao/html-to-image.js','utf8'));
    const result=await driver.executeAsyncScript(`const done=arguments[0];(async()=>{
      document.body.style='background:#ddd;font-family:Arial';
      const base=document.createElement('canvas');base.width=480;base.height=280;
      const ctx=base.getContext('2d');ctx.fillStyle='#d5e7cf';ctx.fillRect(0,0,480,280);
      const texts=['ORIGINAL COMIC TEXT','ORIGINAL COMIC TEXT','こんにちは'];
      const targets=['Oi','Uma tradução muito mais comprida que precisa caber no espaço disponível sem cobrir o desenho ou a borda do balão.','Uma frase em português.'];
      const boxes=texts.map((text,i)=>{
        const geo={X:20+i*155,Y:40,width:140,height:100};ctx.fillStyle='white';ctx.fillRect(geo.X,geo.Y,geo.width,geo.height);
        ctx.font='12px Arial';ctx.textBaseline='top';ctx.fillStyle='black';ctx.fillText(text,geo.X+2,geo.Y+2);
        const metrics=ctx.measureText(text);
        return {source:text,target:targets[i],geometry:geo,sourceOCR:{text,lines:[{text,geometry:{X:geo.X+2,Y:geo.Y+2,width:metrics.width,height:metrics.actualBoundingBoxAscent+metrics.actualBoundingBoxDescent}}]}};
      });
      const baseURL=base.toDataURL();const observations=[];const original=htmlToImage.toCanvas;
      htmlToImage.toCanvas=async function(el,opts){for(const child of el.children)observations.push({size:parseFloat(getComputedStyle(child).fontSize),x:child.offsetLeft,y:child.offsetTop,w:child.clientWidth,h:child.clientHeight,sw:child.scrollWidth,sh:child.scrollHeight});return original(el,opts);};
      const dom=await renderTranslatedImageDOM(baseURL,boxes);
      const canvas=await renderTranslatedImageCanvas(baseURL,boxes);
      for(const [label,url]of [['Original',baseURL],['DOM',dom],['Canvas',canvas]]){const p=document.createElement('p');p.textContent=label;document.body.append(p);const img=new Image();img.src=url;document.body.append(img);}
      done({observations,estimates:boxes.map(box=>estimateOriginalFontSize(ctx,box,parseFontCSS(renderTextCSS)))});
    })().catch(e=>done({error:e.message+' '+e.stack}));`);
    assert.ok(!result.error,result.error);assert.equal(result.observations.length,3);
    for(const item of result.observations){assert.ok(item.size<=12.1,JSON.stringify(result));assert.ok(item.sw<=item.w);assert.ok(item.sh<=item.h);assert.equal(item.w,140);assert.equal(item.h,100);}
    assert.ok(result.observations[1].size<12);
    await driver.manage().window().setRect({width:1100,height:1100});
    fs.writeFileSync('artifacts/typography-browser.png',await driver.takeScreenshot(),'base64');
    fs.writeFileSync('artifacts/typography-browser-result.json',JSON.stringify(result,null,2));
    console.log(JSON.stringify(result));
  }finally{if(driver)await driver.quit();}
})().catch(error=>{console.error(error);process.exitCode=1;});

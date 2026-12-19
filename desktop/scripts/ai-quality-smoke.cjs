/* Validate the two-pass protocol in the real app against a controlled local API.
 * This tests orchestration, not a paid model's linguistic quality. */
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {_electron}=require('../../node_modules/playwright');
const root=path.resolve(__dirname,'..');
(async()=>{
  const requests=[];
  const server=http.createServer(async(req,res)=>{
    let raw='';for await(const chunk of req)raw+=chunk;
    const body=JSON.parse(raw);requests.push(body);
    const revised=requests.length%2===0;
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify([revised?'Estou feliz hoje.':'Porque estou feliz hoje.'])}}]}));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const endpoint=`http://127.0.0.1:${server.address().port}/v1`;
  const args=['--smoke','--smoke-profile=ai-quality-'+Date.now()];
  let app;
  try{
    app=await _electron.launch({executablePath:process.env.QUADRO_EXE||require('../node_modules/electron'),args:process.env.QUADRO_EXE?args:[root,...args],timeout:60000});
    const page=await app.firstWindow();
    await page.waitForFunction(()=>typeof globalThis.QuadroTranslation==='object');
    const files=['pagina-2.png','pagina-10.png'].map(name=>path.join(root,'artifacts',name));
    await page.evaluate(async({files,endpoint})=>{
      await quadroDesktop.importPaths(files);
      await quadroDesktop.saveSettings({sourceLang:'en',targetLang:'pt-BR',useOpenAI:true,openaiURL:endpoint,openaiModel:'controlled-test',aiReview:true,textRepairMode:'inpaint'});
    },{files,endpoint});
    await page.reload(); await page.click('.folder-card');
    await page.waitForFunction(()=>document.querySelectorAll('.page-card').length===2);
    await page.evaluate(()=>{
      window.paddleOCR=async()=>[{source:'I am happy today.',geometry:{X:220,Y:240,width:460,height:90},sourceOCR:{text:'I am happy today.',lines:[{geometry:{X:220,Y:240,width:460,height:90}}]}}];
    });
    await page.locator('#translateButton').click();
    await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Lote concluído'),{},{timeout:60000});
    assert.equal(await page.locator('.page-state.done').count(),2);
    assert.equal(requests.length,4);
    assert.ok(requests[1].messages[1].content.includes('Porque estou feliz hoje.'));
    assert.ok(requests[2].messages[1].content.includes('Estou feliz hoje.'));
    assert.ok(!requests[2].messages[1].content.includes('Porque estou feliz hoje.'));
    const entries=await page.evaluate(()=>quadroDesktop.listPages());
    for(const entry of entries){
      const metadata=await page.evaluate(id=>quadroDesktop.readTranslation(id),entry.id);
      assert.equal(metadata.boxes[0].target,'Estou feliz hoje.');
    }
    const result={passed:true,controlledAPI:true,paidCalls:0,requests:requests.length,pages:2,reviewedTargetsSaved:true,previousPageContext:true,executable:process.env.QUADRO_EXE||'development',at:new Date().toISOString()};
    fs.writeFileSync(path.join(root,'artifacts/ai-quality-result.json'),JSON.stringify(result,null,2));
    console.log('PASS real app: two-pass AI protocol, context uses final reviewed dialogue, only reviewed output saved (controlled API)');
  }finally{
    if(app)await app.close();
    await new Promise(resolve=>server.close(resolve));
  }
})().catch(error=>{console.error(error);process.exitCode=1;});

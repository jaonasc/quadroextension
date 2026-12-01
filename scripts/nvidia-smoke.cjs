const {Builder,By}=require('selenium-webdriver');const firefox=require('selenium-webdriver/firefox');const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
process.env.MOZ_REMOTE_ALLOW_SYSTEM_ACCESS='1';
(async()=>{let driver;try{
 const version=JSON.parse(fs.readFileSync('extensao/manifest.json','utf8')).version;
 const zip=fs.readdirSync('dist').find(f=>f.endsWith(`-${version}.zip`));assert.ok(zip,'ZIP da versão atual precisa existir');
 driver=await new Builder().forBrowser('firefox').setFirefoxOptions(new firefox.Options().setBinary('C:/Program Files/Mozilla Firefox/firefox.exe').addArguments('-headless')).build();
 await driver.installAddon(path.resolve('dist',zip),true);await driver.setContext('chrome');
 const uuid=await driver.executeScript("return JSON.parse(Services.prefs.getStringPref('extensions.webextensions.uuids'))['quadro-ptbr@local.extension'];");await driver.setContext('content');
 await driver.get(`moz-extension://${uuid}/options.html`);await driver.wait(()=>driver.findElement(By.id('sourceLang')).getAttribute('value').then(x=>x==='ja'),10000);
 await driver.findElement(By.css('#engine option[value="ai"]')).click();
 await driver.executeScript("document.getElementById('aiProvider').scrollIntoView({block:'center'});");
 await driver.findElement(By.css('#aiProvider option[value="nvidia"]')).click();
 assert.equal(await driver.findElement(By.id('openaiURL')).getAttribute('value'),'https://integrate.api.nvidia.com/v1');assert.equal(await driver.findElement(By.id('openaiModel')).getAttribute('value'),'google/gemma-3-12b-it');
 await driver.executeScript("document.getElementById('openaiKey').scrollIntoView({block:'center'});");
 await driver.findElement(By.id('openaiKey')).sendKeys('nvapi-exemplo-sem-validade');await driver.findElement(By.css('button[type="submit"]')).click();
 await driver.wait(()=>driver.findElement(By.id('save-status')).getText().then(x=>x.startsWith('Salvo!')),10000);
 const saved=await driver.executeAsyncScript(`const done=arguments[0];browser.storage.local.get(['aiProvider','useOpenAI','openaiURL','openaiModel','openaiKey']).then(s=>done({provider:s.aiProvider,enabled:s.useOpenAI,url:s.openaiURL,model:s.openaiModel,keySaved:s.openaiKey==='nvapi-exemplo-sem-validade'}));`);
 assert.equal(saved.provider,'nvidia');assert.equal(saved.enabled,true);assert.equal(saved.keySaved,true);console.log('NVIDIA settings verified',JSON.stringify(saved));
 await driver.executeScript("document.getElementById('refresh-models').scrollIntoView({block:'center'});");
 await driver.findElement(By.id('refresh-models')).click();await driver.wait(()=>driver.findElement(By.id('models-status')).getText().then(x=>x.includes('modelos carregados')),20000);
 console.log('NVIDIA live model catalog verified');
 for(const [provider,base,model] of [['groq','https://api.groq.com/openai/v1','openai/gpt-oss-20b'],['gemini','https://generativelanguage.googleapis.com/v1beta/openai','gemini-3.8-flash'],['openrouter','https://openrouter.ai/api/v1','openrouter/free']]) {
  await driver.executeScript("document.getElementById('aiProvider').scrollIntoView({block:'center'});");await driver.findElement(By.css(`#aiProvider option[value="${provider}"]`)).click();
  assert.equal(await driver.findElement(By.id('openaiURL')).getAttribute('value'),base);assert.equal(await driver.findElement(By.id('openaiModel')).getAttribute('value'),model);assert.equal(await driver.findElement(By.id('openaiKey')).getAttribute('value'),'');
  await driver.executeScript("document.getElementById('openaiKey').scrollIntoView({block:'center'});");await driver.findElement(By.id('openaiKey')).sendKeys('chave-ficticia-'+provider);
  await driver.findElement(By.css('button[type="submit"]')).click();await driver.wait(()=>driver.findElement(By.id('save-status')).getText().then(x=>x.startsWith('Salvo!')),10000);
  const stored=await driver.executeAsyncScript(`const done=arguments[0];browser.storage.local.get(['aiProvider','openaiModel']).then(done);`);assert.equal(stored.aiProvider,provider);assert.equal(stored.openaiModel,model);console.log('Provider settings verified',provider);
 }
 await driver.executeScript("document.getElementById('refresh-models').scrollIntoView({block:'center'});");await driver.findElement(By.id('refresh-models')).click();await driver.wait(()=>driver.findElement(By.id('models-status')).getText().then(x=>x.includes('modelos carregados')),20000);console.log('OpenRouter live free model catalog verified');
 await driver.manage().window().setRect({width:1000,height:1000});await driver.findElement(By.id('aiProvider')).getRect();await driver.executeScript("document.getElementById('ai-section').scrollIntoView({block:'start'});");
 fs.mkdirSync('artifacts',{recursive:true});fs.writeFileSync('artifacts/nvidia-options.png',await driver.takeScreenshot(),'base64');
 }finally{if(driver)await driver.quit();}
})().catch(e=>{console.error(e);process.exitCode=1;});

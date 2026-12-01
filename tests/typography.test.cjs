const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

// Measure deterministic glyph advances while exercising the production wrapping,
// fitting and canvas renderer. Browser layout is checked separately.
function setup(){
  const paints=[];
  const ctx={font:'12px sans-serif',measureText(text){return {width:Array.from(text).length*parseFloat(this.font)*.5};},drawImage(){},save(){},restore(){},beginPath(){},rect(){},clip(){},translate(){},fillRect(x,y,w,h){paints.push({type:'background',x,y,w,h});},strokeText(){},fillText(text,x,y){paints.push({type:'text',text,x,y,size:parseFloat(this.font)});}};
  const context={console:{log(){}},minFontSize:14,renderTextCSS:'',textRepairMode:'white',sourceLang:'en',targetLang:'pt-BR',document:{createElement(){return {getContext(){return ctx;},toDataURL(){return 'data:result';}};}},Image:class{naturalWidth=300;naturalHeight=300;set src(value){queueMicrotask(()=>this.onload());}}};
  vm.createContext(context);
  const src=fs.readFileSync('extensao/getImage.js','utf8');
  vm.runInContext(src.slice(src.indexOf('function parseFontCSS('),src.indexOf('function isSupportWebp(')),context);
  return {w:context,ctx,paints};
}
function originalBox(target){return {source:'ORIGINAL COMIC TEXT',target,geometry:{X:20,Y:30,width:120,height:60},sourceOCR:{text:'ORIGINAL COMIC TEXT',lines:[{text:'ORIGINAL',geometry:{X:22,Y:32,width:48,height:12}},{text:'COMIC TEXT',geometry:{X:22,Y:52,width:60,height:12}}]}};}

test('short translation retains the original 12px scale instead of growing to fill its region',async()=>{
  const {w,paints}=setup();await w.renderTranslatedImageCanvas('data:fixture',[originalBox('Oi')]);
  const text=paints.filter(p=>p.type==='text');assert.ok(text.length);assert.ok(text.every(p=>p.size<=12),JSON.stringify(text));assert.ok(text[0].size>=11);
});
test('long translation shrinks below the preferred minimum and leaves the repair inside the OCR region',async()=>{
  const {w,paints}=setup();const box=originalBox('Uma tradução muito mais comprida que precisa caber no espaço disponível sem cobrir o desenho ou a borda do balão.');
  await w.renderTranslatedImageCanvas('data:fixture',[box]);
  const bg=paints.find(p=>p.type==='background');assert.deepEqual(bg,{type:'background',x:20,y:30,w:120,h:60});
  const text=paints.filter(p=>p.type==='text');assert.ok(text.every(p=>p.size<12));assert.ok(text.every(p=>p.y+p.size<=90));
  assert.ok(text.every(p=>p.x+p.text.length*p.size*.5<=140));
});
test('a long word following another token is split to stay within the line width',()=>{
  const {w,ctx}=setup();ctx.font='10px sans-serif';const lines=w.wrapLines(ctx,'a supercalifragilisticexpialidocious',30);
  assert.ok(lines.length>2);assert.ok(lines.every(line=>ctx.measureText(line).width<=30),JSON.stringify(lines));
});
test('tiny regions and large minimum preferences cannot force canvas overflow',()=>{
  const {w,ctx}=setup();const style=w.parseFontCSS('');const size=w.calcFontSize(ctx,'abcdef',6,6,style,12);
  assert.ok(size>0&&size<2,`size=${size}`);
});
test('DOM fitting never raises a fitting result to an overflowing preferred minimum',()=>{
  const {w}=setup();let size=12;
  const el={clientWidth:20,clientHeight:10,style:{setProperty(key,value){size=parseFloat(value);}},get scrollWidth(){return size*3;},get scrollHeight(){return size*1.3;}};
  const result=w.fitBoxFontSize(el,12,14);assert.ok(result.used<=6.66);assert.ok(el.scrollWidth<=20);assert.ok(el.scrollHeight<=10);
});

test('merged OCR regions keep the original line rectangles for font estimation',()=>{
  const src=fs.readFileSync('extensao/paddleocr/page-ocr.js','utf8');const c={console:{log(){}}};vm.createContext(c);
  vm.runInContext(src.slice(src.indexOf('  function mergeTextBoxes('),src.indexOf('  // --- YOLOv8 detection ---')),c);
  const groups=c.mergeTextBoxes([{text:'FIRST',box:[[10,10],[40,10],[40,22],[10,22]]},{text:'SECOND',box:[[10,28],[46,28],[46,40],[10,40]]}],'en',15,15);
  assert.equal(groups.length,1);assert.equal(groups[0].sourceOCR.lines.length,2);assert.equal(groups[0].sourceOCR.lines[1].geometry.height,12);assert.equal(groups[0].sourceOCR.text,'FIRST SECOND');
});
test('downscaled OCR restores source line scale along with the merged region',()=>{
  const {w}=setup();const src=fs.readFileSync('extensao/getImage.js','utf8');
  const decl=require('acorn').parse(src,{ecmaVersion:'latest'}).body.find(n=>n.type==='FunctionDeclaration'&&n.id.name==='paddleMessageListener');
  vm.runInContext(src.slice(decl.start,decl.end),w);
  let result;w.isPaddleSource=()=>true;w.paddlePendingRequests={1:{scale:.5,resolve(boxes){result=boxes;}}};
  const box=originalBox('Oi');box.sourceOCR.lines[0].geometry.height=6;
  w.paddleMessageListener({source:{},data:{source:'imagetrans-extension',type:'PADDLE_OCR_RESULT',requestId:1,success:true,boxes:[box]}});
  assert.equal(result[0].sourceOCR.lines[0].geometry.height,12);
});
test('vertical Japanese uses column width, while old OCR data estimates from source text',()=>{
  const {w,ctx}=setup();const style=w.parseFontCSS('');
  const vertical={geometry:{width:30,height:140},sourceOCR:{text:'こんにちは',lines:[{text:'こんにちは',geometry:{width:12,height:60}}]}};
  assert.equal(w.estimateOriginalFontSize(ctx,vertical,style),12);
  const old={source:'A sentence with many original words filling this little region',target:'Oi',geometry:{width:120,height:45}};
  assert.ok(w.estimateOriginalFontSize(ctx,old,style)<14);
});
test('OCR ink height is converted using measured font ink metrics instead of shrinking capital lettering',()=>{
  const {w,ctx}=setup();ctx.measureText=function(text){const size=parseFloat(this.font);return {width:text.length*size*.5,actualBoundingBoxAscent:size*.75,actualBoundingBoxDescent:0};};
  const box={sourceOCR:{text:'ABCDEF',lines:[{text:'ABCDEF',geometry:{width:36,height:9}}]}};
  assert.equal(w.estimateOriginalFontSize(ctx,box,w.parseFontCSS('')),12);
});
test('font fitting preserves none and sampled-background repair modes',async()=>{
  const first=setup();first.w.textRepairMode='none';await first.w.renderTranslatedImageCanvas('data:fixture',[originalBox('Oi')]);
  assert.ok(!first.paints.some(p=>p.type==='background'));assert.ok(first.paints.some(p=>p.type==='text'));
  const sampled=setup();sampled.w.textRepairMode='background';sampled.w.detectBackgroundColor=()=> 'rgb(230,220,210)';
  let fill;sampled.ctx.fillRect=function(x,y,w,h){fill={color:this.fillStyle,x,y,w,h};};
  await sampled.w.renderTranslatedImageCanvas('data:fixture',[originalBox('Oi')]);
  assert.deepEqual(fill,{color:'rgb(230,220,210)',x:20,y:30,w:120,h:60});
});

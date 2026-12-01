const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const policyPath = require('node:path').resolve('extensao/quadro-ocr-policy.js');
const policy = fs.existsSync(policyPath) ? require(policyPath) : {};
function item(text,x,y,w,h,extra={}) { return {text,box:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]],...extra}; }

test('manga tiles overlap, retain native page detail and cover every edge within a bounded workload',()=>{
  assert.equal(typeof policy.planTiles,'function','manga tile policy must be available');
  const tiles=policy.planTiles(2000,3000);
  assert.ok(tiles.length>1&&tiles.length<=12);
  for(const t of tiles) {
    assert.ok(t.scale>=1,'ordinary pages must not lose native detail');
    assert.ok(t.width*t.scale<=1536&&t.height*t.scale<=1536);
  }
  for(const [x,y] of [[0,0],[1999,0],[0,2999],[1999,2999],[1000,1500]])
    assert.ok(tiles.some(t=>x>=t.x&&x<t.x+t.width&&y>=t.y&&y<t.y+t.height));
  assert.ok(tiles.some((a,i)=>tiles.some((b,j)=>j>i&&a.x<b.x+b.width&&b.x<a.x+a.width&&a.y<b.y+b.height&&b.y<a.y+a.height)));
  assert.ok(policy.planTiles(10000,100000).length<=12,'huge images must also have a finite budget');
});
test('tile coordinates restore polygons without swapping negative x and y or mutating recognition',()=>{
  assert.equal(typeof policy.mapTileItems,'function');
  const source=item('字',-2,4,20,40);
  const out=policy.mapTileItems([source],{x:100,y:200,width:100,height:100,scale:2},400,600);
  assert.deepEqual(out[0].box,[[100,202],[109,202],[109,222],[100,222]]);
  assert.equal(source.box[0][0],-2);
  assert.equal(out[0].text,'字');
});
test('overlap dedup retains a complete interior reading, repeated adjacent sound effects and original metadata',()=>{
  assert.equal(typeof policy.deduplicate,'function');
  const clipped=item('ド',100,20,20,50,{edgeDistance:0});
  const complete=item('ドン',100,20,20,55,{edgeDistance:80,score:.9});
  const repeated=item('ドン',140,20,20,55);
  const out=policy.deduplicate([clipped,complete,repeated]);
  assert.deepEqual(out.map(i=>i.text),['ドン','ドン']);
  assert.equal(out[0].score,.9);
  assert.equal(policy.deduplicate([item('',1,1,5,5),item(' ',1,1,5,5)]).length,0);
});
test('conflicting tile readings of the same ink produce one interior reading rather than doubled dialogue',()=>{
  const groups=policy.mergeMangaItems([item('ドン',100,20,20,55,{edgeDistance:80}),item('ドソ',100,20,20,55,{edgeDistance:0}),item('ドン',140,20,20,55)],'ja',15,15);
  assert.equal(groups.length,2);
  assert.deepEqual(groups.map(g=>g.text),['ドン','ドン']);
  assert.ok(groups.every(g=>g.sourceOCR.lines.length===1));
});
test('Japanese vertical columns read right to left and fragments within a column read downwards',()=>{
  assert.equal(typeof policy.mergeMangaItems,'function');
  const groups=policy.mergeMangaItems([item('左',70,20,12,50),item('下',100,50,12,25),item('上',100,20,12,25)],'ja',20,15);
  assert.equal(groups.length,1);
  assert.equal(groups[0].text,'上下左');
  assert.deepEqual(groups[0].sourceOCR.lines.map(l=>l.text),['上','下','左']);
  assert.deepEqual(groups[0].sourceOCR.lines[1].geometry,{X:100,Y:50,width:12,height:25});
});
test('manga grouping keeps horizontal captions and distant SFX independent of vertical dialogue',()=>{
  assert.equal(typeof policy.mergeMangaItems,'function');
  const groups=policy.mergeMangaItems([item('縦',100,20,12,80),item('CAPTION',10,150,90,12),item('ドン',250,20,50,80)],'ja',15,15);
  assert.equal(groups.length,3);
  assert.ok(groups.some(g=>g.text==='ドン'));
});

function sandbox(paddle, yolo) {
  const src=fs.readFileSync('extensao/paddleocr/page-ocr.js','utf8');
  const c={Paddle:paddle,window:{QuadroOCRPolicy:policy},console:{warn(){},log(){},error(){}},
    ensureYOLOModel:async()=>{},runYOLO:yolo||(async()=>[]),
    Image:class{naturalWidth=2000;naturalHeight=3000;set src(_){queueMicrotask(()=>this.onload());}},
    document:{createElement(){return {width:0,height:0,getContext(){return {drawImage(){}};}};}}};
  vm.createContext(c);
  const start=src.indexOf('  async function loadOCRImage(');
  assert.ok(start>=0,'manga image pipeline must be available');
  vm.runInContext(src.slice(start,src.indexOf("  window.addEventListener('message', function(event)")),c);
  return c;
}
test('manga pipeline bounds inference, recovers outside YOLO regions and keeps native line geometry',async()=>{
  let calls=0;
  const c=sandbox({ocr:async()=>{calls++;return {src:[item('ドン',150,150,30,90)]};}});
  const boxes=await c.doOCRManga('data:fixture','ja',15,15);
  assert.ok(calls>1&&calls<=12);
  assert.ok(boxes.length>0);
  assert.equal(boxes[0].sourceOCR.lines[0].geometry.width,20);
  assert.equal(boxes[0].sourceOCR.lines[0].geometry.height,60);
  assert.ok(boxes.every(b=>b.text==='ドン'));
});
test('optional YOLO failure preserves successful tile OCR while failed tiles cannot discard other regions',async()=>{
  let calls=0;
  const c=sandbox({ocr:async()=>{if(++calls===1)throw Error('tile failure');return {src:[item('字',60,60,18,60)]};}},async()=>{throw Error('YOLO unavailable');});
  const boxes=await c.doOCRManga('data:fixture','ja',15,15,'model.onnx');
  assert.ok(boxes.length>0);
  assert.ok(boxes.every(b=>b.text==='字'));
});
test('host sends the original to manga tiling and preserves standard downscale and message defaults',async()=>{
  const src=fs.readFileSync('extensao/getImage.js','utf8');
  const ast=require('acorn').parse(src,{ecmaVersion:'latest'});
  const functions=ast.body.filter(n=>n.type==='FunctionDeclaration'&&['paddleOCR','doPaddleOCRRequest'].includes(n.id.name));
  for(const enabled of [false,true]) {
    let downscales=0, message;
    const c={mangaOCR:enabled,useYOLODetection:false,useYOLOForJapanese:false,xSpacing:15,ySpacing:15,paddlePendingRequests:{},
      effectiveExecutionProvider:()=> 'wasm',injectPaddleLibraries:async()=>{},ensurePaddleModel:async()=>{},
      downscaleDataURL:async()=>{downscales++;return {dataURL:'data:scaled',scale:.5};},
      Image:class{naturalWidth=2000;naturalHeight=3000;set src(_){queueMicrotask(()=>this.onload());}},
      postToPaddle(msg){message=msg;c.paddlePendingRequests[msg.requestId].resolve([{text:'字'}]);}};
    vm.createContext(c);for(const n of functions)vm.runInContext(src.slice(n.start,n.end),c);
    const boxes=await c.paddleOCR('data:original','ja');
    assert.equal(boxes[0].text,'字');
    assert.equal(message.mangaOCR,enabled);
    assert.equal(message.imageDataURL,enabled?'data:original':'data:scaled');
    assert.equal(downscales,enabled?0:1);
    assert.equal(c.paddlePendingRequests[message.requestId].scale,enabled?1:.5);
  }
});

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
function api(){
  const scope={Uint8ClampedArray,Uint8Array,Math};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../extensao/quadro-inpaint.js'),'utf8'),scope);
  const old=scope.QuadroInpaint.repair;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../app/text-cleanup.js'),'utf8'),scope);
  return {old,clean:scope.QuadroCleanup.repair};
}
function fixture(background=255){
  const width=140,height=90,data=new Uint8ClampedArray(width*height*4);
  for(let p=0;p<width*height;p++)data.set([background,background,background,255],p*4);
  const ink=[];
  // Low contrast anti-aliasing, like JPEG text fringes, survives the old mask.
  for(let y=30;y<48;y++)for(let x=44;x<87;x++)if(x%9<4){
    const value=x%9===0?background-18:25;
    data.set([value,value,value,255],(y*width+x)*4);ink.push(y*width+x);
  }
  // Balloon border crossing the expanded region must never disappear.
  for(let y=0;y<height;y++)data.set([0,0,0,255],(y*width+38)*4);
  return {image:{width,height,data},ink,boxes:[{target:'Olá',geometry:{X:40,Y:27,width:50,height:25},sourceOCR:{lines:[{geometry:{X:41,Y:28,width:49,height:24}}]}}]};
}
test('removes faint original glyph edges while preserving the balloon border and source',()=>{
  const {old,clean}=api(),f=fixture(),original=f.image.data.slice();
  const baseline=old(f.image,f.boxes);
  assert.ok(f.ink.some(p=>baseline.data[p*4]<245),'fixture reproduces residual ink in old repair');
  const result=clean(f.image,f.boxes,old);
  assert.ok(f.ink.every(p=>result.data[p*4]===255),'all original glyph ink and fringes removed');
  for(let y=0;y<f.image.height;y++)assert.equal(result.data[(y*f.image.width+38)*4],0);
  assert.deepEqual(f.image.data,original);
  assert.equal(result.data[0],255);
});
test('samples off-white balloons instead of painting them white, and supports missing line metadata',()=>{
  const {old,clean}=api(),f=fixture(232);
  delete f.boxes[0].sourceOCR;
  const result=clean(f.image,f.boxes,old);
  assert.ok(f.ink.every(p=>result.data[p*4]===232));
});
test('preserves faint border strokes that cross the expanded OCR rectangle',()=>{
  const {old,clean}=api(),f=fixture();
  for(let y=0;y<f.image.height;y++)f.image.data.set([245,245,245,255],(y*f.image.width+38)*4);
  const result=clean(f.image,f.boxes,old);
  for(let y=0;y<f.image.height;y++)assert.equal(result.data[(y*f.image.width+38)*4],245);
  assert.ok(f.ink.every(p=>result.data[p*4]===255));
});
test('dark balloons clear light original lettering using the sampled background',()=>{
  const {old,clean}=api(),f=fixture();
  for(let p=0;p<f.image.width*f.image.height;p++)for(let c=0;c<3;c++)f.image.data[p*4+c]=255-f.image.data[p*4+c];
  const result=clean(f.image,f.boxes,old);
  assert.ok(f.ink.every(p=>result.data[p*4]===0));
});
test('does not paint untranslated boxes, and delegates textured regions to the existing repair',()=>{
  const {clean}=api(),f=fixture();let calls=0;
  const original=f.image.data.slice();f.boxes[0].target='';
  assert.deepEqual(clean(f.image,f.boxes).data,original);
  f.boxes[0].target='Olá';
  for(let y=0;y<f.image.height;y++)for(let x=0;x<f.image.width;x++)for(let c=0;c<3;c++)f.image.data[(y*f.image.width+x)*4+c]=(x+y)%2?110:230;
  const result=clean(f.image,f.boxes,(image,boxes)=>{calls++;assert.equal(boxes.length,1);return {data:image.data.slice(),mask:new Uint8Array(image.width*image.height),repairedPixels:0};});
  assert.equal(calls,1);assert.deepEqual(result.data,f.image.data);
});
test('skips oversized rasters before accessing pixel buffers',()=>{
  const {clean}=api();
  const result=clean({width:6000,height:6000,get data(){throw Error('unexpected access');}},[]);
  assert.equal(result.skipped,true);
});
test('clears a synthetic dense outlined paragraph and preserves the balloon border',()=>{
  const {old,clean}=api();
  const meta=require('./fixtures/synthetic-balloon.cjs')();
  const {width,height,data,box,safeRect,workRect,ink,outline}=meta,original=data.slice();
  const baseline=old({width,height,data},[box]);
  assert.ok(ink.some(p=>baseline.data[p*4]<245),'legacy repair leaves outlined glyph ink');
  const result=clean({width,height,data},[box],old);
  for(let y=safeRect.top;y<safeRect.bottom;y++)for(let x=safeRect.left;x<safeRect.right;x++){
    const p=(y*width+x)*4;
    assert.deepEqual(Array.from(result.data.slice(p,p+4)),[255,255,255,255],`ink remains at ${x},${y}`);
  }
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(x<workRect.left||x>=workRect.right||y<workRect.top||y>=workRect.bottom){
    const p=(y*width+x)*4;
    assert.deepEqual(Array.from(result.data.slice(p,p+4)),Array.from(data.slice(p,p+4)),`outside changed at ${x},${y}`);
  }
  for(const pixel of outline){
    const p=pixel*4;
    assert.deepEqual(Array.from(result.data.slice(p,p+4)),Array.from(original.slice(p,p+4)),'entire outline remains unchanged');
  }
  assert.deepEqual(data,original,'cleanup does not mutate the source');
  const fresh=require('./fixtures/synthetic-balloon.cjs')();
  assert.notStrictEqual(fresh.data,data,'each caller gets fresh pixels');
  assert.deepEqual(fresh.data,original,'procedural fixture is deterministic');
});
test('every enabled cleanup mode removes old ink before text rendering; none preserves the original',()=>{
  for(const mode of ['inpaint','white','background','none']){
    const f=fixture();let writes=0,reads=0;
    const scope={Uint8ClampedArray,Uint8Array,Int32Array,textRepairMode:mode,repairLocalTextPixels(){}};
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../app/text-cleanup.js'),'utf8'),scope);
    const ctx={canvas:{width:f.image.width,height:f.image.height},getImageData(){reads++;return {data:f.image.data.slice(),width:f.image.width,height:f.image.height};},putImageData(image){writes++;assert.ok(f.ink.every(p=>image.data[p*4]===255));}};
    scope.repairLocalTextPixels(ctx,f.boxes);
    assert.equal(writes,mode==='none'?0:1,mode);
    assert.equal(reads,mode==='none'?0:1,mode);
  }
});

test('preserves a broad exterior indentation inside a concave balloon',()=>{
  const {clean}=api(),width=180,height=160;
  const data=new Uint8ClampedArray(width*height*4);
  for(let p=0;p<width*height;p++)data.set([30,30,30,255],p*4);
  for(let y=20;y<140;y++)for(let x=20;x<160;x++)data.set([255,255,255,255],(y*width+x)*4);
  // This 20px-wide exterior artwork reaches into the OCR rectangle.
  for(let y=20;y<85;y++)for(let x=80;x<100;x++)data.set([30,30,30,255],(y*width+x)*4);
  const ink=[];
  for(let y=90;y<102;y++)for(let x=112;x<116;x++){
    const p=y*width+x;data.set([30,30,30,255],p*4);ink.push(p);
  }
  const original=data.slice();
  const boxes=[{target:'Olá',geometry:{X:45,Y:50,width:90,height:60},sourceOCR:{lines:[{geometry:{height:20}}]}}];
  const result=clean({width,height,data},boxes);
  for(let y=20;y<85;y++)for(let x=80;x<100;x++){
    const p=(y*width+x)*4;
    assert.deepEqual(Array.from(result.data.slice(p,p+4)),[30,30,30,255],`indentation changed at ${x},${y}`);
  }
  assert.ok(ink.every(p=>result.data[p*4]===255),'enclosed lettering still clears');
  assert.deepEqual(data,original);
});

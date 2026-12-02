const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {createStore}=require('../main.cjs');
const {makeZip}=require('./fixtures/zip-builder.cjs');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGbcAAAAASUVORK5CYII=','base64');
test('ZIP and CBZ import nested pages numerically into persistent UUID copies',async()=>{
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'quadro-archive-store-'));
  try{
    const archive=path.join(folder,'Capítulo 2.cbz'),profile=path.join(folder,'profile');
    const bytes=makeZip([{name:'pasta/10.PNG',data:png,method:8},{name:'pasta/2.png',data:png},{name:'pasta/1.png',data:png},{name:'ComicInfo.xml',data:Buffer.from('<ComicInfo/>')},{name:'__MACOSX/._cover.jpg',data:png}]);
    await fs.writeFile(archive,bytes);const store=await createStore(profile);
    const pages=await store.importPaths([archive]);
    assert.equal(pages.length,3);
    assert.deepEqual(pages.map(p=>p.name),['Capítulo 2 · pasta › 1.png','Capítulo 2 · pasta › 2.png','Capítulo 2 · pasta › 10.PNG']);
    for(const page of pages){assert.match((await store.readImage(page.id)).dataURL,/^data:image\/png;base64,/);assert.match(page.id,/^[a-f0-9-]{36}$/);}
    await fs.unlink(archive);
    const restored=await createStore(profile);assert.equal((await restored.listPages()).length,3);
    assert.equal((await restored.readImage(pages[0].id)).dataURL,'data:image/png;base64,'+png.toString('base64'));
  }finally{await fs.rm(folder,{recursive:true,force:true});}
});
test('mixed invalid archive images do not hide valid pages or prevent a loose image import',async()=>{
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'quadro-archive-mixed-'));
  try{
    const archive=path.join(folder,'Cap 1.ZIP'),loose=path.join(folder,'loose.png');
    await fs.writeFile(archive,makeZip([{name:'1.png',data:png},{name:'2.png',data:Buffer.from('not an image')},{name:'3.png',data:png,crc:0},{name:'4.png',data:png}]));
    await fs.writeFile(loose,png);const store=await createStore(path.join(folder,'profile'));
    const result=await store.importPaths([archive,loose]);
    assert.equal(result.pages.length,3);assert.equal(result.errors.length,2);
    assert.equal((await store.listPages()).length,3);
    assert.deepEqual(await fs.readFile(loose),png);
  }finally{await fs.rm(folder,{recursive:true,force:true});}
});
test('reimported chapter labels stay separate, including after restart',async()=>{
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'quadro-archive-label-'));
  try{
    const archive=path.join(folder,'Volume.cbz'),profile=path.join(folder,'profile');
    await fs.writeFile(archive,makeZip([{name:'1.png',data:png}]));
    const first=await createStore(profile);await first.importPaths([archive]);
    const store=await createStore(profile);const result=await store.importPaths([archive]);
    assert.equal(result[0].name,'Volume (2) · 1.png');
  }finally{await fs.rm(folder,{recursive:true,force:true});}
});
test('a failed catalog write does not leave hidden imported archive copies',async()=>{
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'quadro-archive-save-'));
  try{
    const archive=path.join(folder,'Capítulo.cbz'),profile=path.join(folder,'profile');
    const bytes=makeZip([{name:'1.png',data:png}]);await fs.writeFile(archive,bytes);
    const store=await createStore(profile);await fs.mkdir(path.join(profile,'catalog.json'));
    const result=await store.importPaths([archive]);
    assert.equal(result.pages.length,0);assert.equal(result.errors.length,1);
    assert.deepEqual(await store.listPages(),[]);
    assert.deepEqual(await fs.readdir(path.join(profile,'imports')),[]);
    assert.deepEqual(await fs.readFile(archive),bytes);
  }finally{await fs.rm(folder,{recursive:true,force:true});}
});
test('keeps original internal path ordering separate from pretty display names across restart',async()=>{
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'quadro-archive-sort-'));
  try{
    const archive=path.join(folder,'Chapter.cbz'),profile=path.join(folder,'profile');
    await fs.writeFile(archive,makeZip([{name:'a/1.png',data:png},{name:'a.png',data:png}]));
    const store=await createStore(profile),pages=await store.importPaths([archive]);
    assert.deepEqual(pages.map(p=>p.sortKey),['Chapter · a.png','Chapter · a/1.png']);
    const restored=await createStore(profile);
    assert.deepEqual((await restored.listPages()).map(p=>p.sortKey),pages.map(p=>p.sortKey));
  }finally{await fs.rm(folder,{recursive:true,force:true});}
});

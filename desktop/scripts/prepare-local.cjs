const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const base=path.resolve(__dirname,'../engine/local');
const revisions={'en-ROMANCE':'9d2ba69ac80c8e8453c3d9a1e2323a0e7b8ca3cd','ja-en':'1a906cfaaf7c8f4193f67f5885c082aa6dbd9d16'};
const hashes=require('./model-checksums.json');
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const runtime=path.resolve(__dirname,'../node_modules/@huggingface/transformers');
fs.mkdirSync(base,{recursive:true});
for(const file of ['transformers.min.js','ort-wasm-simd-threaded.jsep.mjs','ort-wasm-simd-threaded.jsep.wasm']) {
  fs.copyFileSync(path.join(runtime,'dist',file),path.join(base,file));
}
fs.copyFileSync(path.join(runtime,'LICENSE'),path.join(base,'LICENSE-Transformers.txt'));

async function prepare(name) {
  const repo='Xenova/opus-mt-'+name;
  const dir=path.join(base,repo);
  fs.mkdirSync(path.join(dir,'onnx'),{recursive:true});
  for (const [file,expected] of Object.entries(hashes[name])) {
    const dest=path.join(dir,file);
    if(fs.existsSync(dest) && digest(fs.readFileSync(dest))===expected) continue;
    const url='https://huggingface.co/'+repo+'/resolve/'+revisions[name]+'/'+file;
    const res=await fetch(url);
    if(!res.ok) throw Error(file+': '+res.status);
    const bytes=Buffer.from(await res.arrayBuffer());
    if(digest(bytes)!==expected) throw Error('Modelo inválido: '+file);
    fs.writeFileSync(dest,bytes);
  }
}
Promise.all(Object.keys(revisions).map(prepare)).catch(e=>{console.error(e);process.exitCode=1});

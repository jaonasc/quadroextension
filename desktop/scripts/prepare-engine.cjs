const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const root = path.resolve(__dirname, '..');
const source = path.resolve(root, '../extensao');
const target = path.join(root, 'engine');
fs.mkdirSync(target, {recursive:true});
fs.cpSync(source, target, {recursive:true});
const cv = path.join(target, 'paddleocr/opencv.js');
fs.writeFileSync(cv, zlib.gunzipSync(fs.readFileSync(cv + '.gz')));
console.log('Motor da extensão copiado para desktop/engine; extensão original preservada.');

// dist/ is ignored in a clean checkout. Ship the pinned browser bundle and
// adapt the single-crop API used by the desktop manga recognizer.
const ocr = path.join(target,'paddleocr/esearch-ocr');
fs.mkdirSync(path.join(ocr,'dist'), {recursive:true});
const bundle = require.resolve('esearch-ocr');
const output = path.join(ocr,'dist/esearch-ocr.umd.js');
fs.copyFileSync(bundle,output);
fs.copyFileSync(path.resolve(path.dirname(bundle),'../LICENSE'),path.join(ocr,'LICENSE'));
fs.appendFileSync(output,`
;(() => {
  // The Quadro sandbox waits for OpenCV before calling init. eSearch 6
  // subscribes after loading ONNX, when the one-shot event has already fired.
  const api = globalThis['esearch-ocr'];
  const init = api.init;
  api.init = options => {
    if (typeof options.cv?.Mat !== 'function') return init(options);
    const cv = Object.create(options.cv, {
      onRuntimeInitialized: { set(callback) { queueMicrotask(callback); } }
    });
    return init({...options, cv});
  };
})();
globalThis['esearch-ocr'].recognize = canvas => {
  const {width:w,height:h}=canvas;
  const img=canvas.getContext('2d').getImageData(0,0,w,h);
  return globalThis['esearch-ocr'].rec([{img,box:[[0,0],[w,0],[w,h],[0,h]]}]);
};
`);

require('./prepare-local.cjs');

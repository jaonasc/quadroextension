/* Desktop-only lettering. Keep original OCR coordinates intact for re-cleaning. */
globalThis.QuadroLettering = (() => {
  const font = size => 'bold ' + size + 'px "Segoe UI", Arial, sans-serif';
  function fit(ctx, text, rect) {
    const words = text.trim().split(/\s+/);
    let lo = 1, hi = Math.min(112, Math.floor(rect.h)), best;
    while (lo <= hi) {
      const size = (lo + hi) >> 1;
      ctx.font = font(size);
      const lines = [];
      let line = '';
      const fits = s => ctx.measureText(s).width <= rect.w - 2;
      for (const word of words) {
        const next = line ? line + ' ' + word : word;
        if (fits(next)) { line = next; continue; }
        if (line) lines.push(line);
        line = '';
        for (const ch of word) {
          if (line && !fits(line + ch)) { lines.push(line); line = ''; }
          line += ch;
        }
      }
      if (line) lines.push(line);
      const step = size * 1.2;
      if (step * lines.length <= rect.h && lines.every(fits)) {
        best = { lines, step, size };
        lo = size + 1;
      } else hi = size - 1;
    }
    return best;
  }
  function rectOf(g = {}, dx = 0, dy = 0) {
    return { x:Number(g.X ?? g.x) - dx, y:Number(g.Y ?? g.y) - dy,
      w:Number(g.width ?? g.Width), h:Number(g.height ?? g.Height) };
  }
  function localGeometry(g, x, y) {
    const r = rectOf(g, x, y);
    return { X:r.x, Y:r.y, width:r.w, height:r.h };
  }
  function overlap(a,b) {
    return a.x < b.x+b.w && b.x < a.x+a.w && a.y < b.y+b.h && b.y < a.y+a.h;
  }
  function clean(ctx, original, box, mode) {
    const r = rectOf(box.geometry);
    const {width,height} = ctx.canvas;
    const x = Math.max(0, Math.floor(r.x)-324), y = Math.max(0, Math.floor(r.y)-324);
    const w = Math.min(width, Math.ceil(r.x+r.w)+324)-x;
    const h = Math.min(height, Math.ceil(r.y+r.h)+324)-y;
    const fallback = { rect:r, color:[255,255,255], panel:true };
    if (w*h > 1800000) return fallback;
    // Bound memory by the OCR crop even for very tall webtoons.
    original.canvas.width = w;
    original.canvas.height = h;
    original.drawImage(original.source,x,y,w,h,0,0,w,h);
    const image = original.getImageData(0,0,w,h);
    const lines = box.sourceOCR?.lines?.map(l => ({geometry:localGeometry(l.geometry,x,y)}));
    const local = {target:box.target,geometry:localGeometry(box.geometry,x,y),sourceOCR:{lines}};
    const region = QuadroCleanup.balloonRegion(image,local,true);
    if (region) {
      const {rect,color,key,pixels} = region;
      for (const p of pixels) image.data.set(color,p*4);
      // Write only the mask, never restore old ink from overlapping crops.
      writeMask(ctx,image,x,y,pixels);
      rect.x += x; rect.y += y;
      return {rect,color,key:[x+key[0],y+key[1],key[2]].join('/'), panel:mode === 'white'};
    }
    if (mode === 'white') return fallback;
    const result = QuadroCleanup.repair(image,[local],QuadroInpaint.repair);
    if (!result.repairedPixels) return fallback;
    image.data.set(result.data);
    const pixels = [];
    for (let i=0;i<result.mask.length;i++) if (result.mask[i]) pixels.push(i);
    writeMask(ctx,image,x,y,pixels);
    // If the reconstruction still has strong edges, cover the OCR block.
    const rgb = [0,0,0], samples = [];
    for (let j=Math.max(y,Math.floor(r.y)); j<Math.min(height,r.y+r.h); j++)
      for (let i=Math.max(x,Math.floor(r.x)); i<Math.min(width,r.x+r.w); i++) {
        const p = ((j-y)*w+i-x)*4;
        samples.push(p);
        for(let c=0;c<3;c++) rgb[c] += image.data[p+c];
      }
    const color = rgb.map(v=>Math.round(v/samples.length));
    return {rect:r,color,panel:mode==='background' || samples.some(p=>color.some((v,c)=>Math.abs(v-image.data[p+c])>44))};
  }
  function writeMask(ctx,image,x,y,pixels) {
    const mask = new Uint8Array(image.width*image.height);
    for(const p of pixels) mask[p]=1;
    for(let row=0;row<image.height;row++) {
      const offset=row*image.width;
      let i=0;
      while(i<image.width) {
        if(!mask[offset+i]) { i++; continue; }
        const start=i++;
        while(i<image.width && mask[offset+i]) i++;
        ctx.putImageData(image,x,y,start,row,i-start,1);
      }
    }
  }
  async function render(data,boxes,mode) {
    const img = new Image();
    img.src = data;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img,0,0);
    const crop = document.createElement('canvas').getContext('2d',{willReadFrequently:true});
    crop.source = img;
    const groups = [], panels = [];
    for (const box of boxes) {
      if (!box.target?.trim()) continue;
      const r = rectOf(box.geometry);
      if (!Object.values(r).every(Number.isFinite) || r.w<=0 || r.h<=0 ||
          !overlap(r,{x:0,y:0,w:canvas.width,h:canvas.height})) throw Error('Posição de fala inválida.');
      const block = clean(ctx,crop,box,mode);
      if (block.panel) panels.push(block);
      const matches = groups.filter(g => (block.key && g.key===block.key) || overlap(g.rect,block.rect));
      if (!matches.length) groups.push({...block,text:box.target.trim()});
      else {
        const group = matches[0];
        const largest = [...matches,block].sort((a,b)=>b.rect.w*b.rect.h-a.rect.w*a.rect.h)[0];
        const text = [...matches.map(g=>g.text),box.target.trim()].join(' ');
        Object.assign(group,largest,{text});
        for(const other of matches.slice(1)) groups.splice(groups.indexOf(other),1);
      }
    }
    ctx.textAlign='center'; ctx.textBaseline='middle';
    for (const {rect:{x,y,w,h},color} of panels) {
      ctx.fillStyle=mode==='white' ? '#fff' : 'rgb('+color.join(',')+')';
      ctx.fillRect(Math.floor(x)-1,Math.floor(y)-1,Math.ceil(w)+3,Math.ceil(h)+3);
    }
    for (const {rect,color,text} of groups) {
      const bg = mode==='white' ? [255,255,255] : color;
      const {x,y,w,h}=rect;
      const layout = fit(ctx,text,rect);
      if (!layout) throw Error('Fala muito longa para a área detectada.');
      const {lines,size,step}=layout;
      ctx.font=font(size);
      ctx.fillStyle=bg[0]*.299+bg[1]*.587+bg[2]*.114>135?'#121216':'#fff';
      lines.forEach((line,i)=>ctx.fillText(line,x+w/2,y+h/2+(i-(lines.length-1)/2)*step));
    }
    const output=canvas.toDataURL('image/webp',.96);
    if(output==='data:,') throw Error('Imagem grande demais para salvar.');
    return output;
  }
  return {render,fit};
})();

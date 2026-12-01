(function(root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.QuadroOCRPolicy = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';
  // A finite inference budget. Only one tile/canvas is allocated at a time by
  // the caller. Very large scans trade some resolution for full page coverage.
  function planTiles(width, height) {
    if (!(width > 0 && height > 0) || !Number.isFinite(width + height)) return [];
    function starts(size, edge) {
      if (size <= edge) return [0];
      const count = Math.ceil((size - edge) / (edge * .8)) + 1;
      return Array.from({length: count}, (_, i) => Math.round(i * (size - edge) / (count - 1)));
    }
    let edge = 1024, xs, ys;
    do {
      xs = starts(width, edge); ys = starts(height, edge);
      if (xs.length * ys.length <= 12) break;
      edge = Math.ceil(edge * 1.25);
    } while (true);
    const tiles = [];
    for (const y of ys) for (const x of xs) {
      const w = Math.min(edge, width), h = Math.min(edge, height);
      tiles.push({x, y, width: w, height: h, scale: Math.min(1.5, 1536 / Math.max(w, h))});
    }
    return tiles;
  }
  function rect(item) {
    const xs = item.box.map(p => p[0]), ys = item.box.map(p => p[1]);
    const x = Math.min(...xs), y = Math.min(...ys);
    return {x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y};
  }
  function valid(item) {
    return item && typeof item.text === 'string' && item.text.trim() && Array.isArray(item.box) &&
      item.box.length === 4 && item.box.every(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])) &&
      rect(item).w > 0 && rect(item).h > 0;
  }
  function mapTileItems(items, tile, width, height) {
    return (items || []).filter(valid).map(item => {
      const r = rect(item);
      const edgeDistance = Math.min(r.x, r.y, tile.width * tile.scale - r.x - r.w, tile.height * tile.scale - r.y - r.h) / tile.scale;
      return {...item, text: item.text.trim(), edgeDistance,
        box: item.box.map(p => [Math.min(width, tile.x + Math.max(0, Math.min(tile.width, p[0] / tile.scale))), Math.min(height, tile.y + Math.max(0, Math.min(tile.height, p[1] / tile.scale)))])};
    }).filter(valid);
  }
  function overlaps(a, b) {
    const x = Math.max(0, Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x));
    const y = Math.max(0, Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
    const inter = x*y;
    return {coverage: inter / Math.min(a.w*a.h,b.w*b.h), iou: inter / (a.w*a.h+b.w*b.h-inter)};
  }
  function normalized(text) { return text.replace(/\s+/g,''); }
  function deduplicate(items) {
    const out = [];
    const ranked = (items || []).filter(valid).slice().sort((a,b) =>
      (b.edgeDistance || 0) - (a.edgeDistance || 0) || (b.score || 0) - (a.score || 0) || b.text.length - a.text.length);
    for (const item of ranked) {
      const a = rect(item);
      if (out.some(kept => {
        const b = rect(kept), overlap = overlaps(a,b);
        const ta = normalized(item.text), tb = normalized(kept.text);
        const related = ta === tb || ta.includes(tb) || tb.includes(ta);
        // Two passes can disagree about a glyph even when they cover the same
        // ink. Near-identical geometry is stronger evidence than text equality;
        // neighboring repeated SFX have no intersection and stay independent.
        const sameInk = overlap.iou >= .85 && Math.min(a.w,b.w)/Math.max(a.w,b.w)>=.8 && Math.min(a.h,b.h)/Math.max(a.h,b.h)>=.8;
        return sameInk || (related && overlap.coverage >= .8 && (overlap.iou >= .55 || ta === tb));
      })) continue;
      out.push(item);
    }
    return out;
  }
  function makeGroup(items, lang) {
    const rs = items.map(rect);
    const x = Math.min(...rs.map(r=>r.x)), y = Math.min(...rs.map(r=>r.y));
    const right = Math.max(...rs.map(r=>r.x+r.w)), bottom = Math.max(...rs.map(r=>r.y+r.h));
    const text = items.map(i=>i.text).join(['ja','zh','th'].includes(lang) ? '' : ' ');
    return {text, box:[[x,y],[right,y],[right,bottom],[x,bottom]], sourceOCR:{text, lines:items.map((item,i)=>({
      text:item.text, geometry:{X:rs[i].x,Y:rs[i].y,width:rs[i].w,height:rs[i].h}
    }))}};
  }
  function mergeMangaItems(items, lang, xSpacing, ySpacing) {
    const clean = deduplicate(items), groups = [];
    const xGap = Math.max(0, Number.isFinite(xSpacing) ? xSpacing : 15);
    const yGap = Math.max(0, Number.isFinite(ySpacing) ? ySpacing : 15);
    const vertical = item => { const r=rect(item); return (lang==='ja'||lang==='zh'||lang==='auto') && r.h>r.w*1.3; };
    const gap = (a,size,b,other) => Math.max(0, Math.max(a,b)-Math.min(a+size,b+other));
    function close(a,b) {
      if (vertical(a)!==vertical(b)) return false;
      const ar=rect(a), br=rect(b);
      const ox=Math.max(0,Math.min(ar.x+ar.w,br.x+br.w)-Math.max(ar.x,br.x))/Math.min(ar.w,br.w);
      const oy=Math.max(0,Math.min(ar.y+ar.h,br.y+br.h)-Math.max(ar.y,br.y))/Math.min(ar.h,br.h);
      const gx=gap(ar.x,ar.w,br.x,br.w), gy=gap(ar.y,ar.h,br.y,br.h);
      return vertical(a) ? (ox>=.6&&gy<=yGap)||(oy>=.5&&gx<=Math.min(xGap,Math.min(ar.w,br.w)*1.6)) :
        (oy>=.6&&gx<=xGap)||(ox>=.6&&gy<=Math.min(yGap,Math.min(ar.h,br.h)));
    }
    for (const item of clean) {
      const linked = groups.filter(group=>group.some(other=>close(item,other)));
      if (!linked.length) groups.push([item]);
      else {
        linked[0].push(item);
        for (const group of linked.slice(1)) { linked[0].push(...group); groups.splice(groups.indexOf(group),1); }
      }
    }
    const merged = groups.map(group=>{
      if (vertical(group[0])) {
        // Assign fragments to columns before sorting: an x-only comparator
        // reverses top/bottom fragments when a detector jitters by a pixel.
        const columns=[];
        for (const item of group.slice().sort((a,b)=>rect(b).x-rect(a).x)) {
          const r=rect(item);
          const col=columns.find(c=>Math.abs(c.x-r.x)<=Math.min(c.w,r.w)*.5);
          if (col) col.items.push(item); else columns.push({x:r.x,w:r.w,items:[item]});
        }
        group=columns.sort((a,b)=>b.x-a.x).flatMap(c=>c.items.sort((a,b)=>rect(a).y-rect(b).y));
      } else group.sort((a,b)=>{const ar=rect(a),br=rect(b);return Math.abs(ar.y-br.y)<Math.min(ar.h,br.h)*.5?ar.x-br.x:ar.y-br.y;});
      return makeGroup(group,lang);
    });
    return merged.sort((a,b)=>{
      const ar=rect(a),br=rect(b);
      return Math.abs(ar.y-br.y)<Math.min(ar.h,br.h)*.5 ? (lang==='ja'?br.x-ar.x:ar.x-br.x) : ar.y-br.y;
    });
  }
  return {planTiles, mapTileItems, deduplicate, mergeMangaItems};
});

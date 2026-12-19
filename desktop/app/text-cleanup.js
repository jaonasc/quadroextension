/* Desktop balloon cleanup. Keep the shared texture repair for complex art,
 * but fully clear uniform balloons before drawing the Portuguese lettering. */
(function(root){
  'use strict';
  const median=values=>{values.sort((a,b)=>a-b);return values[Math.floor(values.length/2)];};
  function balloonRegion(image,box,layout=false){
    const w=image.width,h=image.height,source=image.data,g=box.geometry||{};
    const x=Number(g.X??g.x),y=Number(g.Y??g.y),bw=Number(g.width??g.Width),bh=Number(g.height??g.Height);
    if(![x,y,bw,bh].every(Number.isFinite)||bw<=0||bh<=0)return null;
    const heights=(box.sourceOCR?.lines||[]).map(line=>Number(line.geometry?.height??line.geometry?.Height)).filter(value=>value>0&&Number.isFinite(value));
    const lineHeight=heights.length?median(heights):Math.min(bh,24);
    const pad=Math.min(6,Math.max(3,Math.round(lineHeight*0.1)));
    const work={left:Math.max(0,Math.floor(x-pad)),top:Math.max(0,Math.floor(y-pad)),right:Math.min(w,Math.ceil(x+bw+pad)),bottom:Math.min(h,Math.ceil(y+bh+pad))};
    const margin=layout?320:Math.min(160,Math.max(16,Math.ceil(lineHeight*4),Math.ceil(bw*0.5)));
    const left=Math.max(0,Math.floor(x-margin)),top=Math.max(0,Math.floor(y-margin));
    const right=Math.min(w,Math.ceil(x+bw+margin)),bottom=Math.min(h,Math.ceil(y+bh+margin));
    const rw=right-left,rh=bottom-top,size=rw*rh;
    if(rw<=0||rh<=0||size>1000000)return null;
    // Sample around the entire paragraph. Per-line rings cut through the
    // neighbouring outlined letters and cannot reliably identify the balloon.
    const samplePad=Math.min(16,Math.max(6,Math.ceil(lineHeight)));
    const histogram=new Map();
    for(let yy=Math.max(0,Math.floor(y-samplePad));yy<Math.min(h,Math.ceil(y+bh+samplePad));yy++)
      for(let xx=Math.max(0,Math.floor(x-samplePad));xx<Math.min(w,Math.ceil(x+bw+samplePad));xx++){
        if(xx>=x&&xx<x+bw&&yy>=y&&yy<y+bh)continue;
        const p=(yy*w+xx)*4;if(source[p+3]<245)continue;
        const key=(source[p]>>4)*256+(source[p+1]>>4)*16+(source[p+2]>>4);
        if(!histogram.has(key))histogram.set(key,[]);
        histogram.get(key).push([source[p],source[p+1],source[p+2]]);
      }
    const samples=[...histogram.values()].sort((a,b)=>b.length-a.length)[0];
    if(!samples||samples.length<12)return null;
    const color=[0,1,2].map(c=>median(samples.map(pixel=>pixel[c])));
    const bg=new Uint8Array(size),seen=new Uint8Array(size),queue=new Int32Array(size);
    for(let yy=0;yy<rh;yy++)for(let xx=0;xx<rw;xx++){
      const p=((yy+top)*w+xx+left)*4;
      if(source[p+3]>245&&color.every((value,c)=>Math.abs(source[p+c]-value)<=8))bg[yy*rw+xx]=1;
    }
    const visit=(p,flags,tail)=>{if(p>=0&&p<size&&!flags[p]){flags[p]=1;queue[tail++]=p;}return tail;};
    let best=null;
    for(let seed=0;seed<size;seed++){
      if(!bg[seed]||seen[seed])continue;
      let head=0,tail=1,overlap=0,artificial=false;const edges=[false,false,false,false];
      queue[0]=seed;seen[seed]=1;
      while(head<tail){
        const p=queue[head++],xx=p%rw,yy=Math.floor(p/rw),gx=xx+left,gy=yy+top;
        if(gx>=work.left&&gx<work.right&&gy>=work.top&&gy<work.bottom)overlap++;
        if(xx===0){edges[0]=true;if(left>0)artificial=true;}
        if(xx===rw-1){edges[1]=true;if(right<w)artificial=true;}
        if(yy===0){edges[2]=true;if(top>0)artificial=true;}
        if(yy===rh-1){edges[3]=true;if(bottom<h)artificial=true;}
        for(const q of [xx>0?p-1:-1,xx<rw-1?p+1:-1,yy>0?p-rw:-1,yy<rh-1?p+rw:-1])
          if(q>=0&&bg[q]&&!seen[q])tail=visit(q,seen,tail);
      }
      const workArea=(work.right-work.left)*(work.bottom-work.top);
      if(artificial||overlap<workArea*0.02||tail<Math.max(40,workArea*0.12))continue;
      // A thin gradient strip crossing the raster is not a uniform balloon.
      if(((edges[0]&&edges[1])||(edges[2]&&edges[3]))&&tail<size*0.65)continue;
      if(!best||overlap>best.overlap)best={pixels:queue.slice(0,tail),overlap};
    }
    if(!best)return null;
    // Dense outlined glyphs can be joined to an edge by compression noise.
    // Reconstruct the convex interior from the background's extreme points;
    // this uses the balloon boundary rather than those foreground connections.
    const rowMin=new Int32Array(rh).fill(rw),rowMax=new Int32Array(rh).fill(-1);
    for(const p of best.pixels){const xx=p%rw,yy=Math.floor(p/rw);rowMin[yy]=Math.min(rowMin[yy],xx);rowMax[yy]=Math.max(rowMax[yy],xx);}
    const points=[];
    for(let yy=0;yy<rh;yy++)if(rowMax[yy]>=0){points.push([rowMin[yy],yy]);if(rowMax[yy]!==rowMin[yy])points.push([rowMax[yy],yy]);}
    points.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
    const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
    const half=values=>{const result=[];for(const point of values){while(result.length>1&&cross(result.at(-2),result.at(-1),point)<=0)result.pop();result.push(point);}return result;};
    const lower=half(points),upper=half([...points].reverse());
    const hull=lower.slice(0,-1).concat(upper.slice(0,-1));
    if(hull.length<3)return null;
    const safelyInside=(xx,yy)=>hull.every((a,i)=>{
      const b=hull[(i+1)%hull.length];
      return cross(a,b,[xx,yy])>Math.hypot(b[0]-a[0],b[1]-a[1])*1.25;
    });
    const interior=new Uint8Array(size),outside=new Uint8Array(size);
    for(const p of best.pixels)interior[p]=1;
    // Fill holes enclosed by the connected balloon background. The outline is
    // reachable from outside and remains intact; glyphs inside are not.
    let head=0,tail=0;
    const seedOutside=p=>{if(!interior[p]&&!outside[p])tail=visit(p,outside,tail);};
    for(let xx=0;xx<rw;xx++){seedOutside(xx);seedOutside((rh-1)*rw+xx);}
    for(let yy=0;yy<rh;yy++){seedOutside(yy*rw);seedOutside(yy*rw+rw-1);}
    while(head<tail){
      const p=queue[head++],xx=p%rw,yy=Math.floor(p/rw);
      for(const q of [xx>0?p-1:-1,xx<rw-1?p+1:-1,yy>0?p-rw:-1,yy<rh-1?p+rw:-1])
        if(q>=0&&!interior[q]&&!outside[q])tail=visit(q,outside,tail);
    }
    // A convex hull can bridge a wide indentation containing exterior art.
    // Only reconstruct narrow foreground chains; retain an entire connected
    // group if its thickness exceeds the expected lettering stroke width.
    seen.fill(0);
    let candidates=0;
    for(let yy=1;yy<rh-1;yy++)for(let xx=1;xx<rw-1;xx++){
      const p=yy*rw+xx;
      if(outside[p]&&!bg[p]&&safelyInside(xx,yy)){seen[p]=1;candidates++;}
    }
    if(candidates){
      const strokeLimit=Math.min(size,Math.ceil(lineHeight*0.4));
      const distance=new Uint32Array(size).fill(strokeLimit+1);
      head=0;tail=0;
      // Include disconnected matching background, such as white glyph centers.
      for(let p=0;p<size;p++)if(bg[p]){distance[p]=0;queue[tail++]=p;}
      while(head<tail){
        const p=queue[head++];
        if(distance[p]>=strokeLimit)continue;
        const xx=p%rw,yy=Math.floor(p/rw),next=distance[p]+1;
        for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
          const nx=xx+dx,ny=yy+dy,q=ny*rw+nx;
          if(nx<0||nx>=rw||ny<0||ny>=rh||distance[q]<=next)continue;
          distance[q]=next;queue[tail++]=q;
        }
      }
      for(let seed=0;seed<size;seed++){
        if(seen[seed]!==1)continue;
        head=0;tail=1;queue[0]=seed;seen[seed]=2;
        let broad=false;
        while(head<tail){
          const p=queue[head++],xx=p%rw,yy=Math.floor(p/rw);
          if(distance[p]>strokeLimit)broad=true;
          for(const q of [xx>0?p-1:-1,xx<rw-1?p+1:-1,yy>0?p-rw:-1,yy<rh-1?p+rw:-1])
            if(q>=0&&seen[q]===1){seen[q]=2;queue[tail++]=q;}
        }
        if(broad)for(let i=0;i<tail;i++)seen[queue[i]]=3;
      }
    }
    const pixels=[];
    for(let gy=work.top;gy<work.bottom;gy++)for(let gx=work.left;gx<work.right;gx++){
      const xx=gx-left,yy=gy-top,p=yy*rw+xx;
      if(xx<=0||yy<=0||xx>=rw-1||yy>=rh-1)continue;
      if(seen[p]===3)continue;
      const holeInterior=!outside[p]&&![p-1,p+1,p-rw,p+rw].some(q=>outside[q]);
      if(!holeInterior&&!safelyInside(xx,yy))continue;
      pixels.push(gy*w+gx);
    }
    if(pixels.length<(work.right-work.left)*(work.bottom-work.top)*0.5)return null;
    if(!layout)return {pixels,color};
    // Do not infer a speech balloon from the page background.
    const rows=[];
    for(let yy=0;yy<rh;yy++)if(rowMax[yy]>=0)rows.push(yy);
    if(!rows.length||!rows[0]||rows.at(-1)===rh-1||rowMin.includes(0)||rowMax.includes(rw-1))return null;
    const cx=Math.floor(x+bw/2)-left,cy=Math.floor(y+bh/2)-top;
    // Largest enclosed rectangle containing the OCR center. Each histogram
    // bar is the vertical run of safe pixels ending on this scanline.
    const heightsAt=new Int32Array(rw);
    let rect=null,score=0;
    for(const yy of rows){
      const stack=[];
      for(let xx=0;xx<=rw;xx++){
        const p=yy*rw+xx;
        const inside=xx<rw&&!outside[p]&&seen[p]!==3;
        const height=inside?heightsAt[xx]+1:0;
        if(xx<rw)heightsAt[xx]=height;
        let start=xx;
        while(stack.length&&stack.at(-1).height>height){
          const bar=stack.pop();
          start=bar.start;
          const y0=yy+1-bar.height;
          if(cx<start||cx>=xx||cy<y0||cy>yy)continue;
          const width=xx-start-6,height=bar.height-6;
          if(width<10||height<10||width*height<=score)continue;
          score=width*height;
          rect={x:left+start+3,y:top+y0+3,w:width,h:height};
        }
        if(height&&stack.at(-1)?.height!==height)stack.push({start,height});
      }
    }
    if(!rect || rect.w*rect.h>Math.max(150000,bw*bh*50))return null;
    // Include enclosed ink missed at the edges of a tight OCR detection.
    for(const yy of rows)for(let xx=rowMin[yy];xx<=rowMax[yy];xx++){
      const p=yy*rw+xx;
      if(!outside[p]&&!interior[p]&&
         xx+left>=x-lineHeight&&xx+left<x+bw+lineHeight&&
         yy+top>=y-lineHeight&&yy+top<y+bh+lineHeight)pixels.push((top+yy)*w+left+xx);
    }
    return {pixels,color,rect,key:[left+rowMin[rows[0]],top+rows[0],best.pixels.length]};
  }
  function repair(image,boxes,fallback){
    const w=image.width,h=image.height;
    if(!Number.isInteger(w)||!Number.isInteger(h)||w<=0||h<=0||w*h>20000000)
      return {skipped:true,repairedPixels:0};
    const source=image.data,regions=[],complex=[],balloons=[];
    let area=0;
    for(const box of boxes||[]){
      if(!box.target)continue;
      const balloon=balloonRegion(image,box);
      if(balloon){balloons.push(balloon);continue;}
      const lines=box.sourceOCR?.lines?.length?box.sourceOCR.lines:[{geometry:box.geometry}];
      const remaining=[];
      for(const line of lines){
        const g=line.geometry||{};
        const x=Number(g.X??g.x),y=Number(g.Y??g.y),lw=Number(g.width??g.Width),lh=Number(g.height??g.Height);
        if(![x,y,lw,lh].every(Number.isFinite)||lw<=0||lh<=0)continue;
        // Recover fringes just outside a tight OCR rectangle as well.
        const pad=Math.min(8,Math.max(3,Math.ceil(Math.min(lw,lh)*0.15)));
        const left=Math.max(0,Math.floor(x-pad)),top=Math.max(0,Math.floor(y-pad));
        const right=Math.min(w,Math.ceil(x+lw+pad)),bottom=Math.min(h,Math.ceil(y+lh+pad));
        const rw=right-left,rh=bottom-top;
        if(rw<=0||rh<=0||rw*rh>500000||area+rw*rh>6000000){remaining.push(line);continue;}
        area+=rw*rh;
        const ring=[];
        // The outer two pixels represent the background, not the glyphs.
        for(let yy=top;yy<bottom;yy++)for(let xx=left;xx<right;xx++){
          if(xx>=left+2&&xx<right-2&&yy>=top+2&&yy<bottom-2)continue;
          const p=(yy*w+xx)*4;
          if(source[p+3]>245)ring.push([source[p],source[p+1],source[p+2]]);
        }
        if(ring.length<12){remaining.push(line);continue;}
        const color=[0,1,2].map(c=>median(ring.map(pixel=>pixel[c])));
        const distance=pixel=>Math.max(...color.map((v,c)=>Math.abs(v-pixel[c])));
        const uniform=ring.filter(pixel=>distance(pixel)<=8).length/ring.length;
        if(uniform<0.82){remaining.push(line);continue;}
        const ink=new Uint8Array(rw*rh),edges=new Uint8Array(rw*rh),protect=new Uint8Array(rw*rh),queue=[];
        let inkCount=0;
        for(let yy=0;yy<rh;yy++)for(let xx=0;xx<rw;xx++){
          const p=((yy+top)*w+xx+left)*4,index=yy*rw+xx;
          const delta=Math.max(...color.map((v,c)=>Math.abs(source[p+c]-v)));
          if(delta>12){ink[index]=1;inkCount++;}
          // Border protection includes faint ink; glyph density uses the
          // stronger threshold so JPEG noise does not classify a balloon as art.
          if(delta>4)edges[index]=1;
          if(edges[index]&&(xx===0||yy===0||xx===rw-1||yy===rh-1)){
            protect[index]=1;queue.push(index);
          }
        }
        // A dense rectangle probably includes an illustration or wrong OCR box.
        if(inkCount>rw*rh*0.6){remaining.push(line);continue;}
        // Retain border-connected strokes rather than painting over balloon art.
        for(let head=0;head<queue.length;head++){
          const p=queue[head],px=p%rw,py=Math.floor(p/rw);
          for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
            const xx=px+dx,yy=py+dy,q=yy*rw+xx;
            if(xx>=0&&xx<rw&&yy>=0&&yy<rh&&edges[q]&&!protect[q]){protect[q]=1;queue.push(q);}
          }
        }
        const safe=protect.slice();
        // Preserve anti-aliasing around retained art too.
        for(const p of queue){
          const px=p%rw,py=Math.floor(p/rw);
          for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
            const xx=px+dx,yy=py+dy;
            if(xx>=0&&xx<rw&&yy>=0&&yy<rh)safe[yy*rw+xx]=1;
          }
        }
        regions.push({left,top,rw,rh,color,protect:safe});
      }
      if(remaining.length)complex.push({...box,sourceOCR:{...box.sourceOCR,lines:remaining}});
    }
    const base=complex.length&&fallback?fallback(image,complex):null;
    const result=base&&!base.skipped?base:{data:new Uint8ClampedArray(source),mask:new Uint8Array(w*h),repairedPixels:0};
    for(const balloon of balloons)for(const pixel of balloon.pixels){
      const p=pixel*4;
      if(balloon.color.some((value,c)=>result.data[p+c]!==value)){
        for(let c=0;c<3;c++)result.data[p+c]=balloon.color[c];
        if(!result.mask[pixel])result.repairedPixels++;
        result.mask[pixel]=1;
      }
    }
    for(const r of regions)for(let yy=0;yy<r.rh;yy++)for(let xx=0;xx<r.rw;xx++){
      if(r.protect[yy*r.rw+xx])continue;
      const pixel=(yy+r.top)*w+xx+r.left,p=pixel*4;
      if(source[p+3]===0)continue;
      if(r.color.some((v,c)=>result.data[p+c]!==v)){
        for(let c=0;c<3;c++)result.data[p+c]=r.color[c];
        if(!result.mask[pixel])result.repairedPixels++;
        result.mask[pixel]=1;
      }
    }
    return result;
  }
  root.QuadroCleanup={repair,balloonRegion};
  if(typeof root.repairLocalTextPixels==='function'){
    const original=root.repairLocalTextPixels;
    root.repairLocalTextPixels=function(ctx,boxes){
      if(!['inpaint','white','background'].includes(root.textRepairMode))return original(ctx,boxes);
      const w=ctx.canvas.width,h=ctx.canvas.height;
      if(w<=0||h<=0||w*h>20000000)return;
      const image=ctx.getImageData(0,0,w,h);
      const result=repair(image,boxes,root.QuadroInpaint?.repair);
      if(result.repairedPixels){image.data.set(result.data);ctx.putImageData(image,0,0);}
    };
  }
})(globalThis);

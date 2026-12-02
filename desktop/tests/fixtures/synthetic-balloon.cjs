/* Procedural regression image: no external images, fonts, OCR, or private data. */
module.exports=function syntheticBalloon(){
  const width=240,height=200,data=new Uint8ClampedArray(width*height*4);
  const outline=[];
  const pixel=(x,y,value)=>data.set([value,value,value,255],(y*width+x)*4);
  // An ellipse with a dark outline, surrounded by deterministic hatching.
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const radius=((x-120)/112)**2+((y-100)/84)**2;
    if(radius>=0.92&&radius<=1)outline.push(y*width+x);
    pixel(x,y,radius<0.92?255:radius<=1?20:((x+2*y)%17<3?65:185));
  }
  const safeRect={left:40,top:50,right:200,bottom:150};
  const workRect={left:27,top:41,right:213,bottom:159};
  const ink=[];
  // Dense outlined pseudo-glyphs have pale centers and antialiased fringes.
  // These geometric marks contain no text copied from an external source.
  for(let row=0;row<5;row++)for(let col=0;col<14;col++){
    const left=42+col*11,top=52+row*19;
    for(let dy=0;dy<15;dy++)for(let dx=0;dx<9;dx++){
      const edge=Math.min(dx,8-dx,dy,14-dy);
      const value=edge===0?237:edge<3?24:255;
      if(value===255)continue;
      const x=left+dx,y=top+dy;
      pixel(x,y,value);ink.push(y*width+x);
    }
  }
  // A narrow noise chain joins a glyph to the outline, like scanning artifacts.
  for(let x=13;x<43;x++){pixel(x,99,24);if(x>=safeRect.left)ink.push(99*width+x);}
  const box={target:'Olá, este é um teste.',geometry:{X:30,Y:44,width:180,height:112},
    sourceOCR:{lines:Array.from({length:5},(_,row)=>({geometry:{X:40,Y:50+row*19,width:160,height:17}}))}};
  return {width,height,box,data,safeRect,workRect,ink,outline};
};

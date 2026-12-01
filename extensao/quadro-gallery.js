/* Content-side inventory and queue: it stays alive when the popup closes. */
globalThis.QuadroGallery = (() => {
  const ids = new WeakMap(), entries = new Map(), originals = new WeakMap();
  const thumbnails=new WeakMap(),thumbnailSources=new WeakMap();
  const emptyThumbnail='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j7ioAAAAASUVORK5CYII=';
  let sequence = 0, running = false, stopped = false, queue = [], current = null, drain = Promise.resolve();
  let toastHost, toastTimer;
  let contextTarget=null;
  let readerBatch=null,readerSequence=0,readerOpening=null;
  document.addEventListener('contextmenu',event=>{
    const target=event.composedPath?.().find(el=>el?.tagName==='IMG') || event.target?.closest?.('img');
    contextTarget=target ? {img:target,time:Date.now()} : null;
  },true);
  function toast(text) {
    if(!document.body) return;
    if(toastHost)toastHost.remove();
    toastHost=document.createElement('div');
    toastHost.style.cssText='all:initial;position:fixed;bottom:24px;right:24px;z-index:2147483647;max-width:360px;';
    const shadow=toastHost.attachShadow({mode:'closed'}),box=document.createElement('div');
    box.style.cssText='font:13px/1.6 system-ui,sans-serif;background:#19151f;color:#f2edf9;border:1px solid #ad91e9;border-radius:12px;padding:15px 20px;box-shadow:0 10px 35px #0006;';
    box.setAttribute('role','status');box.textContent='Quadro · '+text;shadow.append(box);document.body.append(toastHost);clearTimeout(toastTimer);toastTimer=setTimeout(()=>toastHost?.remove(),7000);
  }
  const attributes = ['src','srcset','sizes','loading'];
  function snapshot(el, names) { return names.map(name => [name,el.getAttribute(name)]); }
  function putBack(el, attrs) { for(const [name,value] of attrs) { if(value === null) el.removeAttribute(name); else el.setAttribute(name,value); } }
  function remember(img) {
    if (!originals.has(img)) originals.set(img,{attrs:snapshot(img,attributes),sources:Array.from(img.closest('picture')?.querySelectorAll('source') || [],el=>({el,attrs:snapshot(el,['srcset','sizes'])}))});
  }
  function invalidateReader(img){
    if(readerBatch?.pages.some(page=>page.id===ids.get(img))){readerBatch.revision++;readerBatch.sessionId=null;}
  }
  function replace(img, dataURL) {
    remember(img);
    invalidateReader(img);
    if(!img.hasAttribute('original-src')) img.setAttribute('original-src',source(img));
    img.removeAttribute('srcset'); img.removeAttribute('sizes');
    img.closest('picture')?.querySelectorAll('source').forEach(el=>{el.removeAttribute('srcset');});
    img.src = dataURL;
    img.setAttribute('target-src',dataURL);
    thumbnail(img,dataURL);
    const item=entries.get(ids.get(img));if(item && item.status!=='working') {item.status='done';item.error='';}
  }
  function thumbnail(img,dataURL){
    if(!/^data:image\//.test(dataURL||'')||thumbnailSources.get(img)===dataURL)return;
    thumbnailSources.set(img,dataURL);
    const image=new Image();
    image.onload=()=>{
      if(thumbnailSources.get(img)!==dataURL||!image.naturalWidth)return;
      try{
        const w=image.naturalWidth,h=Math.min(image.naturalHeight,w*1.5),canvas=document.createElement('canvas');
        canvas.width=160;canvas.height=Math.max(1,Math.round(h*160/w));
        canvas.getContext('2d').drawImage(image,0,0,w,h,0,0,canvas.width,canvas.height);
        thumbnails.set(img,canvas.toDataURL('image/jpeg',0.72));
      }catch{ /* A source URL remains available if a preview cannot be made. */ }
    };
    image.src=dataURL;
  }
  function restore(img) {
    const saved = originals.get(img); if(!saved) return;
    invalidateReader(img);
    putBack(img,saved.attrs); saved.sources.forEach(({el,attrs})=>putBack(el,attrs));
    const item=entries.get(ids.get(img)); if(item) { item.status='idle'; item.error=''; }
    // Keep original/target attributes so the native context menu can toggle again.
  }
  function source(img) {
    const original=img.getAttribute('original-src');
    if(original) return original;
    const lazy=img.getAttribute('data-src') || img.getAttribute('data-original') || img.getAttribute('data-lazy-src');
    const candidate = lazy && (!img.complete || img.naturalWidth < 80) ? lazy : img.currentSrc || img.getAttribute('src') || lazy;
    try { const url=new URL(candidate || '',document.baseURI); return candidate && /^(https?:|data:image\/|blob:)/i.test(url.href) ? url.href : ''; } catch { return ''; }
  }
  function list() {
    const found=[];
    for(const img of document.images) {
      const src=source(img); if(!src) continue;
      if(!thumbnailSources.has(img))thumbnail(img,src);
      let id=ids.get(img); if(!id) {id=`quadro-${++sequence}`;ids.set(img,id);}
      let item=entries.get(id);
      if(!item || (item.src!==src && !['queued','working'].includes(item.status))) {item={id,img,src,status:img.getAttribute('target-src')===img.src?'done':'idle',error:''};entries.set(id,item);}
      found.push({id,src:item.src,preview:thumbnails.get(img)||item.src,width:img.naturalWidth || img.width || 0,height:img.naturalHeight || img.height || 0,alt:img.alt || '',status:item.status,error:item.error});
    }
    return found;
  }
  function contextMenu(action,info={}) {
    try {
      let img;
      if(info.targetElementId!=null) {
        try {const target=globalThis.browser?.menus?.getTargetElement(info.targetElementId);if(target?.tagName==='IMG' && target.isConnected)img=target;}catch{}
      }
      const matches=el=>[el.currentSrc,el.src,source(el),el.getAttribute('original-src'),el.getAttribute('target-src'),el.getAttribute('data-src'),el.getAttribute('data-original'),el.getAttribute('data-lazy-src')].some(src=>{
        try{return src && new URL(src,document.baseURI).href===info.srcUrl;}catch{return false;}
      });
      if(!img && contextTarget?.img.isConnected && Date.now()-contextTarget.time<60000 && (!info.srcUrl || matches(contextTarget.img)))img=contextTarget.img;
      if(!img)img=Array.from(document.images).find(matches);
      if(!img)throw Error('Imagem não encontrada. Atualize a página e tente novamente.');
      list();const item=entries.get(ids.get(img));
      if(!item)throw Error('Imagem não disponível para tradução.');
      if(action==='translate') {
        if(item.status==='done')toast('Esta imagem já está traduzida.');
        else if(['working','queued'].includes(item.status))toast('Esta imagem já está na fila de tradução.');
        enqueue([item.id]);
      } else if(action==='alter') {
        if(['working','queued'].includes(item.status))throw Error('Aguarde a tradução terminar antes de alternar.');
        const translated=img.getAttribute('target-src');
        if(!translated)throw Error('Traduza esta imagem antes de alternar.');
        if(img.src===translated)restore(img);else replace(img,translated);
        toast('Imagem alternada.');
      }
      return {ok:true,id:item.id};
    }catch(e){const error=e.message || 'Falha ao selecionar a imagem.';toast(error);return {ok:false,error};}
  }
  async function prepare(item) {
    const img=item.img;
    if(!img.isConnected) throw Error('A imagem foi removida do site. Atualize a galeria.');
    remember(img);
    if(img.currentSrc!==item.src && img.src!==item.src) { img.removeAttribute('srcset');img.closest('picture')?.querySelectorAll('source').forEach(el=>el.removeAttribute('srcset'));img.src=item.src; }
    if(!img.complete || !img.naturalWidth) await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{cleanup();reject(Error('A imagem não carregou. Role a página até ela e tente de novo.'));},20000);
      function cleanup(){clearTimeout(timer);img.removeEventListener('load',ok);img.removeEventListener('error',fail);}
      function ok(){cleanup();resolve();} function fail(){cleanup();reject(Error('Não foi possível carregar a imagem.'));}
      img.addEventListener('load',ok,{once:true});img.addEventListener('error',fail,{once:true});
    });
  }
  async function process() {
    if(running) return; running=true; stopped=false;
    try {
      await (globalThis.QuadroSettingsReady || Promise.resolve());
      while(queue.length && !stopped) {
        const item=entries.get(queue.shift()); if(!item) continue;
        current=item;item.status='working';item.error='';
        try {
          await prepare(item);
          const result=await ajax(item.src,item.img,true,true);
          if(result===false) throw Error('Não foi possível traduzir esta imagem.');
          item.status='done';
          toast('Imagem traduzida com sucesso.');
        } catch(e) {item.status='error';item.error=e.message || 'Falha ao traduzir.';toast(item.error);}
        finally {current=null;}
      }
    } finally {running=false;}
  }
  function chooseReader(selected,inventory=list()) {
    const chosen=new Set(selected);
    const batch=inventory.filter(item=>chosen.has(item.id));
    if(batch.length>=2 && !(readerBatch?.pages.length===batch.length&&batch.every((item,index)=>readerBatch.pages[index].id===item.id&&readerBatch.pages[index].src===item.src)))readerBatch={id:++readerSequence,revision:0,pages:batch.map(item=>({id:item.id,src:item.src})),sessionId:null};
  }
  function selectReader(selected){chooseReader(selected);return state();}
  function translateVisible(){
    list();let best=null,bestScore=0;
    for(const item of entries.values()){
      const img=item.img;if(!img.isConnected)continue;
      const style=getComputedStyle(img);if(style.display==='none'||style.visibility==='hidden'||(style.opacity!==''&&Number(style.opacity)===0))continue;
      const r=img.getBoundingClientRect(),w=Math.max(0,Math.min(innerWidth,r.right)-Math.max(0,r.left)),h=Math.max(0,Math.min(innerHeight,r.bottom)-Math.max(0,r.top));
      if(w<40||h<40)continue;
      const score=w*h;if(score>bestScore){best=item;bestScore=score;}
    }
    if(!best){toast('Nenhuma imagem visível para traduzir. Role até uma página da HQ.');return {ok:false,error:'Nenhuma imagem visível para traduzir.'};}
    if(best.status==='done')toast('Esta imagem já está traduzida.');
    else enqueue([best.id]);
    return {ok:true,id:best.id};
  }
  function enqueue(selected) {
    const inventory=list();
    chooseReader(selected,inventory);
    let added=0;
    for(const id of selected) {const item=entries.get(id);if(!item || ['working','queued','done'].includes(item.status)) continue;item.status='queued';item.error='';queue.push(id);added++;}
    if(added) {stopped=false;toast('Tradução iniciada. Acompanhe a fila no menu da extensão.');}
    if(!running) drain=process();
    return state();
  }
  function readerState(){
    const pages=readerBatch?.pages||[];
    const done=pages.filter(page=>{const item=entries.get(page.id);return item?.src===page.src&&item.status==='done'&&/^data:image\/(png|jpeg|webp);base64,/.test(item.img.getAttribute('target-src')||'');}).length;
    return {count:pages.length,done,working:pages.some(page=>['queued','working'].includes(entries.get(page.id)?.status)),failed:pages.filter(page=>entries.get(page.id)?.status==='error').length,ready:pages.length>=2&&done===pages.length};
  }
  function exportBatch(){
    if(!readerState().ready)throw Error('Aguarde todas as páginas do lote terminarem com sucesso antes de abrir o leitor.');
    return {title:document.title||'Minha leitura',sourceURL:location.href,batchId:readerBatch.id,revision:readerBatch.revision,pages:readerBatch.pages.map(page=>{const item=entries.get(page.id);return {id:page.id,dataURL:item.img.getAttribute('target-src'),width:item.img.naturalWidth||item.img.width,height:item.img.naturalHeight||item.img.height};})};
  }
  async function readerMessage(action,extra={}){
    const response=await chrome.runtime.sendMessage({action:'quadroReader:'+action,...extra});
    if(!response?.ok)throw Error(response?.error||'Não foi possível preparar a leitura.');
    return response;
  }
  function openReader(){
    if(readerOpening)return readerOpening;
    readerOpening=(async()=>{
      const batch=exportBatch(),currentBatch=readerBatch;let sessionId=currentBatch.sessionId,created=false;
      const unchanged=()=>readerBatch===currentBatch&&currentBatch.revision===batch.revision&&readerState().ready;
      const ensureCurrent=()=>{if(!unchanged())throw Error('O lote mudou durante a cópia. Aguarde a tradução atual e abra o leitor novamente.');};
      try{
        ensureCurrent();
        if(sessionId){
          try{await readerMessage('open',{id:sessionId});return {ok:true};}
          catch(e){if(e.message!=='Leitura não encontrada.')throw e;currentBatch.sessionId=null;sessionId=null;}
        }
        ensureCurrent();toast('Preparando suas páginas para o leitor…');
        sessionId=(await readerMessage('create',{metadata:{title:batch.title,sourceURL:batch.sourceURL,pageCount:batch.pages.length}})).id;created=true;
        ensureCurrent();
        for(let index=0;index<batch.pages.length;index++){await readerMessage('put',{id:sessionId,index,page:batch.pages[index]});ensureCurrent();}
        await readerMessage('finish',{id:sessionId});ensureCurrent();
        await readerMessage('open',{id:sessionId});
        if(unchanged())currentBatch.sessionId=sessionId;
        return {ok:true};
      }catch(e){
        if(created&&sessionId)await readerMessage('abort',{id:sessionId}).catch(()=>{});
        throw e;
      }
    })().finally(()=>{readerOpening=null;});
    return readerOpening;
  }
  function state(){const images=list().map(item=>({...item,alt:item.alt.slice(0,500),src:item.src.startsWith('data:')&&item.src.length>65536?'Imagem incorporada':item.src,preview:item.preview.startsWith('data:')&&item.preview.length>65536?emptyThumbnail:item.preview}));return {images,running,pending:queue.length,current:current?.id || null,reader:readerState()};}
  function stop(){stopped=true;for(const id of queue){const item=entries.get(id);if(item)item.status='idle';}queue=[];return state();}
  chrome.runtime.onMessage.addListener((request,sender,respond)=>{
    if(!request?.action?.startsWith('quadro:'))return;
    try {
      if(request.action==='quadro:list')respond(state());
      else if(request.action==='quadro:translate-visible')respond(translateVisible());
      else if(request.action==='quadro:reader-select')respond(selectReader(request.ids||[]));
      else if(request.action==='quadro:open-reader'){openReader().then(respond,e=>respond({error:e.message}));return true;}
      else if(request.action==='quadro:translate')respond(enqueue(request.ids || []));
      else if(request.action==='quadro:stop')respond(stop());
      else if(request.action==='quadro:restore') {for(const id of request.ids || []) {const item=entries.get(id);if(item && !['queued','working'].includes(item.status))restore(item.img);}respond(state());}
      else if(request.action==='quadro:locate') {entries.get(request.id)?.img.scrollIntoView({behavior:'smooth',block:'center'});respond({ok:true});}
    } catch(e){respond({error:e.message});}
  });
  return {list,replace,restore,remember,enqueue,state,stop,contextMenu,selectReader,translateVisible,exportBatch,openReader,idle:()=>drain};
})();

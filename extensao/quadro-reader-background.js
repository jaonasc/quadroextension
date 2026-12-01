/* Local reader protocol. No images or chapter text leave the extension. */
(() => {
  const store=new QuadroReaderStore();
  const api=globalThis.browser||chrome;
  const readerURL=api.runtime.getURL('reader.html');
  api.runtime.onMessage.addListener((request,sender,respond)=>{
    if(!request?.action?.startsWith('quadroReader:'))return;
    (async()=>{
      const action=request.action.slice('quadroReader:'.length);
      const ownReader=typeof sender.url==='string' && sender.url.split(/[?#]/)[0]===readerURL;
      const owner=sender.tab?.id;
      if(['meta','page','remove'].includes(action)) {
        if(!ownReader)throw Error('Abra esta leitura no leitor do Quadro.');
        if(action==='meta')return {ok:true,metadata:await store.meta(request.id)};
        if(action==='page')return {ok:true,page:await store.page(request.id,request.index)};
        await store.remove(request.id);return {ok:true};
      }
      if(!Number.isInteger(owner))throw Error('A aba de origem não está disponível.');
      if(action==='create')return {ok:true,id:await store.create(request.metadata,owner)};
      if(action==='put'){await store.putPage(request.id,request.index,request.page,owner);return {ok:true};}
      if(action==='finish'){await store.finish(request.id,owner);return {ok:true};}
      if(action==='abort'){await store.remove(request.id,owner);return {ok:true};}
      if(action==='open') {
        await store.authorize(request.id,owner);
        await api.tabs.create({url:readerURL+'?id='+encodeURIComponent(request.id)});
        return {ok:true};
      }
      throw Error('Ação do leitor não reconhecida.');
    })().then(respond,e=>respond({ok:false,error:e.message||'Não foi possível acessar a leitura.'}));
    return true;
  });
})();

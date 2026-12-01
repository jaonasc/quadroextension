/* Persistent local reading sessions, independent of the optional translation cache. */
globalThis.QuadroReaderStore = class {
  constructor(){this.connection=null;}
  open(){
    if(!this.connection)this.connection=new Promise((resolve,reject)=>{
      const request=indexedDB.open('QuadroReader',1);
      request.onupgradeneeded=()=>{const db=request.result;db.createObjectStore('sessions',{keyPath:'id'});const pages=db.createObjectStore('pages',{keyPath:['sessionId','index']});pages.createIndex('sessionId','sessionId');};
      request.onsuccess=()=>{request.result.onversionchange=()=>request.result.close();resolve(request.result);};
      request.onerror=()=>reject(request.error);
    });
    return this.connection;
  }
  async run(stores,mode,job){
    const db=await this.open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(stores,mode);let result;
      const fail=error=>{reject(error);try{tx.abort();}catch{}};
      tx.oncomplete=()=>resolve(result);
      tx.onerror=()=>reject(tx.error || Error('Não foi possível salvar a leitura. Verifique o espaço disponível.'));
      tx.onabort=()=>reject(tx.error || Error('Operação de leitura cancelada.'));
      try{job(tx,value=>{result=value;},fail);}catch(e){fail(e);}
    });
  }
  session(tx,id,owner,complete,callback,fail){
    const request=tx.objectStore('sessions').get(id);
    request.onsuccess=()=>{try{
      const item=request.result;if(!item)throw Error('Leitura não encontrada.');
      if(owner!==undefined && item.ownerTabId!==owner)throw Error('Esta leitura pertence a outra aba de origem.');
      if(complete && !item.ready)throw Error('A leitura ainda não está pronta: aguarde a cópia de todas as páginas.');
      callback(item);
    }catch(e){fail(e);}};
  }
  async create(metadata,ownerTabId){
    const count=metadata?.pageCount;
    if(!Number.isInteger(count)||count<2||count>500)throw Error('Selecione pelo menos duas páginas (máximo 500).');
    if(!Number.isInteger(ownerTabId))throw Error('A aba de origem não está disponível.');
    const id=crypto.randomUUID();
    return this.run(['sessions'],'readwrite',(tx,done)=>{
      tx.objectStore('sessions').add({id,ownerTabId,title:String(metadata.title||'Minha leitura').slice(0,300),sourceURL:String(metadata.sourceURL||'').slice(0,2000),pageCount:count,ready:false,createdAt:Date.now()});done(id);
    });
  }
  async putPage(id,index,page,owner){
    if(!Number.isInteger(index)||index<0)throw Error('Número de página inválido.');
    if(typeof page?.dataURL!=='string'||!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=\r\n]+$/.test(page.dataURL))throw Error('A leitura aceita apenas uma imagem raster traduzida.');
    return this.run(['sessions','pages'],'readwrite',(tx,done,fail)=>this.session(tx,id,owner,false,item=>{
      if(item.ready)throw Error('Esta leitura já foi concluída.');
      if(index>=item.pageCount)throw Error('Número de página fora da leitura.');
      tx.objectStore('pages').put({sessionId:id,index,dataURL:page.dataURL,width:Number(page.width)||0,height:Number(page.height)||0});done(true);
    },fail));
  }
  async finish(id,owner){
    return this.run(['sessions','pages'],'readwrite',(tx,done,fail)=>this.session(tx,id,owner,false,item=>{
      const request=tx.objectStore('pages').index('sessionId').getAll(id);
      request.onsuccess=()=>{try{
        const pages=request.result.sort((a,b)=>a.index-b.index);
        if(pages.length!==item.pageCount || pages.some((page,i)=>page.index!==i))throw Error('Aguarde todas as páginas: o lote ainda não está completo.');
        item.ready=true;tx.objectStore('sessions').put(item);done(true);
      }catch(e){fail(e);}};
    },fail));
  }
  async meta(id){
    return this.run(['sessions'],'readonly',(tx,done,fail)=>this.session(tx,id,undefined,true,item=>{
      done({id:item.id,title:item.title,sourceURL:item.sourceURL,pageCount:item.pageCount,createdAt:item.createdAt});
    },fail));
  }
  async authorize(id,owner){
    return this.run(['sessions'],'readonly',(tx,done,fail)=>this.session(tx,id,owner,true,()=>done(true),fail));
  }
  async page(id,index){
    return this.run(['sessions','pages'],'readonly',(tx,done,fail)=>this.session(tx,id,undefined,true,item=>{
      if(!Number.isInteger(index)||index<0||index>=item.pageCount)throw Error('Página não encontrada.');
      const request=tx.objectStore('pages').get([id,index]);
      request.onsuccess=()=>request.result?done(request.result):fail(Error('Página não encontrada.'));
    },fail));
  }
  async remove(id,owner){
    return this.run(['sessions','pages'],'readwrite',(tx,done,fail)=>this.session(tx,id,owner,false,()=>{
      tx.objectStore('sessions').delete(id);
      const request=tx.objectStore('pages').index('sessionId').openCursor(id);
      request.onsuccess=()=>{const cursor=request.result;if(cursor){cursor.delete();cursor.continue();}else done(true);};
    },fail));
  }
};

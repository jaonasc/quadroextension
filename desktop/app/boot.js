/* Browser-extension compatibility layer. All privileged IO stays in preload. */
(() => {
  const bridge = window.quadroDesktop;
  let settings = {};
  const changed = [];
  const loaded = bridge.loadSettings().then(value => { settings = value || {}; });
  const get = async keys => {
    await loaded;
    if (keys == null) return {...settings};
    if (typeof keys === 'string') return {[keys]:settings[keys]};
    if (Array.isArray(keys)) return Object.fromEntries(keys.map(key => [key,settings[key]]));
    return {...keys,...settings};
  };
  const message = async request => {
    if (request.action === 'proxyFetch') {
      const response = await bridge.fetch(request.url, request.options);
      // The shared helper rejects transport errors; HTTP errors need their
      // status/body preserved for QuadroCore's provider-specific messages.
      return response.status ? {...response,error:null} : response;
    }
    if (request.action === 'fetchModel') return bridge.fetchModel(request.url);
    return {ok:true,cached:null};
  };
  window.chrome = {
    runtime:{
      getURL: value => new URL('../engine/' + value, location.href).href,
      onMessage:{addListener(){}},
      sendMessage(request, callback) {
        const result = message(request).catch(error => ({error:error.message}));
        if (callback) result.then(callback);
        return result;
      }
    },
    i18n:{getMessage:key => key},
    storage:{
      local:{
        get(keys, callback) { const result = get(keys); if(callback) result.then(callback); return result; },
        async set(values, callback) {
          await loaded;
          const updates = Object.fromEntries(Object.entries(values).map(([key,newValue]) => [key,{oldValue:settings[key],newValue}]));
          Object.assign(settings,values);
          await bridge.saveSettings(settings);
          changed.forEach(listener=>listener(updates,'local'));
          if(callback) callback();
        },
        async remove(key, callback) { await loaded; delete settings[key]; if(callback) callback(); }
      },
      onChanged:{addListener(listener){changed.push(listener);}}
    }
  };
})();

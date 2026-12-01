browser.runtime.onMessage.addListener((request,sender,respond)=>{
  if(request?.action!=='quadroShortcut:get')return;
  browser.commands.getAll().then(commands=>respond({shortcut:commands.find(command=>command.name==='quadro-translate-visible')?.shortcut||''}),()=>respond({shortcut:''}));return true;
});

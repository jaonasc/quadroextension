// Content-side fallback for browsers that do not dispatch extension commands.
(() => {
  if(window.top!==window)return;
  let binding='';
  async function refresh(){try{const response=await chrome.runtime.sendMessage({action:'quadroShortcut:get'});binding=response?.shortcut||'';}catch{}}
  refresh();window.addEventListener('focus',refresh);
  chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&changes.visibleShortcut)binding=changes.visibleShortcut.newValue||'';});
  document.addEventListener('keydown',event=>{
    if(!event.isTrusted||event.repeat||event.defaultPrevented||!binding||event.target?.closest?.('input,textarea,select,[contenteditable="true"]'))return;
    const parts=binding.toLowerCase().split('+'),key=parts.pop();
    if(event.key.toLowerCase()!==key||event.ctrlKey!==(parts.includes('ctrl')||parts.includes('macctrl'))||event.altKey!==parts.includes('alt')||event.shiftKey!==parts.includes('shift')||event.metaKey!==(parts.includes('command')||parts.includes('meta')))return;
    event.preventDefault();event.stopPropagation();QuadroGallery.translateVisible();
  },true);
})();

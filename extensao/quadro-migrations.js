// Repair only the retired NVIDIA default; all other settings remain user choices.
(async()=>{
  try {
    const settings=await chrome.storage.local.get({openaiURL:'',openaiModel:'',apiProfiles:{}});
    const patch=QuadroProviders.migrateRetired(settings);
    if(Object.keys(patch).length)await chrome.storage.local.set(patch);
  } catch { /* Settings can still be repaired on the options page. */ }
})();

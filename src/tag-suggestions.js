const TagSuggestions=(()=>{
 let mounted;
 function mount(asset,{add}){
  if(mounted?.asset.id===asset.id){
   mounted.asset=asset;
   mounted.add=add;
   return mounted;
  }
  const results=el('div','ai-suggestions');
  results.setAttribute('aria-live','polite');
  const button=el('button','ai-suggest');
  button.type='button';
  button.setAttribute('aria-label','Suggest tags with the local model');
  button.title='Suggest tags with the local model';
  button.append(glyph('tag'));
  const entry=mounted={asset,add,button,results};
  button.onclick=()=>safe(async()=>{
   if(button.disabled)return;
   button.disabled=true;
   results.replaceChildren(el('p','hint','Asking the local model…'));
   try{
    const {tags,message,setup}=await SmartSearch.suggestTags(entry.asset);
    results.replaceChildren();
    if(message){
     results.append(el('p','hint',message));
     if(setup)results.append(action('Open Search & models',()=>SettingsUI.open('search-models'),'chip'));
     return;
    }
    const available=tags.filter(tag=>!entry.asset.tags.includes(tag));
    if(!available.length){results.append(el('p','hint','No new suggestions for this file.'));return;}
    const hint=el('p','hint','Click a suggestion to add it as a tag.');
    for(const tag of available){
     const chip=action(tag,()=>{
      entry.add(tag);
      chip.remove();
      if(results.childElementCount===1)hint.textContent='All suggestions added.';
     },'chip chip-suggestion');
     chip.type='button';
     chip.title='Add “'+tag+'”';
     results.append(chip);
    }
    results.append(hint);
   }finally{
    button.disabled=false;
   }
  });
  return entry;
 }
 return{mount};
})();

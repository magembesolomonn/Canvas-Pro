let actionTarget=null;
async function chooseFileApplication(id){
 if(api.platform!=='win32')return api.openFileWith(id);
 const dialog=$('#open-with-dialog'),list=$('#open-with-apps'),status=$('#open-with-status');
 if(dialog.open)return;
 const asset=assetById.get(id);
 if(!asset)return;
 $('#open-with-file-name').textContent=asset.name;
 status.hidden=false;
 status.textContent='Finding apps…';
 list.replaceChildren();
 const choose=application=>{
  dialog.close();
  return api.openFileWith(id,application);
 };
 const browse=()=>safe(()=>choose(null));
 $('#open-with-browse').onclick=browse;
 dialog.showModal();
 const apps=await api.openWithApps(id).catch(()=>[]);
 if(!dialog.open||$('#open-with-browse').onclick!==browse)return;
 status.hidden=apps.length>0;
 status.textContent='Choose Browse to find an app.';
 for(const {association,name} of apps){
  const button=action(name,()=>choose(association));
  button.type='button';
  list.append(button);
 }
}
const fileCount=(n)=>n+' '+(n===1?'file':'files');
function showActionDialog(mode,ids=[],name=''){
 stopHover();const icon=$('#action-form .creation-icon');if(icon)icon.hidden=mode!=='new-collection';const titles={tags:'Add tags',rename:'Rename file','rename-many':'Rename files','rename-tag':'Rename tag','new-collection':'New collection','rename-collection':'Rename collection'};actionTarget={mode,ids:[...ids],name};$('#action-title').textContent=titles[mode];$('#action-description').textContent=mode==='tags'?'Add tags to '+ids.length+' selected '+(ids.length===1?'file.':'files.'):mode==='rename-many'?'Rename '+ids.length+' files. {name} keeps each current name; {n} adds its number.':mode==='rename-tag'?'Every file with this tag gets the new name.':mode==='new-collection'?'Create a collection and add the selected files.':mode==='rename-collection'?'Files and their metadata stay in this collection.':'Change the display name in your library.';const input=$('#action-value');input.value=mode==='rename'?(assetById.get(ids[0])?.name||''):mode==='rename-tag'?name:'';input.maxLength=mode==='tags'?2000:mode==='rename'||mode==='rename-many'?255:120;input.placeholder=mode==='tags'?'Tags, separated by commas':mode==='rename-many'?'Holiday {n}':mode==='rename-tag'?'New tag name':'Name';input.setAttribute('aria-label',mode==='tags'?'Tags':mode==='rename-many'?'Name pattern':'Name');$('#action-error').textContent='';$('#action-dialog').showModal();input.focus();input.select();
}
async function deleteSelectedPermanently(ids=selection.values()){
 stopHover();if(!$('#preview').hidden)closePreview();notify('Waiting for deletion confirmation…');const result=await api.deletePermanently(ids);if(result.cancelled){notify('Deletion cancelled');return;}for(const id of result.ids||[]){mediaMetadata.delete(id);mediaInFlight.delete(id);}await refreshCurrent();notify(result.deleted+' '+(result.deleted===1?'file':'files')+' permanently deleted.');
}
async function emptyTrash(){stopHover();if(!$('#preview').hidden)closePreview();const result=await api.emptyTrash();if(result.cancelled){notify('Deletion cancelled');return;}mediaMetadata.clear();mediaInFlight.clear();await refreshCurrent();if(result.deleted)notify('Trash emptied · '+fileCount(result.deleted)+' permanently deleted.');}
async function handleContextAction(command){
 const ids=command.ids||[];if(!$('#preview').hidden&&['tags','rename','rename-many','remove-tags','new-collection','collection','remove-collection','trash','restore','delete-permanently'].includes(command.action))closePreview();switch(command.action){
 case 'choose-icon':await WorkbenchUI.pickIcon(command.key);break;
 case 'show-file-names':setShowFileNames(command.value);break;
 case 'show-dimensions':setShowDimensions(command.value);break;
 case 'visual-search':VisualSearch.open(ids);break;
 case 'similar':await WorkbenchUI.similar(ids[0]);break;
 case 'canvas-rename':CanvasWorkspace.rename(command.boardId);break;
 case 'canvas-delete':await CanvasWorkspace.removeBoard(command.boardId);break;
 case 'canvas-add':await CanvasWorkspace.addAssets(command.boardId,ids,null,true);break;
 case 'canvas-new':CanvasWorkspace.choose({ids,forceNew:true});break;
 case 'canvas-collection':CanvasWorkspace.choose({collectionName:command.name});break;
 case 'favorite':await setFavorites(ids,command.favorite);break;
 case 'preview':selection.clear();for(const id of ids)selection.ids.add(id);selected=ids[0];selection.focus=selected;selection.anchor=selected;paintSelection();renderInspector();openPreview();break;
 case 'tags':case 'rename':case 'rename-many':case 'new-collection':showActionDialog(command.action,ids);break;
 case 'collection':case 'remove-collection':case 'trash':case 'restore':{
  const operation=command.action==='collection'?{type:'collection',folder:command.folder}:command.action==='remove-collection'?{type:'removeCollection',folder:command.folder}:{type:'trash',trash:command.action==='trash'};await api.bulkUpdate(ids,operation);await refreshCurrent();notify(command.action==='trash'?'Moved '+fileCount(ids.length)+' to Trash.':command.action==='restore'?'Restored '+fileCount(ids.length)+'.':'Updated '+fileCount(ids.length)+'.');break;}
  case 'remove-tags':await api.bulkUpdate(ids,{type:'removeTags',tags:[command.tag]});await refreshCurrent();notify('Removed tag from '+fileCount(ids.length)+'.');break;
  case 'tag-rename':showActionDialog('rename-tag',[],command.name);break;
  case 'tag-delete':{const result=await api.deleteTag(command.name);if(!result.cancelled){await refreshCurrent();notify('Removed tag “'+command.name+'”.');}break;}
 case 'copy':await api.copyFiles(ids);notify(ids.length+' files copied.');break;
 case 'export':{const count=await api.exportFiles(ids);if(count)notify(count+' copies exported.');break;}
 case 'share':await api.shareFiles(ids);break;
 case 'reveal':await api.reveal(ids[0]);break;
 case 'copy-path':await api.copyPath(ids[0]);notify('Path copied');break;
 case 'open':await api.openFile(ids[0]);break;
 case 'open-with':await chooseFileApplication(ids[0]);break;
 case 'source':await api.openLink(ids[0]);break;
 case 'copy-source':await api.copySource(ids[0]);notify('Source URL copied.');break;
 case 'delete-permanently':await deleteSelectedPermanently(ids);break;
 case 'rename-collection':showActionDialog('rename-collection',[],command.name);break;
 case 'delete-collection':{const result=await api.removeCollection(command.name);if(result.removed){if(view==='folder'&&collection===command.name)setView('all');await refreshCurrent();notify('Collection removed. Its files remain in your library.');}break;}
 }
}
function renderEmptyState(){
  const empty=$('#empty'),icon=empty.querySelector('.empty-icon'),heading=empty.querySelector('h2'),description=empty.querySelector('p'),button=$('#empty-import'),small=empty.querySelector('small');const trashCount=pagedCatalog?navStats?.counts.trash||0:assets.filter(a=>a.trash).length;const inTrash=view==='trash';$('#empty-trash').hidden=!inTrash;
  $('#empty-trash').disabled=!trashCount;
  icon.replaceChildren();empty.classList.toggle('trash-empty',inTrash&&!trashCount);button.hidden=false;small.hidden=false;button.onclick=()=>importDialog();button.textContent='Import files';const openLibrary=$('#empty-open-library');openLibrary.hidden=inTrash;openLibrary.onclick=()=>safe(()=>api.switchLibrary('open'));
  const shelf=!inTrash&&(view==='favorites'||view==='tags'||view==='folder');
  if(shelf){button.hidden=true;small.hidden=true;openLibrary.hidden=true;}
  if(inTrash&&!trashCount){const image=el('img');image.src='assets/trash-empty.png';image.alt='';icon.append(image);heading.textContent='Trash is empty';description.textContent='Files you move to Trash appear here. You can restore them, or permanently delete their library originals, thumbnails, and cached previews.';button.hidden=true;small.textContent='Deleting from Trash cannot be undone.';}
  else if(inTrash){icon.append(glyph('search'));heading.textContent='No matching files in Trash';description.textContent='Try a different search or file type. Items elsewhere in Trash are still available to restore.';button.hidden=false;button.textContent='Clear filters';button.onclick=()=>{$('#search').value='';$('#type').value='all';render();};small.hidden=true;}
  else if(view==='favorites'&&!(pagedCatalog?navStats?.counts.favorites:assets.some(a=>!a.trash&&a.favorite))){icon.append(glyph('star'));heading.textContent='No favourites yet';description.textContent='Click the star on a file, or choose Add to Favourites from its right-click menu.';}
  else if(view==='tags'&&!(pagedCatalog?navStats?.counts.tags:assets.some(a=>!a.trash&&a.tags.length))){icon.append(glyph('tag'));heading.textContent='No tags yet';description.textContent='Add tags to your files to find them here.';}
  else if(view==='folder'&&!(pagedCatalog?navStats?.members?.get(collection):assets.some(a=>!a.trash&&a.folders.includes(collection)))){icon.append(glyph('folder'));heading.textContent='This collection is empty';description.textContent='Files you put in this collection appear here, and stay in your library.';}
  else if((pagedCatalog?navStats?.counts.all:assets.length)){icon.append(glyph('search'));heading.textContent='No matching files';description.textContent=$('#search').value.trim()?('Try a different word or remove a filter. '+SmartSearch.status):'Try a different collection or file type.';button.textContent='Clear filters';button.onclick=()=>{$('#search').value='';$('#type').value='all';tagFilter=null;render();};small.hidden=true;}
  else{icon.append(glyph('grid',{size:32}));heading.textContent='Your library is empty';description.replaceChildren('Drop files or folders here, or copy them and press ',el('kbd','',shortcutLabel('⌘V')),'.');small.textContent='Select files to arrange them on a canvas.';}
  $('#empty-sample').hidden=view!=='all'||!!navStats?.counts.all||!!assets.length||CanvasWorkspace.boards.length>0;
  empty.hidden=isTagOverview()?tagCards.length>0:visible.length>0;
}
function initContextUI(){
$('#preview-content').oncontextmenu=event=>{
 if(!selected||event.target===event.currentTarget||event.target.matches('.raster-preview'))return;
 event.preventDefault();
 safe(()=>openLibraryItemMenu([selected]));
};
$('#action-cancel').onclick=()=>$('#action-dialog').close();$('#action-form').onsubmit=event=>{event.preventDefault();safe(async()=>{const target=actionTarget;if(!target)return;const value=$('#action-value').value.trim();if(!value){$('#action-error').textContent='Enter '+(target.mode==='tags'?'at least one tag.':'a name.');return;}const button=$('#action-save');button.disabled=true;try{if(target.mode==='tags'){const tags=value.split(',').map(t=>t.trim()).filter(Boolean);if(!tags.length)throw new Error('Enter at least one tag.');await api.bulkUpdate(target.ids,{type:'tags',tags});}else if(target.mode==='rename'){await api.update(target.ids[0],{name:value});}else if(target.mode==='rename-many'){await api.bulkUpdate(target.ids,{type:'rename',pattern:value});}else if(target.mode==='rename-tag'){await api.renameTag(target.name,value);}else if(target.mode==='new-collection'){await api.addFolder(value);if(target.ids.length)await api.bulkUpdate(target.ids,{type:'collection',folder:value});}else if(target.mode==='rename-collection'){await api.renameCollection(target.name,value);if(view==='folder'&&collection===target.name)collection=value;}$('#action-dialog').close();await refreshCurrent();notify('Changes saved.');if(target.mode==='new-collection'){const f=CanvasWorkspace.folderRecords.find(f=>f.name===value);if(f)await WorkbenchUI.created('folder:'+f.id,'collection');}}catch(e){$('#action-error').textContent=e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/,'');}finally{button.disabled=false;}});};
$('#empty-trash').onclick=()=>safe(emptyTrash);api.onContextAction(command=>safe(()=>handleContextAction(command)));

}

const $ = s => document.querySelector(s);
const api = window.library;
function shortcutLabel(text){
 if(api.platform!=='win32')return text;
 return text.replace('Fn ⇧ F / ⇧⌘F','Ctrl+Shift+F').replace('⌘ + click','Ctrl+click')
  .replace('⇧ + arrow','Shift+arrow').replace('⇧⌘','Ctrl+Shift+').replaceAll('⌥','Alt+')
  .replace(/⌘\s*/g,'Ctrl+').replaceAll('⌫','Backspace').replace('Return','Enter');
}
let assets=[],assetById=new Map(),folders=[],visible=[],selected=null,view='all',collection=null,tagFilter=null,toastTimer,layout,frame=0,hoverPlayer=null,previewPlayer=null;
let layoutDirty=true,inspectorFrame=0,previewScope=null,refreshVersion=0,appliedRefreshVersion=0,galleryLayout='masonry',navStats=null,pendingSelection=null;
let colorFocus=null;
const selection=new FileSelection();
const mounted=new Map(),cardCleanup=new Map();
let lastVisibleAssets='';
function publishVisibleAssets(ids){
 const key=ids.join(',');
 if(key===lastVisibleAssets)return;
 lastVisibleAssets=key;
 api.visibleAssets(ids);
}
function assetRatio(a,width){
 const smartRatio=SmartCards.ratio(a,width);
 if(galleryLayout==='justified'&&smartRatio<0.75&&SmartCards.isSocialCard(a))return 0.75;
 return smartRatio||a.aspectRatio||(a.width&&a.height?a.width/a.height:0)||(kind(a)==='video'?16/9:kind(a)==='audio'?3.5:kind(a)==='pdf'?.707:kind(a)==='link'?1.6:1);
}
function rememberRatio(a,ratio){if(!Number.isFinite(ratio)||ratio<=0||Math.abs((a.aspectRatio||0)-ratio)<.001)return;a.aspectRatio=ratio;layoutDirty=true;scheduleGallery();InfiniteCanvas.updateRatio();safe(()=>api.setAspectRatio(a.id,ratio));}
const CARD_NAME_FOOTER=21, CARD_DETAIL_FOOTER=13;
function galleryCardFooterHeight(a){
 if(kind(a)==='link')return 0;
 return CARD_NAME_FOOTER+(a.tags.length?CARD_DETAIL_FOOTER:0);
}
const imageExt=['png','jpg','jpeg','gif','webp','avif','bmp','svg','ico','heic','heif','tiff','tif','eps','jpegxl','jxl','jfif','jpe','insp','psd','psb'];
const videoExt=['mp4','webm','mov','m4v','ogv','mkv','avi','gifv','3gp','3g2','h265','hevc'];
const audioExt=['mp3','wav','ogg','m4a','aac','flac','aiff','aif','oga','opus','alac'];
const kind=a=>imageExt.includes(a.ext)?'image':videoExt.includes(a.ext)?'video':audioExt.includes(a.ext)?'audio':a.ext==='pdf'?'pdf':['webloc','url'].includes(a.ext)?'link':'other';
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;}
let lastTrigger=null,lastTriggerAt=0,lastPointer=null;
document.addEventListener('pointerdown',event=>{
 lastPointer={x:event.clientX,y:event.clientY};
 lastTrigger=event.target.closest?.('button,summary,[role="menuitem"],[data-canvas-tool],.card,.select-trigger')||event.target;
 lastTriggerAt=performance.now();
},true);
function revealTrigger(){
 if(lastTrigger?.isConnected&&performance.now()-lastTriggerAt<2000)return lastTrigger;
 return document.activeElement instanceof HTMLElement?document.activeElement:null;
}
const nativeShowModal=HTMLDialogElement.prototype.showModal;
HTMLDialogElement.prototype.showModal=function(...args){
 nativeShowModal.apply(this,args);
 Motion.revealFromTrigger(this,revealTrigger());
};
document.addEventListener('toggle',event=>{
 if(event.newState!=='open')return;
 const surface=event.target;
 if(!(surface instanceof HTMLElement)||!surface.matches('[popover]'))return;
 const trigger=surface.id==='canvas-item-menu'&&lastPointer
  ?{left:lastPointer.x,top:lastPointer.y,width:0,height:0}:revealTrigger();
 Motion.revealFromTrigger(surface,trigger);
},true);
function bytes(n){if(n<1024)return n+' B';if(n<1048576)return(n/1024).toFixed(1)+' KB';if(n<1073741824)return(n/1048576).toFixed(1)+' MB';return(n/1073741824).toFixed(2)+' GB';}
function notify(message){clearTimeout(toastTimer);const toast=$('#toast');toast.textContent=message;toast.hidden=false;Motion.revealFromTrigger(toast);toastTimer=setTimeout(()=>{toast.hidden=true;},5500);}
async function safe(fn){try{return await fn();}catch(e){notify((e.message||String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/,''));}}
function viewIdentity(){return JSON.stringify([view,collection,tagFilter,$('#search').value,$('#type').value,$('#sort').value,galleryLayout]);}
const galleryPositions=new Map();
let pendingGalleryPosition=null,restoreHoldUntil=0;
function rememberGalleryPosition(){
 if(view==='canvas'||view==='infinite'||view==='smart'||!layout||layout.items!==visible||pendingGalleryPosition)return;
 if(pagedCatalog&&catalogKey!==JSON.stringify(catalogQuery()))return;
 const gallery=$('#gallery'),key=viewIdentity();
 galleryPositions.delete(key);
 galleryPositions.set(key,{top:gallery.scrollTop,count:visible.length,anchor:AssetLayout.anchorAt(layout,gallery.scrollTop,gallery.clientHeight)});
 if(galleryPositions.size>40)galleryPositions.delete(galleryPositions.keys().next().value);
}
function restoreGalleryPosition(){
 const key=viewIdentity(),saved=galleryPositions.get(key);
 pendingGalleryPosition=saved?{key,...saved}:pendingGalleryPosition||null;
 $('#gallery').scrollTop=0;
}
const catalogPageSize=120;
let pagedCatalog=true,catalogKey='',catalogTotal=0,catalogLoading=null,catalogGeneration=0,catalogNavigation=null,catalogHydration=null,temporaryCatalog=false,catalogCursor=null;
const fullCatalogs=new WeakSet();
function catalogQuery(){
 const sets={image:imageExt,video:videoExt,audio:audioExt,pdf:['pdf'],link:['url','webloc']};
 const type=$('#type').value;
 const viewExt=sets[view],typeExt=sets[type];
 const extensions=viewExt&&typeExt?viewExt.filter(ext=>typeExt.includes(ext)):viewExt||typeExt||[];
 const query=$('#search').value.trim().toLowerCase();
 const bookmark=['social','recipe'].includes(view)?view:['social','recipe'].includes(type)?type:'';
 const excludeBookmarks=!bookmark&&(view==='link'||type==='link');
 return {view,folder:collection,tagOverview:isTagOverview(),tag:tagFilter,sort:$('#sort').value,query,matches:SmartSearch.resultIds(query),bookmark,excludeBookmarks,
  extensions:viewExt&&(type==='other'||typeExt&&!extensions.length)?['']:extensions,
  other:type==='other'&&!viewExt,knownExtensions:Object.values(sets).flat()};
}
function storeCatalogRows(rows){
 return rows.map(next=>{
  const old=assetById.get(next.id),asset=old?Object.assign(old,next):next;
  asset.searchText=SmartCards.enrichSearch(asset);return asset;
 });
}
function applyCatalogNavigation(data){
 catalogNavigation=data.navigation;
 folders=data.folders;
 if(data.prototype)document.title='Canvas Pro Prototype';
 WorkbenchUI.setData(data.workbench);
 CanvasWorkspace.setList(data.canvases||[],data.folderRecords||[]);
 const counts={image:0,video:0,audio:0,pdf:0,link:0,social:0,recipe:0,...data.navigation.counts,tags:data.navigation.tags.length};
 for(const item of data.navigation.extensions){const type=kind(item);counts[type]=(counts[type]||0)+item.count;}
 for(const item of data.navigation.linkTypes||[])counts[item.type]=item.count;
 navStats={counts,members:new Map(data.navigation.members)};
 renderNav();
}
async function loadLibraryPage({append=false,reload=false}={}){
 if(!pagedCatalog||view==='canvas'||view==='smart')return;
 const query=catalogQuery(),key=JSON.stringify(query);
 if(append&&(!catalogKey||catalogKey!==key||catalogLoading||assets.length>=catalogTotal))return;
 if(!append&&!reload&&catalogLoading?.key===key)return catalogLoading.promise;
 const generation=++catalogGeneration,offset=append?assets.length:0;
 const gallery=$('#gallery'),anchor=layout&&catalogKey===key?AssetLayout.anchorAt(layout,gallery.scrollTop,gallery.clientHeight):null;
 const restored=pendingGalleryPosition?.key===viewIdentity()?pendingGalleryPosition.count:0;
 const target=Math.max(catalogPageSize,restored,reload&&catalogKey===key?assets.length:0);
 const request={key};
 request.promise=(async()=>{
  const pageArgs={...query,limit:append?catalogPageSize:Math.min(500,target),navigation:reload};
  if(append&&catalogCursor)pageArgs.cursor=catalogCursor;else pageArgs.offset=offset;
  const data=await api.libraryPage(pageArgs);
  if(generation!==catalogGeneration||!pagedCatalog)return;
  let rows=data.assets||[],serverTotal=data.total,cursor=data.nextCursor||null;
  if(append){
   let added=storeCatalogRows(rows).filter(asset=>!assetById.has(asset.id));
   let nextOffset=offset+rows.length;
   while(!added.length&&rows.length&&!cursor&&serverTotal!=null&&nextOffset<serverTotal){
    const next=await api.libraryPage({...query,offset:nextOffset,limit:catalogPageSize});
    if(generation!==catalogGeneration||!pagedCatalog)return;
    serverTotal=next.total??serverTotal;cursor=next.nextCursor||null;
    rows=next.assets||[];nextOffset+=rows.length;
    added=storeCatalogRows(rows).filter(asset=>!assetById.has(asset.id));
    if(!rows.length)break;
   }
   if(data.navigation)applyCatalogNavigation(data);
   if(added.length){for(const asset of added)assetById.set(asset.id,asset);assets=assets.concat(added);}
   if(serverTotal!=null)catalogTotal=serverTotal;
   if(!added.length&&!rows.length&&serverTotal!=null)catalogTotal=assets.length;
   if(cursor)catalogCursor=cursor;
  }else{
   const limitTarget=Math.min(target,serverTotal??target);
   while(rows.length<limitTarget){
    const nextArgs={...query,limit:Math.min(500,limitTarget-rows.length)};
    if(cursor)nextArgs.cursor=cursor;else nextArgs.offset=rows.length;
    const next=await api.libraryPage(nextArgs);
    if(generation!==catalogGeneration||!pagedCatalog)return;
    serverTotal=next.total??serverTotal;cursor=next.nextCursor||cursor;
    if(!next.assets?.length)break;
    rows=rows.concat(next.assets);
   }
   if(data.navigation)applyCatalogNavigation(data);
   tagCards=data.tagCards||[];
   const prepared=storeCatalogRows(rows);
   assets=prepared;assetById=new Map(assets.map(asset=>[asset.id,asset]));
   for(const id of linkRequests.keys())if(!assetById.has(id))linkRequests.delete(id);
   catalogTotal=serverTotal;catalogKey=key;catalogCursor=cursor;
   appliedRefreshVersion=++refreshVersion;
  }
  const focused=document.activeElement;
  render({anchor,preserveInspector:append||$('#inspector').contains(focused)&&focused.matches('input,textarea,select')});
  if(!catalogNavigation)requestAnimationFrame(()=>setTimeout(()=>safe(async()=>{
   if(!pagedCatalog||catalogNavigation)return;
   const navigation=await api.libraryNavigation();
   if(pagedCatalog&&!catalogNavigation)applyCatalogNavigation(navigation);
  }),0));
 })();
 catalogLoading=request;
 try{return await request.promise;}finally{if(catalogLoading===request)catalogLoading=null;}
}
function hydrateCatalog(force=false){
 if(catalogHydration)return catalogHydration;
 if(!force&&fullCatalogs.has(assets))return Promise.resolve();
 temporaryCatalog=true;
 catalogHydration=(async()=>{
  const pageSize=500;
  const generation=catalogGeneration;
  let offset=0,loaded=[];
  for(;;){
   const data=await api.list(pageSize,offset);
   if(!data?.assets?.length)break;
   loaded=loaded.concat(data.assets);
   offset+=data.assets.length;
   if(data.assets.length<pageSize)break;
  }
  if(generation!==catalogGeneration&&pagedCatalog&&!['canvas','infinite','smart'].includes(view))return;
  assets=loaded.map(next=>{const old=assetById.get(next.id);return old?Object.assign(old,next):next;});
  fullCatalogs.add(assets);
  assetById=new Map(assets.map(a=>[a.id,a]));
  for(const a of assets)a.searchText=SmartCards.enrichSearch(a);
  catalogTotal=assets.length;
  appliedRefreshVersion=++refreshVersion;
  if(view==='infinite'){
   window.InfiniteCanvas?.show(true);
   const wall=window.InfiniteCanvas?.scope()||[];
   visible=wall;selection.sync(wall.map(a=>a.id));selected=selection.focus;
  }
 })().finally(()=>catalogHydration=null);
 return catalogHydration;
}
function refreshCurrent(){return refresh();}
async function refresh(){
 if(['smart','canvas','infinite'].includes(view)){
  const activeView=view;
  await hydrateCatalog(true);
  if(view!==activeView)return;
  const navigation=await api.libraryNavigation();
  if(view!==activeView)return;
  applyCatalogNavigation(navigation);
  render();
  return;
 }
 if(pagedCatalog)return loadLibraryPage({reload:true});
 const wasPaged=pagedCatalog;
 pagedCatalog=false;catalogGeneration++;catalogLoading=null;catalogNavigation=null;
 try{
  const version=++refreshVersion,identity=viewIdentity(),gallery=$('#gallery');
  const anchor=layout?AssetLayout.anchorAt(layout,gallery.scrollTop,gallery.clientHeight):null;
  const data=await api.list(500);const navigation=await api.libraryNavigation();if(version!==refreshVersion)return;applyCatalogNavigation(navigation);
  appliedRefreshVersion=version;
  const focused=document.activeElement,preserveInspector=$('#inspector').contains(focused)&&focused.matches('input,textarea,select');
  assets=data.assets.map(next=>{const old=assetById.get(next.id);return old?Object.assign(old,next):next;});assetById=new Map(assets.map(a=>[a.id,a]));for(const id of linkRequests.keys())if(!assetById.has(id))linkRequests.delete(id);
  for(const a of assets)a.searchText=SmartCards.enrichSearch(a);
  render({preserveInspector,anchor:identity===viewIdentity()?anchor:null});
 }catch(error){
  throw error;
 }finally{
  pagedCatalog=wasPaged;
 }
}

async function refreshCaptured(ids){
 if(!ids.length)return;
 if(pagedCatalog||!appliedRefreshVersion||appliedRefreshVersion!==refreshVersion||ids.length>500)return refresh();
 const version=refreshVersion;
 const changed=await api.captureAssets(ids);
 if(version!==refreshVersion)return refresh();
 const gallery=$('#gallery'),anchor=layout&&gallery.scrollTop>0?AssetLayout.anchorAt(layout,gallery.scrollTop,gallery.clientHeight):null;
 const added=[];
 for(const next of changed){
   const existing=assetById.get(next.id);
   const asset=existing?Object.assign(existing,next):next;
   asset.searchText=SmartCards.enrichSearch(asset);
   if(!existing){assetById.set(asset.id,asset);added.push(asset);}
 }
 if(added.length){
   const fullyLoaded=fullCatalogs.has(assets);
   assets=added.concat(assets).sort((a,b)=>b.imported.localeCompare(a.imported)||(b.importOrder||0)-(a.importOrder||0));
   if(fullyLoaded)fullCatalogs.add(assets);
 }
 navStats=null;
 renderNav();
 render({anchor,preserveInspector:$('#inspector').contains(document.activeElement)&&document.activeElement.matches('input,textarea,select')});
}

function current(){return selection.ids.size?assetById.get(selected):null;}
function navButton(label,icon,count,active,handler){const b=el('button',active?'active':'');b.append(glyph(icon,{size:16}),el('span','',label)); if(count!==null&&count!==undefined)b.append(el('span','badge',String(count)));b.title=label;b.setAttribute('aria-label',label);b.onclick=handler;return b;}
function setView(next,folder=null,keepCatalog=false,options={}){if(!$('#preview').hidden&&next!==view)closePreview();rememberGalleryPosition();if(!options.keepWorkbench){WorkbenchUI.reset();colorFocus=null;}if(next!=='canvas'&&next!=='infinite'&&view==='canvas')CanvasWorkspace.leave();stopHover();
 if(temporaryCatalog&&!keepCatalog&&!['canvas','smart','infinite'].includes(next)){
  temporaryCatalog=false;pagedCatalog=true;catalogKey='';catalogCursor=null;catalogNavigation=null;
 }
if(next==='smart'&&pagedCatalog){
  pagedCatalog=false;temporaryCatalog=true;catalogGeneration++;catalogLoading=null;
 }
view=next;collection=folder;tagFilter=null;pendingSelection=options.pendingSelection||null;selected=null;selection.clear();if(options.clearSearch)$('#search').value='';if(options.type)$('#type').value=options.type;else $('#type').value='all';syncViewMenu();restoreGalleryPosition();
 renderNav();render({preserveInspector:options.preserveInspector});
 if(next==='smart'&&!WorkbenchUI.color)safe(async()=>{await hydrateCatalog();if(view==='smart')render();});
 SmartSearch.schedule();}
const collectionDragType='application/x-canvaspro-collection';
const collectionReorderType='application/x-canvaspro-collection-reorder';
let collectionDragId=null,collectionDropRow=null;
function clearCollectionDrop(){
 if(collectionDropRow){collectionDropRow.removeAttribute('data-drop-edge');collectionDropRow=null;}
}
function collectionButton(name,id,count){
 const button=navButton(name,'folder',count,view==='folder'&&collection===name,()=>setView('folder',name));
 button.oncontextmenu=event=>{event.preventDefault();safe(()=>api.collectionMenu(name));};
 if(!id)return button;
 button.firstChild.replaceWith(WorkbenchUI.icon('folder:'+id));
 button.draggable=true;
 button.ondragstart=event=>{
  collectionDragId=id;
  event.dataTransfer.setData(collectionDragType,name);
  event.dataTransfer.setData(collectionReorderType,id);
  event.dataTransfer.effectAllowed='copyMove';
 };
 button.ondragover=event=>{
  if(!collectionDragId||!event.dataTransfer.types.includes(collectionReorderType))return;
  if(collectionDropRow!==button)clearCollectionDrop();
  if(collectionDragId===id)return;
  event.preventDefault();
  event.dataTransfer.dropEffect='move';
  const rect=button.getBoundingClientRect();
  button.dataset.dropEdge=event.clientY<rect.top+rect.height/2?'before':'after';
  collectionDropRow=button;
 };
 button.ondragleave=event=>{
  if(collectionDropRow===button&&!button.contains(event.relatedTarget))clearCollectionDrop();
 };
 button.ondrop=event=>{
  if(collectionDropRow!==button||!collectionDragId||event.dataTransfer.getData(collectionReorderType)!==collectionDragId)return;
  event.preventDefault();event.stopPropagation();
  const source=collectionDragId,after=button.dataset.dropEdge==='after';
  collectionDragId=null;
  clearCollectionDrop();
  CanvasWorkspace.clearDrag();
  safe(async()=>{
   const records=await api.moveCollection(source,id,after);
   folders=records.map(folder=>folder.name);
   CanvasWorkspace.setList(null,records);
   renderNav();
  });
 };
 button.ondragend=()=>{collectionDragId=null;clearCollectionDrop();CanvasWorkspace.clearDrag();};
 return button;
}
function renderNav(){
 if(!navStats){const counts={all:0,favorites:0,trash:0,image:0,video:0,audio:0,pdf:0,link:0,social:0,recipe:0},tags=new Set(),members=new Map();for(const a of assets){if(a.trash){counts.trash++;continue;}counts.all++;if(a.favorite)counts.favorites++;counts[kind(a)]=(counts[kind(a)]||0)+1;const linkType=SmartCards.type(a);if(linkType==='social'||linkType==='recipe')counts[linkType]=(counts[linkType]||0)+1;for(const t of a.tags)tags.add(t);for(const f of a.folders)members.set(f,(members.get(f)||0)+1);}counts.tags=tags.size;navStats={counts,members};}
 const {counts,members}=navStats,nav=$('#navigation'),folderIds=new Map(CanvasWorkspace.folderRecords.map(folder=>[folder.name,folder.id]));nav.replaceChildren();for(const [key,label,icon]of [['all','All files','library'],['favorites','Favourites','star'],['tags','Tags','tag'],['trash','Trash','trash']])nav.append(navButton(label,icon,key==='all'?counts[key]:counts[key]||null,view===key,()=>setView(key)));
 const folderNav=$('#folders'),createForm=folderNav.querySelector('.inline-create');
 const rows=folders.map(name=>collectionButton(name,folderIds.get(name),members.get(name)||0));
 for(const child of [...folderNav.children])if(child!==createForm)child.remove();
 folderNav.append(...rows);
 CanvasWorkspace.renderNav();
}
async function setFavorites(ids,favorite){await api.bulkUpdate(ids,{type:'favorite',favorite});if(pagedCatalog)return refreshCurrent();for(const id of ids){const a=assetById.get(id);if(a)a.favorite=favorite?1:0;}navStats=null;renderNav();render();}
function favoriteButton(a){const b=el('button','favorite-toggle'+(a.favorite?' is-favorite':''));b.tabIndex=-1;b.append(glyph(a.favorite?'starFill':'star'));b.setAttribute('aria-label',a.favorite?'Remove from Favourites':'Add to Favourites');b.setAttribute('aria-pressed',String(!!a.favorite));b.title=b.getAttribute('aria-label');b.onclick=event=>{event.stopPropagation();safe(()=>setFavorites([a.id],!a.favorite));};b.ondblclick=event=>event.stopPropagation();return b;}
function placeholder(a){const d=el('div','file-placeholder');d.append(glyph(kind(a)==='link'?'link':kind(a)==='audio'?'audio':kind(a)==='video'?'video':'file'),el('span','',(a.ext||'FILE').toUpperCase()));return d;}
function thumb(a,cls='',gallery=false,loading='lazy'){const img=el('img',cls);img.loading=loading;img.decoding='async';img.alt=a.name;img.src='asset://thumb/'+a.id+'?v=2'+(gallery?'&gallery':'');img.onload=()=>{if(img.naturalWidth&&img.naturalHeight)rememberRatio(a,img.naturalWidth/img.naturalHeight);};img.onerror=()=>{img.replaceWith(placeholder(a));};return img;}
const thumbnailDimensions=new WeakMap();
function showThumbnailDimensions(asset,host){
 const type=kind(asset);
 if(!showDimensionsEnabled()||!['image','video'].includes(type)||host.querySelector(':scope > .thumbnail-dimensions'))return;
 const badge=el('span','thumbnail-dimensions');
 badge.classList.toggle('video-dimensions',type==='video');
 badge.hidden=true;
 host.append(badge);
 function fill(size){
  if(!size?.width||!size?.height){badge.remove();return;}
  badge.textContent=size.width+' × '+size.height;
  badge.hidden=false;
 }
 if(asset.width&&asset.height){fill(asset);return;}
 let request=thumbnailDimensions.get(asset);
 if(!request){
  request=(type==='video'?getMediaInfo(asset):api.imageSize(asset.id)).catch(()=>null).then(size=>{
   if(!size?.width||!size?.height)thumbnailDimensions.delete(asset);
   return size;
  });
  thumbnailDimensions.set(asset,request);
 }
 request.then(fill);
}
function inspectorPreview(a,format){
 const frame=el('div','inspector-media');
 frame.dataset.format=format;
 if(kind(a)==='audio'){
   frame.classList.add('inspector-audio');frame.append(placeholder(a));
   getMediaInfo(a,true).then(info=>{if(!frame.isConnected||!info.artwork)return;const img=el('img');img.alt='Embedded cover art';img.src='asset://art/'+a.id;img.onerror=()=>frame.replaceChildren(placeholder(a));frame.replaceChildren(img);}).catch(()=>{});
 }else frame.append(kind(a)==='link'?bookmarkVisual(a):(a.ext!=='pdf'&&SmartCards.fileVisual(a))||thumb(a,'',false,'eager'));
 frame.title='Double-click to preview';frame.ondblclick=()=>openPreview();
 return frame;
}
let hoverIntent=null;
function stopHover(){if(hoverIntent){clearTimeout(hoverIntent.timer);hoverIntent=null;}if(hoverPlayer){hoverPlayer.dispose();hoverPlayer=null;}}
function unmount(id){if(hoverIntent?.id===id){clearTimeout(hoverIntent.timer);hoverIntent=null;}if(hoverPlayer?.id===id)stopHover();cardCleanup.get(id)?.();cardCleanup.delete(id);const card=mounted.get(id);if(card){card._zoomMotion?.cancel();SmartCards.release(card);}card?.remove();mounted.delete(id);}
function makeCard(a){const card=el('article','card');card.id='gallery-option-'+a.id;card.dataset.id=a.id;card.setAttribute('role','option');card.setAttribute('aria-label',a.name);card.draggable=true;card.title=api.platform==='win32'?'Drag out to File Explorer · Alt-drag to a Canvas':'Drag out to Finder · Option-drag to a Canvas';card.onpointerdown=e=>{if(e.button===0&&e.pointerType!=='touch')api.prepareDrag(selection.ids.has(a.id)?selection.values():[a.id]);};card.ondragstart=e=>{stopHover();const ids=selection.ids.has(a.id)?selection.values():[a.id];if(e.altKey){e.dataTransfer.setData('application/x-canvaspro-assets',JSON.stringify(ids));e.dataTransfer.effectAllowed='copy';}else{e.preventDefault();safe(()=>api.startDrag(ids));}};card.ondragend=()=>CanvasWorkspace.clearDrag();const surface=el('div','card-surface');const type=kind(a);if(type==='audio')cardCleanup.set(a.id,audioTile(a,surface));else surface.append(type==='link'?bookmarkVisual(a):SmartCards.fileVisual(a)||thumb(a,'',true));
if(type==='video'||type==='audio'||a.ext==='gif'||a.ext==='gifv'){const hint=card.title;surface.addEventListener('pointerenter',()=>{card.title='';});surface.addEventListener('pointerleave',()=>{card.title=hint;});}
surface.classList.toggle('video-tile',type==='video');
if(!a.trash)surface.append(favoriteButton(a));if(type==='audio'){const duration=el('span','duration');surface.append(duration);getMediaInfo(a).then(info=>{if(info.duration)duration.textContent=timecode(info.duration);}).catch(()=>{});}
card.onpointerenter=e=>{if(type!=='video'&&type!=='audio')return;if(e.pointerType==='touch'||!$('#preview').hidden||selection.ids.size>1)return;if(hoverIntent?.id===a.id)return;stopHover();hoverIntent={id:a.id,timer:setTimeout(()=>{if(hoverIntent?.id!==a.id||!card.isConnected||!$('#preview').hidden||selection.ids.size>1)return;hoverIntent=null;const player=createPlayer(a,{compact:true,muted:type==='video'});player.id=a.id;hoverPlayer=player;surface.append(player.element);},180)};};card.onpointerleave=()=>{if(hoverIntent?.id===a.id){clearTimeout(hoverIntent.timer);hoverIntent=null;}if(hoverPlayer?.id===a.id)stopHover();};
const meta=el('div','card-meta'),details=el('div','card-details');details.append(el('span','',a.tags.length?a.tags.length+' tags':''));meta.append(el('span','card-name',a.name),details);card.append(surface,meta);card._parts={
 name:meta.firstChild,detail:details.lastChild,star:surface.querySelector('.favorite-toggle'),
 visual:type==='link'?surface.querySelector('.link-visual'):null
};card.oncontextmenu=e=>{e.preventDefault();e.stopPropagation();stopHover();if(!selection.ids.has(a.id))select(a.id);safe(()=>openLibraryItemMenu(selection.values()));};card.onclick=e=>{if(e.ctrlKey&&navigator.platform.includes('Mac'))return;if(!e.target.closest('.player-controls,.player-wave'))select(a.id,e);};card.ondblclick=e=>{if(!e.target.closest('.player-controls,.player-wave')){select(a.id);openPreview();}};return card;}
function scheduleGallery(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;renderWindow();});}
function renderWindow(anchorOverride=null){if(view==='canvas'||view==='infinite')return;
 const gallery=$('#gallery'),layer=$('#gallery-layer'),size=Number($('#zoom').value);
 if(pagedCatalog&&catalogLoading&&catalogLoading.key!==catalogKey)return;
 const restored=pendingGalleryPosition&&pendingGalleryPosition.key===viewIdentity()?pendingGalleryPosition:null;
 if(layoutDirty||!layout||layout.items!==visible||Math.abs(layout.width-gallery.clientWidth)>1||layout.target!==size||layout.mode!==galleryLayout){
  const anchor=anchorOverride||(layout?.items===visible?AssetLayout.anchorAt(layout,gallery.scrollTop,gallery.clientHeight):null);
  const footerHeight=showFileNamesEnabled()?galleryCardFooterHeight:()=>0;
  layout=AssetLayout.createLayout(galleryLayout,visible,gallery.clientWidth,size,assetRatio,footerHeight);layoutDirty=false;layer.style.height=layout.height+'px';
  const position=anchor&&layout.byId.get(anchor.id);if(position&&(anchorOverride||performance.now()>=restoreHoldUntil))gallery.scrollTop=position.y+anchor.offset*(position.width/anchor.width)-(anchor.viewportOffset||0);
 }
 let pendingShortfall=false;
 if(restored){
  const anchor=restored.anchor,position=anchor&&layout.byId.get(anchor.id);
  const target=position?position.y+anchor.offset*(position.width/anchor.width):restored.top;
  const maxScroll=Math.max(0,layout.height-gallery.clientHeight);
  if(target>maxScroll+2&&pagedCatalog&&assets.length<catalogTotal){
   pendingShortfall=true;
   if(!catalogLoading)safe(()=>loadLibraryPage({append:true}));
  }else{
   gallery.scrollTop=Math.min(target,maxScroll);
   pendingGalleryPosition=null;
   restoreHoldUntil=performance.now()+1200;
  }
 }
 if(pagedCatalog&&!pendingShortfall&&gallery.scrollTop+gallery.clientHeight>=layout.height-Math.max(200, gallery.clientHeight * 0.15)&&assets.length<catalogTotal)safe(()=>loadLibraryPage({append:true}));
 const scrollTop=gallery.scrollTop,viewportHeight=gallery.clientHeight;
 const showDimensions=showDimensionsEnabled();
 const indices=AssetLayout.visibleIndices(layout,scrollTop,viewportHeight),visibleList=indices.map(i=>visible[i].id),ids=new Set(visibleList);
 publishVisibleAssets(visibleList);
 for(const id of mounted.keys())if(!ids.has(id))unmount(id);
 for(const i of indices){
  const a=visible[i],position=layout.positions[i];
  let card=mounted.get(a.id);
  if(!card){card=makeCard(a);mounted.set(a.id,card);layer.append(card);}
  if(card._position!==position){
   card._position=position;
   card.style.width=position.width+'px';
   card.style.transform=`translate(${position.x}px,${position.y}px)`;
   card.style.setProperty('--surface-height',position.surfaceHeight+'px');
   card.style.setProperty('--card-width',position.width+'px');
  }
  if(showDimensions&&position.y<scrollTop+viewportHeight&&position.y+position.height>scrollTop)showThumbnailDimensions(a,card);
  const chosen=selection.ids.has(a.id),focused=a.id===selected;
  card.classList.toggle('selected',chosen);
  card.classList.toggle('focused',focused);
  if(card.getAttribute('aria-selected')!==String(chosen))card.setAttribute('aria-selected',String(chosen));
  if(card.getAttribute('aria-label')!==a.name)card.setAttribute('aria-label',a.name);
  const positionInList=String(i+1),listSize=String(pagedCatalog?catalogTotal:visible.length);
  if(card.getAttribute('aria-posinset')!==positionInList)card.setAttribute('aria-posinset',positionInList);
  if(card.getAttribute('aria-setsize')!==listSize)card.setAttribute('aria-setsize',listSize);
  const parts=card._parts,displayName=parts.visual?(a.captureMetadata?.linkPreview?.title||a.name.replace(/\.(url|webloc)$/i,'')):a.name;
  if(parts.name.textContent!==displayName)parts.name.textContent=displayName;
  if(parts.visual&&parts.visual.dataset.url!==a.url){
   const replacement=bookmarkVisual(a);
   SmartCards.release(parts.visual);
   parts.visual.replaceWith(replacement);
   parts.visual=replacement;
  }
  if(parts.star&&parts.star.getAttribute('aria-pressed')!==String(!!a.favorite)){
   parts.star.classList.toggle('is-favorite',!!a.favorite);
   parts.star.setAttribute('aria-pressed',String(!!a.favorite));
   parts.star.setAttribute('aria-label',a.favorite?'Remove from Favourites':'Add to Favourites');
   parts.star.title=parts.star.getAttribute('aria-label');
  }
  const detail=a.tags.length?a.tags.length+' tags':'';
  if(parts.detail.textContent!==detail)parts.detail.textContent=detail;
 }
  const ordered=indices.map(i=>mounted.get(visible[i].id)).filter(Boolean);
  for(const [index,card] of ordered.entries()){
   const before=layer.children[index];
   if(before!==card)layer.moveBefore(card,before||null);
  }
  syncGalleryActiveItem();
}
function filteredAssets(records){
 const q=$('#search').value.trim().toLowerCase(),type=$('#type').value;
 const list=records.filter(a=>{if(view==='trash'?!a.trash:a.trash)return false;if(!WorkbenchUI.accepts(a))return false;if(view==='folder'&&!a.folders.includes(collection))return false;if(view==='tags'&&!a.tags.length)return false;if(view==='favorites'&&!a.favorite)return false;if(['image','audio','video','pdf'].includes(view)&&kind(a)!==view)return false;if(view==='link'&&(kind(a)!=='link'||['social','recipe'].includes(SmartCards.type(a))))return false;if(['social','recipe'].includes(view)&&SmartCards.type(a)!==view)return false;if(tagFilter&&!a.tags.includes(tagFilter))return false;if(type!=='all'&&(type==='link'?(kind(a)!=='link'||['social','recipe'].includes(SmartCards.type(a))):kind(a)!==type&&SmartCards.type(a)!==type))return false;return !q||SmartSearch.includes(a,q);});
 if(WorkbenchUI.rankOrder())list.sort((x,y)=>WorkbenchUI.rank(x)-WorkbenchUI.rank(y));if($('#sort').value==='old')list.sort((a,b)=>a.imported.localeCompare(b.imported)||(a.importOrder||0)-(b.importOrder||0));if($('#sort').value==='name')list.sort((a,b)=>a.name.toLowerCase().localeCompare(b.name.toLowerCase()));if($('#sort').value==='name-desc')list.sort((a,b)=>b.name.toLowerCase().localeCompare(a.name.toLowerCase()));if($('#sort').value==='size')list.sort((a,b)=>b.size-a.size);if($('#sort').value==='size-asc')list.sort((a,b)=>a.size-b.size);if($('#sort').value==='kind')list.sort((a,b)=>a.ext.toLowerCase().localeCompare(b.ext.toLowerCase())||a.name.toLowerCase().localeCompare(b.name.toLowerCase()));if($('#sort').value==='rating')list.sort((a,b)=>(b.rating||0)-(a.rating||0));
 return list;
}
let tagCards=[],renderedTagCards=null,tagScrollTop=0,returnTag=null;
function isTagOverview(){return view==='tags'&&!tagFilter;}
function openTag(name){
 if(isTagOverview()){
  tagScrollTop=$('#tags-bar').scrollTop;
  returnTag=null;
 }else{
  returnTag=tagFilter;
  rememberGalleryPosition();
 }
 tagFilter=name;
 selection.clear();
 selected=null;
 restoreGalleryPosition();
 render();
}
function tagCard({name,count,previews}){
 const button=el('button','tag-card');
 button.type='button';
 button.title=name+' · right-click to rename or remove';
 button.onclick=()=>openTag(name);
 button.oncontextmenu=event=>{event.preventDefault();safe(()=>api.tagMenu(name));};
 const cover=el('span','tag-cover');
 cover.setAttribute('aria-hidden','true');
 for(let i=0;i<3;i++){
  const tile=el('span','tag-tile'),asset=previews[i];
  if(asset){
   const image=el('img');
   image.alt='';
   image.loading='lazy';
   image.decoding='async';
   image.onerror=()=>image.replaceWith(placeholder(asset));
   image.src=kind(asset)==='link'?'asset://link-cover/'+asset.id:'asset://thumb/'+asset.id+'?v=2';
   tile.append(image);
  }
  cover.append(tile);
 }
 button.append(cover,el('strong','',name),el('span','tag-count',count.toLocaleString()+(count===1?' item':' items')));
 return button;
}
function renderTagGrid(){
 const grid=$('#tags-bar'),overview=isTagOverview();
 $('.skip-link').setAttribute('href',overview?'#tags-bar':'#gallery');
 if(!$('#search').value){
  const example=overview?tagCards[0]?.name:visible.find(item=>item.tags?.length)?.tags[0];
  $('#search').placeholder=example?'Try “'+example+'”':'Search library';
 }
 if(!overview){
  if(view!=='tags')returnTag=null;
  if(renderedTagCards)grid.replaceChildren();
  renderedTagCards=null;
  return;
 }
 if(renderedTagCards===tagCards)return;
 const top=renderedTagCards?grid.scrollTop:tagScrollTop;
 grid.replaceChildren(...tagCards.map(tagCard));
 grid.scrollTop=top;
 renderedTagCards=tagCards;
 if(returnTag){
  const index=tagCards.findIndex(card=>card.name===returnTag);
  grid.children[index]?.focus({preventScroll:true});
  returnTag=null;
 }
}
function render(options={}){stopHover();
 $('#clear-result-filter').hidden=true;
 if(view==='canvas'){if($('#preview').hidden){visible=[];selection.sync([]);selected=null;}InfiniteCanvas.show(false);CanvasWorkspace.render();return;}CanvasWorkspace.show(false);
 if(view==='infinite'){$('#view-title').textContent='Infinite canvas';safe(hydrateCatalog);InfiniteCanvas.show(true);const wall=window.InfiniteCanvas?.scope()||[];visible=wall; selection.sync(wall.map(a=>a.id));selected=selection.focus;InfiniteCanvas.syncSelection();return;}InfiniteCanvas.show(false);
 const tags=view==='tags'&&tagFilter?(pagedCatalog?catalogNavigation?.tags:[...new Set(assets.filter(a=>!a.trash).flatMap(a=>a.tags))].sort()):null;
 if(tags&&tagFilter&&!tags.includes(tagFilter)){
  tagFilter=null;restoreGalleryPosition();
 }
 if(pagedCatalog&&catalogKey!==JSON.stringify(catalogQuery())){safe(loadLibraryPage);return;}
 if(pagedCatalog){visible=assets;selection.sync(visible.map(a=>a.id));selected=selection.focus;}
 else{
 visible=filteredAssets(assets);
 selection.sync(visible.map(a=>a.id));selected=selection.focus;
 }
if(pendingSelection){const id=pendingSelection;pendingSelection=null;if(selection.index.has(id)){selection.select(id);selected=selection.focus;}}
 const clearResult=$('#clear-result-filter'),type=$('#type');
 clearResult.hidden=view!=='smart'&&type.value==='all'&&!tagFilter;
 if(!clearResult.hidden){
   clearResult.textContent=tagFilter?'← All tags':view==='smart'?'Clear results ×':type.selectedOptions[0]?.textContent+' ×';
   if(view==='smart'&&WorkbenchUI.color){
     const swatch=el('span','active-colour-swatch');
     swatch.style.backgroundColor=WorkbenchUI.color;
     clearResult.prepend(swatch);
     clearResult.setAttribute('aria-label','Clear colour filter '+WorkbenchUI.color);
   }else clearResult.removeAttribute('aria-label');
   clearResult.onclick=()=>{if(view==='smart'){setView('all');return;}if(tagFilter){openTag(null);return;}type.value='all';syncViewMenu();render();};
 }
 $('#view-title').textContent=view==='smart'?WorkbenchUI.title:view==='folder'?collection:({all:'All files',favorites:'Favourites',tags:tagFilter||'Tags',trash:'Trash',image:'Images',audio:'Audio',video:'Video',social:'Social',recipe:'Recipes',pdf:'Documents',link:'Web links'})[view];
 const count=isTagOverview()?tagCards.length:pagedCatalog?catalogTotal:visible.length;
 $('#count').textContent=count.toLocaleString()+(isTagOverview()?' tag':' item')+(count===1?'':'s');
 renderTagGrid();
 renderEmptyState();renderWindow(options.anchor);paintSelection();if(!options.preserveInspector)renderInspector();}
function paintSelection(){for(const [id,card]of mounted){card.classList.toggle('selected',selection.ids.has(id));card.classList.toggle('focused',id===selected);card.setAttribute('aria-selected',String(selection.ids.has(id)));}const count=selection.ids.size;$('#selection-count').textContent=count===0?'':count.toLocaleString()+' selected';syncGalleryActiveItem();}
function syncGalleryActiveItem(){
 const gallery=$('#gallery'),active=mounted.get(selected);
 if(active){
  if(gallery.getAttribute('aria-activedescendant')!==active.id)gallery.setAttribute('aria-activedescendant',active.id);
 }else gallery.removeAttribute('aria-activedescendant');
}
function select(id,options={}){if(colorFocus&&!options.keepColorFocus)colorFocus=null;selection.select(id,options);selected=selection.focus;if(selection.ids.size>1)stopHover();paintSelection();if(view==='infinite')window.InfiniteCanvas?.syncSelection(selection.ids,selected);scheduleInspector();}
function showColorDetails(hex){colorFocus={hex};renderInspector();}
function scheduleInspector(){if(inspectorFrame)return;inspectorFrame=requestAnimationFrame(()=>{inspectorFrame=0;renderInspector();});}
async function bulkAction(operation){const ids=selection.values();if(!ids.length)return;await api.bulkUpdate(ids,operation);await refreshCurrent();const count=ids.length+' '+(ids.length===1?'file':'files');notify(operation.type==='trash'?(operation.trash?'Moved '+count+' to Trash.':'Restored '+count+'.'):'Updated '+count+'.');}
function renderSelectionInspector(){
 const box=$('#inspector'),ids=selection.values(),items=ids.map(id=>assetById.get(id)).filter(Boolean);box.replaceChildren(el('div','inspector-label','Selection'));
 const stack=el('div','selection-stack');
 const recent=items.slice(-5);
 for(const [i,a]of recent.entries()){
  const depth=recent.length-1-i;
  const face=el('div','stack-card'+(depth===0?' stack-card-lead':''));
  face.style.setProperty('--depth',String(depth));
  face.style.zIndex=String(10-depth);
  face.append(kind(a)==='link'?bookmarkVisual(a):thumb(a));
  stack.append(face);
 }box.append(stack,el('h2','selection-title',items.length.toLocaleString()+' files selected'),el('p','hint',new Set(items.map(a=>a.ext)).size+' file types'));
 const tags=section('Add tags to all');
 addInspectorEditor(tags,'Add tags to all','tag',name=>bulkAction({type:'tags',tags:tagNames(name)}),
  name=>items.every(item=>item.tags.includes(name)));
 box.append(tags);
 const untag=section('Remove tag from all');const untagInput=field('','Tag to remove, then Enter',async value=>{const tag=value.trim();if(tag)await bulkAction({type:'removeTags',tags:[tag]});});untagInput.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();untagInput.blur();}};const tagCounts=new Map();
 for(const item of items)for(const tag of item.tags||[])tagCounts.set(tag,(tagCounts.get(tag)||0)+1);
 const usage=el('div','chips');
 for(const [tag,count] of tagCounts){
   const chip=action(tag+' · '+count+'/'+items.length,()=>{untagInput.value=tag;untagInput.focus();},'chip');
   chip.title='Used on '+count+' of '+items.length+' selected files';
   usage.append(chip);
 }
 untag.append(usage,untagInput);box.append(untag);
 const rename=section('Rename files');rename.append(action('Rename '+items.length+' files…',()=>showActionDialog('rename-many',ids)));
 const collections=section('Add to collection');
 addInspectorEditor(collections,'Add to collection','collection',async name=>{
  if(!folders.includes(name)){
   await api.addFolder(name);
   folders.push(name);
  }
  await bulkAction({type:'collection',folder:name});
 },name=>items.every(item=>item.folders.includes(name)));
 box.append(collections);
 if(view!=='trash'){
  const canvas=section('Canvas');
  canvas.append(action('Add to Canvas…',()=>CanvasWorkspace.choose({ids})));
  box.append(canvas);
 }
 const favourites=section('Favourites');favourites.append(action(items.every(a=>a.favorite)?'Remove from Favourites':'Add to Favourites',()=>setFavorites(ids,!items.every(a=>a.favorite))));box.append(favourites);
 box.append(rename);
 const names=section('Selected files');const list=el('div','selection-names');for(const a of items.slice(0,8))list.append(el('p','',a.name));if(items.length>8)list.append(el('p','hint','and '+(items.length-8)+' more'));names.append(list);box.append(names);
 const actions=el('div','inspector-actions');
 const copy=action('Copy '+items.length+' files',async()=>{
  await api.copyFiles(ids);
  notify(items.length+' files copied.');
 },'primary');
 const restore=action('Restore selection',()=>bulkAction({type:'trash',trash:false}),'primary');
 const share=action('',()=>api.shareFiles(ids),'icon-button');
 share.title='Share…';
 share.setAttribute('aria-label',share.title);
 share.append(glyph('export'));
 const more=el('button','selection-more','…');
 more.title='More actions';
 more.setAttribute('aria-label',more.title);
 const menu=el('div','layout-menu selection-menu');
 menu.popover='auto';
 more.popoverTargetElement=menu;
 const exportCopies=action('Export copies',async()=>{
  const count=await api.exportFiles(ids);
  if(count)notify(count+' copies exported.');
 });
 const clear=action('Clear selection',()=>{selection.clear();selected=null;paintSelection();renderInspector();});
 const trash=view==='trash';
 if(trash){copy.classList.remove('primary');menu.append(copy);}
 menu.append(exportCopies,clear,trash
  ?action('Delete Permanently…',()=>deleteSelectedPermanently(ids),'danger')
  :action('Move selection to Trash',()=>bulkAction({type:'trash',trash:true}),'danger'));
 menu.addEventListener('click',event=>{if(event.target.closest('button'))menu.hidePopover();},true);
 actions.append(more,menu,share,trash?restore:copy);
 box.append(actions);
}
async function update(changes,{repaint=true,asset:a=current()}={}){if(!a)return;const saved=await api.update(a.id,changes);Object.assign(a,saved);a.trash=a.trash?1:0;a.searchText=SmartCards.enrichSearch(a);if(pagedCatalog)return refreshCurrent();navStats=null;renderNav();
if(repaint)render();else renderWindow();}
function field(value, placeholder, handler, multiline=false) {const input=el(multiline?'textarea':'input'); input.value=value; input.placeholder=placeholder; input.setAttribute('aria-label',placeholder); input.onchange=()=>safe(()=>handler(input.value)); return input;}
function tagNames(text){
 return text.split(',').map(word=>word.trim()).filter(Boolean);
}
function addInspectorEditor(section,label,kind,add,assigned,chips){
 const row=el('div','chips inspector-chip-row'),editor=el('div','select-popover inspector-editor');
 const plus=el('button','inspector-add');
 plus.type='button';
 plus.title=label;
 plus.setAttribute('aria-label',label);
 plus.append(glyph('plus',{size:13}));
 editor.id='editor-'+label.toLowerCase().replaceAll(' ','-');
 editor.popover='auto';
 editor.setAttribute('role','dialog');
 editor.setAttribute('aria-label',label);
 plus.popoverTargetElement=editor;
 plus.setAttribute('aria-controls',editor.id);
 plus.setAttribute('aria-haspopup','dialog');
 plus.setAttribute('aria-expanded','false');
 const input=el('input'),list=el('div','select-list'),create=el('button','select-item inspector-create');
 input.autofocus=true;
 input.setAttribute('aria-label','Search or create '+kind);
 const createLabel=el('span','select-item-label');
 create.append(glyph('plus',{size:13}),createLabel);
 let names=[],creating=false;
 function choose(name){
  if(!name||assigned(name)||(kind==='tag'&&!tagNames(name).length))return;
  editor.hidePopover();
  plus.focus({preventScroll:true});
  safe(()=>add(name));
 }
 function paint(){
  const text=input.value.trim(),query=text.toLowerCase();
  const matches=names.filter(name=>name.toLowerCase().includes(query));
  list.replaceChildren();
  for(const name of matches){
   if(assigned(name))continue;
   const option=el('button','select-item');
   option.title=name;
   option.append(el('span','select-item-label',name));
   option.onclick=()=>choose(name);
   list.append(option);
  }
  if(!list.childElementCount)list.append(el('div','inspector-no-matches',query?'No matches':'No available '+kind+'s'));
  list.scrollTop=0;
  list.hidden=creating;
  const exact=matches.find(name=>name.toLowerCase()===query);
  create.hidden=!!exact&&!creating;
  create.disabled=creating&&(!text||!!exact);
  createLabel.textContent=exact&&creating?'Already exists':text?'Create “'+text+'”':'Create new '+kind;
 }
 create.onclick=()=>{
  const name=input.value.trim();
  if(name){choose(name);return;}
  creating=true;
  input.placeholder=kind==='tag'?'New tags, comma-separated':'New collection name';
  paint();
  input.focus();
 };
 editor.onbeforetoggle=event=>{
  const open=event.newState==='open';
  plus.setAttribute('aria-expanded',String(open));
  input.value='';
  if(!open)return;
  creating=false;
  input.placeholder='Search '+kind+'s…';
  names=[...new Set(kind==='tag'?knownTags():folders)].sort((a,b)=>a.localeCompare(b));
  paint();
 };
 input.oninput=paint;
 editor.onkeydown=event=>{
  if(event.isComposing)return;
  const key=event.key;
  if(key==='Escape'){
   editor.hidePopover();
   plus.focus({preventScroll:true});
  }else if(key==='Enter'&&event.target===input){
   const name=input.value.trim();
   if(name&&!(creating&&create.disabled))choose(names.find(one=>one.toLowerCase()===name.toLowerCase())||name);
  }else if(key==='ArrowDown'||key==='ArrowUp'){
   const controls=[input,...editor.querySelectorAll('button:enabled')].filter(node=>node.checkVisibility());
   const next=controls.indexOf(event.target)+(key==='ArrowDown'?1:-1);
   controls[(next+controls.length)%controls.length]?.focus();
  }else return;
  event.preventDefault();
  event.stopPropagation();
 };
 if(chips)row.append(chips);
 row.append(plus);
 editor.append(input,list,create);
 section.append(row,editor);
}
function knownTags() {
  if(pagedCatalog&&catalogNavigation?.tags)return catalogNavigation.tags;
  return [...new Set(assets.filter(a=>!a.trash).flatMap(a=>a.tags))].sort((one,two)=>one.localeCompare(two));
}
function propertyPair(label,value,wide=false){
 const pair=el('div',wide?'property-wide':'');
 pair.append(el('dt','',label),el('dd','',String(value)));
 return pair;
}
function section(title) {const s=el('section');s.append(el('h3','',title));return s;}
function action(text,handler,cls='') {const b=el('button',cls,text); b.onclick=()=>safe(handler);return b;}
function removeAction(handler){const b=action('',handler,'chip-remove');b.append(glyph('close',{size:10}));b.setAttribute('aria-label','Remove');return b;}
function inspectorSource(asset,url){
  const row=el('div','inspector-source');
  const input=el('input','inspector-source-url');
  input.readOnly=true;
  input.value=url.href;
  input.title=url.href;
  input.setAttribute('aria-label','Source URL');
  const copy=action('',async()=>{await api.copySource(asset.id);notify('Source URL copied.');});
  const open=action('',()=>api.openLink(asset.id));
  for(const [button,label,icon] of [[copy,'Copy source URL','duplicates'],[open,'Open source in browser','arrow']]){
    button.type='button';
    button.title=label;
    button.setAttribute('aria-label',label);
    button.append(glyph(icon,{size:14}));
  }
  row.append(input,copy,open);
  return row;
}
function renderInspector() {
  if(inspectorFrame){cancelAnimationFrame(inspectorFrame);inspectorFrame=0;}
  if(localStorage.getItem('hide-inspector')===null && (current()||colorFocus||view==='canvas'||selection.ids.size)){
    document.body.classList.remove('hide-inspector');
  }
  if(view==='canvas'){CanvasWorkspace.renderInspector();return;}
  if(selection.ids.size>1){renderSelectionInspector();return;}
  const box=$('#inspector');
  if(colorFocus){renderColorDetails(box);return;}
  box.replaceChildren(el('div','inspector-label','File details'));const a=current();
  if(!a){const emptyIcon=el('div','inspector-empty-icon');emptyIcon.append(glyph('docText',{size:40}));box.append(emptyIcon,el('p','hint','Select a file to edit its name, notes, tags and collections. Press Space to preview it.'));return;}
  const k=kind(a);
  const similarButton=WorkbenchUI.canFindSimilar(a)?action('Find similar',()=>safe(()=>WorkbenchUI.similar(a.id)),'find-similar'):null;
  const url=URL.parse(a.url||'');
  const hasSource=url&&['http:','https:'].includes(url.protocol)&&!url.username&&!url.password;
  const nameInput=field(a.name,'File name',async value=>{
    const name=value.trim()||a.name;
    nameInput.value=name;
    if(name===a.name)return;
    try{await update({name},{asset:a});}
    catch(error){nameInput.value=a.name;throw error;}
  });
  nameInput.className='inspector-name-input';
  nameInput.onkeydown=event=>{
    if(event.isComposing||!['Enter','Escape'].includes(event.key))return;
    event.preventDefault();
    event.stopPropagation();
    if(event.key==='Escape')nameInput.value=a.name;
    nameInput.blur();
  };
  const format=(a.ext||k||'File').toUpperCase();
  box.append(inspectorPreview(a,format),nameInput);
  if(hasSource)box.append(inspectorSource(a,url));
  if(a.smart?.caption)box.append(el('p','inspector-caption',a.smart.caption));
  const notes=field(a.notes||'','Notes…',notes=>update({notes}),true);
  notes.className='inspector-notes';

  if(k==='image'){box.append(SmartCards.paletteSection(a));}
  else if(k==='video'||k==='audio'){const mediaDetails=el('p','hint','Reading media information…');box.append(mediaDetails);api.mediaInfo(a.id,true).then(info=>{if(selected!==a.id||!mediaDetails.isConnected)return;mediaDetails.textContent=[info.duration?'Duration '+timecode(info.duration):'',info.width&&info.height?info.width+' × '+info.height:'',info.codec||'',info.artist||'',info.album||''].filter(Boolean).join(' · ')||'Media information unavailable';}).catch(()=>mediaDetails.textContent='Media information unavailable');}
  else if(k==='link'&&a.captureMetadata){const metadata=a.captureMetadata;const source=section('Website');const details=el('dl','properties');for(const [label,value]of [['Original URL',metadata.pageUrl!==url?.href?metadata.pageUrl:''],['Website title',metadata.pageTitle],['Domain',URL.parse(metadata.pageUrl||'')?.hostname],['Capture date',metadata.capturedAt?new Date(metadata.capturedAt).toLocaleString():'']])if(value)details.append(propertyPair(label,value,label==='Original URL'||label==='Website title'));if(details.childElementCount){source.append(details);box.append(source);}}
  if(similarButton)box.append(similarButton);
  const tags=el('section');
  const tagHead=el('div','inspector-section-head');
  tagHead.append(el('h3','','Tags'));
  let tagWords=[...a.tags];
  const tagChips=el('div','chips file-tags');
  const moreTags=el('button','chip tag-overflow');
  function syncTags(){
    moreTags.remove();
    const extra=tagChips.childElementCount-4;
    tagChips.hidden=!tagChips.childElementCount;
    if(extra<=0||tagChips.classList.contains('expanded'))return;
    moreTags.textContent='+'+extra;
    moreTags.setAttribute('aria-label','Show '+extra+' more tags');
    tagChips.append(moreTags);
  }
  moreTags.onclick=()=>{
    tagChips.classList.add('expanded');
    syncTags();
    tagChips.children[4]?.querySelector('button')?.focus();
  };
  function tagChip(word){
    const chip=el('span','chip',word);
    chip.append(removeAction(()=>{
      tagWords=tagWords.filter(one=>one!==word);
      chip.remove();
      syncTags();
      update({tags:tagWords},{repaint:false});
    }));
    return chip;
  }
  function addTags(text){
    const words=tagNames(text);
    const added=[...new Set(words)].filter(word=>!tagWords.includes(word));
    if(!added.length)return;
    tagWords=[...tagWords,...added];
    for(const word of added)tagChips.append(tagChip(word));
    syncTags();
    update({tags:tagWords},{repaint:false});
  }
  const suggestions=TagSuggestions.mount(a,{add:word=>addTags(word)});
  tagHead.append(suggestions.button);
  for(const word of tagWords)tagChips.append(tagChip(word));
  syncTags();
  tags.append(tagHead);
  addInspectorEditor(tags,'Add tags','tag',addTags,name=>tagWords.includes(name),tagChips);
  tags.append(suggestions.results);
  box.append(tags);
  const coll=section('Collections');
  let collNames=[...a.folders];
  const collChips=el('div','chips');
  function collChip(name){
    const chip=el('span','chip',name);
    chip.append(removeAction(()=>{
      collNames=collNames.filter(one=>one!==name);
      chip.remove();
      collChips.hidden=!collNames.length;
      update({folders:collNames},{repaint:false});
    }));
    return chip;
  }
  function addCollection(text){
    const name=text.trim();
    if(!name||collNames.includes(name))return;
    if(!folders.includes(name)){
      folders.push(name);
      safe(()=>api.addFolder(name));
    }
    collNames=[...collNames,name];
    collChips.append(collChip(name));
    collChips.hidden=false;
    update({folders:collNames},{repaint:false});
  }
  for(const name of collNames)collChips.append(collChip(name));
  collChips.hidden=!collNames.length;
  addInspectorEditor(coll,'Add to collection','collection',addCollection,name=>collNames.includes(name),collChips);
  box.append(coll,notes);
  const props=section(k==='image'?'Image properties':'File properties');
  const dl=el('dl','properties');
  function property(label,value){
    dl.append(propertyPair(label,value));
  }
  property('Type',format);
  if(Number.isFinite(a.size))property('Size',bytes(a.size));
  if(k==='link'&&hasSource)property('Host',url.hostname);
  for(const [label,date] of [['Imported',a.imported],['Created',a.created]]){
    if(date&&Number.isFinite(new Date(date).getTime()))property(label,new Date(date).toLocaleDateString());
  }
  props.append(dl);
  box.append(props);
  if(k==='image'){
   const dimensions=propertyPair('Dimensions','Reading…'),sizeValue=dimensions.lastElementChild;
   dl.append(dimensions);
   api.imageSize(a.id).then(size=>{
    if(!sizeValue.isConnected)return;
    if(size?.width&&size?.height)sizeValue.textContent=size.width+' × '+size.height;
    else{dimensions.remove();}
   }).catch(()=>{dimensions.remove();});
  }
}
function renderColorDetails(box){
 const {hex}=colorFocus;
 let details=box.querySelector('.colour-details');
 if(!details){
  details=el('div','colour-details');
  const card=el('div','color-detail-card');
  const label=el('div','color-detail-label');
  const copy=el('button','color-detail-copy','⧉');
  copy.type='button';
  copy.onclick=()=>safe(async()=>{const {hex}=colorFocus;await api.copyColor(hex);notify(hex+' copied');});
  label.append(el('span',''),copy);
  card.append(el('div','color-detail-swatch'),label);
  const stats=el('div','color-detail-stats'),types=el('div','color-detail-types');
  for(const name of ['Items','Size','Images','GIFs','Videos','Links']){
   const line=el('div','color-stat');
   line.append(el('span','',name),el('span',''));
   (name==='Items'||name==='Size'?stats:types).append(line);
  }
  const nearby=section('Nearby colours');
  nearby.append(el('div','color-palette nearby-colour-grid'));
  details.append(card,stats,el('div','color-detail-divider'),types,nearby);
  box.replaceChildren(el('div','inspector-label','Colour details'),details);
 }
 details.querySelector('.color-detail-swatch').style.backgroundColor=hex;
 details.querySelector('.color-detail-label span').textContent=hex.toUpperCase();
 const copy=details.querySelector('.color-detail-copy');
 copy.title='Copy '+hex;
 copy.setAttribute('aria-label',copy.title);
 const rgb=value=>[1,3,5].map(i=>parseInt(value.slice(i,i+2),16));
 const distance=([r,g,b],[x,y,z])=>(r-x)**2+(g-y)**2+(b-z)**2;
 const base=rgb(hex),selectedHex=hex.toLowerCase();
 const palette=new Map(),counts={image:0,gif:0,video:0,link:0};
 let total=0,size=0;
 for(const asset of assets){
  if(asset.trash)continue;
  for(const entry of asset.smart?.palette||[]){
   const key=entry.hex?.toLowerCase();
   if(!key||key===selectedHex||palette.has(key))continue;
   const channels=rgb(key);
   palette.set(key,{hex:key,channels,distance:distance(channels,base)});
  }
  if(!WorkbenchUI.colourMatch(asset,hex))continue;
  total++;size+=Number(asset.size)||0;
  const type=kind(asset);
  if(type in counts)counts[type]++;
  if(asset.ext==='gif')counts.gif++;
 }
 const values=[total,bytes(size),counts.image,counts.gif,counts.video,counts.link];
 details.querySelectorAll('.color-stat span:last-child').forEach((node,i)=>{node.textContent=String(values[i]);});
 const chosen=[];
 for(const candidate of [...palette.values()].sort((a,b)=>a.distance-b.distance)){
  if(chosen.every(other=>distance(other.channels,candidate.channels)>900))chosen.push(candidate);
  if(chosen.length===6)break;
 }
 const swatches=details.querySelector('.color-palette');
 const oldButtons=new Map([...swatches.querySelectorAll('button')].map(button=>[button.dataset.hex,button]));
 const focusIndex=[...oldButtons.values()].indexOf(document.activeElement);
 for(const [index,candidate] of chosen.entries()){
  const value=candidate.hex;
  let button=oldButtons.get(value);
  if(!button){
   button=el('button','color-swatch');
   button.type='button';
   button.dataset.hex=value;
   button.style.backgroundColor=value;
   button.title=value;
   button.setAttribute('aria-label','Show files with '+value);
   button.onclick=()=>safe(()=>WorkbenchUI.findColor(value));
  }
  oldButtons.delete(value);
  const before=swatches.children[index];
  if(before!==button)swatches.insertBefore(button,before||null);
 }
 for(const button of oldButtons.values())button.remove();
 if(chosen.length)swatches.querySelector('.hint')?.remove();
 else if(!swatches.firstChild)swatches.append(el('p','hint','No nearby colours are indexed yet.'));
 if(focusIndex>=0&&!swatches.contains(document.activeElement)){
  swatches.querySelectorAll('button')[Math.min(focusIndex,chosen.length-1)]?.focus({preventScroll:true});
 }
}
function openPreview(scopeOverride=null){stopHover();if(!selected&&visible.length)select(visible[0].id);if(!current())return;const wall=view==='infinite'?window.InfiniteCanvas?.scope():null;if(view==='infinite')window.InfiniteCanvas?.rememberPreview(selected);previewScope=Array.isArray(scopeOverride)?scopeOverride:wall||(selection.ids.size>1?visible.filter(a=>selection.ids.has(a.id)):pagedCatalog?null:visible);$('#preview').hidden=false;document.body.classList.add('preview-open');$('main').inert=true;renderPreview();if(previewPlayer?.focusContent)previewPlayer.focusContent();else $('#preview').focus({preventScroll:true});}
function closePreview(){previewScope=null;previewPlayer?.dispose();previewPlayer=null;$('#preview').hidden=true;const infinite=view==='infinite';if(infinite)window.InfiniteCanvas?.restorePreview();document.body.classList.remove('preview-open');$('#preview-content').replaceChildren();$('main').inert=false;scheduleInspector();SidebarUI.syncAccessibility();if(view==='canvas'){const item=CanvasWorkspace.doc&&[...CanvasWorkspace.doc.items.values()].find(item=>item.assetId===selected);if(item&&assetById.get(selected)?.trash===0)CanvasWorkspace.select([item.id]);selection.clear();selected=null;CanvasWorkspace.viewport.focus({preventScroll:true});}else if(infinite){window.InfiniteCanvas?.syncSelection();window.InfiniteCanvas?.focusSelected();}else{revealGallerySelection();$('#gallery').focus({preventScroll:true});}}
function mountRasterPreview(a,unsupported){
 const element=el('div','raster-preview');
 const image=el('img','image-preview');
 let progressive=/^(png|jpe?g|jfif|jpe|insp|avif|bmp|heic|heif|tiff?)$/.test(a.ext);
 const nativeOnly=/^(psd|psb|jpegxl|jxl|insp|heic|heif|tiff?)$/.test(a.ext);
 const original='asset://file/'+a.id,preview='asset://preview/'+a.id;
 let zoom=1,detail=0,disposed=false,request=0,timer,offset={x:0,y:0},drag=null,zoomMotion=null;
 image.alt=a.name;image.draggable=false;
 image.style.visibility='hidden';
 image.onload=()=>{image.style.visibility='';fit();};
 function fit(){
  if(!image.naturalWidth||!image.naturalHeight)return;
  const width=element.clientWidth,height=element.clientHeight;
  if(!width||!height)return;
  const scale=Math.min(width/image.naturalWidth,height/image.naturalHeight);
  image.style.width=Math.max(1,Math.round(image.naturalWidth*scale))+'px';
  image.style.height=Math.max(1,Math.round(image.naturalHeight*scale))+'px';
 }
 element.append(image);
 function loadBaseImage(){
  progressive=false;
  image.onerror=()=>{
   if(disposed)return;
   if(image.src===preview)unsupported();
   else image.src=preview;
  };
  image.src=nativeOnly?preview:original;
 }
 if(progressive){
  const cached=mounted.get(a.id)?.querySelector('.card-surface img');
  image.src=cached?.naturalWidth?cached.currentSrc:'asset://thumb/'+a.id+'?v=2&cached';
 }else loadBaseImage();
 function paint(animate=false){
  const from=animate&&!Motion.reduced()?getComputedStyle(image).transform:null;
  zoomMotion?.cancel();
  const transform=`translate(${offset.x}px,${offset.y}px) scale(${zoom})`;
  image.style.transform=transform;
  if(from&&from!=='none')zoomMotion=image.animate([{transform:from},{transform}],zoomTiming);
 }
 function load(){
  if(disposed||!progressive)return;
  const rect=element.getBoundingClientRect(),wanted=Math.max(rect.width,rect.height)*Math.min(devicePixelRatio||1,2)*zoom;
  const size=[960,1800,3200,4096].find(size=>size>=wanted)||4096;
  if(size<=detail)return;
  detail=size;
  const src='asset://image-detail/'+a.id+'?size='+size,token=++request;
  const next=new Image();
  next.onload=()=>{
   if(disposed||token!==request)return;
   image.src=next.src;
  };
  next.onerror=()=>{
   if(disposed||token!==request||image.naturalWidth)return;
   loadBaseImage();
  };
  next.src=src;
 }
 function setZoom(value,point,animate=false){
  const previous=zoom;
  zoom=Math.max(1,Math.min(8,value));
  if(zoom===1)offset={x:0,y:0};
  else if(point){
   const rect=element.getBoundingClientRect(),ratio=zoom/previous;
   const x=point.clientX-rect.left-rect.width/2,y=point.clientY-rect.top-rect.height/2;
   offset={x:x+(offset.x-x)*ratio,y:y+(offset.y-y)*ratio};
  }
  paint(animate);
  if(progressive){clearTimeout(timer);timer=setTimeout(load,90);}
 }
 element.addEventListener('wheel',event=>{
  if(!event.ctrlKey&&!event.metaKey&&zoom===1)return;
  event.preventDefault();
  if(event.ctrlKey||event.metaKey){
   const unit=event.deltaMode===1?16:event.deltaMode===2?element.clientHeight:1;
   setZoom(zoom*Math.exp(-event.deltaY*unit*.008),event,Math.abs(event.deltaY*unit)>=40);
  }
  else{offset.x-=event.deltaX;offset.y-=event.deltaY;paint();}
 },{passive:false});
 element.addEventListener('pointerdown',event=>{
  if(zoom===1||event.button!==0)return;
  paint();
  drag={id:event.pointerId,x:event.clientX-offset.x,y:event.clientY-offset.y};
  element.setPointerCapture(event.pointerId);
 });
 element.addEventListener('pointermove',event=>{
  if(drag?.id!==event.pointerId)return;
  offset={x:event.clientX-drag.x,y:event.clientY-drag.y};paint();
 });
 element.addEventListener('lostpointercapture',()=>drag=null);
 const observer=new ResizeObserver(()=>{fit();load();});observer.observe(element);
 queueMicrotask(()=>{fit();load();});
 paint();
 return {element,zoomBy:factor=>setZoom(zoom*factor,null,true),resetZoom:()=>setZoom(1,null,true),
  dispose(){disposed=true;zoomMotion?.cancel();clearTimeout(timer);observer.disconnect();image.removeAttribute('src');element.remove();}};
}
async function requestDocumentPreview(id,signal){
 signal.throwIfAborted();
 const token=crypto.randomUUID();
 const cancel=()=>api.cancelDocumentPreview(token);
 signal.addEventListener('abort',cancel,{once:true});
 try{return await api.documentPreview(id,token);}
 finally{signal.removeEventListener('abort',cancel);}
}
function documentActions(asset){
 const bar=el('div','reader-toolbar');
 if(['darwin','win32'].includes(api.platform))bar.append(action('Open With…',()=>chooseFileApplication(asset.id)));
 else bar.append(action('Open original',()=>api.openFile(asset.id)));
 return bar;
}
function renderPreview(){previewPlayer?.dispose();previewPlayer=null;const a=current();if(!a)return;const scope=previewScope||visible;const i=scope.findIndex(x=>x.id===a.id),total=pagedCatalog&&!previewScope?catalogTotal:scope.length;$('#preview').setAttribute('aria-label','Preview: '+a.name);$('#preview-file-name').textContent=a.name;$('#preview-index').textContent=(i+1).toLocaleString()+' / '+total.toLocaleString();$('#previous').disabled=i<=0;$('#next').disabled=i>=total-1;
  const arrow=document.activeElement;
  if(arrow===$('#previous')&&$('#previous').disabled)($('#next').disabled?$('#preview'):$('#next')).focus({preventScroll:true});
  else if(arrow===$('#next')&&$('#next').disabled)($('#previous').disabled?$('#preview'):$('#previous')).focus({preventScroll:true});
  const content=$('#preview-content');content.replaceChildren();const unsupported=()=>{const div=el('div','unsupported');div.append(placeholder(a),el('p','',api.platform==='win32'?'Preview this file with its Windows preview handler.':'Open this file with macOS Quick Look.'),action(api.platform==='win32'?'Windows preview':'Quick Look',()=>safe(()=>api.quickLook(a.id))));content.replaceChildren(div);};
if(api.platform==='win32'&&['doc','rtf','odt','xls','ppt'].includes(a.ext)){
 const viewer=el('div','document-viewer');
 const actions=documentActions(a);
 actions.prepend(action('Windows preview',()=>api.quickLook(a.id)));
 viewer.append(actions,placeholder(a));
 content.append(viewer);
}else if(['doc','docx','rtf','odt'].includes(a.ext)){
 previewPlayer=mountWordReader(a);
 content.append(previewPlayer.element);
}else if(kind(a)==='pdf'){
 previewPlayer=mountPdfReader(a);
 content.append(previewPlayer.element);
}else if(['xlsx','pptx'].includes(a.ext)){
 previewPlayer=mountOfficeReader(a);
 content.append(previewPlayer.element);
}else if(a.ext==='ai'){
 const viewer=el('div','document-viewer');
 viewer.append(documentActions(a));
 const status=el('p','','Preparing preview…');
 const frame=el('iframe','document-pdf');frame.title=a.name;
 const controller=new AbortController();
 previewPlayer={dispose(){controller.abort();}};
 viewer.append(status);
 content.append(viewer);
 (async()=>{
  const source='asset://document-pdf/'+a.id;
  const response=await fetch(source,{signal:controller.signal});
  if(!response.ok)throw Error('Preview unavailable');
  await response.body?.cancel();
  frame.src=source;
  if(!controller.signal.aborted)status.replaceWith(frame);
 })().catch(()=>{if(!controller.signal.aborted)status.textContent='Preview unavailable. Open the original to view this file.';});
}else if(['aep','aepx','aet','aetx','xls','ppt','pages','numbers','key'].includes(a.ext)){
 const viewer=el('div','document-viewer');
 viewer.append(documentActions(a));
 const image=el('img','project-preview');
 image.alt=a.name;
 image.onerror=()=>image.replaceWith(placeholder(a));
 image.src='asset://preview/'+a.id;
 viewer.append(image);
 content.append(viewer);
}else if(SmartCards.isNote(a)){previewPlayer=SmartCards.mountNote(a);content.append(previewPlayer.element);}else if(CanvasFormats.supports(a.ext)){previewPlayer=CanvasFormats.mount(a);content.append(previewPlayer.element);}else if(['video','audio'].includes(kind(a))){previewPlayer=createPlayer(a);content.append(previewPlayer.element);}else if(kind(a)==='image'){previewPlayer=mountRasterPreview(a,unsupported);content.append(previewPlayer.element);}else if(kind(a)==='link'){previewPlayer=mountBookmark(a);content.append(previewPlayer.element);}else if(['md','txt','json','csv','css','js','ts','xml','log'].includes(a.ext)){
 previewPlayer=mountTextReader(a);
 content.append(previewPlayer.element);
}else {const img=el('img','image-preview');img.alt=a.name;img.src='asset://preview/'+a.id;img.onerror=()=>{if(img.parentElement!==content)return;unsupported();const message=content.querySelector('.unsupported p');if(message)message.textContent=['swf','epub'].includes(a.ext)?'This format needs a compatible preview plugin. Importing, organizing and exporting remain available.':'No compatible preview decoder is available for this file on this Mac.';};content.append(img);}
 showThumbnailDimensions(a,content);
}
async function openPaletteAsset(asset){
 if(!asset)return;
 const currentAsset=assetById.get(asset.id);
 const merged=currentAsset?Object.assign(currentAsset,asset):asset;
 if(!currentAsset)assetById.set(asset.id,merged);
 if(!merged.searchText)merged.searchText=SmartCards.enrichSearch(merged);
 if(!$('#preview').hidden)closePreview();
 selection.clear();selected=null;
 if(view!=='all')setView('all',null,false,{clearSearch:true});
 select(asset.id);
 revealGallerySelection();
 openPreview();
}
function revealGallerySelection(){
 if(!selected)return;
 if(view==='canvas'){CanvasWorkspace.revealPreviewAsset(selected);return;}
 if(!layout||layout.items!==visible)renderWindow();
 const p=layout?.byId.get(selected);if(!p)return;
 const gallery=$('#gallery'),bottom=p.y+p.height;
 if(p.y<gallery.scrollTop)gallery.scrollTop=p.y;
 else if(bottom>gallery.scrollTop+gallery.clientHeight)gallery.scrollTop=Math.max(p.y,bottom-gallery.clientHeight);
 scheduleGallery();
}
async function revealAssetInLibrary(id){
 if(!id)return;
 const identity=viewIdentity();
 const quiet=async()=>{
  for(let i=0;i<200;i++){
   if(!catalogLoading&&!catalogHydration)return;
   await new Promise(resolve=>setTimeout(resolve,20));
  }
 };
 await quiet();
 if(viewIdentity()!==identity)return;
 if(!assetById.has(id))await refresh();
 await quiet();
 while(viewIdentity()===identity&&pagedCatalog&&!assetById.has(id)&&assets.length<catalogTotal){
  const count=assets.length;
  await loadLibraryPage({append:true});
  if(assets.length<=count)break;
 }
 if(viewIdentity()!==identity||!selection.index.has(id))return;
 pendingGalleryPosition=null;
 restoreHoldUntil=0;
 select(id);
 revealGallerySelection();
}
window.revealAssetInLibrary=revealAssetInLibrary;
api.onRevealCapture(id=>safe(async()=>{
  if(!$('#preview').hidden)closePreview();
  $('#search').value='';$('#type').value='all';tagFilter=null;
  setView('all',null,false,{type:'all'});
  await revealAssetInLibrary(id);
}));
function move(delta,extend=false,direction=''){
 const isPreview=!$('#preview').hidden,pool=isPreview?(previewScope||visible):visible;if(!pool.length)return;
 const scope=isPreview?previewScope:null;
 const i=scope?scope.findIndex(a=>a.id===selected):(selection.index.get(selected)??-1),vertical=['ArrowUp','ArrowDown'].includes(direction);
 let next=Math.max(0,Math.min(pool.length-1,i<0?0:i+delta));
 if(vertical&&i>=0){
  if(view==='canvas')next=pool.findIndex(a=>a.id===CanvasWorkspace.verticalPreviewNeighbor(selected,pool,delta));
  else{
   if(!layout||layout.items!==visible)renderWindow();
   const candidate=layout&&AssetLayout.verticalNeighbor(layout,selected,delta);
   next=scope?scope.findIndex(a=>a.id===visible[candidate]?.id):(candidate??i);
  }
  if(next<0)next=i;
 }
 if(pagedCatalog&&delta>0&&next===i&&pool.length<catalogTotal&&(!isPreview||!previewScope)){
  const focus=selected;
  safe(async()=>{const previous=pool.length;await (catalogLoading?.promise||loadLibraryPage({append:true}));if(selected===focus&&visible.length>previous)move(delta,extend,direction);});
  return;
 }
 if(next===i)return;
 if(isPreview&&previewScope){selected=pool[next].id;selection.focus=selected;paintSelection();scheduleInspector();}
 else select(pool[next].id,{shiftKey:extend});
 revealGallerySelection();
 if(isPreview)renderPreview();
}
async function importing(operation){const canvasId=view==='canvas'?CanvasWorkspace.doc?.board.id:null;const r=await operation();if(r){if(r.ids?.length)await refreshCaptured(r.ids);else if(!Array.isArray(r.ids))await refreshCurrent();if(canvasId&&r.ids?.length)await CanvasWorkspace.imported(canvasId,r.ids);notify(`${r.imported} imported · ${r.duplicates} ${r.duplicates===1?'duplicate':'duplicates'}${r.skipped?' · '+r.skipped+' skipped':''}${r.errors.length?'\n'+r.errors.slice(0,3).join('\n'):''}`);}}
function importDialog(directory=false){return safe(()=>importing(()=>api.importDialog(collection,directory)));}
$('#import').onclick=()=>importDialog();$('#import-folder').onclick=()=>importDialog(true);api.onImport(()=>importDialog());api.onProgress(p=>{if(p)notify('Importing '+p.count+': '+p.name);});
$('.search').addEventListener('click',event=>{if(!event.target.closest('button,input'))$('#search').focus();});
$('#search').oninput=()=>{ const gallery=$('#gallery'); const pos=gallery.scrollTop; pendingGalleryPosition={key:viewIdentity(),top:pos,count:visible.length,anchor:AssetLayout.anchorAt(layout,gallery.scrollTop,gallery.clientHeight)};$('#gallery').scrollTop=0;SmartSearch.schedule();render();};$('#type').onchange=()=>{ syncViewMenu();pendingGalleryPosition=null;$('#gallery').scrollTop=0;pagedCatalog?safe(()=>refreshCurrent()):render();};$('#sort').onchange=()=>{localStorage.setItem('sort-order',$('#sort').value);syncViewMenu();pendingGalleryPosition=null;$('#gallery').scrollTop=0;pagedCatalog?safe(()=>refreshCurrent()):render();};
function syncMenu(menu,attr,value){if(!menu)return;for(const option of menu.querySelectorAll('['+attr+']'))option.setAttribute('aria-checked',String(option.getAttribute(attr)===String(value)));}
function positionMenu(menu,button){if(!menu||!button||menu.id==='import-menu'||!menu.matches(':popover-open'))return;const rect=button.getBoundingClientRect();menu.style.top=(rect.bottom+8)+'px';menu.style.left=Math.max(8,Math.min(innerWidth-menu.offsetWidth-8,rect.right-menu.offsetWidth))+'px';}
for(const menu of document.querySelectorAll('[popover][role="menu"]:not(#view-menu)')){
 const button=document.querySelector('[popovertarget="'+menu.id+'"]');
 const items=()=>[...menu.querySelectorAll('[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"]')].filter(el=>!el.hidden&&!el.disabled);
 menu.addEventListener('toggle',event=>{
  if(button)button.setAttribute('aria-expanded',String(event.newState==='open'));
  if(event.newState==='open'){positionMenu(menu,button);const list=items();list.forEach((el,i)=>el.tabIndex=i===0?0:-1);list[0]?.focus();}
 });
 if(button)addEventListener('resize',()=>positionMenu(menu,button));
 menu.addEventListener('keydown',event=>{
  if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
  const list=items();if(!list.length)return;
  event.preventDefault();
  const index=list.indexOf(document.activeElement);
  const next=event.key==='Home'?0:event.key==='End'?list.length-1:(index+(event.key==='ArrowDown'?1:-1)+list.length)%list.length;
  list.forEach((el,i)=>el.tabIndex=i===next?0:-1);list[next].focus();
 });
}
const importMenu=$('#import-menu');
const importMenuButton=$('#import-menu-button');
$('.sidebar').addEventListener('scroll',()=>{
 if(!importMenu.matches(':popover-open'))return;
 const trigger=importMenuButton.getBoundingClientRect();
 if(trigger.bottom<=$('.window-space').getBoundingClientRect().bottom)importMenu.hidePopover();
},{passive:true});
importMenu.addEventListener('keydown',event=>{
 if(event.key!=='Escape')return;
 event.preventDefault();
 event.stopPropagation();
 importMenu.hidePopover();
 importMenuButton.focus({preventScroll:true});
});
for(const menu of [importMenu,$('#canvas-output-menu')]){
 menu?.addEventListener('click',event=>{if(event.target.closest('button'))menu.hidePopover();});
}
function enableGalleryDragSelection(gallery){
 const layer=$('#gallery-layer');
 gallery.addEventListener('pointerdown',start=>{
  if(start.button!==0||start.pointerType!=='mouse'||!layout||!layout.positions.length)return;
  if(start.target!==gallery&&start.target!==layer)return;
  const bounds=gallery.getBoundingClientRect(),width=gallery.clientWidth,height=gallery.clientHeight;
  const x=start.clientX-bounds.left,y=start.clientY-bounds.top;
  if(x>=width||y>=height)return;
  const origin=y+gallery.scrollTop,initial=selection.values(),focus=selection.focus,anchor=selection.anchor;
  const additive=start.shiftKey||start.metaKey||start.ctrlKey;
  const rect=el('div','gallery-selection');
  rect.setAttribute('aria-hidden','true');
  const controller=new AbortController(),options={signal:controller.signal};
  let pointer=start,frame=0;
  function draw(){
   frame=0;
   const px=Math.max(0,Math.min(width,pointer.clientX-bounds.left));
   const py=Math.max(0,Math.min(height,pointer.clientY-bounds.top));
   const before=gallery.scrollTop;
   if(py<24||py>height-24)gallery.scrollTop+=py<24?py-24:py-height+24;
   if(before!==gallery.scrollTop)frame=requestAnimationFrame(draw);
   const left=Math.min(x,px),right=Math.max(x,px);
   const top=Math.min(origin,py+gallery.scrollTop),bottom=Math.max(origin,py+gallery.scrollTop);
   Object.assign(rect.style,{left:left+'px',top:top+'px',width:right-left+'px',height:bottom-top+'px'});
   const ids=new Set(additive?initial:[]);
   for(const index of AssetLayout.visibleIndices(layout,top,bottom-top,0)){
    const item=layout.positions[index];
    if(item.x<right&&item.x+item.width>left&&item.y<bottom&&item.y+item.height>top)ids.add(item.id);
   }
   selection.ids=ids;
   selected=selection.focus=selection.anchor=ids.values().next().value||null;
   paintSelection();
  }
  function finish(cancel){
   controller.abort();
   if(gallery.hasPointerCapture(start.pointerId))gallery.releasePointerCapture(start.pointerId);
   if(!rect.isConnected)return;
   cancelAnimationFrame(frame);
   if(cancel){
    selection.ids=new Set(initial);
    selection.anchor=anchor;
    selected=selection.focus=focus;
    paintSelection();
   }else{
    colorFocus=null;
    scheduleInspector();
   }
   rect.remove();
  }
  gallery.setPointerCapture(start.pointerId);
  gallery.addEventListener('pointermove',event=>{
   if(event.pointerId!==start.pointerId)return;
   pointer=event;
   if(!rect.isConnected){
    if(Math.hypot(event.clientX-start.clientX,event.clientY-start.clientY)<4)return;
    stopHover();
    gallery.append(rect);
   }
   if(!frame)frame=requestAnimationFrame(draw);
  },options);
  gallery.addEventListener('pointerup',event=>{
   if(event.pointerId!==start.pointerId)return;
   if(rect.isConnected){pointer=event;cancelAnimationFrame(frame);draw();}
   finish(false);
  },options);
  gallery.addEventListener('lostpointercapture',event=>{if(event.pointerId===start.pointerId)finish(true);},options);
  window.addEventListener('blur',()=>finish(true),options);
  window.addEventListener('keydown',event=>{
   if(event.key==='Escape'){event.stopPropagation();event.preventDefault();finish(true);}
  },{...options,capture:true});
 });
}
enableGalleryDragSelection($('#gallery'));
$('#gallery').addEventListener('scroll',()=>{stopHover();scheduleGallery();},{passive:true});
let lastGalleryWidth=0;
new ResizeObserver(entries=>{
  const width=entries[0]?.contentRect.width??$('#gallery').clientWidth;
  if(Math.abs(width-lastGalleryWidth)<1)return;
  lastGalleryWidth=width;
  scheduleGallery();
}).observe($('#gallery'));
let zoomPointer=null;
const zoomGallery=$('#gallery'),zoomSlider=$('#zoom');
const zoomTokens=getComputedStyle(document.documentElement);
const zoomTiming={duration:parseFloat(zoomTokens.getPropertyValue('--duration-instant')),easing:zoomTokens.getPropertyValue('--ease-out').trim()};
let zoomTarget=230;
let galleryZoomFrame=0,pendingZoomSize=null;
const savedSize=Number(localStorage.getItem('tile-size'));
if(savedSize>=140&&savedSize<=360)zoomSlider.value=savedSize;
zoomTarget=Number(zoomSlider.value)||230;
zoomGallery.addEventListener('pointermove',event=>zoomPointer={x:event.clientX,y:event.clientY},{passive:true});
zoomGallery.addEventListener('pointerleave',()=>zoomPointer=null);
function setZoomSize(target){
 cancelAnimationFrame(galleryZoomFrame);galleryZoomFrame=0;pendingZoomSize=null;
 target=Math.max(140,Math.min(360,Math.round(target)));
 if(target===zoomTarget)return;
 zoomTarget=target;
 zoomSlider.value=String(target);
 localStorage.setItem('tile-size',String(target));
 stopHover();
 const bounds=zoomGallery.getBoundingClientRect();
 const hovered=zoomPointer&&document.elementFromPoint(zoomPointer.x,zoomPointer.y)?.closest('.card');
 const position=hovered&&zoomGallery.contains(hovered)?hovered._position:null;
 const viewportOffset=position?zoomPointer.y-bounds.top:null;
 const anchor=position?{id:position.id,width:position.width,
  offset:zoomGallery.scrollTop+viewportOffset-position.y,viewportOffset
 }:null;
 const animate=!Motion.reduced()&&!document.body.classList.contains('resizing');
 const previous=new Map();
 if(animate)for(const [id,card] of mounted)previous.set(id,card.getBoundingClientRect());
 for(const card of mounted.values())card._zoomMotion?.cancel();
 renderWindow(anchor);
 if(!animate)return;
 const moves=[];
 for(const [id,card] of mounted){
  const from=previous.get(id);
  if(!from)continue;
  const to=card.getBoundingClientRect();
  if(!to.width||!to.height||!from.width||!from.height)continue;
  if(Math.max(Math.abs(from.x-to.x),Math.abs(from.y-to.y),Math.abs(from.width-to.width),Math.abs(from.height-to.height))<1)continue;
  moves.push({card,from,to});
 }
 for(const {card,from,to} of moves){
  const {x,y}=card._position;
  card._zoomMotion=card.animate([
   {transformOrigin:'top left',transform:`translate(${x+from.x-to.x}px,${y+from.y-to.y}px) scale(${from.width/to.width},${from.height/to.height})`},
   {transformOrigin:'top left',transform:card.style.transform}
  ],zoomTiming);
 }
}
zoomSlider.oninput=()=>setZoomSize(Number(zoomSlider.value)||230);
function zoomView(direction){
 if(!$('#preview').hidden){
  if(!previewPlayer?.zoomBy){if(direction)notify('Zoom not available for this preview type');return;}
  if(direction)previewPlayer.zoomBy(1.4**direction);else previewPlayer.resetZoom();
  return;
 }
 if(view==='canvas'){
  if(direction)CanvasWorkspace.zoom(1.2**direction);else CanvasWorkspace.fit();
  return;
 }
 if(view==='infinite'){InfiniteCanvas.zoomBy(1.25**direction,!direction);return;}
 pendingZoomSize=direction?Math.max(140,Math.min(360,(pendingZoomSize??zoomTarget)+30*direction)):230;
 if(!galleryZoomFrame)galleryZoomFrame=requestAnimationFrame(()=>setZoomSize(pendingZoomSize));
}
api.onViewZoom(zoomView);
$('#show-extension').onclick=()=>safe(()=>api.showExtension());
const narrowInspectorWidth=880;
let narrowPanelOpen=false;
function closeNarrowInspector(){
 if(!narrowPanelOpen)return;
 narrowPanelOpen=false;
 document.body.classList.remove('narrow-panel-open');
 $('#narrow-inspector-close')?.remove();
}
function ensureNarrowClose(){
 if(!narrowPanelOpen||!document.body.classList.contains('narrow-inspector')||$('#narrow-inspector-close'))return;
 const close=el('button','narrow-inspector-close');close.id='narrow-inspector-close';
 close.setAttribute('aria-label','Close file details');close.title='Close file details';
 close.append(glyph('close'));close.onclick=closeNarrowInspector;document.body.append(close);
}
function applyNarrowLayout(){
 const narrow=innerWidth<=narrowInspectorWidth;
 document.body.classList.toggle('narrow-inspector',narrow);
 if(!narrow)closeNarrowInspector();
 document.body.classList.toggle('narrow-panel-open',narrow&&narrowPanelOpen);
 ensureNarrowClose();
}
applyNarrowLayout();
addEventListener('resize',applyNarrowLayout);
let resizeSettle=0;
function endResize(){
  clearTimeout(resizeSettle);
  document.body.classList.remove('resizing');
  renderWindow();
}
addEventListener('resize',event=>{
  if(event.isTrusted===false)return;
  document.body.classList.add('resizing');
  clearTimeout(resizeSettle);
  resizeSettle=setTimeout(endResize,140);
},{passive:true});
$('#toggle-inspector').onclick=()=>{
 if(document.body.classList.contains('narrow-inspector')){
  narrowPanelOpen=!narrowPanelOpen;
  document.body.classList.toggle('narrow-panel-open',narrowPanelOpen);
  ensureNarrowClose();
  return;
 }
 document.body.classList.toggle('hide-inspector');
 localStorage.setItem('hide-inspector',String(document.body.classList.contains('hide-inspector')));
};
if(localStorage.getItem('hide-inspector')!=='false')document.body.classList.add('hide-inspector');
$('#add-folder').onclick=()=>SidebarUI.inlineCreate('collections');$('#folder-dialog').addEventListener('close',()=>{if($('#folder-dialog').returnValue==='create')safe(async()=>{const name=$('#folder-name').value.trim();await api.addFolder(name);await refreshCurrent();const f=CanvasWorkspace.folderRecords.find(f=>f.name===name);if(f)await WorkbenchUI.created('folder:'+f.id,'collection');});});
$('#previous').replaceChildren(glyph('chevronLeft'));$('#next').replaceChildren(glyph('chevronRight'));$('#previous').onclick=()=>move(-1);$('#next').onclick=()=>move(1);
$('#preview').addEventListener('click',event=>{
 const target=event.target;
 if(target===$('#preview')||target.classList.contains('preview-body')||target.id==='preview-content'||target.classList.contains('raster-preview'))closePreview();
});
let trashingPreview=false;
async function trashSelection(){
 const preview=$('#preview'),inViewer=!preview.hidden;
 if(inViewer&&trashingPreview)return;
 const ids=(inViewer?[selected]:selection.values()).filter(id=>id&&assetById.has(id)&&!assetById.get(id).trash);
 if(!ids.length){if(selection.ids.size)notify('These files are already in Trash.');return;}
 stopHover();
 if(!inViewer){
  await api.bulkUpdate(ids,{type:'trash',trash:true});await refreshCurrent();
 }else{
  trashingPreview=true;
  const id=ids[0],scope=previewScope,pool=scope||visible,index=pool.findIndex(a=>a.id===id);
  const forward=pool.slice(index+1).map(a=>a.id),previous=pool.slice(0,index).reverse().map(a=>a.id);
  try{
   await api.bulkUpdate(ids,{type:'trash',trash:true});
   await refreshCurrent();
   if(!preview.hidden&&previewScope===scope){
    if(scope)previewScope=scope.filter(a=>a.id!==id&&assetById.has(a.id));
    const candidates=previewScope||visible;
    const available=new Set(candidates.map(a=>a.id));
    const next=forward.find(id=>available.has(id))||(!scope&&candidates[index]?.id)||previous.find(id=>available.has(id))||candidates[0]?.id;
    if(next){
     if(view==='canvas')selection.sync(previewScope.map(a=>a.id));
     select(next);revealGallerySelection();renderPreview();
    }else closePreview();
   }
  }finally{trashingPreview=false;}
 }
 notify(ids.length+' '+(ids.length===1?'file':'files')+' moved to Trash.');
}
let infiniteToggleAt=0;
function toggleInfiniteCanvas(){
 const now=performance.now();
 if(now-infiniteToggleAt<120)return;
 infiniteToggleAt=now;
 if(!$('#preview').hidden)closePreview();
 window.InfiniteCanvas?.toggle();
}
window.toggleInfiniteCanvas=toggleInfiniteCanvas;
document.addEventListener('pointerdown',()=>document.body.classList.remove('tab-navigation'),true);
document.addEventListener('keydown',event=>{
 if(!['Shift','Control','Alt','Meta'].includes(event.key)){
  document.body.classList.toggle('tab-navigation',event.key==='Tab');
 }
},true);
document.addEventListener('keydown',e=>{
 const command=e.metaKey||e.ctrlKey,key=e.key.toLowerCase();
 const typing=e.target.matches?.('input:not([type="range"]),textarea,select,[contenteditable="true"]');
 const editing=e.target.matches?.('input,textarea,select,[contenteditable="true"],canvas[role="slider"]');
 if(e.altKey&&!command&&!e.shiftKey&&!e.repeat&&(e.code==='KeyO'||key==='o'||key==='ø')){
  e.preventDefault();e.stopPropagation();
  document.querySelector('dialog[open]')?.close();
  toggleInfiniteCanvas();
  return;
 }
 if(document.querySelector('dialog[open]'))return;
 if(e.target===$('#gallery')&&(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10')){
  e.preventDefault();
  safe(()=>openLibraryItemMenu(selection.values()));
  return;
 }
 if(command&&key==='k'&&!e.altKey){e.preventDefault();if(!$('#preview').hidden)closePreview();window.CommandPalette?.open();return;}
 if(e.code==='Space'&&e.target.closest?.('button,summary,input[type="checkbox"],input[type="radio"]'))return;
 const preview = $('#preview');
 if (!preview.hidden && e.key === 'Tab') {
  const controls = [...preview.querySelectorAll('button, input, select, textarea, a[href], iframe, [tabindex]')]
   .filter(control => control.tabIndex >= 0 && !control.matches(':disabled') && control.checkVisibility({visibilityProperty:true}));
  const current = document.activeElement;
  const first = controls[0], last = controls.at(-1);
  if (!controls.includes(current) || current === (e.shiftKey ? first : last)) {
   e.preventDefault();
   (e.shiftKey ? last : first)?.focus();
  }
  return;
 }
 if (!preview.hidden && e.key === 'Escape') {
  e.preventDefault();
  if(!previewPlayer?.closeFind?.())closePreview();
  return;
 }
 if(view==='infinite'&&e.key==='Escape'){e.preventDefault();InfiniteCanvas.exit();return;}
 if(view==='infinite'&&$('#preview').hidden&&['ArrowRight','ArrowDown','ArrowLeft','ArrowUp'].includes(e.key)){
  e.preventDefault();
  const id=window.InfiniteCanvas?.moveSelection(e.key);
  if(id){select(id);window.InfiniteCanvas?.focusSelected(true);}
  return;
 }

 if(command&&!e.altKey&&!typing&&['+','=','-','_','0'].includes(key)){
  e.preventDefault();
  zoomView(key==='0'?0:key==='-'||key==='_'?-1:1);
  return;
 }
 if(e.key!=='Escape'&&e.target.closest?.('.canvas-selection-tools'))return;
 if(view==='canvas'&&$('#preview').hidden&&!typing&&['Backspace','Delete'].includes(e.key)){e.preventDefault();if(!e.repeat)CanvasWorkspace.removeSelected();return;}
 if(view==='canvas'&&CanvasWorkspace.keydown(e))return;
 if(command&&!e.shiftKey&&!e.altKey&&['s','b'].includes(key)&&!editing){e.preventDefault();if(!e.repeat)$('#toggle-sidebar').click();return;}
 if(command&&!e.shiftKey&&!e.altKey&&key===','){e.preventDefault();if(!$('#preview').hidden)closePreview();$('#show-settings').click();return;}
 if(command&&key==='f'&&!preview.hidden&&previewPlayer?.find){e.preventDefault();previewPlayer.find();return;}
 if(command&&key==='f'){e.preventDefault();if(!$('#preview').hidden)closePreview();if(view==='canvas'){CanvasWorkspace.toggleTray(true);$('#canvas-tray-search').focus();}else $('#search').focus();return;}
 if(command&&!e.shiftKey&&!e.altKey&&['Backspace','Delete'].includes(e.key)&&!typing){e.preventDefault();if(!e.repeat)safe(trashSelection);return;}
 if(isTagOverview()&&!typing&&preview.hidden){
  if(command&&key==='a'){e.preventDefault();return;}
  if([' ','Enter','ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(e.key))return;
 }
 if(e.code==='Space'&&e.target.matches?.('input[type="range"]')&&!hoverPlayer?.element.contains(e.target))return;
 if(typing&&!preview.hidden)return;
 if(e.code==='Space'&&e.repeat&&!typing){e.preventDefault();return;}
 if(!$('#preview').hidden&&e.code==='Space'){e.preventDefault();closePreview();return;}
 if(e.code==='Space'&&$('#preview').hidden&&!typing){e.preventDefault();if(hoverPlayer?.id)select(hoverPlayer.id);openPreview();return;}
 if(editing)return;
 if(command&&key==='a'&&$('#preview').hidden){
  e.preventDefault();
  safe(async()=>{
   if(pagedCatalog&&assets.length<catalogTotal)await hydrateCatalog();
   if(pagedCatalog&&!['infinite','canvas'].includes(view))selection.sync(filteredAssets(assets).map(a=>a.id));
   selection.all();selected=selection.focus;stopHover();paintSelection();scheduleInspector();
  });
  return;
 }
 if(e.key==='Escape'&&narrowPanelOpen){e.preventDefault();closeNarrowInspector();return;}
 if(e.key==='Escape'&&$('#preview').hidden){selection.clear();selected=null;paintSelection();renderInspector();return;}
 if(command&&key==='i'){e.preventDefault();$('#toggle-inspector').click();return;}
 const reading=!preview.hidden&&e.target.closest?.('.document-stage');
 if(!preview.hidden&&command&&key==='c'&&getSelection()?.isCollapsed===false)return;
 if(reading&&(!command&&['ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(e.key)||command&&key==='a'))return;
 if(command&&key==='c'&&selected){e.preventDefault();const ids=$('#preview').hidden?selection.values():[selected];safe(async()=>{await api.copyFiles(ids);notify(ids.length+' files copied.');});return;}
 if(['ArrowRight','ArrowDown','ArrowLeft','ArrowUp'].includes(e.key)){e.preventDefault();move(['ArrowRight','ArrowDown'].includes(e.key)?1:-1,e.shiftKey,e.key);}

});

document.addEventListener('paste',e=>{if(document.querySelector('dialog[open]')||e.target.matches('input,textarea,[contenteditable="true"]'))return;e.preventDefault();if(view==='canvas'){if(!$('#preview').hidden)closePreview();safe(()=>CanvasWorkspace.paste());}else safe(()=>importing(()=>api.paste(collection)));});
let dragDepth=0;document.addEventListener('dragenter',e=>{e.preventDefault();if(e.dataTransfer.types.includes(collectionDragType))return;dragDepth++;document.body.classList.add('dragging');});document.addEventListener('dragover',e=>e.preventDefault());document.addEventListener('dragleave',()=>{if(dragDepth>0&&--dragDepth===0)document.body.classList.remove('dragging');});document.addEventListener('drop',e=>{e.preventDefault();if(document.querySelector('dialog[open]')){dragDepth=0;document.body.classList.remove('dragging');return;}dragDepth=0;document.body.classList.remove('dragging');const paths=[...e.dataTransfer.files].map(f=>api.filePath(f)).filter(Boolean);if(paths.length)safe(()=>importing(()=>api.importPaths(paths,collection)));else{const url=(e.dataTransfer.getData('text/uri-list')||e.dataTransfer.getData('text/plain')).split('\n').find(line=>/^https?:\/\//i.test(line.trim()));if(url)safe(()=>importing(()=>api.importURL(url.trim(),collection)));}});
$('#toggle-inspector').replaceChildren(glyph('about'));$('#toggle-sidebar').replaceChildren(glyph('sidebar'));$('#show-sidebar').replaceChildren(glyph('sidebar'));$('#view-menu-button').prepend(glyph('viewOptions'));$('#import').prepend(glyph('importing',{size:16}));$('#import-folder').prepend(glyph('folder',{size:16}));window.addEventListener('blur',stopHover);let captureRefreshTimer,needsFullRefresh=false;
const pendingCaptures=new Set();
library.onFloatingRestore(state=>safe(async()=>{
 if(!document.querySelector('#preview').hidden)closePreview();
 const asset=assetById.get(state.id)||(await api.captureAssets([state.id]))[0];
 if(asset){
  if(!assetById.has(asset.id))assetById.set(asset.id,asset);
  selection.clear();selected=null;select(asset.id);openPreview();
  const player=previewPlayer;
  if(player?.media){
   player.media.currentTime=state.time||0;
   player.media.loop=!!state.loop;
   if(!state.paused)player.media.play().catch(()=>{});
  }
 }
}));
api.onLibraryChanged(ids=>{
 if(Array.isArray(ids))for(const id of ids)pendingCaptures.add(id);
 else needsFullRefresh=true;
 clearTimeout(captureRefreshTimer);
 captureRefreshTimer=setTimeout(()=>{
   const changed=[...pendingCaptures],full=needsFullRefresh||changed.length>500||!appliedRefreshVersion||appliedRefreshVersion!==refreshVersion;
   pendingCaptures.clear();needsFullRefresh=false;
   safe(full?refresh:()=>refreshCaptured(changed));
 },100);
});api.onCaptureStatus(job=>{if(job.state==='running')return;notify(job.errors.length?'Capture finished with '+job.errors.length+' issue'+(job.errors.length===1?'':'s'):'Saved '+job.imported+' browser captures');});initContextUI();initReliabilityUI();initViewPreferences();initBookmarks();CanvasWorkspace.init();SmartSearch.init();WorkbenchUI.init();SidebarUI.init();safe(loadLibraryPage);
let lastCaptureSeen=0;
async function syncCaptures(){
 try{
  const result=await api.captureSync(lastCaptureSeen);
  if(!result?.pending)return;
  lastCaptureSeen=result.at||Date.now();
  await refreshCurrent();
 }catch{}
}
window.addEventListener('focus',()=>{safe(syncCaptures);});
api.onMenuSettings?.(()=>{safe(()=>{if(!$('#preview').hidden)closePreview();$('#show-settings').click();});});
api.onShowShortcuts?.(()=>{safe(()=>WorkbenchUI.shortcuts());});
api.onCheckUpdates?.(()=>{safe(()=>{$('#show-settings').click();SettingsUI.open('about');});});
api.onWindowFocus?.(focused=>{document.body.classList.toggle('window-inactive',!focused);});
setTimeout(()=>{safe(syncCaptures);},600);

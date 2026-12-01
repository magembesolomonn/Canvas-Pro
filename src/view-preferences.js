function showFileNamesEnabled(){
 return localStorage.getItem('show-file-names')!=='false';
}
function applyFileNamesPreference(){
 document.body.classList.toggle('hide-file-names',!showFileNamesEnabled());
}
function setShowFileNames(show){
 localStorage.setItem('show-file-names',String(!!show));
 applyFileNamesPreference();
 layoutDirty=true;
 renderWindow();
 if(view==='infinite')InfiniteCanvas.show(true);
 SettingsUI.syncLayouts();
}
const thumbnailBackgrounds=['automatic','white','light-grey','grey','dark-grey','super-dark','black'];
function showDimensionsEnabled(){
 return localStorage.getItem('show-dimensions')==='true';
}
function setShowDimensions(show){
 localStorage.setItem('show-dimensions',String(!!show));
 document.body.classList.toggle('show-dimensions',!!show);
 renderWindow();
 if(view==='infinite')InfiniteCanvas.show(true);
 if(!$('#preview').hidden&&current())showThumbnailDimensions(current(),$('#preview-content'));
}
function openLibraryItemMenu(ids=[]){
 return api.contextMenu(ids,view==='folder'?collection:null,{
  fileNames:showFileNamesEnabled(),dimensions:showDimensionsEnabled()
 });
}
const galleryLayouts=['masonry','waterfall','justified'];
function syncViewMenu(){
 const menu=$('#view-menu');
 syncMenu(menu,'data-view-layout',galleryLayout);
 syncMenu(menu,'data-view-type',$('#type').value);
 syncMenu(menu,'data-view-sort',$('#sort').value);
 const label=menu.querySelector('[data-view-layout="'+galleryLayout+'"]').textContent;
 $('#view-menu-button').title='View options · '+label;
}
function setGalleryLayout(mode){
 if(!galleryLayouts.includes(mode))return;
 const gallery=$('#gallery'),anchor=layout?AssetLayout.anchorAt(layout,gallery.scrollTop,gallery.clientHeight):null;
 stopHover();galleryLayout=mode;localStorage.setItem('gallery-layout',mode);document.body.dataset.layout=mode;
 syncViewMenu();
 SettingsUI.syncLayouts();
 layoutDirty=true;renderWindow(anchor);
}
function applyAppearance(state){
 document.body.classList.toggle('light-mode',state.dark===false);document.documentElement.style.colorScheme=state.dark===false?'light':'dark';
}
function initViewPreferences(){
 const saved=localStorage.getItem('gallery-layout');galleryLayout=galleryLayouts.includes(saved)?saved:'masonry';document.body.dataset.layout=galleryLayout;
 if(saved!==null&&saved!==galleryLayout)localStorage.setItem('gallery-layout',galleryLayout);
 applyFileNamesPreference();
 const background=localStorage.getItem('thumbnail-background');
 document.body.dataset.thumbnailBackground=thumbnailBackgrounds.includes(background)?background:'automatic';
 document.body.classList.toggle('show-dimensions',showDimensionsEnabled());
 for(const surface of [$('#gallery'),$('#empty'),$('#preview')]){
  surface.addEventListener('contextmenu',event=>{
   if(event.defaultPrevented)return;
   event.preventDefault();
   stopHover();
   safe(()=>openLibraryItemMenu());
  });
 }
 const savedSort=localStorage.getItem('sort-order');if(['new','old','name','name-desc','size','size-asc','kind','rating'].includes(savedSort))$('#sort').value=savedSort;
 syncViewMenu();
 initGalleryViewMenu();
 applyAppearance({dark:matchMedia('(prefers-color-scheme: dark)').matches});
 api.onAppearance(applyAppearance);safe(async()=>applyAppearance(await api.appearanceState()));
}

function initGalleryViewMenu(){
 const menu=$('#view-menu'),button=$('#view-menu-button');
 const options=[...menu.querySelectorAll('button')];
 function positionMenu(){
  if(!menu.matches(':popover-open'))return;
  const rect=button.getBoundingClientRect(),top=rect.bottom+8;
  menu.style.top=top+'px';
  menu.style.maxHeight=Math.max(0,innerHeight-top-8)+'px';
  menu.style.left=Math.max(8,Math.min(innerWidth-menu.offsetWidth-8,rect.right-menu.offsetWidth))+'px';
 }
 function focusOption(option){
  for(const item of options)item.tabIndex=item===option?0:-1;
  option.focus({preventScroll:true});
  option.scrollIntoView({block:'nearest'});
 }
 function closeMenu(){
  menu.hidePopover();
  button.focus({preventScroll:true});
 }
 let pointerOpening=false;
 button.addEventListener('click',event=>{pointerOpening=event.detail>0;});
 menu.addEventListener('beforetoggle',event=>{
  const open=event.newState==='open';
  button.setAttribute('aria-expanded',String(open));
  if(!open)for(const animation of menu.getAnimations())animation.cancel();
 });
 menu.addEventListener('toggle',event=>{
  if(event.newState==='open'){
   stopHover();
   syncViewMenu();
   positionMenu();
   menu.scrollTop=0;
   focusOption(menu.querySelector('[data-view-layout][aria-checked="true"]'));
   if(pointerOpening)Motion.revealFromTrigger(menu,button);
  }
  pointerOpening=false;
 });
 menu.addEventListener('click',event=>{
  const option=event.target.closest('button');
  if(!option)return;
  const {viewLayout,viewType,viewSort,viewZoom}=option.dataset;
  closeMenu();
  if(viewLayout)setGalleryLayout(viewLayout);
  else if(viewZoom)zoomView(viewZoom==='in'?1:viewZoom==='out'?-1:0);
  else{
   const field=viewType?$('#type'):$('#sort');
   field.value=viewType||viewSort;
   field.dispatchEvent(new Event('change'));
  }
 });
 menu.addEventListener('keydown',event=>{
  event.stopPropagation();
  if(event.key==='Tab')return;
  if(event.key==='Escape'){event.preventDefault();closeMenu();return;}
  if(event.key==='Enter'||event.key===' '){event.preventDefault();document.activeElement.click();return;}
  if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
  event.preventDefault();
  const index=options.indexOf(document.activeElement);
  const next=event.key==='Home'?0:event.key==='End'?options.length-1:
   (index+(event.key==='ArrowDown'?1:-1)+options.length)%options.length;
  focusOption(options[next]);
 });
 menu.addEventListener('focusout',()=>requestAnimationFrame(()=>{
  if(menu.matches(':popover-open')&&!menu.contains(document.activeElement)&&document.activeElement!==button)menu.hidePopover();
 }));
 addEventListener('resize',positionMenu);
}

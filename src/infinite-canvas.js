const InfiniteCanvas=(()=>{
  const MIN_ZOOM=0.45, MAX_ZOOM=2.6;
  const ROW_PITCH=172, ROW_GAP=3, OVERSCAN=320;
  let root=null,strip=null,pages=[],rowModels=[];
  let active=false,pageWidth=1000,sourceHeight=0;
  let offsetX=0,offsetY=0,zoom=1,drag=null;
  let paintFrame=0,baseRow=null,pageCycle=null,firstRow=0,lastRow=-1;
  let returnView='all',builtFor='',returnState=null,resizeTimer=0;
  const mountedRows=new Map();
  const nodesById=new Map();
  let selectionSnapshot=new Set(),focusSnapshot=null;

  const mod=(value,span)=>((value%span)+span)%span;
  const clampZoom=value=>Math.max(MIN_ZOOM,Math.min(MAX_ZOOM,value));

  function buildModels(){
   const items=assets.filter(a=>!a.trash);
   rowModels=[];
   let row=[],total=0;
   const flush=()=>{
    if(!row.length)return;
    const gaps=(row.length-1)*ROW_GAP;
    const scale=Math.max(0,(pageWidth-gaps))/total;
    const model=[];
    let x=0;
    for(const entry of row){
     const width=entry.width*scale;
     model.push({asset:entry.asset,x,width});
     x+=width+ROW_GAP;
    }
    rowModels.push(model);
    row=[];total=0;
   };
   for(const asset of items){
    const width=Math.max(0.4,asset.aspectRatio||1)*ROW_PITCH;
    row.push({asset,width});
    total+=width;
    if(total>=pageWidth)flush();
   }
   flush();
   if(!rowModels.length)rowModels.push([]);
   sourceHeight=Math.max(1,rowModels.length*ROW_PITCH);
  }

  function indexNode(id,node){
   let set=nodesById.get(id);
   if(!set){set=new Set();nodesById.set(id,set);}
   set.add(node);
  }
  function markSelection(node,id){
   const on=selectionSnapshot.has(id);
   node.classList.toggle('selected',on);
   node.classList.toggle('focused',on&&id===focusSnapshot);
   node.setAttribute('aria-selected',String(on));
  }
  function mountRow(page,model,top){
   const row=el('div','infinite-row');
   row.style.top=top;
   row.style.height=ROW_PITCH+'px';
   row.style.width=pageWidth+'px';
   for(const entry of model){
    const asset=entry.asset,node=el('div','infinite-item');
    node.dataset.id=asset.id;
    node.style.width=Math.max(1,entry.width)+'px';
    node.tabIndex=-1;
    node.setAttribute('role','option');
    node.setAttribute('aria-label',asset.name);
    node.title=asset.name;
    markSelection(node,asset.id);
    const image=thumb(asset,'infinite-thumb',false,'eager');
    node.classList.add('awaiting-thumbnail');
    const showThumbnail=()=>node.classList.remove('awaiting-thumbnail');
    image.addEventListener('error',showThumbnail,{once:true});
    image.decode().then(showThumbnail,()=>{
     if(image.complete&&!image.naturalWidth)showThumbnail();
    });
    node.append(image);
    showThumbnailDimensions(asset,node);
    if(showFileNamesEnabled())node.append(el('span','infinite-name',asset.name));
    row.append(node);
    indexNode(asset.id,node);
   }
   page.append(row);
   return row;
  }
  function unmountRow(index,rows){
   for(const row of rows){
    for(const node of row.children){
     const id=node.dataset.id,set=nodesById.get(id);
     set.delete(node);
     if(!set.size)nodesById.delete(id);
    }
    row.remove();
   }
   mountedRows.delete(index);
  }
  function clearRows(){
   for(const [index,rows] of mountedRows)unmountRow(index,rows);
   firstRow=0;lastRow=-1;
  }

  function build(){
   const oldWidth=pageWidth,oldHeight=sourceHeight;
   clearRows();
   pageWidth=Math.max(innerWidth/MIN_ZOOM+4,900);
   buildModels();
   builtFor=itemsSignature();
   strip.replaceChildren();
   pages=Array.from({length:3},()=>{
    const page=el('div','infinite-page');
    page.style.width=pageWidth+'px';
    strip.append(page);
    return page;
   });
   pageCycle=null;baseRow=null;
   if(oldHeight){offsetX*=pageWidth/oldWidth;offsetY*=sourceHeight/oldHeight;}
   selectionSnapshot=new Set(typeof selection!=='undefined'?selection.ids:[]);
   focusSnapshot=typeof selected!=='undefined'?selected:null;
  }
  function itemsSignature(){
   const n=assets.length;
   let trashed=0;
   for(const a of assets)if(a.trash)trashed++;
   return `${n}:${trashed}:${assets[0]?.id||''}:${assets[n-1]?.id||''}:${Math.max(innerWidth/MIN_ZOOM+4,900)}:${showFileNamesEnabled()}:${showDimensionsEnabled()}`;
  }

  function paint(){
   cancelPaint();
   const spanX=pageWidth*zoom,rowHeight=ROW_PITCH*zoom;
   const cycleX=Math.floor(offsetX/spanX);
   const nextBaseRow=Math.floor(offsetY/(sourceHeight*zoom))*rowModels.length;
   const wrapX=offsetX-cycleX*spanX,wrapY=offsetY-nextBaseRow*rowHeight;
   strip.style.transform=`translate3d(${-wrapX}px, ${-wrapY}px, 0) scale(${zoom})`;

   if(pageCycle!==cycleX){
    for(let column=-1;column<=1;column++){
     const page=pages[mod(cycleX+column+1,pages.length)];
     page.style.transform=`translateX(${column*pageWidth}px)`;
    }
    pageCycle=cycleX;
   }
   const first=nextBaseRow+Math.floor((wrapY-OVERSCAN)/rowHeight);
   const last=nextBaseRow+Math.ceil((wrapY+innerHeight+OVERSCAN)/rowHeight)-1;
   if(first===firstRow&&last===lastRow&&baseRow===nextBaseRow)return;
   for(const [index,rows] of mountedRows){
    if(index<first||index>last)unmountRow(index,rows);
    else if(baseRow!==nextBaseRow){
     const top=(index-nextBaseRow)*ROW_PITCH+'px';
     for(const row of rows)row.style.top=top;
    }
   }
   for(let index=first;index<=last;index++){
    if(mountedRows.has(index))continue;
    const model=rowModels[mod(index,rowModels.length)];
    const top=(index-nextBaseRow)*ROW_PITCH+'px';
    mountedRows.set(index,pages.map(page=>mountRow(page,model,top)));
   }
   baseRow=nextBaseRow;firstRow=first;lastRow=last;
  }
  function requestPaint(){
   if(!paintFrame)paintFrame=requestAnimationFrame(()=>{
    paintFrame=0;
    paint();
   });
  }
  function cancelPaint(){
   if(!paintFrame)return;
   cancelAnimationFrame(paintFrame);
   paintFrame=0;
  }

  function show(activeView){
   active=!!activeView;
   if(!root)init();
   root.hidden=!active;
   document.body.classList.toggle('infinite-mode',active);
   if(typeof SidebarUI!=='undefined')SidebarUI.syncAccessibility();
   if(!active){clearTimeout(resizeTimer);cancelPaint();drag=null;root.classList.remove('dragging');clearRows();}
   if(active&&builtFor!==itemsSignature())build();
   if(active)paint();
  }
  function start(){
   returnView=view==='infinite'?returnView:view;
   setView('infinite');
  }
  function toggle(){
   if(view==='infinite')setView(returnView||'all');
   else start();
  }
  function exit(){setView(returnView||'all');}

  function scope(){return assets.filter(a=>!a.trash);}
  function syncSelection(ids,focusId){
   if(!root)return;
   const chosen=ids||(typeof selection!=='undefined'?selection.ids:new Set());
   const focus=focusId!==undefined?focusId:(typeof selected!=='undefined'?selected:null);
   const next=new Set(chosen);
   const changed=[];
   for(const id of selectionSnapshot)if(!next.has(id))changed.push(id);
   for(const id of next)if(!selectionSnapshot.has(id))changed.push(id);
   if(focus!==focusSnapshot)changed.push(focusSnapshot,focus);
   selectionSnapshot=next;focusSnapshot=focus;
   for(const id of new Set(changed)){
    const nodes=nodesById.get(id);
    if(nodes)for(const node of nodes)markSelection(node,id);
   }
  }
  function nodesFor(id){return [...(nodesById.get(id)||[])];}
  function bestRect(id){
   let best=null,bestScore=Infinity;
   for(const node of nodesFor(id)){
    const r=node.getBoundingClientRect();
    if(!r.width)continue;
    const score=Math.abs(r.left+r.width/2-innerWidth/2)+Math.abs(r.top+r.height/2-innerHeight/2);
    if(score<bestScore){bestScore=score;best=r;}
   }
   return best;
  }
  function focusSelected(center=false){
   if(!active||!selected)return;
   if(paintFrame)paint();
   let best=null,bestScore=Infinity;
   for(const node of nodesFor(selected)){
    const r=node.getBoundingClientRect();
    const score=Math.abs(r.left+r.width/2-innerWidth/2)+Math.abs(r.top+r.height/2-innerHeight/2);
    if(score<bestScore){bestScore=score;best=node;}
   }
   if(!best)return;
   const r=best.getBoundingClientRect();
   const margin=16;
   if(center&&(r.left<margin||r.right>innerWidth-margin||r.top<margin||r.bottom>innerHeight-margin)){
    offsetX-=innerWidth/2-(r.left+r.width/2);
    offsetY-=innerHeight/2-(r.top+r.height/2);
    paint();
   }
   best.focus({preventScroll:true});
  }
  function moveSelection(direction){
   const currentId=selected;
   let rowIndex=0,column=0;
   for(let r=0;currentId&&r<rowModels.length;r++){
    const match=rowModels[r].findIndex(entry=>entry.asset.id===currentId);
    if(match<0)continue;
    rowIndex=r;column=match;break;
   }
   const row=rowModels[rowIndex];
   if(direction==='ArrowRight')return (row[column+1]||rowModels[mod(rowIndex+1,rowModels.length)][0])?.asset.id||null;
   if(direction==='ArrowLeft')return (row[column-1]||rowModels[mod(rowIndex-1,rowModels.length)].at(-1))?.asset.id||null;
   const target=rowModels[mod(rowIndex+(direction==='ArrowDown'?1:-1),rowModels.length)];
   const x=row[column]?.x??0;
   let best=target[0];
   for(const entry of target)if(Math.abs(entry.x-x)<Math.abs(best.x-x))best=entry;
   return best?.asset.id||null;
  }

  function rememberPreview(id){
   if(!active)return;
   if(paintFrame)paint();
   returnState={offsetX,offsetY,zoom,id};
  }
  function restorePreview(){
   if(!active||!returnState)return;
   const state=returnState;returnState=null;
   zoom=state.zoom;
   offsetX=state.offsetX;
   offsetY=state.offsetY;
   paint();
   const rect=bestRect(state.id);
   if(!rect)return;
   const margin=24;
   const onScreen=rect.right>margin&&rect.left<innerWidth-margin&&rect.bottom>margin&&rect.top<innerHeight-margin;
   if(onScreen)return;
   offsetX-=innerWidth/2-(rect.left+rect.width/2);
   offsetY-=innerHeight/2-(rect.top+rect.height/2);
   paint();
  }

  function zoomTo(next,clientX,clientY){
   next=clampZoom(next);
   if(next===zoom)return;
   const ratio=next/zoom;
   offsetX=(offsetX+clientX)*ratio-clientX;
   offsetY=(offsetY+clientY)*ratio-clientY;
   zoom=next;
  }
  function init(){
   root=el('div','infinite-view');root.id='infinite-view';root.hidden=true;
   const background=localStorage.getItem('infinite-canvas-background');
   if(/^#[a-f\d]{6}$/i.test(background||''))root.style.backgroundColor=background;
   root.tabIndex=-1;
   root.setAttribute('role','listbox');
   root.setAttribute('aria-label','Infinite canvas');
   strip=el('div','infinite-strip');
   const stage=el('div','infinite-stage');stage.append(strip);
   const exitButton=el('button','infinite-exit','Exit infinite canvas');
   exitButton.append(el('kbd','','Esc'));
   exitButton.type='button';exitButton.onclick=exit;
   const hint=el('div','infinite-hint');
   const zoomHint=el('span','','Zoom with ');
   zoomHint.append(el('kbd','','⌘'), ' or ', el('kbd','','Ctrl'), ' + scroll');
   const exitHint=el('span','','Return with ');
   exitHint.append(el('kbd','','⌥O'));
   hint.append(el('span','','Drag or scroll to pan'),zoomHint,exitHint);
   root.append(stage,exitButton,hint);
   document.body.append(root);

   stage.addEventListener('pointerdown',e=>{
    if(e.button!==0||drag)return;
    e.preventDefault();
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,offsetX,offsetY,item:e.target.closest?.('.infinite-item'),moved:false};
    root.classList.add('dragging');
    try{stage.setPointerCapture(e.pointerId);}catch{}
   });
   stage.addEventListener('pointermove',e=>{
    if(e.pointerId!==drag?.id)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(!drag.moved&&Math.abs(dx)+Math.abs(dy)<=7)return;
    drag.moved=true;
    offsetX=drag.offsetX-dx;
    offsetY=drag.offsetY-dy;
    requestPaint();
   });
   const endDrag=e=>{
    if(e.pointerId!==drag?.id)return;
    const {item,moved}=drag;
    drag=null;
    root.classList.remove('dragging');
    if(stage.hasPointerCapture(e.pointerId))stage.releasePointerCapture(e.pointerId);
    if(e.type==='pointerup'&&!moved&&item)select(item.dataset.id);
   };
   stage.addEventListener('dblclick',e=>{
    const item=e.target.closest?.('.infinite-item')||document.elementFromPoint(e.clientX,e.clientY)?.closest?.('.infinite-item');
    if(!item)return;
    e.preventDefault();
    select(item.dataset.id);
    openPreview(scope());
   });
   addEventListener('pointerup',endDrag);
   addEventListener('pointercancel',endDrag);
   stage.addEventListener('lostpointercapture',endDrag);
   stage.addEventListener('contextmenu',e=>{
    const item=e.target.closest?.('.infinite-item');
    if(!item)return;
    e.preventDefault();
    select(item.dataset.id);
    safe(()=>openLibraryItemMenu([item.dataset.id]));
   });
   stage.addEventListener('wheel',e=>{
    e.preventDefault();
    const unit=e.deltaMode===1?16:e.deltaMode===2?innerHeight:1;
    if(e.ctrlKey||e.metaKey){
     zoomTo(zoom*Math.exp(-e.deltaY*unit*0.006),e.clientX,e.clientY);
    }else{
     let dx=e.deltaX*unit,dy=e.deltaY*unit;
     if(e.shiftKey&&!dx){dx=dy;dy=0;}
     offsetX+=dx;offsetY+=dy;
    }
    requestPaint();
   },{passive:false});
   addEventListener('resize',()=>{
    if(!active)return;
    clearTimeout(resizeTimer);
    resizeTimer=setTimeout(()=>{resizeTimer=0;if(active){build();paint();}},150);
   });
  }

  return {show,toggle,start,exit,scope,rememberPreview,restorePreview,syncSelection,focusSelected,moveSelection,
   model(){return {pitch:ROW_PITCH,pageWidth,sourceHeight,period:rowModels.length,mounted:mountedRows.size};},
   zoomBy(factor,reset=false){if(!active)return;zoomTo(reset?1:zoom*factor,innerWidth/2,innerHeight/2);requestPaint();},get active(){return active;},get state(){return {offsetX,offsetY,zoom,pageWidth,sourceHeight};}};
 })();
 window.InfiniteCanvas=InfiniteCanvas;

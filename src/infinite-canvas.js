const InfiniteCanvas=(()=>{
  const MIN_ZOOM=0.45, MAX_ZOOM=2.6;
  const TARGET_HEIGHT=169, GAP=3, OVERSCAN=320;
  let root=null,strip=null,pages=[],rowModels=[];
  let active=false,pageWidth=1000,sourceHeight=0;
  let offsetX=0,offsetY=0,zoom=1,drag=null;
  let paintFrame=0,baseRow=null,pageCycle=null,firstRow=0,lastRow=-1;
  let returnView='all',builtFor='',returnState=null,resizeTimer=0,ratioTimer=0;
  const mountedRows=new Map();
  const nodesById=new Map();
  let selectionSnapshot=new Set(),focusSnapshot=null;

  const mod=(value,span)=>((value%span)+span)%span;
  const clampZoom=value=>Math.max(MIN_ZOOM,Math.min(MAX_ZOOM,value));
  function itemRatio(asset){
   const ratio=asset.aspectRatio||asset.width/asset.height;
   return Number.isFinite(ratio)&&ratio>0?ratio:1;
  }

  function buildModels(){
   rowModels=[];
   sourceHeight=0;
   let row=[],sum=0;
   const flush=(copies=1)=>{
    if(!row.length)return;
    const height=(pageWidth/copies-row.length*GAP)/sum;
    let x=0;
    const items=row.map(({asset,ratio})=>{
     const width=ratio*height;
     const item={asset,x,width};
     x+=width+GAP;
     return item;
    });
    rowModels.push({items,top:sourceHeight,height,copies});
    sourceHeight+=height+GAP;
    row=[];sum=0;
   };
   for(const asset of assets){
    if(asset.trash)continue;
    if(row.length&&(row.length+1)*GAP>=pageWidth)flush();
    const ratio=itemRatio(asset);
    row.push({asset,ratio});
    sum+=ratio;
    if(sum*TARGET_HEIGHT+row.length*GAP>=pageWidth)flush();
   }
   if(row.length){
    const copies=Math.max(1,Math.round(pageWidth/(sum*TARGET_HEIGHT+row.length*GAP)));
    flush(copies);
   }
   if(!rowModels.length){
    rowModels.push({items:[],top:0,height:TARGET_HEIGHT,copies:1});
    sourceHeight=TARGET_HEIGHT+GAP;
   }
  }

  function rowAt(y){
   const cycle=Math.floor(y/sourceHeight),within=y-cycle*sourceHeight;
   let low=0,high=rowModels.length;
   while(low+1<high){
    const mid=(low+high)>>>1;
    if(rowModels[mid].top<=within)low=mid;
    else high=mid;
   }
   return cycle*rowModels.length+low;
  }
  function rowTop(index,base){
   const cycle=Math.floor((index-base)/rowModels.length);
   return (cycle*sourceHeight+rowModels[mod(index,rowModels.length)].top)+'px';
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
   row.style.height=model.height+'px';
   row.style.width=pageWidth+'px';
   row.style.columnGap=GAP+'px';
   const showNames=showFileNamesEnabled();
   for(let i=0;i<model.items.length*model.copies;i++){
    const entry=model.items[i%model.items.length];
    const asset=entry.asset,node=el('div','infinite-item');
    node.dataset.id=asset.id;
    node.style.width=entry.width+'px';
    node.tabIndex=-1;
    node.setAttribute('role','option');
    node.setAttribute('aria-label',asset.name);
    node.title=asset.name;
    markSelection(node,asset.id);
    const image=thumb(asset,'infinite-thumb',false,'eager');
    node.append(image);
    showThumbnailDimensions(asset,node);
    if(showNames)node.append(el('span','infinite-name',asset.name));
    row.append(node);
    indexNode(asset.id,node);
   }
   page.append(row);
   return row;
  }
  function disposeRows(rows){
   for(const row of rows){
    for(const node of row.children){
     const id=node.dataset.id,set=nodesById.get(id);
     set.delete(node);
     if(!set.size)nodesById.delete(id);
    }
    row.remove();
   }
  }
  function clearRows(){
   for(const rows of mountedRows.values())disposeRows(rows);
   mountedRows.clear();
   firstRow=0;lastRow=-1;
  }

  function build(){
   const oldWidth=pageWidth,oldHeight=sourceHeight;
   clearRows();
   pageWidth=Math.max(innerWidth/MIN_ZOOM+4,900);
   buildModels();
   clearTimeout(ratioTimer);
   ratioTimer=0;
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
   const items=[];
   for(const asset of assets)if(!asset.trash)items.push(asset.id+':'+itemRatio(asset));
   return `${innerWidth}:${showFileNamesEnabled()}:${showDimensionsEnabled()}:${items.join(',')}`;
  }

  function paint(){
   cancelPaint();
   const spanX=pageWidth*zoom,spanY=sourceHeight*zoom;
   const cycleX=Math.floor(offsetX/spanX);
   const cycleY=Math.floor(offsetY/spanY),nextBaseRow=cycleY*rowModels.length;
   const wrapX=offsetX-cycleX*spanX,wrapY=offsetY-cycleY*spanY;
   strip.style.transform=`translate3d(${-wrapX}px, ${-wrapY}px, 0) scale(${zoom})`;

   if(pageCycle!==cycleX){
    for(let column=-1;column<=1;column++){
     const page=pages[mod(cycleX+column+1,pages.length)];
     page.style.transform=`translateX(${column*pageWidth}px)`;
    }
    pageCycle=cycleX;
   }
   const first=nextBaseRow+rowAt((wrapY-OVERSCAN)/zoom);
   const last=nextBaseRow+rowAt((wrapY+innerHeight+OVERSCAN)/zoom);
   if(first===firstRow&&last===lastRow&&baseRow===nextBaseRow)return;
   const reusable=new Map();
   for(const [index,rows] of mountedRows){
    if(index<first||index>last){
     mountedRows.delete(index);
     const model=rowModels[mod(index,rowModels.length)];
     if(!reusable.has(model))reusable.set(model,[]);
     reusable.get(model).push(rows);
    }
    else if(baseRow!==nextBaseRow){
     const top=rowTop(index,nextBaseRow);
     for(const row of rows)row.style.top=top;
    }
   }
   for(let index=first;index<=last;index++){
    if(mountedRows.has(index))continue;
    const model=rowModels[mod(index,rowModels.length)];
    const top=rowTop(index,nextBaseRow);
    const rows=reusable.get(model)?.pop();
    if(rows){
     for(const row of rows)row.style.top=top;
     mountedRows.set(index,rows);
    }else mountedRows.set(index,pages.map(page=>mountRow(page,model,top)));
   }
   for(const pool of reusable.values())for(const rows of pool)disposeRows(rows);
   baseRow=nextBaseRow;firstRow=first;lastRow=last;
  }
  function requestPaint(){
   if(ratioTimer)updateRatio();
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
  function updateRatio(){
   if(!active)return;
   clearTimeout(ratioTimer);
   ratioTimer=setTimeout(()=>{
    build();
    paint();
   },150);
  }

  function show(activeView){
   active=!!activeView;
   if(!root)init();
   root.hidden=!active;
   document.body.classList.toggle('infinite-mode',active);
   if(typeof SidebarUI!=='undefined')SidebarUI.syncAccessibility();
   if(!active){clearTimeout(resizeTimer);clearTimeout(ratioTimer);ratioTimer=0;cancelPaint();drag=null;root.classList.remove('dragging');clearRows();}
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
    const match=rowModels[r].items.findIndex(entry=>entry.asset.id===currentId);
    if(match<0)continue;
    rowIndex=r;column=match;break;
   }
   const row=rowModels[rowIndex].items;
   if(direction==='ArrowRight')return (row[column+1]||rowModels[mod(rowIndex+1,rowModels.length)].items[0])?.asset.id||null;
   if(direction==='ArrowLeft')return (row[column-1]||rowModels[mod(rowIndex-1,rowModels.length)].items.at(-1))?.asset.id||null;
   const target=rowModels[mod(rowIndex+(direction==='ArrowDown'?1:-1),rowModels.length)].items;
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
   if(api.platform!=='win32')zoomHint.append(el('kbd','','⌘'), ' or ');
   zoomHint.append(el('kbd','','Ctrl'), ' + scroll');
   const exitHint=el('span','','Return with ');
   exitHint.append(el('kbd','',shortcutLabel('⌥O')));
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

  return {show,toggle,start,exit,scope,rememberPreview,restorePreview,syncSelection,focusSelected,moveSelection,updateRatio,
   model(){return {pageWidth,sourceHeight,period:rowModels.length,mounted:mountedRows.size};},
   zoomBy(factor,reset=false){if(!active)return;zoomTo(reset?1:zoom*factor,innerWidth/2,innerHeight/2);requestPaint();},get active(){return active;},get state(){return {offsetX,offsetY,zoom,pageWidth,sourceHeight};}};
 })();
 window.InfiniteCanvas=InfiniteCanvas;

(function(global){
 'use strict';

 const SELECTORS=[
  '.sidebar','.gallery','.tags-bar','.inspector','.settings-nav','.settings-scroll',
  '.selection-menu','.layout-menu.view-menu','.select-list','.command-list',
  '.canvas-tray-scroll','.format-host','.model-viewer','.document-viewer',
  '.text-preview','.pdf-reader-scroll','.text-reader-scroll','.word-reader-scroll',
  '.smart-preview','.smart-note-preview','#open-with-apps','.reliability-dialog',
  '.health-issues','.workbench-dialog','dialog','.duplicate-options',
  '.vs-source','.vs-results','.vs-rail','[data-scroll-wide]',
  '.popup-shell','#download-files'
 ].join(',');
 const nativeMedia=matchMedia('(forced-colors: active), (hover: none) and (pointer: coarse)');
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const areas=new Map(),providers=new WeakMap();
 let classic=false,frame=0,discovery=true,expiry=0,previousTime=0;
 const math={
  thumbLength(track,view,content){
   return Math.min(track,Math.max(32,Math.min(track*.4,track*view/content)));
  },
  position(scroll,maximum,travel){return maximum>0?Math.max(0,Math.min(travel,scroll/maximum*travel)):0;},
  offset(position,maximum,travel){return travel>0?Math.max(0,Math.min(maximum,position/travel*maximum)):0;}
 };
 function node(tag,className){const element=document.createElement(tag);element.className=className;return element;}
 function schedule(scan=false){
  discovery||=scan;
  if(!frame)frame=requestAnimationFrame(update);
 }
 function probe(){
  const box=node('div','overlay-scroll-probe');
  document.body.append(box);
  classic=box.offsetWidth-box.clientWidth>0;
  box.remove();
  schedule(true);
 }
 function isRoot(element){return element===document.scrollingElement;}
 function portal(element){
  return element.closest('dialog,[popover],.preview,.canvas-workspace')||document.body;
 }
 function rootRect(element){
  if(isRoot(element))return {left:0,top:0,right:innerWidth,bottom:innerHeight,width:innerWidth,height:innerHeight};
  const r=element.getBoundingClientRect();
  const left=r.left+element.clientLeft,top=r.top+element.clientTop;
  return {left,top,right:left+element.clientWidth,bottom:top+element.clientHeight};
 }
 function visibleRect(element){
  if(!element.isConnected||element.closest('[hidden],[inert]')||!element.checkVisibility()||
    element.closest('dialog:not([open])')||element.closest('[popover]:not(:popover-open)'))return null;
  const bounds=rootRect(element);
  const rect={left:Math.max(0,bounds.left),top:Math.max(0,bounds.top),right:Math.min(innerWidth,bounds.right),bottom:Math.min(innerHeight,bounds.bottom)};
  for(let parent=element.parentElement;parent&&parent!==document.body;parent=parent.parentElement){
   const style=getComputedStyle(parent);
   if(!/visible/.test(style.overflowX)||!/visible/.test(style.overflowY)){
    const r=parent.getBoundingClientRect();
    if(style.overflowX!=='visible'){rect.left=Math.max(rect.left,r.left);rect.right=Math.min(rect.right,r.right);}
    if(style.overflowY!=='visible'){rect.top=Math.max(rect.top,r.top);rect.bottom=Math.min(rect.bottom,r.bottom);}
   }
  }
  if(rect.right-rect.left<16||rect.bottom-rect.top<16)return null;
  return rect;
 }
 function axisValues(element,horizontal){
  const view=horizontal?element.clientWidth:element.clientHeight;
  const content=horizontal?element.scrollWidth:element.scrollHeight;
  const rtl=horizontal&&getComputedStyle(element).direction==='rtl';
  return {view,content,maximum:Math.max(0,content-view),value:horizontal?Math.abs(element.scrollLeft):element.scrollTop,rtl};
 }
 function scrollAxis(element,horizontal,value,smooth=false){
  const rtl=horizontal&&getComputedStyle(element).direction==='rtl';
  element.scrollTo({[horizontal?'left':'top']:rtl?-value:value,behavior:smooth&&!reduced.matches?'smooth':'instant'});
 }
 function createBar(area,horizontal){
  const element=area.element;
  const surface=node('div','overlay-scrollbar '+(horizontal?'horizontal':'vertical'));
  surface.setAttribute('aria-hidden','true');
  const track=node('div','overlay-scroll-track'),thumb=node('div','overlay-scroll-thumb');
  const ink=node('div','overlay-scroll-ink'),marks=node('div','overlay-scroll-marks');
  const detail=node('div','overlay-scroll-detail'),bubble=node('div','overlay-scroll-bubble');
  thumb.append(ink);
  surface.append(track,thumb,marks,detail,bubble);
  portal(element).append(surface);
  const bar={area,surface,thumb,ink,marks,detail,bubble,horizontal,length:0,target:0,travel:0,maximum:0,position:0,hover:false,drag:null,markItems:[],lastMarks:null,active:false};
  const coordinate=event=>horizontal?event.clientX:event.clientY;
  surface.addEventListener('pointerenter',()=>{bar.hover=true;schedule();});
  surface.addEventListener('pointerleave',()=>{
   bar.hover=false;
   detail.hidden=true;
   area.showUntil=performance.now()+800;
   schedule();
  });
  function dragTo(event){
   const delta=coordinate(event)-bar.drag.start;
   const pos=bar.drag.position+(bar.rtl?-delta:delta);
   scrollAxis(element,horizontal,math.offset(pos,bar.maximum,bar.travel));
   schedule();
  }
  surface.addEventListener('pointermove',event=>{
   if(!bar.drag&&!horizontal&&bar.hover){
    detail.hidden=!event.target.closest('.overlay-scroll-mark');
    for(const {item,marker} of bar.markItems){
     if(item.kind!=='landmark')continue;
     const bounds=marker.getBoundingClientRect();
     const k=Math.max(0,1-Math.abs(event.clientY-bounds.top-bounds.height/2)/100);
     marker.style.setProperty('--landmark-scale',String((6+20*k**1.6)/8));
    }
   }
  });
  surface.addEventListener('pointerdown',event=>{
   if(event.button!==0||event.target.closest('.overlay-scroll-mark'))return;
   event.preventDefault();
   event.stopPropagation();
   const rect=surface.getBoundingClientRect();
   const pointer=coordinate(event)-(horizontal?rect.left:rect.top)-3;
   const pos=bar.rtl?bar.trackLength-pointer:pointer;
   if(pos>=bar.position&&pos<=bar.position+bar.length){
    const controller=new AbortController();
    const pointerId=event.pointerId;
    const options={capture:true,signal:controller.signal};
    bar.drag={start:coordinate(event),position:bar.position,pointerId,controller};
    window.addEventListener('pointermove',move=>{
     if(move.pointerId!==pointerId)return;
     if(move.buttons&1)dragTo(move);else release();
    },options);
    window.addEventListener('pointerup',up=>{
     if(up.pointerId!==pointerId)return;
     dragTo(up);
     release();
    },options);
    window.addEventListener('pointercancel',cancel=>{if(cancel.pointerId===pointerId)release();},options);
    window.addEventListener('blur',release,options);
    surface.setPointerCapture(pointerId);
   }else{
    const direction=pos<bar.position?-1:1;
    scrollAxis(element,horizontal,axisValues(element,horizontal).value+direction*axisValues(element,horizontal).view*.9,true);
   }
   area.showUntil=performance.now()+800;
   schedule();
  });
  function release(){
   const drag=bar.drag;
   bar.drag=null;
   if(drag){
    drag.controller.abort();
    if(surface.hasPointerCapture(drag.pointerId))surface.releasePointerCapture(drag.pointerId);
   }
   bubble.hidden=true;
   area.showUntil=performance.now()+800;
   schedule();
  }
  surface.addEventListener('lostpointercapture',event=>{if(!(event.buttons&1))release();});
  bar.release=release;
  detail.hidden=bubble.hidden=true;
  return bar;
 }
 function markLabel(mark){
  const label=node('strong','overlay-scroll-detail-title');
  label.textContent=mark.label||'';
  return label;
 }
 function showDetail(bar,mark,event){
  const detail=bar.detail;
  detail.replaceChildren();
  if(mark.label)detail.append(markLabel(mark));
  if(mark.before!==undefined){
   const line=node('span','');
   line.append(document.createTextNode(mark.before));
   const match=node('mark','');match.textContent=mark.match;line.append(match,document.createTextNode(mark.after));
   detail.append(line);
  }else if(mark.detail){const line=node('span','');line.textContent=mark.detail;detail.append(line);}
  detail.hidden=false;
  const surface=bar.surface.getBoundingClientRect();
  const max=Math.max(0,innerHeight-detail.offsetHeight-8);
  detail.style.top=Math.max(8,Math.min(max,event.clientY-detail.offsetHeight/2))-surface.top+'px';
  const left=surface.left-detail.offsetWidth-44;
  const x=left>=8?left:Math.min(innerWidth-detail.offsetWidth-8,surface.right+12);
  detail.style.left=Math.max(8,x)-surface.left+'px';
  detail.style.right='auto';
 }
 function rebuildMarks(bar,items,maximum,view){
  const old=bar.lastMarks;
  if(old&&old.items===items&&old.maximum===maximum&&old.view===view)return;
  bar.lastMarks={items,maximum,view};
  bar.marks.replaceChildren();
  bar.markItems=[];
  const pixels=new Map(),unique=[];
  for(const item of items){
   if(item.kind!=='search'){unique.push(item);continue;}
   const pixel=Math.round(item.position/Math.max(1,maximum+view)*bar.trackLength);
   if(!pixels.has(pixel)||item.selected)pixels.set(pixel,item);
  }
  unique.push(...pixels.values());
  for(const item of unique){
   const marker=node('div','overlay-scroll-mark '+(item.kind==='search'?'search':'landmark'));
   if(item.selected)marker.classList.add('current');
   const fraction=Math.max(0,Math.min(1,item.position/Math.max(1,maximum+view)));
   marker.style.top=(fraction*100)+'%';
   if(item.kind==='landmark')marker.style.setProperty('--mark-delay',Math.min(300,bar.markItems.length*30)+'ms');
   marker.addEventListener('pointerenter',event=>showDetail(bar,item,event));
   marker.addEventListener('pointerleave',()=>{bar.detail.hidden=true;});
   marker.addEventListener('pointerdown',event=>{event.stopPropagation();event.preventDefault();});
   marker.addEventListener('click',event=>{
    event.stopPropagation();
    if(item.activate)item.activate();
    else scrollAxis(bar.area.element,false,item.position-(item.kind==='search'?view*.35:24),true);
    bar.detail.hidden=true;
   });
   bar.marks.append(marker);
   bar.markItems.push({item,marker});
  }
 }
 function collectLandmarks(element){
  let selector='';
  if(element.matches('.settings-scroll'))selector='.settings-pane:not([hidden]) > .settings-section-label';
  else if(element.matches('.settings-nav'))selector='.settings-nav-title';
  else if(element.matches('#activity-dialog'))selector='.import-job';
  else if(element.matches('.pdf-reader-scroll'))selector='.pdfViewer > .page';
  else if(element.matches('.word-reader-scroll'))selector='h1,h2,h3,h4';
  else if(element.matches('.smart-preview'))selector='h1,h2,h3';
  else if(isRoot(element)&&document.querySelector('#word-pages'))selector='#word-pages section.docx,#word-pages .system-word-pages > div,#word-pages h1,#word-pages h2,#word-pages h3';
  if(!selector)return [];
  const offset=rootRect(element).top;
  return Array.from(element.querySelectorAll(selector)).filter(item=>item.checkVisibility()).map((item,index)=>{
   const heading=item.matches('.import-job')?item.querySelector('.job-heading strong'):item;
   const title=item.dataset.pageNumber?'Page '+item.dataset.pageNumber:item.matches('section.docx,.system-word-pages > div')?'Page '+(index+1):heading?.textContent.trim()||'';
   const detail=item.nextElementSibling?.textContent.trim().slice(0,130)||'';
   return {kind:'landmark',position:item.getBoundingClientRect().top-offset+element.scrollTop,label:title.slice(0,100),detail};
  }).filter(item=>item.label);
 }
 function refreshMarks(area){
  const provider=providers.get(area.element);
  const search=provider?provider():[];
  const landmarks=collectLandmarks(area.element);
  area.landmarks=landmarks;
  area.items=[...landmarks,...search];
 }
 function updateBar(bar,values,rect,now,delta,marked){
  const {area,surface,thumb,horizontal}=bar;
  const {maximum,view,content,value,rtl}=values;
  if(!rect||maximum<=1){if(bar.drag)bar.release();surface.hidden=true;bar.active=false;return false;}
  surface.hidden=false;
  const lane=area.element.matches('.select-list,.layout-menu,.command-list,.selection-menu')?10:16;
  const verticalRTL=!horizontal&&getComputedStyle(area.element).direction==='rtl';
  const left=horizontal?rect.left:verticalRTL?rect.left:rect.right-lane;
  const top=horizontal?rect.bottom-lane:rect.top;
  const size=horizontal?rect.right-rect.left:rect.bottom-rect.top;
  const trackLength=Math.max(1,size-6),target=math.thumbLength(trackLength,view,content);
  const length=bar.length&&!reduced.matches?bar.length+(target-bar.length)*(1-Math.exp(-14*delta)):target;
  bar.length=Math.abs(target-length)<.15?target:length;
  bar.target=target;bar.trackLength=trackLength;bar.travel=Math.max(0,trackLength-bar.length);
  bar.maximum=maximum;bar.rtl=rtl;bar.position=math.position(value,maximum,bar.travel);
  surface.style.setProperty('--scroll-lane',lane+'px');
  surface.classList.toggle('menu-lane',lane===10);
  surface.style.left=left+'px';surface.style.top=top+'px';
  surface.style.width=(horizontal?size:lane)+'px';surface.style.height=(horizontal?lane:size)+'px';
  const shown=classic||bar.hover||bar.drag||now<area.showUntil;
  surface.classList.toggle('shown',!!shown);
  surface.classList.toggle('dragging',!!bar.drag);
  surface.classList.toggle('always',classic);
  surface.classList.toggle('reverse',rtl);
  surface.classList.toggle('rtl-edge',verticalRTL);
  const start=rtl?bar.travel-bar.position:bar.position;
  const scale=bar.length/Math.max(1,target);
  thumb.style[horizontal?'width':'height']=target+'px';
  thumb.style.transform=horizontal?'translateX('+start+'px) scaleX('+scale+')':'translateY('+start+'px) scaleY('+scale+')';
  if(!horizontal){
   if(marked)rebuildMarks(bar,area.items||[],maximum,view);
   const current=area.landmarks?.findLast(item=>item.position<=value+view*.3)||area.landmarks?.[0];
   for(const {item,marker} of bar.markItems)if(item.kind==='landmark')marker.classList.toggle('current',item===current);
   if(bar.drag&&current){
    bar.bubble.textContent=current.label;
    bar.bubble.hidden=false;
    const y=Math.max(bar.bubble.offsetHeight/2,Math.min(size-bar.bubble.offsetHeight/2,bar.position+bar.length/2+3));
    bar.bubble.style.top=y+'px';
    const x=left-bar.bubble.offsetWidth-23>=8?left-bar.bubble.offsetWidth-23:Math.min(innerWidth-bar.bubble.offsetWidth-8,left+lane+8);
    bar.bubble.style.left=Math.max(8,x)-left+'px';
    bar.bubble.style.right='auto';
   }else bar.bubble.hidden=true;
  }
  bar.active=true;
  return Math.abs(target-bar.length)>.15;
 }
 function register(element){
  if(areas.has(element))return;
  const area={element,bars:[],items:[],landmarks:[],showUntil:0,markersDirty:true,last:[-1,-1,-1,-1]};
  areas.set(element,area);
  if(!nativeMedia.matches)element.dataset.scrollManaged='';
  resize.observe(element);
  observeContent(area);
 }
 function remove(area){
  for(const bar of area.bars)if(bar){if(bar.drag)bar.release();bar.surface.remove();}
  resize.unobserve(area.element);
  if(area.observedChild)resize.unobserve(area.observedChild);
  delete area.element.dataset.scrollManaged;
  delete area.element.dataset.scrollVertical;
  delete area.element.dataset.scrollHorizontal;
  areas.delete(area.element);
 }
 function observeContent(area){
  const child=area.element.firstElementChild;
  if(child===area.observedChild)return;
  if(area.observedChild)resize.unobserve(area.observedChild);
  area.observedChild=child;
  if(child&&!child.matches('.overlay-scrollbar'))resize.observe(child);
 }
 function discover(){
  for(const element of document.querySelectorAll(SELECTORS))register(element);
  if(document.body.matches('.collector,.setup')||document.querySelector('#word-pages'))register(document.scrollingElement);
  for(const area of areas.values())observeContent(area);
 }
 function update(now){
  frame=0;
  const delta=previousTime?Math.min(.1,(now-previousTime)/1000):1/60;
  previousTime=now;
  if(discovery){discovery=false;discover();}
  let animate=false,next=Infinity;
  for(const area of areas.values()){
   const element=area.element;
   if(!element.isConnected||(!isRoot(element)&&!element.matches(SELECTORS))){remove(area);continue;}
   if(nativeMedia.matches){
    delete element.dataset.scrollManaged;
    delete element.dataset.scrollVertical;
    delete element.dataset.scrollHorizontal;
    for(const bar of area.bars)if(bar){if(bar.drag)bar.release();bar.surface.hidden=true;}
    continue;
   }
   if(!element.hasAttribute('data-scroll-managed'))element.dataset.scrollManaged='';
   const rect=visibleRect(element);
   if(!rect){for(const bar of area.bars)if(bar){if(bar.drag)bar.release();bar.surface.hidden=true;}continue;}
   const computed=getComputedStyle(element);
   const allowed=[computed.overflowY,computed.overflowX].map(overflow=>isRoot(element)||/^(auto|scroll|overlay)$/.test(overflow));
   const axes=[axisValues(element,false),axisValues(element,true)];
   for(const [i,values] of axes.entries())if(!allowed[i])values.maximum=0;
   const vertical=axes[0].maximum>1,horizontal=axes[1].maximum>1;
   if(element.hasAttribute('data-scroll-vertical')!==vertical||element.hasAttribute('data-scroll-horizontal')!==horizontal){
    element.toggleAttribute('data-scroll-vertical',vertical);
    element.toggleAttribute('data-scroll-horizontal',horizontal);
    schedule();
   }
   const current=[axes[0].value,axes[1].value,axes[0].content,axes[1].content];
   if(area.last[0]>=0&&(area.last[0]!==current[0]||area.last[1]!==current[1]))area.showUntil=now+800;
   if(area.last[2]!==current[2]||area.last[3]!==current[3])area.markersDirty=true;
   area.last=current;
   const marked=area.markersDirty;
   if(marked){refreshMarks(area);area.markersDirty=false;}
   for(const [i,values] of axes.entries()){
    if(values.maximum>1&&!area.bars[i])area.bars[i]=createBar(area,i===1);
    const bar=area.bars[i];
    if(bar)animate=updateBar(bar,values,rect,now,delta,marked)||animate;
   }
   if(area.showUntil>now)next=Math.min(next,area.showUntil);
  }
  clearTimeout(expiry);
  if(animate)schedule();
  else if(Number.isFinite(next))expiry=setTimeout(()=>schedule(),Math.max(1,next-now));
 }
 const resize=new ResizeObserver(()=>{
  for(const area of areas.values())area.markersDirty=true;
  schedule();
 });
 const mutations=new MutationObserver(records=>{
  if(records.every(record=>record.target.closest?.('.overlay-scrollbar,.overlay-scroll-probe')||
   (record.type==='childList'&&[...record.addedNodes,...record.removedNodes].every(node=>node.nodeType===1&&node.matches('.overlay-scrollbar,.overlay-scroll-probe')))))return;
  for(const area of areas.values()){
   if(records.some(record=>area.element.contains(record.target)||record.target.contains?.(area.element)))area.markersDirty=true;
  }
  schedule(records.some(record=>record.type==='childList'));
 });
 function start(){
  mutations.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','open']});
  document.addEventListener('scroll',()=>schedule(),{capture:true,passive:true});
  document.addEventListener('toggle',()=>schedule(true),true);
  window.addEventListener('resize',()=>{probe();for(const area of areas.values())area.markersDirty=true;});
  window.addEventListener('focus',probe);
  document.addEventListener('animationend',()=>schedule(),true);
  document.addEventListener('transitionend',()=>schedule(),true);
  nativeMedia.addEventListener('change',()=>schedule(true));
  reduced.addEventListener('change',()=>schedule());
  probe();
 }
 function highlightContext(text,start,length){
  const end=start+length;
  let before=text.slice(Math.max(0,start-30),start);
  let after=text.slice(end,end+44);
  if(start>30)before='…'+before.replace(/^\S*\s/,'');
  if(end+44<text.length)after=after.replace(/\s\S*$/,'')+'…';
  return {before,match:text.slice(start,end),after};
 }
 function rangeMark(element,range,context,selected,activate){
  return {kind:'search',position:range.getBoundingClientRect().top-rootRect(element).top+element.scrollTop,
   selected,activate,...context};
 }
 function linearSearchMarks(element,count,rangeFor,markFor,selectedIndex){
  if(!count)return [];
  const pixels=new Map(),locations=new Map();
  function locate(index){
   if(!locations.has(index)){
    const pos=rangeFor(index).getBoundingClientRect().top-rootRect(element).top+element.scrollTop;
    locations.set(index,Math.round(pos/Math.max(1,element.scrollHeight)*element.clientHeight));
   }
   return locations.get(index);
  }
  function add(index,pixel){
   if(!pixels.has(pixel)||index===selectedIndex)pixels.set(pixel,index);
  }
  function visit(first,last){
   const left=locate(first),right=locate(last);
   if(left===right){
    add(selectedIndex>=first&&selectedIndex<=last?selectedIndex:first,left);
    return;
   }
   if(last-first<=1){add(first,left);add(last,right);return;}
   const middle=(first+last)>>1;
   visit(first,middle);visit(middle+1,last);
  }
  visit(0,count-1);
  return Array.from(pixels.values(),index=>markFor(index,rangeFor(index)));
 }
 function documentMatches(element,container,query,onSelect){
  if(!query){global.ScrollAreas.setSearch(element,null);return;}
  const needle=new RegExp(RegExp.escape(query),'giu');
  const matches=[];
  const walker=document.createTreeWalker(container,NodeFilter.SHOW_TEXT);
  let group=null;
  function finishGroup(){
   if(!group)return;
   const content=group.parts.join('');
   function locate(offset){
    let low=0,high=group.nodes.length-1;
    while(low<high){
     const mid=(low+high+1)>>1;
     if(group.nodes[mid].offset<=offset)low=mid;else high=mid-1;
    }
    return group.nodes[low];
   }
   for(const match of content.matchAll(needle)){
    const start=locate(match.index),end=locate(match.index+match[0].length-1);
    const range=document.createRange();
    range.setStart(start.node,match.index-start.offset);
    range.setEnd(end.node,match.index+match[0].length-end.offset);
    matches.push({range,context:highlightContext(content,match.index,match[0].length)});
   }
  }
  for(let text=walker.nextNode();text;text=walker.nextNode()){
   if(!text.data||!text.parentElement?.checkVisibility())continue;
   const block=text.parentElement.closest('p,li,td,th,h1,h2,h3,h4,h5,h6,pre')||container;
   if(group?.block!==block){
    finishGroup();
    group={block,nodes:[],parts:[],length:0};
   }
   group.nodes.push({node:text,offset:group.length});
   group.parts.push(text.data);
   group.length+=text.data.length;
  }
  finishGroup();
  global.ScrollAreas.setSearch(element,()=>matches.map(({range,context},index)=>{
   const selection=getSelection();
   const current=selection?.rangeCount&&selection.getRangeAt(0).compareBoundaryPoints(Range.START_TO_START,range)===0;
   return rangeMark(element,range,context,current,()=>{
    selection?.removeAllRanges();selection?.addRange(range);
    const target=range.getBoundingClientRect().top-rootRect(element).top+element.scrollTop-element.clientHeight*.35;
    scrollAxis(element,false,target,true);
    onSelect(index+1,matches.length);
    global.ScrollAreas.refresh(element);
   });
  }));
 }
 global.ScrollAreas={
  math,highlightContext,rangeMark,linearSearchMarks,documentMatches,
  refresh(element){const area=areas.get(element);if(area)area.markersDirty=true;schedule(true);},
  setSearch(element,provider){if(provider)providers.set(element,provider);else providers.delete(element);this.refresh(element);},
  get classic(){return classic;}
 };
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})(window);

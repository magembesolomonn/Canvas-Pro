const documentPositions = new Map();

function mountDocumentReader(asset) {
 const element = el('div','document-viewer canvas-document-reader');
 const toolbar = documentActions(asset);
 toolbar.setAttribute('role','group');
 toolbar.setAttribute('aria-label','Document controls');
 const stage = el('div','document-stage');
 element.append(toolbar,stage);

 const reader = {element,toolbar,stage,position:documentPositions.get(asset.id)};
 reader.savePosition = position => {
  if(!position)return;
  documentPositions.delete(asset.id);
  documentPositions.set(asset.id,position);
  if(documentPositions.size>100)documentPositions.delete(documentPositions.keys().next().value);
 };
 return reader;
}

function addDocumentZoom(reader,fitWidth,fitPage) {
 const controls = el('div','document-controls');
 controls.append(action('Zoom out',()=>reader.zoomBy(1/1.2)),action('Zoom in',()=>reader.zoomBy(1.2)));
 if(fitWidth)controls.append(action('Fit width',fitWidth));
 if(fitPage)controls.append(action('Fit page',fitPage));
 else if(!fitWidth)controls.append(action('Reset zoom',()=>reader.resetZoom()));
 reader.toolbar.append(controls);
}

function addDocumentFind(reader,search) {
 const panel = el('div','document-find');
 panel.hidden = true;
 const input = el('input');
 input.type = 'search';
 input.placeholder = 'Find in document';
 input.setAttribute('aria-label','Find in document');
 const count = el('span','document-find-count');
 count.setAttribute('aria-live','polite');
 const run = (again=false,backwards=false) => search(input.value,again,backwards);
 function close() {
  input.value='';
  search('',false,false);
  panel.hidden=true;
  reader.focusContent?.();
 }
 const button = action('Find',()=>reader.find());
 reader.find = () => {
  panel.hidden=false;
  input.focus();
  input.select();
 };
 reader.closeFind = () => {
  if(panel.hidden)return false;
  close();
  return true;
 };
 reader.findCount = message => count.textContent=message;
 input.addEventListener('input',()=>run());
 input.addEventListener('keydown',event=>{
  if(event.key==='Enter'){
   event.preventDefault();
   run(true,event.shiftKey);
  }
 });
 panel.append(input,action('Previous match',()=>run(true,true)),action('Next match',()=>run(true)),count,action('Close find',close));
 reader.toolbar.append(button);
 reader.element.insertBefore(panel,reader.stage);
}

function mountTextReader(asset) {
 const reader = mountDocumentReader(asset);
 const scroll = el('div','text-reader-scroll');
 scroll.tabIndex=0;
 scroll.setAttribute('role','region');
 scroll.setAttribute('aria-label',asset.name);
 const text = el('pre','text-preview','Loading…');
 const status = el('p','document-status');
 status.hidden=true;
 status.setAttribute('role','status');
 scroll.append(text);
 reader.stage.append(status,scroll);

 let disposed=false, content='', lastQuery='', index=-1, ready=false, zoom=1, entries=[];
 const highlight = new Highlight();
 const highlightName = 'canvas-text-search';
 reader.focusContent=()=>scroll.focus({preventScroll:true});
 reader.zoomBy=factor=>{
  zoom=Math.min(3,Math.max(.75,zoom*factor));
  text.style.fontSize=(14*zoom)+'px';
 };
 reader.resetZoom=()=>reader.zoomBy(1/zoom);
 addDocumentZoom(reader);
 const wrap = action('Wrap lines',()=>{
  const wrapped=wrap.getAttribute('aria-pressed')==='true';
  wrap.setAttribute('aria-pressed',String(!wrapped));
  text.classList.toggle('text-nowrap',wrapped);
 });
 wrap.setAttribute('aria-pressed','true');
 reader.toolbar.append(wrap);
 function findRange(offset){
  const range=document.createRange();
  range.setStart(text.firstChild,offset);
  range.setEnd(text.firstChild,offset+lastQuery.length);
  return range;
 }
 function chooseMatch(number,fromTrack=false){
  highlight.clear();
  const offset=entries[number];
  index=offset===undefined?-1:number;
  reader.findCount(offset!==undefined?(number+1)+' / '+entries.length:'No matches');
  if(offset===undefined)return;
  const range=findRange(offset);
  highlight.add(range);
  CSS.highlights.set(highlightName,highlight);
  const bounds=range.getBoundingClientRect(),viewport=scroll.getBoundingClientRect();
  if(fromTrack)scroll.scrollTo({top:scroll.scrollTop+bounds.top-viewport.top-scroll.clientHeight*.35,behavior:Motion.reduced()?'instant':'smooth'});
  else if(bounds.top<viewport.top||bounds.bottom>viewport.bottom)scroll.scrollTop+=bounds.top-viewport.top-scroll.clientHeight/3;
  if(bounds.left<viewport.left||bounds.right>viewport.right)scroll.scrollLeft+=bounds.left-viewport.left-scroll.clientWidth/3;
  ScrollAreas.refresh(scroll);
 }
 addDocumentFind(reader,(query,again,backwards)=>{
  highlight.clear();
  if(!query||!ready){
   lastQuery='';entries=[];index=-1;
   reader.findCount('');
   ScrollAreas.setSearch(scroll,null);
   return;
  }
  const repeated=again&&lastQuery===query;
  if(lastQuery!==query){
   const needle=new RegExp(RegExp.escape(query),'giu');
   entries=Array.from(content.matchAll(needle),match=>match.index);
   lastQuery=query;
   ScrollAreas.setSearch(scroll,()=>ScrollAreas.linearSearchMarks(scroll,entries.length,i=>findRange(entries[i]),
    (i,range)=>ScrollAreas.rangeMark(scroll,range,ScrollAreas.highlightContext(content,entries[i],query.length),i===index,()=>chooseMatch(i,true)),index));
  }
  const next=repeated&&entries.length?(index+(backwards?-1:1)+entries.length)%entries.length:0;
  chooseMatch(next);
 });

 api.readText(asset.id).then(result=>{
  if(disposed)return;
  content=result.text;
  text.textContent=content;
  ready=true;
  if(result.truncated){
   status.textContent='Showing the beginning of this file. Open With… to read the rest.';
   status.hidden=false;
  }
  if(reader.position?.kind==='text')scroll.scrollTop=reader.position.top;
 }).catch(()=>{
  if(!disposed)text.textContent='Could not read this file. Use Open With… to view the original.';
 });
 reader.dispose=()=>{
  disposed=true;
  if(ready)reader.savePosition({kind:'text',top:scroll.scrollTop});
  ScrollAreas.setSearch(scroll,null);
  CSS.highlights.delete(highlightName);
 };
 return reader;
}

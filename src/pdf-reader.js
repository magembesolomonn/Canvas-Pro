let pdfViewerModules;

function loadPdfViewer() {
 return pdfViewerModules ||= (async()=>{
  const base = new URL('../node_modules/pdfjs-dist/',document.baseURI);
  const pdf = await import(new URL('build/pdf.mjs',base).href);
  pdf.GlobalWorkerOptions.workerSrc=new URL('build/pdf.worker.min.mjs',base).href;
  return {base,pdf,...await import(new URL('web/pdf_viewer.mjs',base).href)};
 })().catch(error=>{
  pdfViewerModules=null;
  throw error;
 });
}

function mountPdfReader(asset) {
 const reader = mountDocumentReader(asset);
 const scroll = el('div','pdf-reader-scroll');
 scroll.tabIndex=0;
 scroll.setAttribute('role','region');
 scroll.setAttribute('aria-label',asset.name);
 scroll.append(el('div','pdfViewer'));
 const status = el('p','document-status','Loading pages…');
 status.setAttribute('role','status');
 reader.stage.append(scroll,status);

 const controller = new AbortController();
 let viewer, task, eventBus, findController, pendingTarget, ready=false;
 let activeQuery='',advancing=false;
 reader.focusContent=()=>scroll.focus({preventScroll:true});
 reader.zoomBy=factor=>{
  if(ready)viewer.currentScale=Math.max(.25,Math.min(5,viewer.currentScale*factor));
 };
 reader.resetZoom=()=>{if(ready)viewer.currentScaleValue='page-width';};
 addDocumentZoom(reader,reader.resetZoom,()=>{if(ready)viewer.currentScaleValue='page-fit';});

 const page = el('input','document-page-number');
 page.type='number';
 page.min='1';
 page.disabled=true;
 page.setAttribute('aria-label','Page number');
 const total = el('span','document-page-total');
 const navigation = el('div','document-controls');
 const movePage = delta=>{if(ready)viewer.currentPageNumber=Math.min(viewer.pagesCount,Math.max(1,viewer.currentPageNumber+delta));};
 const previous=action('Previous page',()=>movePage(-1));
 const next=action('Next page',()=>movePage(1));
 previous.disabled=next.disabled=true;
 navigation.append(previous,page,total,next);
 reader.toolbar.append(navigation);
 function updatePage(){
  page.value=viewer.currentPageNumber;
  previous.disabled=viewer.currentPageNumber<=1;
  next.disabled=viewer.currentPageNumber>=viewer.pagesCount;
 }
 page.addEventListener('change',()=>{
  const requested=page.valueAsNumber;
  if(Number.isInteger(requested)&&requested>=1&&requested<=viewer.pagesCount)viewer.currentPageNumber=requested;
  updatePage();
 });

 addDocumentFind(reader,(query,again,backwards)=>{
  reader.findCount('');
  pendingTarget=null;
  activeQuery=query;
  if(!ready)return;
  if(!query){
   eventBus.dispatch('findbarclose',{source:reader});
   ScrollAreas.setSearch(scroll,null);
   return;
  }
  eventBus.dispatch('find',{source:reader,query,type:again?'again':'',highlightAll:true,findPrevious:backwards,caseSensitive:false,entireWord:false,matchDiacritics:false});
  ScrollAreas.setSearch(scroll,pdfMarkers);
 });

 function activateMatch(pageIndex,matchIndex){
  if(!activeQuery)return;
  pendingTarget={pageIndex,matchIndex,query:activeQuery};
  viewer.currentPageNumber=pageIndex+1;
  eventBus.dispatch('find',{...findController.state,source:reader,type:'',findPrevious:false});
 }
 function pdfMarkers(){
  if(!activeQuery||!findController)return [];
  const marks=[];
  const bounds=scroll.getBoundingClientRect();
  for(const [pageIndex,offsets] of findController.pageMatches.entries()){
   if(!offsets?.length)continue;
   const pageView=viewer.getPageView(pageIndex);
   if(!pageView?.div)continue;
   const pageRect=pageView.div.getBoundingClientRect();
   const highlights=[...pageView.div.querySelectorAll('.highlight')];
   for(let i=0;i<offsets.length;i++){
    const hit=highlights.length===offsets.length?highlights[i]:null;
    const position=(hit?hit.getBoundingClientRect().top:pageRect.top+pageRect.height*(i+.5)/offsets.length)-bounds.top+scroll.scrollTop;
    const text=hit?.parentElement?.textContent||activeQuery;
    const start=Math.max(0,text.toLowerCase().indexOf(activeQuery.toLowerCase()));
    marks.push({kind:'search',label:'Page '+(pageIndex+1),position,
     selected:findController.selected.pageIdx===pageIndex&&findController.selected.matchIdx===i,
     ...ScrollAreas.highlightContext(text,start,hit?.textContent.length||activeQuery.length),
     activate:()=>activateMatch(pageIndex,i)});
   }
  }
  return marks;
 }
 function moveTowardMatch(){
  const target=pendingTarget;
  if(!target||advancing||target.query!==activeQuery)return;
  const current=findController.selected;
  if(current.pageIdx!==target.pageIndex||current.matchIdx<0)return;
  if(current.matchIdx===target.matchIndex){
   pendingTarget=null;
   return;
  }
  advancing=true;
  queueMicrotask(()=>{
   advancing=false;
   if(pendingTarget!==target||target.query!==activeQuery)return;
   eventBus.dispatch('find',{...findController.state,source:reader,type:'again',findPrevious:current.matchIdx>target.matchIndex});
  });
 }

 async function load(){
  const {base,pdf,PDFViewer,EventBus,PDFLinkService,PDFFindController,FindState}=await loadPdfViewer();
  if(controller.signal.aborted)return;
  eventBus=new EventBus();
  const linkService=new PDFLinkService({eventBus});
  findController=new PDFFindController({eventBus,linkService});
  viewer=new PDFViewer({
   container:scroll,eventBus,linkService,findController,abortSignal:controller.signal,
   annotationMode:pdf.AnnotationMode.ENABLE,
   annotationEditorMode:pdf.AnnotationEditorType.DISABLE,
   imageResourcesPath:new URL('web/images/',base).href,
   enableAutoLinking:false,enablePermissions:true
  });
  linkService.setViewer(viewer);
  function showMatches({matchesCount,state}){
   if(state===FindState.PENDING)return;
   const {current,total}=matchesCount;
   reader.findCount(total?current+' / '+total:'No matches');
   if(activeQuery)ScrollAreas.refresh(scroll);
   if(state!==undefined)moveTowardMatch();
  }
  eventBus.on('updatefindmatchescount',showMatches,{signal:controller.signal});
  eventBus.on('updatefindcontrolstate',showMatches,{signal:controller.signal});
  eventBus.on('pagechanging',updatePage,{signal:controller.signal});
  eventBus.on('pagesinit',()=>{
   ready=true;
   page.max=viewer.pagesCount;
   page.disabled=false;
   total.textContent='/ '+viewer.pagesCount;
   const saved=reader.position?.kind==='pdf'?reader.position:null;
   viewer.currentScaleValue=saved?.scale||'page-width';
   if(saved&&saved.page<=viewer.pagesCount)viewer.currentPageNumber=saved.page;
   updatePage();
  },{signal:controller.signal});
  eventBus.on('textlayerrendered',()=>{if(activeQuery)ScrollAreas.refresh(scroll);},{signal:controller.signal});
  eventBus.on('pagerendered',({error})=>{
   if(status.contains(document.activeElement))reader.focusContent();
   status.replaceChildren();
   status.textContent=error?'Could not render this page.':'';
   status.hidden=!error;
  },{signal:controller.signal});
  task=pdf.getDocument({
   url:'asset://file/'+asset.id, cMapUrl:new URL('cmaps/',base).href,
   iccUrl:new URL('iccs/',base).href, standardFontDataUrl:new URL('standard_fonts/',base).href,
   wasmUrl:new URL('wasm/',base).href, enableXfa:true
  });
  task.onPassword=(unlock,reason)=>{
   const input=el('input');
   input.type='password';
   input.setAttribute('aria-label','PDF password');
   const form=el('form','document-password');
   const submit=el('button','','Unlock');
   submit.type='submit';
   form.append(el('label','',reason===pdf.PasswordResponses.INCORRECT_PASSWORD?'Try a different password.':'Enter the PDF password.'),input,submit);
   form.addEventListener('submit',event=>{
    event.preventDefault();
    unlock(input.value);
    status.textContent='Loading pages…';
   });
   status.replaceChildren(form);
   input.focus();
  };
  const document=await task.promise;
  if(controller.signal.aborted)return;
  linkService.setDocument(document);
  viewer.setDocument(document);
 }
 load().catch(error=>{
  if(controller.signal.aborted)return;
  console.warn('PDF preview failed',error);
  status.textContent='Could not read this PDF. Use Open With… to view the original.';
 });
 reader.dispose=()=>{
  pendingTarget=null;
  activeQuery='';
  ScrollAreas.setSearch(scroll,null);
  if(ready)reader.savePosition({kind:'pdf',page:viewer.currentPageNumber,scale:viewer.currentScaleValue});
  viewer?.setDocument(null);
  controller.abort();
  task?.destroy().catch(()=>{});
 };
 return reader;
}

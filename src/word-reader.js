function mountWordReader(asset){
 const reader=mountDocumentReader(asset);
 const {element,stage}=reader;
 const scroll=el('div','word-reader-scroll');
 scroll.tabIndex=0;
 scroll.setAttribute('role','region');
 scroll.setAttribute('aria-label',asset.name);
 const article=el('article','document-reader word-reader','Reading document…');
 scroll.append(article);
 stage.append(scroll);
 const controller=new AbortController(),images=new Map();
 let worker,timer,frame,frameMessage,previewURL,cover,pdfReader,position,zoom=1,fitMode='page';
 const send=(type,value)=>frame?.contentWindow?.postMessage({type,value},'*');
 function scale(mode,factor){
  fitMode=mode;
  if(factor)zoom=Math.min(4,Math.max(.15,zoom*factor));
  if(cover)cover.style.width=mode==='custom'?zoom*100+'%':'';
  if(mode==='custom')article.style.fontSize=16*zoom+'px';
  else article.style.fontSize='';
  send('word-preview-scale',{mode,zoom});
 }
 reader.focusContent=()=>frame&&!frame.hidden?frame.focus():scroll.focus({preventScroll:true});
 reader.zoomBy=factor=>scale('custom',factor);
 reader.resetZoom=()=>scale('width');
 const zoomControls=addDocumentZoom(reader,reader.resetZoom,()=>scale('page'));
 addDocumentFind(reader,(query,again,backwards)=>{
  if(frame&&!frame.hidden){
   send('word-preview-find',{query,again,backwards});
   return;
  }
  reader.findCount('');
  if(!query)return;
  const match=window.find(query,false,backwards,true,false,false,false);
  reader.findCount(match?'':'No matches');
 });
 const findButton=reader.toolbar.lastElementChild;
 const findPanel=stage.previousElementSibling;
 function stopWorker(){clearTimeout(timer);worker?.terminate();worker=null;}
 function removeFrame(){
  if(frameMessage)removeEventListener('message',frameMessage);
  frame?.remove();
 }
 function hideCover(){
  cover?.remove();
  cover=null;
  scroll.classList.remove('word-first-page');
 }
 function fail(message){stopWorker();removeFrame();hideCover();article.textContent=message+' Use Open With… to view the original.';}
 function renderPages(payload,fallback){
  frame=el('iframe','word-preview-frame');
  frame.title=asset.name;
  frame.setAttribute('sandbox','allow-scripts');
  frame.hidden=true;
  frame.src='asset://word-viewer/';
  frame.addEventListener('load',()=>{
   frame.contentWindow.postMessage({type:'word-preview-document',...payload},'*');
  },{once:true});
  frameMessage=event=>{
   if(event.source!==frame.contentWindow||event.origin!=='null')return;
   if(event.data==='word-preview-ready'){
    clearTimeout(timer);
    const focused=scroll.contains(document.activeElement);
    hideCover();
    scroll.remove();
    frame.hidden=false;
    if(focused)reader.focusContent();
    if(reader.position?.kind==='word')send('word-preview-restore',reader.position);
    else scale(fitMode);

   }else if(event.data==='word-preview-error')fallback();
   else if(event.data==='word-preview-close'){
    if(!reader.closeFind())closePreview();
   }else if(event.data==='word-preview-open-find')reader.find();
   else if(event.data?.type==='word-preview-position'){
    position={kind:'word',...event.data.value};
    zoom=position.zoom;
   }else if(event.data?.type==='word-preview-results')reader.findCount(event.data.value);
  };
  addEventListener('message',frameMessage);
  timer=setTimeout(fallback,20000);
  stage.append(frame);
 }
 async function renderWordPages(files){
  const complex=Object.entries(files).some(([name,bytes])=>
   /^word\/(?:document|header\d+|footer\d+)\.xml$/i.test(name)&&
   /<(?:[\w.-]+:)?(?:anchor|txbxContent|background)(?=[\s/>])/i.test(new TextDecoder().decode(bytes)));
  const simplified=()=>{
   stopWorker();
   removeFrame();
   try{
    render(files);
    article.prepend(el('p','word-preview-status','Simplified preview. Open With… shows the original layout.'));
   }catch{fail('Could not read the document content.');}
  };
  if(!complex){
   renderPages({files},()=>fail('Could not lay out the Word document.'));
   return;
  }
  article.textContent='Preparing Word page layout…';
  cover=el('img','project-preview word-cover');
  cover.hidden=true;
  cover.alt='First page of '+asset.name;
  cover.onload=()=>{
   if(controller.signal.aborted||!cover)return;
   cover.hidden=false;
   scroll.classList.add('word-first-page');
  };
  scroll.append(cover);
  cover.src='asset://thumb/'+asset.id;
  const preview=await requestDocumentPreview(asset.id,controller.signal).catch(()=>null);
  if(controller.signal.aborted)return;
  if(!preview){simplified();return;}
  if(preview.kind==='system'){
   renderPages({system:preview.document},simplified);
   return;
  }
  if(preview.kind==='image'){
   article.textContent='First-page preview. Use Open With… to view the full document.';
   cover.onerror=simplified;
   previewURL=URL.createObjectURL(new Blob([preview.bytes],{type:'image/png'}));
   cover.src=previewURL;
   return;
  }

  hideCover();
  zoomControls.remove();
  findButton.remove();
  findPanel.remove();
  previewURL=URL.createObjectURL(new Blob([preview.bytes],{type:'application/pdf'}));
  const pdfHost={...reader};
  pdfReader=mountPdfReader(asset,previewURL,pdfHost);
  reader.zoomBy=pdfReader.zoomBy;
  reader.resetZoom=pdfReader.resetZoom;
  reader.find=pdfReader.find;
  reader.closeFind=pdfReader.closeFind;

 }
 function render(files){
  const xml=name=>{
   if(!files[name])return null;
   const bytes=files[name],utf16=bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8';
   const doc=new DOMParser().parseFromString(new TextDecoder(utf16).decode(bytes),'application/xml');
   if(doc.getElementsByTagName('parsererror').length)throw Error('Invalid document XML.');
   return doc;
  };
  function relationships(part){
   const slash=part.lastIndexOf('/')+1;
   const rel=xml(part.slice(0,slash)+'_rels/'+part.slice(slash)+'.rels');
   const result=new Map();
   for(const node of rel?.documentElement.children||[]){
    if(node.getAttribute('TargetMode')==='External')continue;
    const url=new URL(node.getAttribute('Target'),'https://archive.invalid/'+part);
    if(url.origin==='https://archive.invalid')result.set(node.getAttribute('Id'),{path:decodeURIComponent(url.pathname.slice(1)),type:node.getAttribute('Type').split('/').pop()});
   }
   return result;
  }
  const part=[...relationships('').values()].find(rel=>rel.type==='officeDocument')?.path||'word/document.xml';
  const structure={p:'p',tbl:'table',tr:'tr',tc:'td',r:'span',tab:'span',br:'br',cr:'br'};
  function section(path){
   const doc=xml(path),output=document.createDocumentFragment();
   if(!doc)return output;
   const rels=relationships(path);
   function append(node,parent){
    const tag=node.localName;
    if(tag==='t'){parent.append(node.textContent);return;}
    if(tag==='tab'){parent.append('\t');return;}
    if(tag==='noBreakHyphen'){parent.append('‑');return;}
    if(tag==='blip'||tag==='imagedata'){
     const id=[...node.attributes].find(a=>a.localName==='embed'||a.localName==='id')?.value;
     const file=rels.get(id)?.path;
     const ext=file?.split('.').pop().toLowerCase();
     const mime={png:'png',jpg:'jpeg',jpeg:'jpeg',gif:'gif',webp:'webp',avif:'avif',bmp:'bmp'}[ext];
     if(mime&&files[file]){
      if(!images.has(file))images.set(file,URL.createObjectURL(new Blob([files[file]],{type:'image/'+mime})));
      const image=el('img');image.alt='Embedded document image';image.src=images.get(file);parent.append(image);
     }
     return;
    }
    if(tag==='AlternateContent'){
     const choice=node.firstElementChild;
     if(choice)append(choice,parent);
     return;
    }
    if(tag==='del'||tag==='instrText'||tag.endsWith('Pr')||['separator','continuationSeparator'].includes(node.getAttribute('w:type')))return;
    let container=parent;
    if(Object.hasOwn(structure,tag)){
     container=el(structure[tag]);parent.append(container);
     if(tag==='r'){
      const props=Array.from(node.firstElementChild?.localName==='rPr'?node.firstElementChild.children:[]);
      for(const [name,html] of [['b','strong'],['i','em'],['u','u']]){
       if(props.some(p=>p.localName===name&&!['0','false','none'].includes(p.getAttribute('w:val')))){
        const wrapper=el(html);container.append(wrapper);container=wrapper;
       }
      }
     }
    }
    for(const child of node.children)append(child,container);
   }
   append(doc.documentElement,output);
   return output;
  }
  if(!files[part])throw Error('Missing Word document body.');
  const rels=[...relationships(part).values()];
  const output=document.createDocumentFragment();
  for(const type of ['header','body','footnotes','endnotes','footer']){
   if(type==='body')output.append(section(part));
   else for(const path of new Set(rels.filter(rel=>rel.type===type).map(rel=>rel.path)))output.append(section(path));
  }
  article.replaceChildren(output);
  if(reader.position?.kind==='word-text')scroll.scrollTop=reader.position.top;
  if(!article.textContent.trim()&&!article.querySelector('img'))article.textContent='Open the original to view its embedded content.';
 }
 async function load(){
  if(asset.size>100*1024*1024)throw Error('Document exceeds the reader size limit.');
  let bytes;
  if(asset.ext==='docx'){
   const response=await fetch('asset://file/'+asset.id,{signal:controller.signal});
   if(!response.ok)throw Error('Could not read the document.');
   bytes=await response.arrayBuffer();
  }else{
   const preview=await requestDocumentPreview(asset.id,controller.signal);
   if(preview?.kind!=='docx')throw Error('Could not convert the document.');
   bytes=new Uint8Array(preview.bytes).buffer;
  }
  if(controller.signal.aborted)return;
  worker=new Worker('epub-worker.js');
  timer=setTimeout(()=>fail('Document decoding timed out.'),20000);
  worker.onerror=()=>fail('Could not decode the document.');
  worker.onmessage=event=>{
   stopWorker();
   if(event.data.type!=='result'){fail('Could not unpack the document.');return;}
   try{
    if(asset.ext==='docx')renderWordPages(event.data.files).catch(()=>{
     if(!controller.signal.aborted)fail('Could not lay out the Word document.');
    });
    else render(event.data.files);
   }catch{fail('Could not read the document content.');}
  };
  worker.postMessage({bytes},[bytes]);
 }
 load().catch(()=>{if(!controller.signal.aborted)fail('Could not read the document.');});
 reader.dispose=()=>{
  if(pdfReader)pdfReader.dispose();
  else if(position)reader.savePosition(position);
  else if(scroll.isConnected)reader.savePosition({kind:'word-text',top:scroll.scrollTop});
  controller.abort();stopWorker();removeFrame();
  if(previewURL)URL.revokeObjectURL(previewURL);
  for(const url of images.values())URL.revokeObjectURL(url);
  element.remove();
 };
 return reader;
}

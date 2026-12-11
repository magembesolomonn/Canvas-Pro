function mountWordReader(asset){
 const element=el('div','document-viewer');
 element.tabIndex=0;
 element.setAttribute('role','region');
 element.setAttribute('aria-label',asset.name);
 const article=el('article','document-reader word-reader','Reading document…');
 element.append(documentActions(asset),article);
 const controller=new AbortController(),images=new Map();
 let worker,timer,frame,frameMessage,pdfURL;
 function stopWorker(){clearTimeout(timer);worker?.terminate();worker=null;}
 function removeFrame(){
  if(frameMessage)removeEventListener('message',frameMessage);
  frame?.remove();
 }
 function fail(message){stopWorker();removeFrame();article.textContent=message+' Use Open With… to view the original.';}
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
    element.classList.add('paged-document-viewer');
    article.remove();
    frame.hidden=false;
   }else if(event.data==='word-preview-error')fallback();
   else if(event.data==='word-preview-close')closePreview();
  };
  addEventListener('message',frameMessage);
  timer=setTimeout(fallback,20000);
  element.append(frame);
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
  if(api.platform==='darwin'){
   const response=await fetch('asset://word-system-preview/'+asset.id,{signal:controller.signal}).catch(()=>null);
   if(controller.signal.aborted)return;
   if(response?.ok){
    const system=await response.json().catch(()=>null);
    if(controller.signal.aborted)return;
    if(system?.html){
     renderPages({system},simplified);
     return;
    }
   }
  }
  const firstPage=el('img','project-preview');
  firstPage.alt='First page of '+asset.name;
  firstPage.src='asset://preview/'+asset.id;
  firstPage.onload=()=>{
   if(controller.signal.aborted)return;
   element.classList.add('word-first-page');
   article.replaceWith(el('p','word-preview-status','First-page preview'),firstPage);
  };
  firstPage.onerror=async()=>{
   if(controller.signal.aborted)return;
   if(api.platform==='win32'){
    article.textContent='Preparing Word page layout…';
    try{
     const response=await fetch('asset://document-pdf/'+asset.id,{signal:controller.signal});
     if(response.ok){
      const pdf=await response.blob();
      if(controller.signal.aborted)return;
      pdfURL=URL.createObjectURL(pdf);
      frame=el('iframe','document-pdf');
      frame.title=asset.name;
      frame.src=pdfURL+'#view=Fit&pagemode=none';
      element.classList.add('paged-document-viewer');
      article.replaceWith(frame);
      return;
     }
    }catch{}
   }
   if(!controller.signal.aborted)simplified();
  };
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
  if(!article.textContent.trim()&&!article.querySelector('img'))article.textContent='Open the original to view its embedded content.';
 }
 async function load(){
  if(asset.size>100*1024*1024)throw Error('Document exceeds the reader size limit.');
  let bytes;
  if(asset.ext==='docx'){
   const response=await fetch('asset://file/'+asset.id,{signal:controller.signal});
   if(!response.ok)throw Error('Could not read the document.');
   bytes=await response.arrayBuffer();
  }else bytes=new Uint8Array(await api.readDocument(asset.id)).buffer;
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
 return {element,dispose(){
  controller.abort();stopWorker();removeFrame();
  if(pdfURL)URL.revokeObjectURL(pdfURL);
  for(const url of images.values())URL.revokeObjectURL(url);
  element.remove();
 }};
}

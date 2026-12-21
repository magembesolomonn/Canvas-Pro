const pages=document.querySelector('#word-pages');
const styles=document.querySelector('#word-styles');

function cancelDocumentLink(event){
 if(event.target.closest?.('a'))event.preventDefault();
}
document.addEventListener('click',cancelDocumentLink);
document.addEventListener('auxclick',cancelDocumentLink);
let sections=[],mode='page',zoom=1;
const report=(type,value)=>parent.postMessage({type,value},'*');
function fit(){
 const width=sections.reduce((largest,section)=>Math.max(largest,section.offsetWidth),0);
 if(!width)return;
 const page=sections.find(section=>section.getBoundingClientRect().bottom>0)||sections[0];
 const previous=page.getBoundingClientRect().top;
 if(pages.classList.contains('system-word-pages'))pages.style.width=width+'px';
 if(mode!=='custom'){
  const widthScale=(window.innerWidth-32)/width;
  const heightScale=(window.innerHeight-32)/page.offsetHeight;
  zoom=Math.min(1,widthScale,mode==='page'?heightScale:Infinity);
 }
 zoom=Math.max(.1,zoom);
 pages.style.zoom=zoom;
 scrollBy(0,page.getBoundingClientRect().top-previous);
 reportPosition();
}
function reportPosition(){
 report('word-preview-position',{top:scrollY,mode,zoom});
}
document.addEventListener('keydown',event=>{
 if(event.defaultPrevented)return;
 const command=event.metaKey||event.ctrlKey;
 if(event.key==='Escape'){
  parent.postMessage('word-preview-close','*');
 }else if(command&&event.key.toLowerCase()==='f'){
  event.preventDefault();
  parent.postMessage('word-preview-open-find','*');
 }else if(command&&['+','=','-','_','0'].includes(event.key)){
  event.preventDefault();
  mode=event.key==='0'?'width':'custom';
  if(mode==='custom')zoom=Math.min(4,Math.max(.15,zoom*(['-','_'].includes(event.key)?1/1.2:1.2)));
  fit();
 }
});
addEventListener('wheel',event=>{
 if(!event.ctrlKey&&!event.metaKey)return;
 event.preventDefault();
 mode='custom';
 const distance=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?window.innerHeight:1);
 zoom=Math.min(4,Math.max(.15,zoom*Math.exp(-distance*.008)));
 fit();
},{passive:false});
addEventListener('scroll',reportPosition,{passive:true});
addEventListener('resize',fit);
addEventListener('message',event=>{
 if(event.source!==parent)return;
 const {type,value}=event.data||{};
 if(type==='word-preview-scale'||type==='word-preview-restore'){
  mode=value.mode;
  zoom=value.zoom;
  fit();
  if(type==='word-preview-restore')scrollTo(0,value.top);
 }else if(type==='word-preview-find'){
  const selection=getSelection();
  if(!value.query||!value.again)selection?.removeAllRanges();
  const found=value.query&&window.find(value.query,false,value.backwards,true,false,false,false);
  report('word-preview-results',value.query&&!found?'No matches':'');
  ScrollAreas.documentMatches(document.scrollingElement,pages,value.query,(current,total)=>report('word-preview-results',current+' / '+total));
 }
});

function systemPages({html,attachments}){
 const source=new DOMParser().parseFromString(html,'text/html');
 const tags=new Set('a b blockquote br caption col colgroup div em font h1 h2 h3 h4 h5 h6 hr i img li ol p pre s small span strong sub sup table tbody td tfoot th thead tr u ul'.split(' '));
 const attributes=new Set('align alt bgcolor class colspan height rowspan style valign width'.split(' '));
 const units=/((?:^|[;{])\s*(?:top|right|bottom|left|(?:min-|max-)?(?:height|width)|font-size|text-indent|(?:padding|margin)(?:-[a-z]+)?)\s*:\s*)(-?(?:\d+\.?\d*|\.\d+))(?=\s*(?:[;}]|$))/gi;
 const normalize=css=>css.replace(units,'$1$2px');
 for(const original of source.querySelectorAll('style')){
  const style=document.createElement('style');
  style.textContent=normalize(original.textContent);
  styles.append(style);
  original.remove();
 }
 for(const node of source.body.querySelectorAll('*')){
  if(!tags.has(node.localName)){
   node.remove();
   continue;
  }
  const picture=node.localName==='img'?attachments[node.getAttribute('src')]:null;
  for(const attr of [...node.attributes])if(!attributes.has(attr.name))node.removeAttribute(attr.name);
  if(node.hasAttribute('style'))node.setAttribute('style',normalize(node.getAttribute('style')));
  if(node.localName==='img'){
   if(picture?.startsWith('data:image/'))node.src=picture;
   else node.remove();
  }
 }
 const body=document.createElement('div');
 body.className=source.body.className;
 body.append(...source.body.childNodes);
 pages.classList.add('system-word-pages');
 pages.append(body);
 return [...body.children];
}

async function paintDocument(event){
 if(event.source!==parent||event.data?.type!=='word-preview-document')return;
 removeEventListener('message',paintDocument);
 try{
  if(event.data.system){
   sections=systemPages(event.data.system);
  }else{
   const archive=new JSZip();
   for(const [name,bytes] of Object.entries(event.data.files))archive.file(name,bytes);
   const source=await archive.generateAsync({type:'arraybuffer'});
   await docx.renderAsync(source,pages,styles,{renderAltChunks:false,ignoreLastRenderedPageBreak:false});
   sections=[...pages.querySelectorAll('.docx-wrapper > section')];
  }
  if(!sections.length)throw Error('The document has no pages.');
  sections.forEach((page,index)=>{page.dataset.pageNumber=String(index+1);});
  fit();
  parent.postMessage('word-preview-ready','*');
 }catch{
  parent.postMessage('word-preview-error','*');
 }
}
addEventListener('message',paintDocument);

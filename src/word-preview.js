const pages=document.querySelector('#word-pages');
const styles=document.querySelector('#word-styles');

function cancelDocumentLink(event){
 if(event.target.closest?.('a'))event.preventDefault();
}
document.addEventListener('click',cancelDocumentLink);
document.addEventListener('auxclick',cancelDocumentLink);
document.addEventListener('keydown',event=>{
 if(event.key==='Escape')parent.postMessage('word-preview-close','*');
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
  let sections;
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
  function fit(){
   const width=sections.reduce((largest,section)=>Math.max(largest,section.offsetWidth),0);
   if(width){
    if(event.data.system)pages.style.width=width+'px';
    pages.style.zoom=Math.min(1,Math.max(0.1,(document.body.clientWidth-32)/width));
   }
  }
  addEventListener('resize',fit);
  fit();
  parent.postMessage('word-preview-ready','*');
 }catch{
  parent.postMessage('word-preview-error','*');
 }
}
addEventListener('message',paintDocument);

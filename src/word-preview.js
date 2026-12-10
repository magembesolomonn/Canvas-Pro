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

async function paintDocument(event){
 if(event.source!==parent||event.data?.type!=='word-preview-document')return;
 removeEventListener('message',paintDocument);
 try{
  const archive=new JSZip();
  for(const [name,bytes] of Object.entries(event.data.files))archive.file(name,bytes);
  const source=await archive.generateAsync({type:'arraybuffer'});
  await docx.renderAsync(source,pages,styles,{renderAltChunks:false,ignoreLastRenderedPageBreak:false});
  const sections=[...pages.querySelectorAll('.docx-wrapper > section')];
  if(!sections.length)throw Error('The document has no pages.');
  function fit(){
   const width=sections.reduce((largest,section)=>Math.max(largest,section.offsetWidth),0);
   if(width)pages.style.zoom=Math.min(1,Math.max(0.1,(document.body.clientWidth-32)/width));
  }
  addEventListener('resize',fit);
  fit();
  parent.postMessage('word-preview-ready','*');
 }catch{
  parent.postMessage('word-preview-error','*');
 }
}
addEventListener('message',paintDocument);

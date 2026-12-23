let formatEnginePromise,warmTimer;
function loadFormatEngine(){
 if(!formatEnginePromise)formatEnginePromise=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='formats.js';
  script.onload=()=>resolve(window.CanvasFormatEngines);
  script.onerror=()=>{formatEnginePromise=null;script.remove();reject(Error('Preview engine could not be loaded.'));};
  document.head.append(script);
 });
 return formatEnginePromise;
}
window.CanvasFormats={
 supports:ext=>['eps','3ds','3mf','dae','ifc','ply','stl','glb','epub','html','htm','mhtml','mht','swf'].includes(ext),
 warm(){
  if(formatEnginePromise||warmTimer)return;
  const load=()=>{warmTimer=null;loadFormatEngine().catch(()=>{});};
  warmTimer=setTimeout(()=>{
   if(typeof requestIdleCallback==='function')requestIdleCallback(load,{timeout:1200});
   else load();
  },800);
 },
 mount(asset){
  const element=document.createElement('div');element.className='format-host';element.textContent='Preparing preview…';let disposed=false,viewer;
  loadFormatEngine().then(engine=>{if(disposed)return;viewer=engine.mount(asset);element.replaceChildren(viewer.element);}).catch(error=>{if(!disposed)element.textContent=error.message;});
  return {element,dispose(){disposed=true;viewer?.dispose();element.remove();}};
 }
};

process.env.ASSET_TEST_MODE='1';process.env.AGAGWU_DATA_DIR='/private/tmp/canvas-formats-test-'+Date.now();
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');const {app}=require('electron');const {Library}=require('../electron/library.cjs');require(process.env.ASSET_LIBRARY_MAIN||'../electron/main.cjs');
(async()=>{const lib=new Library(path.join(process.env.AGAGWU_DATA_DIR,'Library'));for(const name of ['Native-preview.psd','Preview.html','Preview.mhtml','Preview.epub','Preview.stl','Preview.ply','Preview.3mf','Preview.swf','Preview.glb','Preview.3ds','Preview.dae','Preview.ifc','Preview.eps','Preview.insp'])await lib.importFile(path.join(__dirname,'fixtures',name));lib.close();await app.whenReady();const win=global.assetTestWindow;win.webContents.setBackgroundThrottling(false);if(win.webContents.isLoading())await new Promise(r=>win.webContents.once('did-finish-load',r));win.webContents.on('console-message',e=>{if(e.level==='error')console.log('CONSOLE',e.message)});await win.webContents.executeJavaScript('refresh()');await win.webContents.executeJavaScript(`window.modelWorkerEvents=[];window.NativeWorker=window.Worker;window.Worker=class extends NativeWorker{constructor(url,options){super(url,options);if(String(url).includes('model-worker')){const record={url:String(url),terminated:false};modelWorkerEvents.push(record);const stop=this.terminate.bind(this);this.terminate=()=>{record.terminated=true;return stop();};}}};void 0;`);
for(const ext of ['psd','html','mhtml','epub','stl','ply','3mf','glb','3ds','dae','ifc','eps','insp','swf']){const result=await win.webContents.executeJavaScript(`(async()=>{const a=assets.find(a=>a.ext==='${ext}');setView('all');select(a.id);openPreview();const wait=ms=>new Promise(r=>setTimeout(r,ms));let ready=false;for(let i=0;i<160;i++){await wait(100);const content=$('#preview-content');if(['psd','eps','insp'].includes('${ext}'))ready=!!content.querySelector('img')?.naturalWidth;else if(['html','mhtml','epub'].includes('${ext}'))ready=!!content.querySelector('.document-reader');else if('${ext}'==='swf')ready=!!content.querySelector('ruffle-player')?.shadowRoot?.querySelector('canvas');else ready=!!content.querySelector('.model-viewer canvas');if(ready)break;if(content.querySelector('.format-status')?.textContent&&!content.textContent.includes('Preparing'))break;}return {ready,text:$('#preview-content').textContent.slice(0,400),scripts:!!$('#preview-content .document-reader script'),evil:!!window.evil};})()`);console.log(ext,JSON.stringify(result));if(!result.ready||result.scripts||result.evil)throw Error(ext+' preview failed');if(ext==='psd'||ext==='stl'){await new Promise(r=>setTimeout(r,250));fs.writeFileSync('/private/tmp/canvas-'+ext+'-preview.png',(await win.webContents.capturePage()).toPNG());}await win.webContents.executeJavaScript('closePreview()');}
const workerUse=await win.webContents.executeJavaScript(`modelWorkerEvents`);console.log('MODEL_WORKERS',JSON.stringify(workerUse));if(workerUse.length<4||workerUse.some(w=>!w.terminated))throw Error('Model decoding must use disposable background workers');
const cancellation=await win.webContents.executeJavaScript(`(async()=>{const count=modelWorkerEvents.length;select(assets.find(a=>a.ext==='ifc').id);openPreview();for(let i=0;i<100&&modelWorkerEvents.length===count;i++)await new Promise(r=>setTimeout(r,5));closePreview();await new Promise(r=>setTimeout(r,30));return {started:modelWorkerEvents.length>count,terminated:modelWorkerEvents.at(-1)?.terminated};})()`);console.log('MODEL_CANCEL',JSON.stringify(cancellation));if(!cancellation.started||!cancellation.terminated)throw Error('Model worker was not cancelled on close');
const run=code=>win.webContents.executeJavaScript(code);
const webp=await run(`(()=>{
 const canvas=document.createElement('canvas');
 canvas.width=32;canvas.height=24;
 canvas.getContext('2d').fillRect(0,0,32,24);
 return canvas.toDataURL('image/webp');
})()`);
assert.match(webp,/^data:image\/webp;/);
const images={
 webp:Buffer.from(webp.split(',')[1],'base64'),
 gif:Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64'),
 svg:'<svg xmlns="http://www.w3.org/2000/svg" width="32" height="24"><rect width="32" height="24"/></svg>'
};
const files=Object.entries(images).map(([ext,data])=>{
 const file=path.join(process.env.AGAGWU_DATA_DIR,'Zoom.'+ext);
 fs.writeFileSync(file,data);
 return file;
});
await run(`api.importPaths(${JSON.stringify(files)},null).then(()=>refresh())`);
for(const ext of ['webp','gif','svg','psd']){
 const zoom=await run(`(async()=>{
  select(assets.find(asset=>asset.ext==='${ext}').id);
  openPreview();
  const image=$('#preview-content .raster-preview img');
  await image.decode();
  const scale=()=>new DOMMatrix(image.style.transform).a;
  const source=image.src;
  const key=key=>$('#preview').dispatchEvent(new KeyboardEvent('keydown',{key,metaKey:true,bubbles:true,cancelable:true}));
  key('+');
  const enlarged=scale();
  key('-');
  const reduced=scale();
  const stage=image.parentElement;
  stage.dispatchEvent(new WheelEvent('wheel',{ctrlKey:true,deltaY:-50,bubbles:true,cancelable:true}));
  const pinched=scale();
  key('0');
  const reset=scale(),sameSource=image.src===source;
  closePreview();
  return {source,enlarged,reduced,pinched,reset,sameSource};
 })()`);
 assert.match(zoom.source,ext==='psd'?/^asset:\/\/preview\//:/^asset:\/\/file\//);
 assert.ok(zoom.enlarged>1&&zoom.reduced<zoom.enlarged&&zoom.pinched>zoom.reduced,JSON.stringify({ext,...zoom}));
 assert.equal(zoom.reset,1);
 assert.equal(zoom.sameSource,true);
}
console.log('IMAGE_PREVIEW_ZOOM_OK');
console.log('FORMATS_OK');app.quit();})().catch(e=>{console.error(e);app.exit(1);});

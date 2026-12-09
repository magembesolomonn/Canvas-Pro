const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process');
const install=process.argv[2],profile=fs.mkdtempSync(path.join(os.tmpdir(),'canvas-smoke-'));
const pkg=require('../../package.json');
const exe=path.join(install,'Canvas Pro.exe');
const binary=fs.readFileSync(exe);
assert.equal(binary.readUInt16LE(binary.readUInt32LE(0x3c)+4),0x8664,'Expected an AMD64 executable');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function exercise(testMode){
 const child=spawn(exe,['--remote-debugging-port=19237'],{env:{...process.env,AGAGWU_DATA_DIR:profile,ASSET_TEST_MODE:testMode?'1':''},stdio:'inherit'});
 let ws;
 try{
  let page;
  for(let n=0;n<180&&!page;n++){
   if(child.exitCode!==null)throw Error('Application exited during startup');
   try{const pages=await (await fetch('http://127.0.0.1:19237/json/list')).json();page=pages.find(p=>p.type==='page'&&p.url.endsWith('/index.html'));}catch{}
   if(!page)await wait(500);
  }
  assert.ok(page,'Library window did not load');
  ws=new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok,fail)=>{ws.onopen=ok;ws.onerror=fail;});
  let seq=0;
  const evaluate=expression=>new Promise((ok,fail)=>{
   const id=++seq;
   function message(event){const data=JSON.parse(event.data);if(data.id!==id)return;ws.removeEventListener('message',message);if(data.result?.exceptionDetails||data.error)fail(Error(JSON.stringify(data)));else ok(data.result.result.value);}
   ws.addEventListener('message',message);ws.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,awaitPromise:true,returnByValue:true}}));
  });
  async function until(expression, description) {
   for(let i=0;i<120;i++) {
    if(await evaluate(expression))return;
    await wait(250);
   }
   throw Error('Timed out waiting for '+description+' at '+await evaluate('location.href'));
  }
  await until("document.readyState==='complete' && typeof refresh==='function' && !!window.library",'library UI');
  if(!testMode && process.env.CANVAS_HELIUM_EXE)await require('./test-helium.cjs').verifyHelium(install);
  if(testMode){
   const videoURL='https://youtu.be/canvas-test';
   execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',"Set-Clipboard -Value '"+videoURL+"'"]);
   const bookmark=await evaluate(`(async()=>{
    const result=await api.paste(null);
    return (await api.captureAssets(result.ids))[0];
   })()`);
   assert.equal(bookmark.url,videoURL,'Pasted YouTube bookmark lost its URL');
   await evaluate("refresh()");
   await evaluate('handleContextAction('+JSON.stringify({action:'visual-search',ids:[bookmark.id]})+')');
   assert.equal(await evaluate("document.querySelector('.visual-search .vs-results [role=status]').textContent"),'Choose an image to search.');
   await evaluate("document.querySelector('.visual-search').close()");
   const related=await evaluate(`(async()=>{
    const vector=async text=>(await SmartSearch.call('text',{text})).vector;
    const a=await vector('a photograph of a cat');
    const b=await vector('a picture of a kitten');
    const c=await vector('shipping containers at a seaport');
    const similarity=(u,v)=>u.reduce((sum,n,i)=>sum+n*v[i],0);
    return a.length===512 && similarity(a,b)>similarity(a,c);
   })()`);
   assert.ok(related,'Bundled offline text model failed semantic comparison');
   const fixture=path.resolve(__dirname,'../../tests/fixtures/Portrait.png');
   await evaluate('api.importPaths('+JSON.stringify([fixture,path.join(path.dirname(fixture),'Native-preview.psd'),path.join(path.dirname(fixture),'Preview.epub')])+',null).then(()=>refresh())');
  }
  for(let i=0;i<40&&!await evaluate("!!document.querySelector('.card')");i++)await wait(250);
  assert.equal(await evaluate("api.appVersion ? api.appVersion() : api.version()"),pkg.version);
  assert.ok(await evaluate("!!document.querySelector('.card')"),'Imported asset missing');
  await evaluate("select(assets.find(asset=>asset.ext==='png').id);openPreview();true");
  await until("document.querySelector('.raster-preview img')?.naturalWidth>0",'image preview');
  await evaluate("closePreview();InfiniteCanvas.start();true");
  await until("!!document.querySelector('.infinite-item')",'infinite canvas');
  await evaluate("InfiniteCanvas.exit();true");
  await evaluate("select(assets.find(asset=>asset.ext==='psd').id);openPreview();true");
  await until("document.querySelector('.raster-preview img')?.naturalWidth===64",'decoded PSD composite');
  await evaluate("closePreview();select(assets.find(asset=>asset.ext==='epub').id);openPreview();true");
  await until("!!document.querySelector('.document-reader')",'EPUB contents');
  await evaluate("closePreview();true");
  assert.ok(await evaluate("(async()=>{const doc=await api.canvasCreate('Windows verification');await CanvasWorkspace.open(doc.id);CanvasWorkspace.add('text',{x:20,y:20});await CanvasWorkspace.flushAll();return !!CanvasWorkspace.doc;})()"));
  console.log('WINDOWS_INSTALLED_LIBRARY_PREVIEW_CANVAS_OK',testMode?'test profile':'normal restart');
 }finally{
  ws?.close();child.kill();
  if(child.exitCode===null)await Promise.race([new Promise(resolve=>child.once('exit',resolve)),wait(4000)]);
 }
}
(async()=>{await exercise(true);await exercise(false);})().catch(e=>{console.error(e);process.exitCode=1;});

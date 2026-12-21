const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process');
const {createServer}=require('node:http');
const {zipSync,unzipSync,strToU8,strFromU8}=require('fflate');
const install=process.argv[2],profile=fs.mkdtempSync(path.join(os.tmpdir(),'canvas-smoke-'));
const pkg=require('../../package.json');
const exe=path.join(install,'Canvas Pro.exe');
const binary=fs.readFileSync(exe);
assert.equal(binary.readUInt16LE(binary.readUInt32LE(0x3c)+4),0x8664,'Expected an AMD64 executable');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const letterPath=process.env.CANVAS_TEST_STUDENT_WARNING_LETTER||process.env.CANVAS_WORD_LAYOUT_FIXTURE;
const letterName='Student Warning Letter.docx';
const videoName='Fullscreen contrast.webm';
const textName='Document reader UTF-16.txt';

function pdfFixture(){
 const first='0.86 0 0.72 rg\n48 48 504 696 re f\n';
 const second='BT /F1 24 Tf 48 700 Td (Second PDF page) Tj ET\n';
 const stream=content=>'<< /Length '+content.length+' >>\nstream\n'+content+'endstream';
 const objects=[
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 792] /Resources << >> /Contents 4 0 R >>',
  stream(first),
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 792] /Resources << /Font << /F1 7 0 R >> >> /Contents 6 0 R >>',
  stream(second),
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
 ];
 let source='%PDF-1.4\n',offsets=[];
 for(const [index,object] of objects.entries()){
  offsets.push(source.length);
  source+=(index+1)+' 0 obj\n'+object+'\nendobj\n';
 }
 const xref=source.length,size=objects.length+1;
 source+='xref\n0 '+size+'\n0000000000 65535 f \n';
 for(const offset of offsets)source+=String(offset).padStart(10,'0')+' 00000 n \n';
 return source+'trailer\n<< /Size '+size+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
}

async function createWideVideo(evaluate,file){
 const bytes=await evaluate(`(async()=>{
  const canvas=document.createElement('canvas');
  canvas.width=640;canvas.height=120;
  const stream=canvas.captureStream(10),chunks=[];
  const recorder=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8'});
  recorder.ondataavailable=event=>chunks.push(event.data);
  const stopped=new Promise(resolve=>recorder.onstop=resolve);
  recorder.start();
  const context=canvas.getContext('2d');
  context.fillStyle='#fff';
  for(let i=0;i<5;i++){
   context.fillRect(0,0,canvas.width,canvas.height);
   await new Promise(resolve=>setTimeout(resolve,120));
  }
  recorder.stop();
  await stopped;
  stream.getTracks().forEach(track=>track.stop());
  return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
 })()`);
 fs.writeFileSync(file,Buffer.from(bytes));
}

let nextProbe=0,webImageFixture;
function registerOpenWithFixture({title='Canvas Open With Test App',ext='txt',cache=false,missing=false}={}){
 const source=path.join(profile,'OpenWithProbe.cs');
 const installed=fs.mkdtempSync(path.join(cache?profile:process.env.LOCALAPPDATA,'CanvasProOpenWithTest-'));
 const program=path.join(installed,title+'.exe');
 const proof=path.join(installed,'open-with-proof.txt');
 const progId='CanvasPro.OpenWithTest.'+process.pid+'.'+(++nextProbe);
 const programKey='HKCU\\Software\\Classes\\'+progId;
 const fileKey='HKCU\\Software\\Classes\\.'+ext+'\\OpenWithProgids';
 fs.writeFileSync(source,`using System;
using System.IO;
using System.Reflection;
[assembly: AssemblyTitle(${JSON.stringify(title)})]
public static class OpenWithProbe {
 public static int Main(string[] args) {
  if (args.Length != 2 || args[0] != "--registered-open") return 1;
  string folder = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
  string marker = Path.Combine(folder, "open-with-proof.txt");
  File.WriteAllText(marker + ".part", args[1] + "\\n" + File.ReadAllText(args[1]));
  File.Move(marker + ".part", marker);
  return 0;
 }
}`);
 const csc=path.join(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
 if(!missing)execFileSync(csc,['/nologo','/target:winexe','/out:'+program,source]);
 const reg=(...args)=>execFileSync('reg.exe',args,{windowsHide:true});
 reg('add',programKey+'\\shell\\open\\command','/ve','/d','"'+program+'" --registered-open "%1"','/f');
 reg('add',fileKey,'/v',progId,'/t','REG_NONE','/f');
 return {title,proof,dispose(){
  reg('delete',fileKey,'/v',progId,'/f');
  reg('delete',programKey,'/f');
  fs.rmSync(installed,{recursive:true,force:true,maxRetries:5,retryDelay:250});
 }};
}

async function testWebImageInspector(evaluate,command,until){
 const png=fs.readFileSync(path.resolve(__dirname,'../../tests/fixtures/Landscape.png'));
 let expectOpen=false,openedInBrowser=false;
 const server=createServer((request,response)=>{
  response.setHeader('Cache-Control','no-store');
  if(request.url==='/photo.png?size=full&crop=wide'){
   if(expectOpen && /^Mozilla\//.test(request.headers['user-agent']||'') &&
    (!request.headers['sec-fetch-dest']||request.headers['sec-fetch-dest']==='document'))openedInBrowser=true;
   response.writeHead(200,{'Content-Type':'image/png'}).end(png);
  }else response.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>Clipboard test page</title><img id="photo" src="/photo.png?size=full&amp;crop=wide">');
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const origin='http://127.0.0.1:'+server.address().port;
 const source=origin+'/photo.png?size=full&crop=wide';
 const browserPath=[
  path.join(process.env.ProgramFiles,'Google/Chrome/Application/chrome.exe'),
  path.join(process.env['ProgramFiles(x86)'],'Microsoft/Edge/Application/msedge.exe'),
  process.env.CANVAS_HELIUM_EXE
 ].find(candidate=>candidate&&fs.existsSync(candidate));
 assert.ok(browserPath,'A Windows browser is required for the clipboard test');
 const browser=spawn(browserPath,[
  '--user-data-dir='+path.join(profile,'Web clipboard browser'),'--no-first-run','--no-default-browser-check',
  '--no-proxy-server','--remote-debugging-port=19239',origin+'/'
 ],{stdio:'ignore'});
 let ws;
 try{
  let page;
  for(let i=0;i<100&&!page;i++){
   try{
    const list=await(await fetch('http://127.0.0.1:19239/json/list')).json();
    page=list.find(target=>target.url===origin+'/');
   }catch{}
   if(!page)await wait(250);
  }
  assert.ok(page,'The Windows browser did not load the clipboard test website');
  ws=new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
  let messageId=0;
  function browserCommand(method,params={}){
   return new Promise((resolve,reject)=>{
    const id=++messageId;
    const done=(error,result)=>{
     clearTimeout(timeout);
     ws.removeEventListener('message',message);
     if(error)reject(error);
     else resolve(result);
    };
    const message=event=>{
     const reply=JSON.parse(event.data);
     if(reply.id!==id)return;
     const error=reply.error||reply.result?.exceptionDetails;
     done(error?Error(JSON.stringify(error)):null,reply.result);
    };
    const timeout=setTimeout(()=>done(Error('Browser command timed out: '+method)),15000);
    ws.addEventListener('message',message);
    ws.send(JSON.stringify({id,method,params}));
   });
  }
  await browserCommand('Page.enable');
  const navigation=await browserCommand('Page.navigate',{url:origin+'/'});
  assert.ok(!navigation.errorText,navigation.errorText);
  let loaded;
  for(let i=0;i<100;i++){
   const {result}=await browserCommand('Runtime.evaluate',{
    expression:`({url:location.href,title:document.title,loaded:document.querySelector('#photo')?.naturalWidth>0})`,
    returnByValue:true
   }).catch(()=>({}));
   if(result?.value)loaded=result.value;
   if(loaded?.url===origin+'/'&&loaded.loaded)break;
   await wait(200);
  }
  assert.ok(loaded?.url===origin+'/'&&loaded.loaded,'The web image did not load: '+JSON.stringify(loaded));
  await browserCommand('Browser.grantPermissions',{origin,permissions:['clipboardReadWrite','clipboardSanitizedWrite']});
  await browserCommand('Page.bringToFront');
  const copied=await browserCommand('Runtime.evaluate',{
   expression:`(async()=>{
    const image=document.querySelector('#photo');
    if(!image)throw Error('Missing test image: '+document.title+' at '+location.href);
    await image.decode();
    const canvas=document.createElement('canvas');
    canvas.width=image.naturalWidth;
    canvas.height=image.naturalHeight;
    canvas.getContext('2d').drawImage(image,0,0);
    const png=await new Promise(resolve=>canvas.toBlob(resolve));
    const html=new Blob(['<img src="'+image.src.replaceAll('&','&amp;')+'">'],{type:'text/html'});
    await navigator.clipboard.write([new ClipboardItem({'image/png':png,'text/html':html})]);
    return true;
   })()`,awaitPromise:true,userGesture:true,returnByValue:true
  });
  assert.equal(copied.result.value,true);
  const ready=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Sta','-Command',[
   'Add-Type -AssemblyName System.Windows.Forms',
   '$deadline = [DateTime]::UtcNow.AddSeconds(10)',
   "do { try { if ([Windows.Forms.Clipboard]::ContainsImage() -and [Windows.Forms.Clipboard]::GetText([Windows.Forms.TextDataFormat]::Html).Contains('/photo.png?size=full&amp;crop=wide')) { Write-Output 'ready'; exit 0 } } catch {}",
   'Start-Sleep -Milliseconds 125 } while ([DateTime]::UtcNow -lt $deadline)',
   "Write-Output 'not ready'"
  ].join('; ')],{encoding:'utf8',timeout:15000}).trim();
  assert.equal(ready,'ready','Browser image and source HTML did not reach the Windows clipboard');
  const result=await evaluate('api.paste(null)');
  assert.equal(result.imported,1,'The Windows clipboard image did not import: '+JSON.stringify(result));
  const [id]=result.ids;
  const [asset]=await evaluate('api.captureAssets('+JSON.stringify([id])+')');
  assert.equal(asset.ext,'png','The web image should import as an image file');
  assert.equal(asset.url,source,'The pasted web image lost its full source URL');
  console.log('WINDOWS_PASTED_WEB_IMAGE_SOURCE_OK');
  await evaluate(`refresh().then(()=>{select(${JSON.stringify(id)});renderInspector()})`);
  assert.deepEqual(await evaluate(`(()=>{
   const input=document.querySelector('.inspector-name-input');
   const image=document.querySelector('.inspector-media');
   return [Boolean(image.compareDocumentPosition(input)&Node.DOCUMENT_POSITION_FOLLOWING),
    parseFloat(getComputedStyle(input).fontSize)<16,document.querySelector('.inspector-source-url').value,document.querySelector('.inspector-source-url').readOnly];
  })()`),[true,true,source,true]);
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('.inspector-source button .sf-symbol')].map(icon=>
   [icon.offsetWidth,icon.offsetHeight,icon.parentElement.offsetWidth])`),[[16,16,32]]);
  assert.equal(await evaluate("document.querySelectorAll('#inspector .inspector-add').length"),2);
  console.log('WINDOWS_FILE_DETAILS_CONTROLS_OK');
  await command('Page.bringToFront',{});
  const name='Renamed Windows web image';
  await evaluate("document.querySelector('.inspector-name-input').select();true");
  await command('Input.insertText',{text:name});
  await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await command('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await until(`api.captureAssets(${JSON.stringify([id])}).then(([asset])=>asset.name===${JSON.stringify(name)})`,'saved item name');
  await until(`document.querySelector('.inspector-name-input')?.value===${JSON.stringify(name)}`,'updated name field');
  console.log('WINDOWS_INSPECTOR_RENAME_OK');
  await evaluate(`handleContextAction({action:'copy-source',ids:[${JSON.stringify(id)}]})`);
  let copiedURL='';
  for(let i=0;i<25&&copiedURL!==source;i++){
   copiedURL=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command','Get-Clipboard -Raw'],{encoding:'utf8'}).trim();
   if(copiedURL!==source)await wait(160);
  }
  assert.equal(copiedURL,source,'Copy Source did not write the complete URL to the system clipboard');
  console.log('WINDOWS_INSPECTOR_COPY_SOURCE_OK');
  expectOpen=true;
  await evaluate(`document.querySelector('.inspector-source [aria-label="Open source in browser"]').click();true`);
  for(let i=0;i<240&&!openedInBrowser;i++)await wait(250);
  assert.ok(openedInBrowser,'The system browser did not request the saved source URL');
  console.log('WINDOWS_INSPECTOR_OPEN_SOURCE_IN_BROWSER_OK');
  return {id,name,source};
 }finally{
  ws?.close();
  browser.kill();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
 }
}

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
  const command=(method,params)=>new Promise((ok,fail)=>{
   const id=++seq;
   function message(event){const data=JSON.parse(event.data);if(data.id!==id)return;ws.removeEventListener('message',message);if(data.result?.exceptionDetails||data.error)fail(Error(JSON.stringify(data)));else ok(data.result);}
   ws.addEventListener('message',message);ws.send(JSON.stringify({id,method,params}));
  });
  const evaluate=async(expression,userGesture=false)=>(await command('Runtime.evaluate',{expression,userGesture,awaitPromise:true,returnByValue:true})).result.value;
  async function until(expression, description, timeout=30000) {
   const deadline=Date.now()+timeout;
   while(Date.now()<deadline) {
    if(await evaluate(expression))return;
    await wait(250);
   }
   throw Error('Timed out waiting for '+description+' at '+await evaluate('location.href'));
  }
  const openFixture=name=>evaluate(`select(assets.find(asset=>asset.name===${JSON.stringify(name)}).id);openPreview();true`);
  const findText=query=>evaluate(`(()=>{
   previewPlayer.find();
   const field=$('.document-find input');
   field.value=${JSON.stringify(query)};
   field.dispatchEvent(new Event('input'));
  })()`);
  async function pageColors(selector){
   const {data}=await command('Page.captureScreenshot',{format:'png'});
   return evaluate(`(async()=>{
    const element=document.querySelector(${JSON.stringify(selector)});
    if(!element)return {pink:0,peach:0,orange:0};
    const area=element.getBoundingClientRect();
    const screenshot=new Image();
    screenshot.src='data:image/png;base64,${data}';
    await screenshot.decode();
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=100;
    const context=canvas.getContext('2d');
    const ratio=screenshot.width/innerWidth;
    context.drawImage(screenshot,area.x*ratio,area.y*ratio,area.width*ratio,area.height*ratio,0,0,100,100);
    const pixels=context.getImageData(0,0,100,100).data;
    const colors={pink:0,peach:0,orange:0};
    for(let p=0;p<pixels.length;p+=4){
     const red=pixels[p],green=pixels[p+1],blue=pixels[p+2];
     if(red>160&&green<35&&blue>120)colors.pink++;
     if(red>=230&&green>=205&&green<=238&&blue>=185&&blue<=224)colors.peach++;
     if(red>=165&&green>=50&&green<=145&&blue<55)colors.orange++;
    }
    return colors;
   })()`);
  }
  async function waitForColors(selector,check,description){
   for(let i=0;i<40;i++){
    if(check(await pageColors(selector)))return;
    await wait(250);
   }
   assert.fail(description);
  }
  await until("document.readyState==='complete' && typeof refresh==='function' && !!window.library",'library UI');
  await until("navigator.windowControlsOverlay?.visible && navigator.windowControlsOverlay.getTitlebarAreaRect().height>0",'native Windows title bar controls');
  assert.ok(await evaluate(`(()=>{
   const area=navigator.windowControlsOverlay.getTitlebarAreaRect();
   const rect=selector=>document.querySelector(selector).getBoundingClientRect();
   const center=r=>r.top+r.height/2;
   const menu=rect('#import-menu-button'),toggle=rect('#toggle-sidebar');
   return area.right<innerWidth && rect('#toggle-inspector').right<=area.right &&
    Math.abs(center(menu)-center(toggle))<1 && menu.right<=toggle.left;
  })()`),'Native controls must clear File details and the sidebar menu must align with its toggle');
  if(!testMode && process.env.CANVAS_HELIUM_EXE)await require('./test-helium.cjs').verifyHelium(install);
  if(!testMode&&webImageFixture){
   const {id,name,source}=webImageFixture;
   const [stored]=await evaluate('api.captureAssets('+JSON.stringify([id])+')');
   assert.equal(stored.name,name,'The renamed item did not survive a restart');
   assert.equal(stored.url,source,'The web source URL did not survive a restart');
   console.log('WINDOWS_INSPECTOR_NAME_AND_SOURCE_PERSISTED_OK');
  }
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
   const word=path.join(profile,'Word preview.docx');
   const pdf=path.join(profile,'PDF preview.pdf');
   const openWith=path.join(profile,'Canvas Open With fixture.txt');
   const text=path.join(profile,textName),video=path.join(profile,videoName);
   const letter=letterPath?path.join(profile,letterName):null;
   if(letter)fs.copyFileSync(letterPath,letter);
   fs.writeFileSync(text,Buffer.from(['\ufeffWindows text preview – UTF-16',...Array(240).fill('A readable line.'),'End of text fixture'].join('\n'),'utf16le'));
   await createWideVideo(evaluate,video);
   fs.writeFileSync(pdf,pdfFixture());
   fs.writeFileSync(openWith,'Canvas Pro Open With content verification');
   fs.writeFileSync(word,zipSync({
    '[Content_Types].xml':strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    '_rels/.rels':strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="document" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    'word/document.xml':strToU8('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Windows Word preview</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>')
   }));
   const layout=path.join(profile,'Word floating layout.docx');
   const wordParts=unzipSync(fs.readFileSync(word));
   wordParts['word/document.xml']=strToU8(strFromU8(wordParts['word/document.xml'])
    .replace('<w:body>','<w:body><w:p><w:r><w:pict><v:shape xmlns:v="urn:schemas-microsoft-com:vml" style="position:absolute;width:120pt;height:24pt"><v:textbox><w:txbxContent><w:p><w:r><w:t>Floating title</w:t></w:r></w:p></w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p>'));
   const data=await evaluate(`(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=240;canvas.height=340;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#f8e5d8';ctx.fillRect(0,0,240,340);
    ctx.fillStyle='#ca4e00';ctx.fillRect(18,24,100,12);
    ctx.fillStyle='#452b15';ctx.fillRect(18,65,140,9);
    return canvas.toDataURL().split(',')[1];
   })()`);
   wordParts['docProps/thumbnail.png']=Buffer.from(data,'base64');
   fs.writeFileSync(layout,zipSync(wordParts));
   const paths=[fixture,path.join(path.dirname(fixture),'Native-preview.psd'),path.join(path.dirname(fixture),'Preview.epub'),word,pdf,openWith,layout,text,video];
   if(letter)paths.push(letter);
   await evaluate('api.importPaths('+JSON.stringify(paths)+',null).then(()=>refresh())');
   const loaded="catalogKey===JSON.stringify(catalogQuery())&&!catalogLoading";
   await evaluate(`(async()=>{
    const image=assets.find(a=>a.ext==='png');
    await api.bulkUpdate([image.id],{type:'tags',tags:['Windows gallery']});
    await refreshCurrent();
    setView('tags');
   })()`);
   await until(loaded+"&&$('.tag-card img')?.naturalWidth>0",'tag preview');
   assert.equal(await evaluate("$('.tag-count').textContent"),'1 item');
   await evaluate("$('.tag-card').click()");
   await until(loaded+"&&visible.length===1&&visible[0].ext==='png'&&!$('#gallery').hidden",'tag results');
   await evaluate("$('#clear-result-filter').click()");
   await until(loaded+"&&!$('#tags-bar').hidden&&$('.tag-card strong').textContent==='Windows gallery'",'return to tag grid');
   await command('Emulation.setFocusEmulationEnabled',{enabled:true});
   const checkShortcutFocus=require('../../tests/shortcut-focus.cjs');
   await checkShortcutFocus(evaluate,'.tag-card');
   const drawer=await evaluate("$('.sidebar').inert");
   if(drawer){
    await evaluate("$('#show-sidebar').click()");
    await until("!$('.sidebar').inert",'visible Tags sidebar row');
   }
   await checkShortcutFocus(evaluate,'#navigation button[aria-label="Tags"]');
   await command('Emulation.setFocusEmulationEnabled',{enabled:false});
   console.log('WINDOWS_SHORTCUT_FOCUS_OK');
   await evaluate("setView('all')");
   await until(loaded+"&&visible.some(a=>a.ext==='png')",'return to all files');
   await require('../../tests/compact-layout.cjs')(evaluate);
   console.log('WINDOWS_TAG_GALLERY_OK');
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
  await evaluate("closePreview();select(assets.find(asset=>asset.name==='Word preview.docx').id);openPreview();true");
  await until("!!document.querySelector('.word-preview-frame:not([hidden])')",'Word page preview');
  console.log('WINDOWS_DOCX_PAGE_PREVIEW_OK');
  assert.ok(await evaluate(`(()=>{
   const bar=document.querySelector('#preview-content .reader-toolbar'),button=bar.querySelector('button');
   const previous=document.body.classList.contains('light-mode');
   try{
    return [false,true].every(light=>{
     document.body.classList.toggle('light-mode',light);
     return getComputedStyle(bar).backgroundColor==='rgba(0, 0, 0, 0)'&&
      button.getBoundingClientRect().width>0;
    });
   }finally{document.body.classList.toggle('light-mode',previous);}
  })()`),'Open With should remain visible on a transparent toolbar');
  console.log('WINDOWS_DOCUMENT_OPEN_WITH_WITHOUT_BAR_OK');

  assert.ok(await evaluate("[...document.querySelectorAll('#preview-content button')].some(button=>button.textContent==='Open With…')"));
  if(testMode)assert.ok((await evaluate('openLibraryItemMenu([selected])')).some(item=>item.id==='open-with'));
  if(testMode){
   await evaluate("closePreview();select(assets.find(asset=>asset.name==='Word floating layout.docx').id);renderInspector();$('#inspector').scrollTop=0;true");
   await until("!!document.querySelector('.inspector-media[data-format=DOCX] > img')?.naturalWidth",'first-page thumbnail for a Word file with a floating layout');
   async function wordPreviewPixels() {
    const {data}=await command('Page.captureScreenshot',{format:'png'});
    return evaluate(`(async()=>{
     const image=document.querySelector('.inspector-media[data-format=DOCX] > img');
     const area=image.getBoundingClientRect();
     const screenshot=new Image();
     screenshot.src='data:image/png;base64,${data}';
     await screenshot.decode();
     const canvas=document.createElement('canvas');canvas.width=100;canvas.height=100;
     const ctx=canvas.getContext('2d');
     const ratio=screenshot.width/innerWidth;
     ctx.drawImage(screenshot,area.x*ratio,area.y*ratio,area.width*ratio,area.height*ratio,0,0,100,100);
     const pixels=ctx.getImageData(0,0,100,100).data;
     let pale=0,orange=0;
     for(let i=0;i<pixels.length;i+=4){
      const [r,g,b,a]=pixels.subarray(i,i+4);
      if(a>200&&r>215&&g>175&&g<246&&r-g>8&&g-b>3)pale++;
      if(a>200&&r>135&&r<245&&g<130&&b<70)orange++;
     }
     return {mode:'first-page',width:image.naturalWidth,height:image.naturalHeight,pale,orange};
    })()`);
   }
   await until("document.querySelector('.inspector-media[data-format=DOCX] > img').getBoundingClientRect().width>0",'visible Word thumbnail');
   const layoutPreview=await wordPreviewPixels();
   assert.ok(layoutPreview.pale>1500&&layoutPreview.orange>25,'The first-page image must preserve the page and artwork colors: '+JSON.stringify(layoutPreview));
   await evaluate('openPreview();true');
   await until("!!document.querySelector('.word-preview-frame:not([hidden])')",'built-in reader for floating Word layout');
   console.log('WINDOWS_WORD_LAYOUT_THUMBNAIL_OK');
  }
  async function renderLetter(deadline){
   await evaluate('closePreview();true');
   const started=performance.now();
   await openFixture(letterName);
   await until("!!$('.word-preview-frame:not([hidden])')",'Word letter page layout',deadline);
   await waitForColors('.word-preview-frame',colors=>colors.peach>2500&&colors.orange>10,'The Student Warning Letter did not paint its peach background and orange artwork');
   const elapsed=Math.round(performance.now()-started);
   assert.ok(elapsed<=deadline,'The exact letter exceeded the preview budget: '+elapsed+' ms');
   return elapsed;
  }
  if(testMode&&letterPath){
   const first=await renderLetter(45000);
   const stored=await evaluate('selected');
   assert.deepEqual(fs.readFileSync(path.join(profile,'Library','originals',stored+'.docx')),fs.readFileSync(letterPath),'The Windows library should use the exact letter');
   const reopened=await renderLetter(2500);
   console.log('WINDOWS_EXACT_STUDENT_WARNING_LETTER_OK',JSON.stringify({firstMs:first,reopenedMs:reopened}));
  }else if(letterPath){
   const afterRestart=await renderLetter(2500);
   const stored=await evaluate('selected');
   assert.deepEqual(fs.readFileSync(path.join(profile,'Library','originals',stored+'.docx')),fs.readFileSync(letterPath),'The restarted app should use the exact letter');
   console.log('WINDOWS_DOCX_REOPENED_AFTER_RESTART',JSON.stringify({reopenedAfterRestartMs:afterRestart}));
  }

  await evaluate("closePreview();select(assets.find(asset=>asset.ext==='pdf').id);openPreview();true");
  await waitForColors('.pdf-reader-scroll',colors=>colors.pink>300,'The PDF page did not paint inside the preview');
  assert.equal(await evaluate("$('.document-page-total').textContent"),'/ 2');
  await findText('Second PDF page');
  await until("$('.document-find-count').textContent==='1 / 1' && $('.document-page-number').value==='2'",'PDF search and page navigation');
  await evaluate('closePreview();openPreview();true');
  await until("$('.document-page-number').value==='2'",'PDF reading position');
  console.log('WINDOWS_PDF_PAGE_PREVIEW_OK');

  if(testMode){
   await evaluate('closePreview();true');
   await openFixture(textName);
   await until("$('.text-preview')?.textContent.startsWith('Windows text preview – UTF-16')",'UTF-16 TXT preview');
   await findText('End of text fixture');
   await until("$('.document-find-count').textContent==='1 / 1' && $('.text-reader-scroll').scrollTop>0",'TXT search and scroll');
   assert.ok(await evaluate(`(()=>{
    const text=$('.text-preview'), range=document.createRange();
    range.setStart(text.firstChild,0);range.setEnd(text.firstChild,7);
    getSelection().removeAllRanges();getSelection().addRange(range);
    return document.dispatchEvent(new KeyboardEvent('keydown',{key:'c',ctrlKey:true,cancelable:true}));
   })()`),'Copy should preserve the selected TXT text');
   await evaluate('closePreview();openPreview();true');
   await until("$('.text-reader-scroll').scrollTop>0",'TXT reading position');
   console.log('WINDOWS_TXT_READER_OK');

   await evaluate("closePreview();document.body.classList.add('light-mode');true");
   await openFixture(videoName);
   await until("previewPlayer?.media.readyState>=2 && getComputedStyle($('.player-button')).color==='rgb(36, 36, 36)'",'contrast over the white frame');
   await evaluate("previewPlayer.media.pause();$('.player-button[aria-label=\"Full screen\"]').click();true",true);
   await until(`(()=>{
    const player=document.fullscreenElement;
    if(!player)return false;
    const video=player.querySelector('video'),box=video.getBoundingClientRect();
    const bottom=box.top+(box.height+Math.min(box.height,box.width*video.videoHeight/video.videoWidth))/2;
    const controls=[...player.querySelectorAll('.player-button,.seek')].filter(control=>control.offsetWidth);
    return controls.length>1&&controls.every(control=>control.getBoundingClientRect().top>bottom && ['rgb(242, 241, 240)','#f2f1f0'].includes(control.matches('.seek')?getComputedStyle(control).getPropertyValue('--player-ink').trim():getComputedStyle(control).color));
   })()`,'light fullscreen controls over the black letterbox');
   assert.match(await evaluate("getComputedStyle($('.media-player:fullscreen .seek')).backgroundImage"),/rgb\(113, 109, 104\)/);
   await evaluate("$('.player-button[aria-label=\"Exit full screen\"]').click();true",true);
   await until("!document.fullscreenElement && getComputedStyle($('.player-button')).color==='rgb(36, 36, 36)'",'restored contrast after exiting fullscreen');
   console.log('WINDOWS_FULLSCREEN_LETTERBOX_CONTRAST_OK');
  }
  if(testMode){
   const probe=registerOpenWithFixture();
   try{
    const assetId=await evaluate(`(async()=>{
     closePreview();
     const file=assets.find(asset=>asset.name==='Canvas Open With fixture.txt');
     await handleContextAction({action:'open-with',ids:[file.id]});
     return file.id;
    })()`);
    const buttons=await evaluate("[...document.querySelectorAll('#open-with-apps button')].map(button=>button.textContent)");
    assert.ok(buttons.includes(probe.title),'Open With did not list the registered test app: '+buttons.join(', '));
    await evaluate(`[...document.querySelectorAll('#open-with-apps button')].find(button=>button.textContent===${JSON.stringify(probe.title)}).click();true`);
    for(let i=0;i<80&&!fs.existsSync(probe.proof);i++)await wait(125);
    assert.ok(fs.existsSync(probe.proof),'The selected app did not launch with the imported file');
    const [opened,content]=fs.readFileSync(probe.proof,'utf8').split('\n');
    assert.equal(path.basename(opened),assetId+'.txt');
    assert.equal(content,'Canvas Pro Open With content verification');
    console.log('WINDOWS_OPEN_WITH_REGISTERED_APP_OK');
   }finally{probe.dispose();}
  }
  if(testMode&&process.env.CANVAS_HELIUM_EXE)webImageFixture=await testWebImageInspector(evaluate,command,until);
  await evaluate("closePreview();true");
  assert.ok(await evaluate("(async()=>{const doc=await api.canvasCreate('Windows verification');await CanvasWorkspace.open(doc.id);CanvasWorkspace.add('text',{x:20,y:20});await CanvasWorkspace.flushAll();return !!CanvasWorkspace.doc;})()"));
  console.log('WINDOWS_INSTALLED_LIBRARY_PREVIEW_CANVAS_OK',testMode?'test profile':'normal restart');
 }finally{
  ws?.close();
  if(child.exitCode===null && child.signalCode===null){
   let timeout;
   const exited=new Promise(resolve=>child.once('exit',resolve));
   try{
    child.kill();
    await Promise.race([exited,new Promise((_,reject)=>{
     timeout=setTimeout(()=>reject(Error('The previous Canvas Pro process did not exit')),10000);
    })]);
   }finally{clearTimeout(timeout);}
  }
 }
}
(async()=>{await exercise(true);await exercise(false);})().catch(e=>{console.error(e);process.exitCode=1;});

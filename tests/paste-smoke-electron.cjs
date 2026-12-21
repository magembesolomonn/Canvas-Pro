process.env.ASSET_TEST_MODE='1';process.env.AGAGWU_DATA_DIR='/private/tmp/asset-paste-test-'+Date.now();
const {app,ClipboardItem,nativeImage,clipboard,shell}=require('electron');const assert=require('node:assert/strict'),path=require('node:path'),http=require('node:http');const {clipboardData}=require('../electron/clipboard-data.cjs');
const childProcess=require('node:child_process'),{promisify}=require('node:util');
const originalExecFile=childProcess.execFile,originalRun=promisify(originalExecFile);
function isolatedExecFile(...args){return originalExecFile(...args);}
isolatedExecFile[promisify.custom]=(file,args,...options)=>{
 if(file==='/usr/bin/osascript'&&args.some(argument=>argument.includes('NSFilenamesPboardType')))return Promise.resolve({stdout:'[]',stderr:''});
 return originalRun(file,args,...options);
};
childProcess.execFile=isolatedExecFile;
const {importBuffer,importURL}=require(process.env.ASSET_LIBRARY_MAIN||'../electron/main.cjs');
childProcess.execFile=originalExecFile;
(async()=>{await app.whenReady();const png=nativeImage.createFromPath(path.join(__dirname,'fixtures/Landscape.png')).toPNG();
const data=await clipboardData({read:async()=>[new ClipboardItem({'image/png':new Blob([new Uint8Array(png)],{type:'image/png'})})],readText:async()=>''});const image=nativeImage.createFromBuffer(data.image.buffer);if(image.isEmpty())throw new Error('Actual ClipboardItem image failed');const imageResult=await importBuffer(image.toPNG(),'Web clipboard.png',null);if(imageResult.imported!==1)throw new Error('Clipboard image import failed');
const win=global.assetTestWindow;
if(win.webContents.isLoading())await new Promise(resolve=>win.webContents.once('did-finish-load',resolve));
const run=script=>win.webContents.executeJavaScript(script);
async function until(check){
 for(let i=0;i<100;i++){
  if(await check())return;
  await new Promise(resolve=>setTimeout(resolve,40));
 }
 throw Error('Timed out waiting for the inspector');
}
const source='https://example.com/photo?size=large&crop=full';
let opened='';
shell.openExternal=async url=>{opened=url;};
await run(`refresh().then(()=>{select('${imageResult.ids[0]}');renderInspector()})`);
assert.equal(await run("!!$('.inspector-source')"),false);
const {read,readText,writeText}=clipboard;
let copiedText='';
try{
 clipboard.readText=async()=>copiedText;
 clipboard.writeText=async value=>{copiedText=value;};
 clipboard.read=async()=>[new ClipboardItem({
  'image/png':new Blob([new Uint8Array(image.crop({x:0,y:0,width:60,height:40}).toPNG())],{type:'image/png'}),
  'text/html':new Blob(['<img src="https://example.com/photo?size=large&amp;crop=full">'],{type:'text/html'})
 })];
 const pasted=await run('api.paste(null)');
 assert.equal(pasted.imported,1);
 const id=pasted.ids[0];
 assert.equal((await run(`api.captureAssets(['${id}'])`))[0].url,source);
 await run(`refresh().then(()=>{select('${id}');renderInspector()})`);
 assert.deepEqual(await run(`(()=>{
  const name=$('.inspector-name-input'),media=$('.inspector-media'),url=$('.inspector-source-url');
  return [Boolean(media.compareDocumentPosition(name)&Node.DOCUMENT_POSITION_FOLLOWING),parseFloat(getComputedStyle(name).fontSize)<16,url.value,url.readOnly];
 })()`),[true,true,source,true]);
 assert.deepEqual(await run(`[...document.querySelectorAll('.inspector-source button .sf-symbol')].map(icon=>
  [icon.offsetWidth,icon.offsetHeight,icon.parentElement.offsetWidth,icon.style.getPropertyValue('--symbol').includes('name=link')])`),[[16,16,32,true]]);
 await run("$('.inspector-name-input').select()");
 await win.webContents.insertText('New picture name');
 win.webContents.sendInputEvent({type:'keyDown',keyCode:'Return'});
 await until(async()=> (await run(`api.captureAssets(['${id}'])`))[0].name==='New picture name');
 await until(()=>run("$('.inspector-name-input')?.value==='New picture name'"));
 await run("$('.inspector-name-input').select()");
 await win.webContents.insertText('Discard this name');
 win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});
 await until(()=>run("$('.inspector-name-input').value==='New picture name'&&document.activeElement!==$('.inspector-name-input')"));
 assert.equal((await run(`api.captureAssets(['${id}'])`))[0].name,'New picture name');
 await run(`handleContextAction({action:'copy-source',ids:['${id}']})`);
 await until(async()=>await clipboard.readText()===source);
 await run("$('.inspector-source [aria-label=\"Open source in browser\"]').click()");
 await until(()=>opened===source);
 console.log('INSPECTOR_NAME_AND_WEB_SOURCE_OK');
}finally{Object.assign(clipboard,{read,readText,writeText});}
const server=http.createServer((req,res)=>{if(req.url==='/image'){res.setHeader('Content-Type','image/png');res.end(png);}else{res.setHeader('Content-Type','text/html');res.end('<h1>Bookmark test</h1>');}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));try{const base='http://127.0.0.1:'+server.address().port;const imageLink=await importURL(base+'/image',null),bookmark=await importURL(base+'/page',null);if(!imageLink.duplicates&&!imageLink.imported)throw new Error('Image URL import failed');if(bookmark.imported!==1)throw new Error('Bookmark import failed');console.log('PASTE_OK',JSON.stringify({clipboardAPI:typeof clipboard.read,image:imageResult.imported,imageURL:imageLink.imported+imageLink.duplicates,bookmark:bookmark.imported}));}finally{server.close();}app.quit();})().catch(e=>{console.error(e);app.exit(1);});

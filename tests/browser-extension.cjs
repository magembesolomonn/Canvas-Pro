const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');const{spawn}=require('node:child_process');const{CaptureBridge}=require('../electron/capture-bridge.cjs');const{Library}=require('../electron/library.cjs');const{DatabaseSync}=require('node:sqlite');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),temporary=fs.mkdtempSync(path.join(os.tmpdir(),'canvas-browser-'));let browser,bridge,server,lib;const clients=[];
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function realLibraryRoot(){
  const support=path.join(os.homedir(),'Library','Application Support');
  const candidates=process.env.CANVAS_TEST_LIBRARY
    ? [path.resolve(process.env.CANVAS_TEST_LIBRARY)]
    : [path.join(support,'Canvas Pro','Library'),path.join(support,'Asset Library','Library')];
  return candidates.find(root=>fs.existsSync(path.join(root,'library.sqlite')));
}
async function poll(fn,timeout=20000){const deadline=Date.now()+timeout;while(Date.now()<deadline){const value=await fn();if(value)return value;await wait(100);}throw new Error('Browser test timed out.');}
async function client(url){const socket=new WebSocket(url);await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});let next=0;const pending=new Map();socket.addEventListener('message',event=>{const value=JSON.parse(event.data);if(value.method)c.onEvent?.(value.method,value.params);if(value.id&&pending.has(value.id)){const p=pending.get(value.id);pending.delete(value.id);clearTimeout(p.timer);value.error?p.reject(new Error(value.error.message)):p.resolve(value.result);}});const c={socket,call(method,params={}){return new Promise((resolve,reject)=>{const id=++next;const timer=setTimeout(()=>{pending.delete(id);reject(new Error('CDP timeout: '+method));},60000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));});},async evaluate(expression){const result=await this.call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);return result.result.value;}};clients.push(c);return c;}
(async()=>{
 const appRoot = process.env.CANVAS_TEST_APP_ROOT || root;
 const profile=path.join(temporary,'profile'),extension=path.join(temporary,'extension');fs.mkdirSync(profile);fs.cpSync(path.join(appRoot,'chrome-extension'),extension,{recursive:true});const manifest=JSON.parse(fs.readFileSync(path.join(extension,'manifest.json'),'utf8'));
 const defaultPermissions = process.env.CANVAS_TEST_DEFAULT_PERMISSIONS === '1';
 if (!defaultPermissions) {
   manifest.host_permissions = ['<all_urls>'];
   fs.writeFileSync(path.join(extension, 'manifest.json'), JSON.stringify(manifest));
 }
 const id=fs.readFileSync(path.join(extension,'extension-id.txt'),'utf8').trim();
 lib=new Library(path.join(temporary,'library'));
 let revealedId;
 bridge=new CaptureBridge({allowPrivateCapture:true,library:lib,onReveal:id=>{revealedId=id;return {shown:true};},directory:path.join(temporary,'bridge'),fetcher:fetch,videoDownloader:{download:async(target,dir)=>{const url=/reddit\.com|youtube\.com|facebook\.com/i.test(target)?base+'/lazy.mp4?social':target;const response=await fetch(url);if(!response.ok)throw new Error('Fixture video unavailable ('+response.status+')');const file=path.join(dir,'video.mp4');fs.writeFileSync(file,Buffer.from(await response.arrayBuffer()));return file;}}});await bridge.start();
 const runtimeCandidates=[process.env.CANVAS_TEST_ELECTRON];
 try{const binary=require('electron');if(typeof binary==='string')runtimeCandidates.push(binary);}catch{}
 runtimeCandidates.push(path.join(root,'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),path.join(root,'node_modules/electron/dist/electron.exe'),path.join(root,'node_modules/electron/dist/electron'));
 const runtime=runtimeCandidates.filter(Boolean).find(candidate=>fs.existsSync(candidate));
 if(!runtime)throw new Error('No Electron runtime was found for the native host test (set CANVAS_TEST_ELECTRON to the Electron executable).');
 const launcher=path.join(temporary,'host');const quote=s=>"'"+s.replaceAll("'","'\\''")+"'";fs.writeFileSync(launcher,'#!/bin/sh\nexport ELECTRON_RUN_AS_NODE=1\nexport CANVAS_NO_LAUNCH=1\nexport CANVAS_BRIDGE_DIR='+quote(bridge.directory)+'\nexec '+quote(runtime)+' '+quote(path.join(appRoot,'electron/native-host.cjs'))+' "$@"\n',{mode:0o755});const hosts=path.join(profile,'NativeMessagingHosts');fs.mkdirSync(hosts);fs.writeFileSync(path.join(hosts,'com.canvaspro.capture.json'),JSON.stringify({name:'com.canvaspro.capture',description:'Canvas Pro isolated test',path:launcher,type:'stdio',allowed_origins:['chrome-extension://'+id+'/']}));
 let videoFile;const source=realLibraryRoot();if(source){const db=new DatabaseSync(path.join(source,'library.sqlite'),{readOnly:true});const video=db.prepare("SELECT stored FROM assets WHERE ext='mp4' LIMIT 1").get();if(video)videoFile=path.join(source,video.stored);db.close();}
 if(!videoFile)console.log('EXTENSION_FIXTURE_SKIPPED real-library MP4 fixture unavailable (set CANVAS_TEST_LIBRARY to the folder containing library.sqlite with an mp4 asset); real-MP4 capture assertions disabled.');
 const imageFile=path.join(__dirname,'fixtures/Square.png');server=http.createServer((req,res)=>{if(req.url==='/animation.gif'){res.setHeader('Content-Type','image/gif');res.end(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64'));}else if(req.url==='/opaque-media'||req.url?.startsWith('/lazy.mp4')){res.setHeader('Content-Type','video/mp4');res.setHeader('Content-Length','5');res.end(Buffer.from([0,1,2,3,4]));}else if(req.url==='/image.png'){res.setHeader('Content-Type','image/png');fs.createReadStream(imageFile).pipe(res);}else if(req.url==='/video.mp4'&&videoFile){res.setHeader('Content-Type','video/mp4');fs.createReadStream(videoFile).pipe(res);}else if(req.url==='/stream.mp4'){res.setHeader('Content-Type','video/mp4');res.setHeader('Content-Length','5');res.end(Buffer.from([5,6,7,8,9]));}else if(req.url==='/stream'){const origin='http://'+req.headers.host;res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Streaming fixture</title><script type="application/ld+json">'+JSON.stringify({'@type':'VideoObject',name:'Streaming fixture',thumbnailUrl:origin+'/image.png',contentUrl:origin+'/stream.mp4',width:320,height:180})+'</script><video preload="none"></video>');}else{res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Canvas browser fixture</title><meta name="author" content="Capture test artist"><meta property="og:video" content="/lazy.mp4?source=metadata"><div data-video-src="/lazy.mp4?source=lazy"></div><video id="Apple showcase fixture" data-inline-media-basepath="/105/media/us/product/anim/showcase/" preload="none"></video><h1>Local inspiration</h1><p>Readable page content.</p><img src="/image.png" alt="Square inspiration" width="300"><video src="/video.mp4" controls width="320" preload="metadata"></video>');}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 const log=fs.openSync(path.join(temporary,'browser.log'),'w');browser=spawn('/Applications/Helium.app/Contents/MacOS/Helium',['--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-component-update','--disable-sync','--disable-default-apps','--password-store=basic','--user-data-dir='+profile,'--remote-debugging-port=0','--load-extension='+extension,'--disable-extensions-except='+extension,base+'/page'],{stdio:['ignore','ignore',log]});
 const port=await poll(()=>{try{return Number(fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0]);}catch{return null;}});const targets=()=>fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json());const worker=await poll(async()=>{const all=await targets();return all.find(t=>t.type==='service_worker'&&t.url.startsWith('chrome-extension://'+id+'/'));});const c=await client(worker.webSocketDebuggerUrl);await c.call('Runtime.enable');await c.call('Runtime.runIfWaitingForDebugger');await poll(()=>c.evaluate("typeof native==='function'"));
 const connection=await c.evaluate("native({op:'ping'})");console.log('EXTENSION_NATIVE',JSON.stringify(connection));
 if (defaultPermissions) {
   assert.equal(connection.ok, true);
   const item = {kind: 'image', mediaUrl: base + '/animation.gif', pageUrl: base + '/page'};
   const result = await c.evaluate('sendCapture(' + JSON.stringify([item]) + ')');
   assert.equal(result.imported, 1);
   assert.equal(lib.list()[0].ext, 'gif');
   console.log('EXTENSION_DEFAULT_PERMISSIONS_CAPTURE_OK', manifest.version);
   return;
 }
 const tab=await c.evaluate(`(async()=>{const tabs=await chrome.tabs.query({});const tab=tabs.find(t=>t.url===${JSON.stringify(base+'/page')});await chrome.tabs.update(tab.id,{active:true});return tab;})()`);
 let page;const pageTarget=(await targets()).find(t=>t.id===String(tab.id))||(await targets()).find(t=>t.type==='page'&&t.url===base+'/page');if(pageTarget){page=await client(pageTarget.webSocketDebuggerUrl);await poll(()=>page.evaluate('document.images[0]?.naturalWidth>0'));}
 const screenshot=await c.evaluate(`runAction('viewport',${tab.id})`);console.log('EXTENSION_SCREENSHOT',JSON.stringify(screenshot));
 const crop=await c.evaluate(`screenshot(${JSON.stringify(tab)},{x:5,y:5,width:120,height:90,viewportWidth:800,viewportHeight:600})`);console.log('EXTENSION_REGION',JSON.stringify(crop));
 const content=await c.evaluate(`runAction('content',${tab.id})`);console.log('EXTENSION_CONTENT',JSON.stringify(content));
 const bookmark=await c.evaluate(`runAction('bookmark',${tab.id})`);assert.equal(bookmark.imported,1);assert.ok(lib.list().some(a=>a.ext==='url'&&a.url===base+'/page'));console.log('EXTENSION_URL_BOOKMARK',true);
 assert.equal((await c.evaluate(`native({op:'reveal',jobId:${JSON.stringify(bookmark.id)}})`)).shown,true);
 assert.equal(revealedId,bookmark.results[0].id);

 const image=await c.evaluate(`captureContext({menuItemId:'image',srcUrl:${JSON.stringify(base+'/image.png')},frameId:0},${JSON.stringify(tab)})`);console.log('EXTENSION_IMAGE',JSON.stringify(image));
 assert.ok(page,'Fixture page is available');
 const activity=await page.evaluate(`(()=>{const root=document.querySelector('[data-canvas-capture-activity]')?.shadowRoot;return {rows:root?.querySelectorAll('.toast').length,text:root?.textContent};})()`);assert.ok(activity.rows>=1,'The capture toast did not appear on the page.');assert.match(activity.text,/saved/);console.log('EXTENSION_RIGHT_ACTIVITY',activity.rows);const activityShot=await page.call('Page.captureScreenshot');fs.writeFileSync('/private/tmp/canvas-pro-capture-activity.png',Buffer.from(activityShot.data,'base64'));await poll(()=>page.evaluate(`!document.querySelector('[data-canvas-capture-activity]')`),5000);console.log('EXTENSION_ACTIVITY_AUTO_DISMISS',true);
 if(videoFile){const video=await c.evaluate(`captureContext({menuItemId:'video',srcUrl:${JSON.stringify(base+'/video.mp4')},frameId:0},${JSON.stringify(tab)})`);console.log('EXTENSION_VIDEO',JSON.stringify(video));const saved=lib.list().find(a=>a.ext==='mp4');if(!saved||saved.captureMetadata.author!=='Capture test artist')throw new Error('Video metadata did not reach the library.');}
 const streamTarget=await c.call('Target.createTarget',{url:base+'/stream'});
 const streamInfo=await poll(async()=>(await targets()).find(t=>t.id===streamTarget.targetId));
 const streamPage=await client(streamInfo.webSocketDebuggerUrl);await streamPage.call('Runtime.enable');await streamPage.call('Page.enable');
 await poll(()=>streamPage.evaluate(`!!document.documentElement?.getAttribute?.('data-canvas-quick-save')`));
 const streamTab=await c.evaluate(`chrome.tabs.query({}).then(tabs=>tabs.find(t=>t.url===${JSON.stringify(base+'/stream')}))`);
 assert.equal(await streamPage.evaluate(`document.querySelectorAll('video').length`),1);
 const streamed=await c.evaluate(`captureContext({menuItemId:'video',srcUrl:'blob:${base}/stream',frameId:0},${JSON.stringify(streamTab)})`);
 assert.equal(streamed.imported,1);
 const streamAsset=lib.list().find(a=>a.captureMetadata?.mediaUrl===base+'/stream.mp4');
 assert.ok(streamAsset,'Resolved streaming video missing from library.');
 assert.equal(streamAsset.ext,'mp4');
 console.log('EXTENSION_BLOB_VIDEO_RESOLVED',JSON.stringify({ext:streamAsset.ext,bytes:streamAsset.size,mediaUrl:streamAsset.captureMetadata.mediaUrl}));
 await c.evaluate(`(async()=>{await chrome.storage.session.set({['media-watch:'+${tab.id}]:{expires:Date.now()+60000,items:[]}});await rehydrateWatchedTabs();})()`);
 await page.evaluate(`fetch('/opaque-media').then(r=>r.arrayBuffer()).then(()=>true)`);
 await poll(()=>c.evaluate(`chrome.storage.session.get('media-watch:'+${tab.id}).then(r=>r['media-watch:'+${tab.id}]?.items.some(i=>i.mediaUrl.endsWith('/opaque-media')))`));
 const discovered=await c.evaluate(`collect(${JSON.stringify(tab)},'videos')`);assert.ok(discovered.count>=4);
 const records=await c.evaluate(`chrome.storage.session.get(null)`);const mediaRecord=Object.values(records).find(r=>r?.mode==='videos');assert.ok(mediaRecord.items.some(i=>i.mediaUrl.endsWith('/opaque-media')));assert.ok(mediaRecord.items.some(i=>i.mediaUrl.includes('source=lazy')));assert.ok(mediaRecord.items.some(i=>i.mediaUrl.includes('source=metadata')));assert.ok(mediaRecord.items.some(i=>i.mediaUrl.endsWith('/105/media/us/product/anim/showcase/large.mp4')));
 const recovered=await c.evaluate(`sendCapture([${JSON.stringify(mediaRecord.items.find(i=>i.mediaUrl.endsWith('/opaque-media')))}],undefined,${tab.id})`);assert.equal(recovered.imported,1);console.log('EXTENSION_DISCOVERY',discovered.count);
 const gif=await c.evaluate(`captureContext({menuItemId:'image',srcUrl:${JSON.stringify(base+'/animation.gif')},frameId:0},${JSON.stringify(tab)})`);assert.equal(gif.imported,1);assert.ok(lib.list().some(a=>a.ext==='gif'));console.log('EXTENSION_GIF',true);
 const collection=await c.evaluate(`runAction('collect',${tab.id})`);const imageRecord=Object.values(await c.evaluate('chrome.storage.session.get(null)')).find(record=>record?.mode==='images');assert.ok(imageRecord?.items.some(item=>item.mediaUrl===base+'/image.png'),'Collector includes the fixture image');console.log('EXTENSION_COLLECTOR',JSON.stringify(collection));
 await c.evaluate(`chrome.storage.session.set({'collection:limit-test':{
  mode:'images',base:{pageTitle:'Batch',pageUrl:'https://example.com'},
  items:Array.from({length:101},(_,i)=>({kind:'image',title:String(i),width:200,mediaUrl:'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='}))
 }})`);
 const batchTarget=await c.call('Target.createTarget',{url:'chrome-extension://'+id+'/collector.html?id=limit-test'});
 const batchPage=await poll(async()=>(await targets()).find(t=>t.id===batchTarget.targetId));
 const batch=await client(batchPage.webSocketDebuggerUrl);
 await poll(()=>batch.evaluate("document.querySelectorAll('#images input').length===101"));
 assert.equal(await batch.evaluate("document.querySelector('#all').textContent"),'Select first 100');
 assert.equal(await batch.evaluate("document.querySelector('#all').click();document.querySelectorAll('#images input:checked').length"),100);
 assert.equal(await batch.evaluate("document.querySelector('#images input:not(:checked)').click();document.querySelector('#save').disabled"),true);
 assert.equal(await batch.evaluate("document.querySelector('#images input').click();document.querySelector('#count').textContent"),'100 selected');
 assert.equal(await batch.evaluate("document.querySelector('#save').disabled"),false);
 for(const width of [280,380,720]){
  await batch.call('Emulation.setDeviceMetricsOverride',{width,height:560,deviceScaleFactor:1,mobile:false});
  assert.equal(await batch.evaluate(`(()=>{
   const footer=document.querySelector('.collect-save'),save=document.querySelector('#save').getBoundingClientRect();
   return document.documentElement.scrollWidth<=innerWidth&&save.top>0&&save.bottom<=innerHeight&&footer.contains(document.querySelector('#count'));
  })()`),true,'Collector footer at '+width);
  await poll(()=>batch.evaluate("document.documentElement.hasAttribute('data-scroll-managed')&&!!document.querySelector('.overlay-scrollbar.vertical')"));
  assert.equal(await batch.evaluate("document.documentElement.clientWidth===innerWidth"),true,'Overlay scrollbar consumed collector width');
 }
 const activeKey='activeCollection:'+tab.windowId;
 await c.evaluate(`chrome.storage.session.set({
  ['${activeKey}']:'switch-test',
  'collection:switch-test':{tabId:${tab.id},mode:'images',base:{pageTitle:'New page',pageUrl:'https://example.com'},items:[]}
 })`);
 await poll(()=>batch.evaluate("document.querySelector('#source').textContent.startsWith('New page')"));
 assert.equal(await batch.evaluate("document.querySelector('#count').textContent"),'0 selected');
 assert.equal(await batch.evaluate("document.querySelector('#save').disabled"),true);
 await c.evaluate(`chrome.storage.session.set({
  lastCapture:{id:'late',collectionId:'limit-test',state:'complete',total:1,imported:1,items:[{title:'Previous page',state:'saved'}]},
  ['media-watch:'+${tab.id}]:{expires:Date.now()+60000,items:[{kind:'image',title:'New page image',mediaUrl:'${base}/image.png'}]}
 })`);
 await poll(()=>batch.evaluate("document.querySelector('#images span')?.textContent==='New page image'"));
 assert.equal(await batch.evaluate("document.querySelector('#download-files').childElementCount"),0);
 assert.equal(await batch.evaluate("document.querySelector('#status').textContent"),'');
 await batch.evaluate("document.querySelector('#all').click();document.querySelector('#save').click()");
 await poll(()=>batch.evaluate("document.querySelector('#download-files').textContent.includes('Already saved')"));
 assert.equal(await c.evaluate("chrome.storage.session.get('lastCapture').then(r=>r.lastCapture.collectionId)"),'switch-test');
 console.log('EXTENSION_COLLECTION_SWITCH_OK');
 await batch.call('Page.close');
 console.log('EXTENSION_BATCH_LIMIT_OK');
 const popupTarget=await c.call('Target.createTarget',{url:'chrome-extension://'+id+'/popup.html'});const popup=await poll(async()=>{return(await targets()).find(t=>t.id===popupTarget.targetId);});const p=await client(popup.webSocketDebuggerUrl);await poll(()=>p.evaluate("document.querySelector('#connection')?.textContent==='Connected'"));await p.call('Emulation.setDeviceMetricsOverride',{width:362,height:610,deviceScaleFactor:1,mobile:false});const tabsBefore=await c.evaluate('chrome.tabs.query({}).then(t=>t.length)');await c.evaluate(`runAction('collect',${tab.id})`);assert.equal(await c.evaluate('chrome.tabs.query({}).then(t=>t.length)'),tabsBefore);console.log('COLLECTION_NO_NEW_TAB_OK');const panelOptions=await p.evaluate('chrome.sidePanel.getOptions({})');assert.equal(panelOptions.path,'collector.html');const openPanel=await p.call('Runtime.evaluate',{expression:`chrome.sidePanel.open({tabId:${tab.id}}).then(()=>true).catch(e=>e.message)`,awaitPromise:true,returnByValue:true,userGesture:true});assert.equal(openPanel.result.value,true);console.log('NATIVE_SIDE_PANEL_OPEN_OK');const panelTarget=await c.call('Target.createTarget',{url:'chrome-extension://'+id+'/collector.html'});const target=await poll(async()=>(await targets()).find(t=>t.id===panelTarget.targetId));const panel=await client(target.webSocketDebuggerUrl);await poll(()=>panel.evaluate("document.querySelectorAll('.image-choice').length>0"));await c.evaluate("chrome.storage.session.set({lastCapture:{id:'panel-test',state:'running',total:2,done:0,currentTotal:100,currentBytes:50,items:[{title:'First file',state:'downloading'},{title:'Second file',state:'queued'}]}})");await poll(()=>panel.evaluate("document.querySelector('#download-progress').value===.5"));await c.evaluate("chrome.storage.session.set({lastCapture:{id:'panel-test',state:'complete',total:2,done:2,imported:1,duplicates:1,errors:[],items:[{title:'First file',state:'saved'},{title:'Second file',state:'duplicate'}]}})");await poll(()=>panel.evaluate("document.querySelector('#download-files').textContent.includes('Already saved')"));assert.equal(await panel.evaluate("document.querySelector('#download-progress').value"),2);console.log('SIDE_PANEL_PROGRESS_AND_SAVED_FILES_OK');await c.evaluate(`chrome.tabs.remove(${panelTarget.targetId})`).catch(()=>{});const screenshotPopup=await p.call('Page.captureScreenshot');fs.writeFileSync('/private/tmp/canvas-pro-extension-popup.png',Buffer.from(screenshotPopup.data,'base64'));
 

 const fallbacks=await c.evaluate(`(async()=>{const original=publicText,originalExtract=extractableVideoURL,results=[];const media=${JSON.stringify(base+(videoFile?'/video.mp4':'/lazy.mp4?fallback'))};try{for(const platform of ['x.com','www.reddit.com','www.instagram.com','www.pinterest.com']){const permalink=platform==='x.com'?'https://x.com/test/status/1234567890123456789':platform.includes('reddit')?'https://www.reddit.com/r/test/comments/abc123/post/':'https://'+platform+'/p/TestPost/';publicText=async()=>platform==='x.com'?JSON.stringify({mediaDetails:[{type:'video',video_info:{variants:[{content_type:'video/mp4',url:media,bitrate:1000}]}}]}):platform.includes('reddit')?JSON.stringify([{data:{children:[{data:{secure_media:{reddit_video:{fallback_url:media,width:320,height:180,duration:3}},title:'Reddit film'}}]}}]):'<meta content="'+media+'" property="og:video">';
extractableVideoURL=platform==='www.reddit.com'?()=>media:originalExtract;
const result=await captureSocial({permalink,title:'Public fallback test',hasVideo:true,items:[]},{id:${tab.id},url:permalink,title:'Post metadata fixture'});results.push({platform,errors:result.errors.length,messages:result.errors,saved:result.imported+result.duplicates});}return results;}finally{publicText=original;extractableVideoURL=originalExtract;}})()`);console.log('EXTENSION_PUBLIC_ADAPTERS',JSON.stringify(fallbacks));for(const result of fallbacks){assert.equal(result.errors,0);assert.equal(result.saved,1);}
 await c.evaluate(`globalThis.__originalExtract=extractableVideoURL;extractableVideoURL=value=>/reddit\\.com/i.test(value)?'':globalThis.__originalExtract(value)`);
 for(const [host,postTag]of [['x.com','article data-testid="tweet"'],['www.instagram.com','article'],['www.reddit.com','shreddit-post permalink="https://www.reddit.com/r/test/comments/abc123/post/"'],['www.pinterest.com','div data-test-id="pin"'],['www.tiktok.com','div data-e2e="feed-video"'],['bsky.app','div data-testid="feedItem-by-fixture"']]){
  console.log('SOCIAL_FIXTURE',host);
  const target=await c.call('Target.createTarget',{url:'about:blank'});const info=await poll(async()=>{return(await targets()).find(t=>t.id===target.targetId);});const social=await client(info.webSocketDebuggerUrl);const href=host==='x.com'?'https://x.com/test/status/1234567890123456789':host.includes('reddit')?'https://www.reddit.com/r/test/comments/abc123/post/':host.includes('instagram')?'https://www.instagram.com/p/TestPost/':host.includes('pinterest')?'https://www.pinterest.com/pin/123456789/':host.includes('tiktok')?'https://www.tiktok.com/@test/video/12345':'https://bsky.app/profile/test.example/post/abc';
  const tag=postTag.split(' ')[0],body=`<!doctype html><title>Social fixture</title><${postTag}><a href="${href}">Post permalink</a><h2>This post only</h2><video src="${base}${videoFile?'/video.mp4':'/lazy.mp4?social'}" controls width="300"></video><img src="${base}/image.png" width="300" height="300"><div role="group" id="unrelated-actions"></div><div role="group" id="post-actions"><button data-testid="reply">Reply</button><button>Share</button></div></${tag}>`;
  social.onEvent=(method,params)=>{if(method==='Fetch.requestPaused')social.call('Fetch.fulfillRequest',{requestId:params.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'text/html'}],body:Buffer.from(body).toString('base64')}).catch(()=>{});};await social.call('Fetch.enable',{patterns:[{urlPattern:'https://'+host+'/*',resourceType:'Document'}]});await social.call('Page.navigate',{url:href});
  await poll(()=>social.evaluate(`!!document.querySelector('[data-canvas-post-save]')?.shadowRoot?.querySelector('button')`)).catch(async error=>{throw new Error(host+' fixture: '+error.message+' '+await social.evaluate('location.href'));});console.log('SOCIAL_INJECTED',host,await social.evaluate(`({url:location.href,buttons:document.querySelectorAll('[data-canvas-post-save]').length})`));
  assert.equal(await social.evaluate(`document.querySelectorAll('[data-canvas-post-save]').length`),1);
  if(host==='x.com')assert.equal(await social.evaluate(`document.querySelector('#post-actions [data-canvas-post-save]')!==null`),true);
  await social.evaluate(`document.querySelector('[data-canvas-post-save]').shadowRoot.querySelector('button').click()`);
  await poll(()=>social.evaluate(`document.querySelector('[data-canvas-post-save]').shadowRoot.querySelector('[role=status]').textContent.includes('already in library')`)).catch(async error=>{throw new Error(host+' save: '+error.message+' title='+await social.evaluate(`document.querySelector('[data-canvas-post-save]').shadowRoot.querySelector('button').title`));});
  const socialActivity=await social.evaluate(`document.querySelector('[data-canvas-capture-activity]')?.shadowRoot?.textContent`);assert.match(socialActivity,/saved/);
  await social.evaluate(`(()=>{const post=document.querySelector('${tag}');const clone=post.cloneNode(true);clone.querySelectorAll('[data-canvas-post-save]').forEach(n=>n.remove());document.body.append(clone);})()`);
  await poll(()=>social.evaluate(`document.querySelectorAll('[data-canvas-post-save]').length===2`));await wait(400);assert.equal(await social.evaluate(`document.querySelectorAll('[data-canvas-post-save]').length`),2);
  if(host==='x.com'){const shot=await social.call('Page.captureScreenshot');fs.writeFileSync('/private/tmp/canvas-pro-social-save.png',Buffer.from(shot.data,'base64'));}
  console.log('EXTENSION_SOCIAL_BUTTON_OK',host);
  if(host==='www.instagram.com'){
   const tabId=await c.evaluate(`chrome.tabs.query({}).then(tabs=>tabs.find(t=>t.url===${JSON.stringify(href)}).id)`);
   const reel='https://www.instagram.com/reel/FixtureClip/';
   const poster=base+'/image.png';
   await social.evaluate(`(()=>{
    history.replaceState(null,'','/');
    const frame='position:relative;width:300px;height:180px';
    const media='position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
    document.body.innerHTML='<article><a href="/p/FixtureImage/"><time>Today</time></a><div style="'+frame+'"><img style="'+media+'" src="${base}/image.png" alt="Fixture photo"><div id="photo-layer" style="position:absolute;inset:0"></div></div></article>'
      +'<article><a href="/reel/FixtureClip/"><time>Today</time></a><div style="'+frame+'"><video style="'+media+'" poster="${poster}" preload="none"></video><div id="video-layer" style="position:absolute;inset:0"></div></div></article>';
    document.querySelector('video').src=URL.createObjectURL(new Blob([],{type:'video/mp4'}));
   })()`);
   await c.evaluate(`(()=>{
    globalThis.originalInstagramNative=native;
    native=async request=>{
     if(request.op!=='instagram-video')return originalInstagramNative(request);
     if(request.pageUrl!==${JSON.stringify(reel)}||request.poster!==${JSON.stringify(poster)})throw new Error('Wrong Instagram post or poster');
     return {item:{mediaUrl:${JSON.stringify(base+'/stream.mp4')}}};
    };
   })()`);
   try{
    for(const [selector,kind,ext,source] of [['photo-layer','image','png','https://www.instagram.com/p/FixtureImage/'],['video-layer','video','mp4',reel]]){
     const point=await social.evaluate(`(()=>{const layer=document.getElementById(${JSON.stringify(selector)}),box=layer.getBoundingClientRect();return {x:Math.round(box.left+box.width/2),y:Math.round(box.top+box.height/2)};})()`);
     assert.equal(await social.evaluate(`document.elementFromPoint(${point.x},${point.y}).id`),selector);
     await social.call('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'right',buttons:2,clickCount:1});
     await social.call('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'right',buttons:0,clickCount:1});
     const contextJob=await c.evaluate(`(async()=>captureContext({menuItemId:'instagram-media',frameId:0},await chrome.tabs.get(${tabId})))()`);
     assert.equal(contextJob.state,'complete',JSON.stringify(contextJob));
     const [saved]=lib.list([contextJob.results[0].id]);
     assert.equal(saved.ext,ext);
     assert.equal(saved.captureMetadata.pageUrl,source);
     const before=await c.evaluate("chrome.storage.session.get('lastCapture').then(r=>r.lastCapture.id)");
     await social.call('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',buttons:1,clickCount:1,modifiers:1});
     await social.call('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',buttons:0,clickCount:1,modifiers:1});
     const altJob=await poll(async()=>{const job=await c.evaluate("chrome.storage.session.get('lastCapture').then(r=>r.lastCapture)");return job?.id!==before&&['complete','failed'].includes(job?.state)?job:null;});
     assert.equal(altJob.state,'complete',JSON.stringify(altJob));
     assert.equal(altJob.kind,kind);
     assert.equal(altJob.results[0].id,saved.id);
    }
    console.log('EXTENSION_INSTAGRAM_RIGHT_AND_ALT_CLICK_OK');
   }finally{
    await c.evaluate('native=originalInstagramNative; delete globalThis.originalInstagramNative');
    await c.evaluate(`chrome.tabs.remove(${tabId})`);
   }
  }
  if(host==='x.com'){
   const socialJobBefore=await c.evaluate(`chrome.storage.session.get('lastCapture').then(r=>r.lastCapture?.id||'')`);
   const imagePoint=await social.evaluate(`(()=>{const img=[...document.querySelectorAll('article img')].find(i=>i.src.includes('/image.png'));if(!img)return null;const box=img.getBoundingClientRect();return {x:Math.round(box.left+box.width/2),y:Math.round(box.top+box.height/2)};})()`);
   assert.ok(imagePoint,'The fixture post has no picture to click.');
   await social.call('Input.dispatchMouseEvent',{type:'mousePressed',x:imagePoint.x,y:imagePoint.y,button:'right',buttons:2,clickCount:1,modifiers:1});
   await social.call('Input.dispatchMouseEvent',{type:'mouseReleased',x:imagePoint.x,y:imagePoint.y,button:'right',buttons:0,clickCount:1,modifiers:1});
   const socialJob=await poll(async()=>{const job=await c.evaluate(`chrome.storage.session.get('lastCapture').then(r=>r.lastCapture)`);return job&&job.id!==socialJobBefore&&['complete','failed'].includes(job.state)?job:null;},20000).catch(error=>{throw new Error('Alt+Right-click on a post picture did not save: '+error.message);});
   assert.equal(socialJob.state,'complete',JSON.stringify(socialJob));
   const savedPicture=socialJob.results?.[0]?.id?lib.asset(socialJob.results[0].id):null;
   assert.ok(savedPicture,'The Alt+Right-click picture was not imported.');
   assert.equal(savedPicture.ext,'png','Alt+Right-click on a picture saved something else: '+savedPicture.ext);
   console.log('EXTENSION_SOCIAL_ALT_PICTURE',JSON.stringify({ext:savedPicture.ext,name:savedPicture.name}));
  }
  await c.evaluate(`chrome.tabs.query({}).then(tabs=>{const tab=tabs.find(t=>t.url===${JSON.stringify(href)});return tab&&chrome.tabs.remove(tab.id);})`);
 }
 await page.call('Page.bringToFront');
 const altBefore=await c.evaluate(`chrome.storage.session.get('lastCapture').then(r=>r.lastCapture?.id||'')`);
 const altImage='img[alt="Square inspiration"]';
 await page.evaluate(`document.querySelector(${JSON.stringify(altImage)}).scrollIntoView({block:'center'})`);
 const altPoint=await poll(()=>page.evaluate(`(()=>{
  const img=document.querySelector(${JSON.stringify(altImage)}),box=img.getBoundingClientRect();
  const x=Math.round(box.left+box.width/2),y=Math.round(box.top+box.height/2);
  return document.elementFromPoint(x,y)===img?{x,y}:null;
 })()`),8000).catch(async error=>{
  const hit=await page.evaluate(`(()=>{
   const box=document.querySelector(${JSON.stringify(altImage)}).getBoundingClientRect(),hit=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);
   return {box:box.toJSON(),viewport:[innerWidth,innerHeight],hit:hit?.outerHTML.slice(0,200)};
  })()`);
  throw new Error('Fixture image is not under the pointer: '+JSON.stringify(hit),{cause:error});
 });
 await page.call('Input.dispatchMouseEvent',{type:'mousePressed',x:altPoint.x,y:altPoint.y,button:'right',buttons:2,clickCount:1,modifiers:1});
 await page.call('Input.dispatchMouseEvent',{type:'mouseReleased',x:altPoint.x,y:altPoint.y,button:'right',buttons:0,clickCount:1,modifiers:1});
 const altJob=await poll(async()=>{const job=await c.evaluate(`chrome.storage.session.get('lastCapture').then(r=>r.lastCapture)`);return job&&job.id!==altBefore&&['complete','failed'].includes(job.state)?job:null;},20000).catch(error=>{throw new Error('Alt+Right-click did not save the image: '+error.message);});
 assert.equal(altJob.state,'complete',JSON.stringify(altJob));
 assert.ok((altJob.imported||0)+(altJob.duplicates||0)>=1,JSON.stringify(altJob));
 console.log('EXTENSION_ALT_CLICK',JSON.stringify({imported:altJob.imported,duplicates:altJob.duplicates}));
 const altToast=await poll(async()=>page.evaluate(`(()=>{const root=document.querySelector('[data-canvas-capture-activity]')?.shadowRoot;const toast=root?.querySelector('.toast');if(!toast)return null;const thumb=toast.querySelector('.thumb');return {count:root?.querySelectorAll('.toast').length||0,title:toast.querySelector('.title')?.textContent||'',hasThumb:!!thumb&&!thumb.hidden,thumbReady:!!thumb&&thumb.complete&&thumb.naturalWidth>0};})()`),15000).catch(()=>null);
 assert.ok(altToast,'No toast appeared for the Alt+Right-click save.');
 assert.match(altToast.title,/saved to Canvas Pro/i);
 assert.equal(altToast.hasThumb,true,'The toast had no thumbnail.');
 assert.equal(altToast.thumbReady,true,'The toast thumbnail did not load.');
 assert.equal(altToast.count,1,'Expected one toast, saw '+altToast.count+'.');
 const extraToasts=await page.evaluate(`document.getElementById('__canvas_qs_toast')?1:0`);
 assert.equal(extraToasts,0,'A second toast from the page script appeared.');
 console.log('EXTENSION_ALT_TOAST',JSON.stringify(altToast));
 const dropBefore=await c.evaluate(`chrome.storage.session.get('lastCapture').then(r=>r.lastCapture?.id||'')`);
 await page.call('Input.setInterceptDrags',{enabled:true});
 const dragItem={mimeType:'text/uri-list',data:base+'/image.png'};
 const dragPoint=await page.evaluate(`(()=>{const img=document.querySelector('img[alt="Square inspiration"]');const box=img.getBoundingClientRect();return {x:Math.round(box.left+box.width/2),y:Math.round(box.top+box.height/2)};})()`);
 await page.call('Input.dispatchDragEvent',{type:'dragEnter',x:dragPoint.x,y:dragPoint.y,data:{items:[dragItem],dragOperationsMask:1}});
 await page.call('Input.dispatchDragEvent',{type:'dragOver',x:dragPoint.x,y:dragPoint.y,data:{items:[dragItem],dragOperationsMask:1}});
 const overlay=await poll(async()=>page.evaluate(`(()=>{const host=document.querySelector('#__canvas_drop_saver');const wrap=host?.shadowRoot?.querySelector('.wrap');const target=host?.shadowRoot?.querySelector('.target');if(!target)return null;const box=target.getBoundingClientRect();return {shown:!!wrap&&wrap.classList.contains('show'),x:Math.round(box.left+box.width/2),y:Math.round(box.top+box.height/2)};})()`),8000).catch(()=>null);
 assert.ok(overlay,'The drag and drop target was never shown.');
 assert.equal(overlay.shown,true,'The drag and drop target did not appear.');
 await page.call('Input.dispatchDragEvent',{type:'drop',x:overlay.x,y:overlay.y,data:{items:[dragItem],dragOperationsMask:1}});
 const dropJob=await poll(async()=>{const job=await c.evaluate(`chrome.storage.session.get('lastCapture').then(r=>r.lastCapture)`);return job&&job.id!==dropBefore&&['complete','failed'].includes(job.state)?job:null;},20000).catch(error=>{throw new Error('Drag and drop did not save the image: '+error.message);});
 assert.equal(dropJob.state,'complete',JSON.stringify(dropJob));
 assert.ok((dropJob.imported||0)+(dropJob.duplicates||0)>=1,JSON.stringify(dropJob));
 console.log('EXTENSION_DRAG_DROP',JSON.stringify({imported:dropJob.imported,duplicates:dropJob.duplicates}));
 const before=await page.evaluate(`({quick:Number(document.documentElement.getAttribute('data-canvas-quick-save')||0),card:Number(document.documentElement.getAttribute('data-canvas-activity')||0)})`);
 const reinjected=await c.evaluate(`reinjectInto(${tab.id})`);
 assert.equal(reinjected,true,'The scripts could not be placed back into the page.');
 const after=await poll(async()=>page.evaluate(`({quick:Number(document.documentElement.getAttribute('data-canvas-quick-save')||0),card:Number(document.documentElement.getAttribute('data-canvas-activity')||0)})`),15000).catch(()=>null);
 assert.ok(after&&after.quick>before.quick,'The page did not receive the quick save script again.');
 assert.ok(after&&after.card>before.card,'The page did not receive the file that draws the capture card.');
 const hasCard=await page.evaluate(`Number(document.documentElement.getAttribute('data-canvas-activity')||0)>0?1:0`);
 assert.equal(hasCard,1,'The page is missing the file that draws the capture card.');
 console.log('EXTENSION_REINJECT_AFTER_RELOAD',JSON.stringify({before,after}));
 await c.evaluate(`chrome.tabs.update(${tab.id},{active:true})`);
 await page.evaluate("document.body.style.minWidth='300vw';window.scrollTo(0,0)");
 const priorAssets=lib.list().length;
 await c.evaluate(`globalThis.captureOutcome=fullPage(${JSON.stringify(tab)}).then(()=> 'saved',error=>error.message);true`);
 await poll(()=>page.evaluate('scrollX>0'));
 const other=await c.evaluate("chrome.tabs.create({url:'about:blank',active:true})");
 const outcome=await c.evaluate('captureOutcome');
 assert.match(outcome,/Page changed during capture/);
 assert.equal(lib.list().length,priorAssets);
 assert.equal(await page.evaluate('scrollX'),0);
 await c.evaluate(`chrome.tabs.remove(${other.id})`);
 console.log('EXTENSION_INTERRUPTED_CAPTURE_OK');
 console.log('EXTENSION_BROWSER_OK',JSON.stringify({assets:lib.list().length,profile:temporary}));
})().catch(error=>{console.error('EXTENSION_BROWSER_FAILED',error.message);console.error('Test logs:',temporary);process.exitCode=1;}).finally(async()=>{for(const c of clients)c.socket.close();browser?.kill('SIGTERM');await bridge?.close();if(server)await new Promise(resolve=>server.close(resolve));lib?.close();});

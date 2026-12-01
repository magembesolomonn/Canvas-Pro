importScripts('capture-core.js','collection-filter.js','region.js','activity.js','social-core.js');
const HOST='com.canvaspro.capture';
function native(message){return new Promise((resolve,reject)=>chrome.runtime.sendNativeMessage(HOST,{version:1,...message},response=>{const error=chrome.runtime.lastError;if(error){
 const detail=error.message||'';
 const message=/not found|not registered/i.test(detail)?'Open the latest Canvas Pro from Applications once to register browser capture, then reload this extension.':
 /forbidden|access.*denied/i.test(detail)?'This browser blocked the Canvas Pro connection. Reload Canvas Pro Capture from its original folder.':
 'The browser could not start the Canvas Pro connection. Open Canvas Pro from Applications and try again.';
 return reject(new Error(message));
}if(!response?.ok)return reject(new Error(response?.error||'Canvas Pro did not respond.'));resolve(response);}));}
async function badge(text,error=false){await chrome.action.setBadgeText({text});await chrome.action.setBadgeBackgroundColor({color:error?'#a24949':'#3478d5'});}
async function rememberTab(tabId){
  if(!Number.isInteger(tabId))return;
  try{
    const key='usedTabs',all=(await chrome.storage.session.get(key))[key]||[];
    if(all.includes(tabId))return;
    await chrome.storage.session.set({[key]:[...all,tabId].slice(-200)});
  }catch{}
}
async function progress(value,tabId){
 await chrome.storage.session.set({lastCapture:value});
 for(const id of new Set((Array.isArray(tabId)?tabId:[tabId]).filter(Boolean))){
  try{await chrome.tabs.sendMessage(id,{type:'capture-activity',job:value});continue;}catch{}
  try{await chrome.scripting.executeScript({target:{tabId:id},func:canvasCaptureActivity,args:[value]});}catch{ }
 }
}
async function inlineCopy(url){
 try{
   const res=await fetch(url,{credentials:'omit'});
   if(!res.ok) return '';
   const length=Number(res.headers.get('content-length')||0);
   if(length&&length>3*1024*1024) return '';
   const blob=await res.blob();
   if(!/^image\//i.test(blob.type||'')) return '';
   const bitmap=await createImageBitmap(blob);
   const scale=Math.min(1,160/Math.max(bitmap.width,bitmap.height));
   const canvas=new OffscreenCanvas(Math.max(1,Math.round(bitmap.width*scale)),Math.max(1,Math.round(bitmap.height*scale)));
   canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
   bitmap.close();
   const bytes=new Uint8Array(await (await canvas.convertToBlob({type:'image/jpeg',quality:.82})).arrayBuffer());
   let binary=''; for(let i=0;i<bytes.length;i+=0x8000) binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
   return 'data:image/jpeg;base64,'+btoa(binary);
 }catch{return '';}
}
async function captureThumbnail(item){
 if(item.thumbnail&&/^data:image\//i.test(item.thumbnail)) return {url:'',data:item.thumbnail.length<400000?item.thumbnail:''};
 const url=item.poster||item.previewImage||(item.kind==='image'?item.mediaUrl:'');
 if(url&&/^data:image\//i.test(url)) return {url:'',data:url.length<300000?url:''};
 if(url&&/^https?:\/\//i.test(url)) return {url,data:await inlineCopy(url)};
 if(item.dataUrl&&['image','screenshot'].includes(item.kind)){
   if(item.dataUrl.length<300000) return {url:'',data:item.dataUrl};
   try{
     const bitmap=await createImageBitmap(await (await fetch(item.dataUrl)).blob());
     const scale=Math.min(1,160/Math.max(bitmap.width,bitmap.height));
     const canvas=new OffscreenCanvas(Math.max(1,Math.round(bitmap.width*scale)),Math.max(1,Math.round(bitmap.height*scale)));
     canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
     bitmap.close();
     const bytes=new Uint8Array(await (await canvas.convertToBlob({type:'image/jpeg',quality:.82})).arrayBuffer());
     let binary=''; for(let i=0;i<bytes.length;i+=0x8000) binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
     return {url:'',data:'data:image/jpeg;base64,'+btoa(binary)};
   }catch{return {url:'',data:''};}
 }
 return {url:'',data:''};
}
async function sendCapture(items,folder,tabId,notice='',activityId){
 if(!items?.length)throw new Error('No items selected.');
  await rememberTab(tabId);
 const id=activityId||crypto.randomUUID(),title=items.length===1?items[0].title:items.length+' captures';
 const previews=await Promise.all(items.map(async item=>{const thumb=await captureThumbnail(item);return {title:item.title,kind:item.kind,thumbnail:thumb.url||'',thumbnailData:thumb.data||'',mediaUrl:item.kind==='image'?item.mediaUrl:'',poster:item.poster||''};}));
 let latest={id,title,kind:items[0].kind,state:'queued',total:items.length,done:0,notice,items:previews};
 await progress(latest,tabId);await badge('…');
 try{const options=await chrome.storage.local.get('folder');const result=await native({op:'capture',items,folder:folder??options.folder??''});
 if(!result?.jobId)throw new Error('Canvas Pro did not accept the capture.');
 let pollDelay=250;
  for(let attempt=0;attempt<1200;attempt++){const {job}=await native({op:'status',jobId:result.jobId});latest={...job,jobId:job.id,id,title,kind:items[0].kind,notice,items:previews.map((item,index)=>({...item,state:job.results?.[index]?.state||(index===(job.done||0)?job.phase||'saving':'queued'),error:job.results?.[index]?.error||''}))};await progress(latest,tabId);if(['complete','failed'].includes(job.state)){await badge(job.errors.length?'!':String(job.imported+job.duplicates),!!job.errors.length);return job;}await new Promise(resolve=>setTimeout(resolve,pollDelay));pollDelay=Math.min(2000,Math.round(pollDelay*1.15));}
 throw new Error('Capture is taking longer than expected. Check Canvas Pro.');
 }catch(error){await badge('!',true);await progress({...latest,state:'failed',errors:[error.message]},tabId);throw error;}
}
async function inspect(tabId,mode,source='',frameId){
 const target={tabId};if(Number.isInteger(frameId))target.frameIds=[frameId];else if(['discover','videos'].includes(mode))target.allFrames=true;
 const results=await chrome.scripting.executeScript({target,func:CaptureCore.inspectPage,args:[mode,source]});
 if(['discover','videos'].includes(mode)){const main=results.find(r=>r.frameId===0)?.result||results[0]?.result;if(!main)throw new Error('No accessible page content');return {base:main.base,items:results.flatMap(r=>r.result?.items||[]).slice(0,500)};}return results[0]?.result;
}
async function tabFor(id){const tab=id?await chrome.tabs.get(id):(await chrome.tabs.query({active:true,currentWindow:true}))[0];if(!tab)throw new Error('Open a web page first.');return tab;}
async function baseFor(tab,frameId,source){try{return await inspect(tab.id,'media',source,frameId);}catch{return {pageUrl:tab.url,pageTitle:tab.title,title:tab.title};}}
async function screenshot(tab,rect){const [active]=await chrome.tabs.query({active:true,windowId:tab.windowId});if(active?.id!==tab.id)throw new Error('Return to the page you want to capture and try again.');try{await chrome.scripting.executeScript({target:{tabId:tab.id},func:async()=>{document.querySelector('[data-canvas-capture-activity]')?.remove();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));}});}catch{}let dataUrl=await chrome.tabs.captureVisibleTab(tab.windowId,{format:'png'});let width,height;if(rect){const bitmap=await createImageBitmap(await(await fetch(dataUrl)).blob());const sx=bitmap.width/rect.viewportWidth,sy=bitmap.height/rect.viewportHeight;width=Math.max(1,Math.round(rect.width*sx));height=Math.max(1,Math.round(rect.height*sy));const canvas=new OffscreenCanvas(width,height);canvas.getContext('2d').drawImage(bitmap,Math.round(rect.x*sx),Math.round(rect.y*sy),width,height,0,0,width,height);bitmap.close();const buffer=new Uint8Array(await(await canvas.convertToBlob({type:'image/png'})).arrayBuffer());let binary='';for(let i=0;i<buffer.length;i+=32768)binary+=String.fromCharCode(...buffer.subarray(i,i+32768));dataUrl='data:image/png;base64,'+btoa(binary);}return sendCapture([{kind:'screenshot',title:(tab.title||'Web page')+' screenshot',pageTitle:tab.title,pageUrl:tab.url,dataUrl,...(width?{width,height}:{})}],undefined,tab.id);}
async function region(tab){const token=crypto.randomUUID(),records=pruneRegionRecords((await chrome.storage.session.get('regions')).regions||{});records[token]={tabId:tab.id,url:tab.url,expires:Date.now()+120000};await chrome.storage.session.set({regions:records});await chrome.scripting.executeScript({target:{tabId:tab.id},func:canvasSelectRegion,args:[token]});return {selecting:true};}
async function collect(tab,mode='images',frameId){
 if(!chrome.sidePanel)throw Error('This browser does not support the capture side panel. Use a current Chrome version.');
 let result;try{result=await inspect(tab.id,mode==='images'?'discover':'videos','',frameId);}catch(error){throw new Error('This page does not allow media inspection. '+error.message);}
 const {base}=result;const watched=(await chrome.storage.session.get('media-watch:'+tab.id))['media-watch:'+tab.id];const combined=[...result.items,...(watched?.expires>Date.now()?watched.items.map(item=>({...base,...item})):[])];const seen=new Set();const items=combined.filter(item=>{if(!matchesCollectionMode(item,mode))return false;const key=item.mediaUrl||item.dataUrl;if(seen.has(key))return false;seen.add(key);return true;});
 const id=crypto.randomUUID();const all=await chrome.storage.session.get(null);const expired=Object.keys(all).filter(key=>key.startsWith('collection:')&&Date.now()-all[key].created>3600000);if(expired.length)await chrome.storage.session.remove(expired);
 await chrome.storage.session.set({['collection:'+id]:{base,items,tabId:tab.id,mode,created:Date.now()}});await chrome.storage.session.set({['activeCollection:'+tab.windowId]:id});return {count:items.length};
}
async function fullPage(tab){
  let interrupted=false;
  const activated=info=>{if(info.windowId===tab.windowId&&info.tabId!==tab.id)interrupted=true;};
  const updated=(id,change)=>{if(id===tab.id&&(change.url||change.status==='loading'))interrupted=true;};
  const check=async()=>{
    const [active]=await chrome.tabs.query({active:true,windowId:tab.windowId});
    if(interrupted||active?.id!==tab.id||active.url!==tab.url)throw Error('Page changed during capture. Return to the page and try again.');
  };
  chrome.tabs.onActivated.addListener(activated);
  chrome.tabs.onUpdated.addListener(updated);
  let canvas,partialLabel='',restore;
  try{
    await check();
    const [frame]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>{
      const root=document.documentElement;
      return {width:Math.max(root.scrollWidth,document.body?.scrollWidth||0,innerWidth),
        height:Math.max(root.scrollHeight,document.body?.scrollHeight||0,innerHeight),
        vw:innerWidth,vh:innerHeight,dx:root.clientWidth||innerWidth,dy:root.clientHeight||innerHeight,x:scrollX,y:scrollY};
    }});
    const target={tabId:tab.id,documentIds:[frame.documentId]};
    const {width,height:originalHeight,vw,vh,dx,dy,x,y}=frame.result;
    const height=Math.min(originalHeight,16000);
    if(height<originalHeight)partialLabel=`Partial page (first ${height} of ${originalHeight} px)`;
    const scroll=(left,top)=>chrome.scripting.executeScript({target,func:(left,top)=>{
      window.scrollTo({left,top,behavior:'instant'});
      return {x:scrollX,y:scrollY};
    },args:[left,top]});
    restore=()=>scroll(x,y);
    const offsets=(length,step)=>{
      const values=[0];
      while(values.at(-1)+step<length)values.push(Math.min(values.at(-1)+step,length-step));
      return values;
    };
    let ctx;
    for(const top of offsets(height,dy))for(const left of offsets(width,dx)){
      const [position]=await scroll(left,top);
      await new Promise(resolve=>setTimeout(resolve,canvas?550:180));
      await check();
      const url=await chrome.tabs.captureVisibleTab(tab.windowId,{format:'png'});
      await check();
      const bitmap=await createImageBitmap(await (await fetch(url)).blob());
      try{
        const sx=bitmap.width/vw,sy=bitmap.height/vh;
        if(!canvas){
          canvas=new OffscreenCanvas(Math.round(width*sx),Math.round(height*sy));
          ctx=canvas.getContext('2d');
        }
        ctx.drawImage(bitmap,Math.round(position.result.x*sx),Math.round(position.result.y*sy));
      }finally{bitmap.close();}
    }
    await check();
  }finally{
    chrome.tabs.onActivated.removeListener(activated);
    chrome.tabs.onUpdated.removeListener(updated);
    if(restore)await restore().catch(()=>{});
  }
  if(!canvas)throw new Error('Could not capture this page.');
  const buffer=new Uint8Array(await (await canvas.convertToBlob({type:'image/png'})).arrayBuffer());
  const outWidth=canvas.width,outHeight=canvas.height;
  canvas=null;
  let binary='';for(let i=0;i<buffer.length;i+=32768)binary+=String.fromCharCode(...buffer.subarray(i,i+32768));
  const job=await sendCapture([{kind:'screenshot',title:(tab.title||'Web page')+' '+(partialLabel||'full page'),pageTitle:tab.title,pageUrl:tab.url,dataUrl:'data:image/png;base64,'+btoa(binary),width:outWidth,height:outHeight}],undefined,tab.id);
  return {...job,partialLabel};
}

async function runAction(action,tabId){const tab=await tabFor(tabId);if(action==='viewport')return screenshot(tab);if(action==='region')return region(tab);if(action==='fullpage')return fullPage(tab);if(action==='collect')return collect(tab);if(action==='videos')return collect(tab,'videos');if(action==='content')return sendCapture([await inspect(tab.id,'content')],undefined,tab.id);if(action==='bookmark')return sendCapture([{...await inspect(tab.id,'media'),kind:'bookmark'}],undefined,tab.id);throw new Error('Unknown capture action');}
chrome.runtime.onInstalled.addListener(()=>{chrome.contextMenus.removeAll(()=>{
 chrome.contextMenus.create({id:'instagram-media',title:'Save Instagram media to Canvas Pro',contexts:['page','link'],documentUrlPatterns:['https://*.instagram.com/*']});
 for(const [id,title,contexts]of [['save-image','Save Image to Canvas Pro...',['image','video']],['video','Download video to Canvas Pro',['video']],['audio','Save audio to Canvas Pro',['audio']],['link','Save link to Canvas Pro',['link']],['selection','Save selected text to Canvas Pro',['selection']],['content','Save page content to Canvas Pro',['page']],['viewport','Capture visible page to Canvas Pro',['page']],['region','Capture an area to Canvas Pro',['page']],['fullpage','Capture full page to Canvas Pro',['page']],['collect','Collect images with Canvas Pro',['page']],['videos','Find videos with Canvas Pro',['page','video']]])chrome.contextMenus.create({id,title,contexts,documentUrlPatterns:['http://*/*','https://*/*']});});reinjectQuickSave();});
const PAGE_SCRIPTS=['social-core.js','activity.js','quick-save.js'];
async function reinjectInto(tabId){
 if(!Number.isInteger(tabId)) return false;
 try{await chrome.scripting.executeScript({target:{tabId},files:PAGE_SCRIPTS});return true;}catch{return false;}
}
async function reinjectQuickSave(){
 let ids=[];try{ids=(await chrome.storage.session.get('usedTabs')).usedTabs||[];}catch{return;}
 if(!ids.length)return;
 for(const tabId of ids){
  let tab;try{tab=await chrome.tabs.get(tabId);}catch{continue;}
  const url=String(tab?.url||tab?.pendingUrl||'');
  if(!/^https?:\/\//i.test(url))continue;
  if(/^https?:\/\/(?:[a-z0-9-]+\.)*(?:chrome|edge|devtools|chrome-extension|about|view-source)\b/i.test(url))continue;
  await reinjectInto(tab.id);
 }
}
if(chrome.runtime.onStartup)chrome.runtime.onStartup.addListener(()=>{reinjectQuickSave();});
async function refreshStalePages(){
 try{
  const now=Date.now();
  const since=(await chrome.storage.session.get('reinjected-at'))['reinjected-at']||0;
  if(now-since<300000)return;
  await chrome.storage.session.set({'reinjected-at':now});
  await reinjectQuickSave();
 }catch{}
}
refreshStalePages();
function youtubeWatchURL(value){
 try{const u=new URL(value);if(u.hostname==='youtu.be'){const id=u.pathname.slice(1).split('/')[0];return id?'https://www.youtube.com/watch?v='+id:'';}if(!/(^|\.)youtube\.com$/i.test(u.hostname))return '';if(u.pathname==='/watch'&&u.searchParams.get('v'))return 'https://www.youtube.com/watch?v='+u.searchParams.get('v');const m=u.pathname.match(/^\/(shorts|live|embed)\/([^/?#]+)/);return m?'https://www.youtube.com/watch?v='+m[2]:'';}catch{return '';}
}
function extractableVideoURL(value){
 try{
  const u=new URL(value), h=u.hostname.toLowerCase();
  const yt=youtubeWatchURL(value); if(yt) return yt;
  if(/(^|\.)reddit\.com$/i.test(h)||h==='v.redd.it'||h==='redd.it'){ if(/\/comments\/[a-z0-9]+/i.test(u.pathname)||h==='v.redd.it'){u.hash='';u.search=h==='v.redd.it'?u.search:'';return u.href;} }
  if(/(^|\.)facebook\.com$/i.test(h)||h==='fb.watch'||h==='fb.com'||/(^|\.)fb\.com$/i.test(h)){u.hash='';return u.href;}
  return '';
 }catch{return '';}
}
async function captureInstagramMedia(item,tab){
 if(!item)throw new Error('Right-click directly on the Instagram photo or video you want to save.');
 if(item.kind==='video'&&!item.mediaUrl){
  const source=CanvasSocialCore.postPermalink(item.pageUrl,'instagram.com');
  if(!source)throw new Error('Open the Instagram post directly and try saving the video again.');
  const result=await native({op:'instagram-video',pageUrl:source,poster:item.poster});
  if(!result?.item?.mediaUrl)throw new Error('Instagram did not expose a downloadable video for this post.');
  item={...item,mediaUrl:result.item.mediaUrl,poster:result.item.poster||item.poster};
 }
 return sendCapture([item],undefined,tab.id);
}

async function captureContext(info,tab){
 const source=info.frameUrl||info.pageUrl||tab?.url;
 const instagram=CanvasSocialCore.platformFor(source)==='instagram.com';
 const instagramMedia=instagram&&['instagram-media','save-image','video'].includes(info.menuItemId);
 const blobVideo=info.menuItemId==='video'&&info.srcUrl?.startsWith('blob:');
 if(info.menuItemId==='save-image'||blobVideo||instagramMedia){
  const item=await chrome.tabs.sendMessage(tab.id,{type:'focused-media'},{frameId:info.frameId??0}).catch(()=>null);
  if(info.menuItemId==='save-image'&&item?.kind==='video'){
   const cover=info.mediaType==='image'?info.srcUrl:item.poster;
   if(!cover)throw new Error('This player has no separate cover image. Use Download video or open the original page.');
   const base=await baseFor(tab,info.frameId,cover);
   return sendCapture([{...base,pageUrl:item.pageUrl||base.pageUrl,kind:'image',mediaUrl:cover,poster:cover}],undefined,tab.id);
  }
  if(instagramMedia){
   const requestedKind=info.menuItemId==='video'||info.mediaType==='video'?'video':'image';
   if(item&&(info.menuItemId==='instagram-media'||item.kind===requestedKind))return captureInstagramMedia(item,tab);
   if(!info.srcUrl)throw new Error('Right-click directly on the Instagram photo or video you want to save.');
   const base=await baseFor(tab,info.frameId,info.srcUrl),url=info.srcUrl;
   const media=/^data:image\//i.test(url)?{dataUrl:url}:CanvasSocialCore.direct(url)?{mediaUrl:url}:{};
   if(requestedKind==='image'&&!media.mediaUrl&&!media.dataUrl)throw new Error('Instagram did not expose a downloadable image.');
   return captureInstagramMedia({...base,kind:requestedKind,...media},tab);
  }
  if(item?.mediaUrl||item?.dataUrl)return sendCapture([item],undefined,tab.id);
  const extractable=info.menuItemId==='video'&&extractableVideoURL(tab?.url||item?.pageUrl||'');
  if(extractable){
   const base=await baseFor(tab,info.frameId,extractable);
   return sendCapture([{...base,kind:'video',mediaUrl:extractable,pageUrl:extractable,title:item?.title||base.pageTitle||base.title,poster:item?.poster||'',width:item?.width||0,height:item?.height||0}],undefined,tab.id);
  }
  if(item?.kind==='video')throw new Error('This player streams its video and exposes no downloadable file. Save the cover image, or use Find videos.');
  if(info.menuItemId==='save-image'&&info.srcUrl){
   const base=await baseFor(tab,info.frameId,info.srcUrl);
   const kind=info.mediaType==='video'?'video':'image';
   return sendCapture([{...base,kind,...(info.srcUrl.startsWith('data:')?{dataUrl:info.srcUrl}:{mediaUrl:info.srcUrl})}],undefined,tab.id);
  }
  throw new Error('Right-click directly on the image or video you want to save.');
 }
if(['viewport','region','fullpage','collect','content','videos'].includes(info.menuItemId))return runAction(info.menuItemId,tab.id);const base=await baseFor(tab,info.frameId,info.srcUrl);if(info.menuItemId==='selection')return sendCapture([{...base,kind:'content',selection:true,title:base.pageTitle+' — selection',text:info.selectionText||''}],undefined,tab.id);if(info.menuItemId==='link')return sendCapture([{...base,kind:'bookmark',book:false,pageUrl:info.linkUrl,title:info.linkUrl,previewImage:'',siteIcon:''}],undefined,tab.id);const extractableVideo=['video','audio'].includes(info.menuItemId)&&extractableVideoURL(tab?.url||'');if(extractableVideo){return sendCapture([{...base,kind:'video',mediaUrl:extractableVideo,pageUrl:extractableVideo}],undefined,tab.id);}if(['video','audio'].includes(info.menuItemId)&&(!info.srcUrl||info.srcUrl.startsWith('blob:')))return collect(tab,'videos',info.frameId);return sendCapture([{...base,kind:info.menuItemId,...(info.srcUrl?.startsWith('data:image/')?{dataUrl:info.srcUrl}:{mediaUrl:info.srcUrl})}],undefined,tab.id);}
chrome.contextMenus.onClicked.addListener((info,tab)=>{if(['collect','videos'].includes(info.menuItemId)&&tab?.id&&chrome.sidePanel)chrome.sidePanel.open({tabId:tab.id}).catch(()=>{});captureContext(info,tab).catch(async error=>{await badge('!',true);await progress({id:crypto.randomUUID(),state:'failed',errors:[error.message]},tab?.id);});});
chrome.commands.onCommand.addListener(command=>runAction(command==='capture-area'?'region':'viewport').catch(async e=>{await badge('!',true);await progress({state:'failed',errors:[e.message]});}));
function captureQuickMedia(item={},sender){
 if(!sender.tab?.id)throw new Error('Open a web page first.');
 const kind=item.kind==='video'?'video':'image';
 const instagram=CanvasSocialCore.platformFor(sender.url)==='instagram.com';
 const url=String(item.mediaUrl||item.dataUrl||item.url||'');
 if(!/^(https?:|data:image\/)/i.test(url)&&!(instagram&&kind==='video'&&!url))throw new Error('This item cannot be saved directly.');
 const payload={
  kind,pageUrl:String(item.pageUrl||sender.tab.url||''),pageTitle:String(item.pageTitle||sender.tab.title||''),
  title:String(item.title||sender.tab.title||'Saved media').slice(0,160),alt:String(item.alt||''),
  width:Number(item.width)||0,height:Number(item.height)||0,duration:Number(item.duration)||0,
  poster:String(item.poster||''),thumbnail:String(item.thumbnail||'')
 };
 if(url.startsWith('data:'))payload.dataUrl=url;
 else if(url)payload.mediaUrl=url;
 if(instagram&&kind==='video'&&item.audioUrl)payload.audioUrl=String(item.audioUrl);
 return instagram?captureInstagramMedia(payload,sender.tab):sendCapture([payload],undefined,sender.tab.id);
}

chrome.runtime.onMessage.addListener((message,sender,respond)=>{(async()=>{if(sender.id!==chrome.runtime.id)throw new Error('Invalid capture sender');if(message.type==='social-save'){if(!sender.tab||!CanvasSocialCore.platformFor(sender.url))throw new Error('Post capture is available only on supported platforms.');return captureSocial(message.post,sender.tab);}if(message.type==='social-error'){if(!sender.tab||!CanvasSocialCore.platformFor(sender.url))throw new Error('Invalid social capture');await progress({id:crypto.randomUUID(),state:'failed',title:'Post capture',errors:[String(message.error||'Could not save this post').slice(0,500)]},sender.tab.id);return {};}if(['region-result','cancel-region'].includes(message.type)){const records=pruneRegionRecords((await chrome.storage.session.get('regions')).regions||{}),record=records[message.token];if(!record||record.tabId!==sender.tab?.id||record.expires<Date.now())throw new Error('This capture selection expired. Try again.');delete records[message.token];await chrome.storage.session.set({regions:records});if(message.type==='cancel-region')return {cancelled:true};const rect=message.rect;if(!rect||Object.values(rect).some(n=>!Number.isFinite(n))||rect.x<0||rect.y<0||rect.width<1||rect.height<1||rect.x+rect.width>rect.viewportWidth+1||rect.y+rect.height>rect.viewportHeight+1)throw new Error('Invalid screenshot region');return screenshot(await tabFor(record.tabId),rect);}
if(message.type==='reinject-quick-save'){const tabId=Number(message.tabId);if(Number.isInteger(tabId))await reinjectInto(tabId);else await reinjectQuickSave();return {reinjected:true};}if(message.type==='quick-save')return captureQuickMedia(message.item,sender);
if(!sender.url?.startsWith(chrome.runtime.getURL('')))throw new Error('Capture must be initiated from Canvas Pro.');if(message.type==='reveal-capture')return native({op:'reveal',jobId:message.jobId});if(message.type==='watch-media'){const tab=await tabFor(message.tabId);if(!await chrome.permissions.contains({origins:['http://*/*','https://*/*']}))throw new Error('Allow media scanning in the browser first.');await rehydrateWatchedTabs();watchedMediaTabs.add(tab.id);syncMediaListener();await chrome.storage.session.set({['media-watch:'+tab.id]:{expires:Date.now()+1800000,items:[]}});return {watching:true};}if(message.type==='ping')return native({op:'ping'});if(message.type==='action')return runAction(message.action,message.tabId);if(message.type==='save-batch'){const record=(await chrome.storage.session.get('collection:'+message.collectionId))['collection:'+message.collectionId];if(!record||!Array.isArray(message.indices)||!message.indices.length||message.indices.length>100)throw new Error('Choose up to 100 images.');const items=[...new Set(message.indices)].map(i=>record.items[i]);if(items.some(item=>!item))throw new Error('Invalid image selection');return sendCapture(items,message.folder,[record.tabId,sender.tab?.id]);}throw new Error('Unknown message');})().then(result=>respond({ok:true,result}),async error=>{respond({ok:false,error:error.message});});return true;});

const watchedMediaTabs=new Set();
const mediaWrites=new Map();
let mediaListenerActive=false;
function pruneRegionRecords(records){
 const now=Date.now();
 for(const key of Object.keys(records||{}))if(records[key].expires<Date.now())delete records[key];
 return records;
}
async function rehydrateWatchedTabs(){
 try{
  const all=await chrome.storage.session.get(null);
  const now=Date.now();
  let changed=false;
  for(const [key,value] of Object.entries(all||{})){
   if(!key.startsWith('media-watch:')) continue;
   const tabId=Number(key.slice('media-watch:'.length));
   if(!Number.isInteger(tabId)||!value||value.expires<=now){
    delete all[key];
    await chrome.storage.session.remove(key);
    changed=true;
    continue;
   }
   watchedMediaTabs.add(tabId);
  }
  syncMediaListener();
 }catch{}
}
function onMediaHeaders(details){
 if(details.tabId<0||details.statusCode<200||details.statusCode>=400||!watchedMediaTabs.has(details.tabId))return;
 const type=details.responseHeaders?.find(h=>h.name.toLowerCase()==='content-type')?.value?.split(';')[0].toLowerCase();
 if(!/^(video\/(mp4|webm|quicktime|x-m4v|3gpp)|image\/(gif|apng))$/.test(type||''))return;
 const key='media-watch:'+details.tabId;
 const pending=(mediaWrites.get(key)||Promise.resolve()).catch(()=>{}).then(async()=>{
  const record=(await chrome.storage.session.get(key))[key];if(!record||record.expires<Date.now()){watchedMediaTabs.delete(details.tabId);syncMediaListener();return;}
  if(!record.items.some(i=>i.mediaUrl===details.url)){record.items.push({kind:type.startsWith('video/')?'video':'image',mediaUrl:details.url,title:new URL(details.url).pathname.split('/').pop()||'Discovered media'});record.items=record.items.slice(-150);await chrome.storage.session.set({[key]:record});}
 });mediaWrites.set(key,pending);pending.finally(()=>{if(mediaWrites.get(key)===pending)mediaWrites.delete(key);}).catch(()=>{});
}
function syncMediaListener(){
 const need=watchedMediaTabs.size>0;
 if(need&&!mediaListenerActive){chrome.webRequest.onHeadersReceived.addListener(onMediaHeaders,{urls:['http://*/*','https://*/*']},['responseHeaders']);mediaListenerActive=true;}
 else if(!need&&mediaListenerActive){try{chrome.webRequest.onHeadersReceived.removeListener(onMediaHeaders);}catch{}mediaListenerActive=false;}
}
chrome.tabs.onRemoved.addListener(tabId=>{watchedMediaTabs.delete(tabId);syncMediaListener();chrome.storage.session.remove('media-watch:'+tabId);});
chrome.tabs.onUpdated.addListener((tabId,change)=>{if(change.url){watchedMediaTabs.delete(tabId);syncMediaListener();chrome.storage.session.remove('media-watch:'+tabId);}});
rehydrateWatchedTabs();

async function publicText(url){
 const response=await fetch(url,{credentials:'omit',signal:AbortSignal.timeout(15000)});if(!response.ok)throw new Error('The platform did not expose this post’s public media ('+response.status+').');
 const reader=response.body.getReader(),chunks=[];let size=0;try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2*1024*1024)throw new Error('Post metadata is too large.');chunks.push(value);}}finally{await reader.cancel();}const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}return new TextDecoder().decode(bytes);
}
async function publicJSON(url){return JSON.parse(await publicText(url));}
async function captureSocial(post,tab){
 const platform=CanvasSocialCore.platformFor(tab.url),source=post?.permalink;if(!platform||!source||CanvasSocialCore.platformFor(source)!==platform)throw new Error('Could not identify this post. Open it and try again.');
 const base={pageUrl:source,pageTitle:String(tab.title||post.title||'Post'),title:String(post.title||tab.title||'Post').slice(0,160)};let items=(Array.isArray(post.items)?post.items:[]).slice(0,25).filter(i=>['image','video'].includes(i.kind)).map(i=>({...i,...base})),notice='';
 const activityId=crypto.randomUUID();try{await progress({id:activityId,title:base.title,state:'running',phase:'discovering',total:1},tab.id);
 const visibleItems=items.slice();
 try{
 if((platform==='x.com'||platform==='twitter.com')&&!items.some(i=>i.kind==='video')&&(post.hasVideo||!items.length)){
  const id=new URL(source).pathname.match(/\/status\/(\d+)/)?.[1];if(id){const token=((Number(id)/1e15)*Math.PI).toString(36).replace(/(0+|\.)/g,'');const data=await publicJSON('https://cdn.syndication.twimg.com/tweet-result?id='+id+'&token='+token);items=CanvasSocialCore.twitterMedia(data,{...base,description:data.text||'',author:data.user?.name||''});}
 }
 if(platform==='reddit.com'&&(post.hasVideo||/\/comments\/[a-z0-9]+/i.test(new URL(source).pathname))){
  const ru=extractableVideoURL(source)||extractableVideoURL(tab.url);
  if(ru){items=[...items.filter(i=>i.kind!=='video'),{...base,kind:'video',mediaUrl:ru,pageUrl:ru}];notice='';}
 }
 if(platform==='facebook.com'&&post.hasVideo){
  const fu=extractableVideoURL(source)||extractableVideoURL(tab.url);
  if(fu){items=[...items.filter(i=>i.kind!=='video'),{...base,kind:'video',mediaUrl:fu,pageUrl:fu}];notice='';}
 }
 if((platform==='instagram.com'||platform==='pinterest.com')&&!items.some(i=>i.kind==='video')&&post.hasVideo){const html=await publicText(source);const found=[];for(const tag of html.matchAll(/<meta\b[^>]*>/gi)){if(!/(?:og:video(?::url|:secure_url)?|twitter:player:stream)["']/i.test(tag[0]))continue;const value=tag[0].match(/content\s*=\s*["']([^"']+)["']/i)?.[1];if(value)found.push(value.replaceAll('&amp;','&'));}items.push(...[...new Set(found)].slice(0,25).map(mediaUrl=>({...base,kind:'video',mediaUrl})));}
 if(platform==='youtube.com'){
  const yt=youtubeWatchURL(source)||youtubeWatchURL(tab.url);
  if(yt){items=[{...base,kind:'video',mediaUrl:yt,pageUrl:yt}];}
 }
 }catch(error){if(!visibleItems.length&&!String(post.text||'').trim())throw error;}
 const unique=new Map([...visibleItems,...items].map(item=>[item.mediaUrl||item.dataUrl,item]));
 items=[...unique.values()].slice(0,25);
 if(post.hasVideo&&items.length&&!items.some(item=>item.kind==='video')&&!['youtube.com','reddit.com','facebook.com'].includes(platform))notice='Saved available images. This post did not expose a downloadable video.';
 if(!items.length&&String(post.text||'').trim())return await sendCapture([{kind:'bookmark',pageUrl:source,pageTitle:base.pageTitle,title:base.title,description:String(post.text).trim().slice(0,4000),author:String(post.author||'')}],undefined,tab.id,notice,activityId);
 if(!items.length)throw new Error('This post has no public downloadable media exposed. Play the video and try again, or enable deep scan. Private or protected streams may be unavailable.');
 return await sendCapture(items,undefined,tab.id,notice,activityId);
 }catch(error){await progress({id:activityId,title:base.title,state:'failed',errors:[error.message]},tab.id);throw error;}
}

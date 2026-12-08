const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),crypto=require('node:crypto');const{Readable,Transform}=require('node:stream');const{pipeline}=require('node:stream/promises');const{encodeFrame,frameReader}=require('./framing.cjs');
const {execFile}=require('node:child_process'),{promisify}=require('node:util');
const {assertPublicHost}=require('./browser-fetch.cjs');
const {publicFetch}=require('./public-fetch.cjs');
const execute=promisify(execFile);
const extensions={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','image/avif':'avif','image/svg+xml':'svg','image/apng':'png','video/mp4':'mp4','video/x-m4v':'m4v','video/3gpp':'3gp','video/webm':'webm','video/quicktime':'mov','audio/mpeg':'mp3','audio/mp4':'m4a','audio/wav':'wav','audio/ogg':'ogg','audio/flac':'flac','audio/aac':'aac','audio/x-wav':'wav','application/pdf':'pdf'};
function clean(value){let name=String(value||'').replace(/[\x00-\x1f/\\:*?"<>|]/g,' ').trim().slice(0,180)||'Web capture';while(Buffer.byteLength(name)>160)name=Array.from(name).slice(0,-1).join('');return name;}
function webURL(value){const u=new URL(value);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw new Error('This media uses a browser-only or protected stream. Save the page or capture a screenshot instead.');return u.href;}
async function assertFetchable(value,allowPrivate=false){const url=new URL(webURL(value));if(!allowPrivate)await assertPublicHost(url.hostname.replace(/^\[|\]$/g,''));return url.href;}
async function guardedFetch(fetcher,value,allowPrivate,options={}){
  let url=await assertFetchable(value,allowPrivate);
  for(let redirects=0;redirects<=5;redirects++){
    let response;
    try{response=await fetcher(url,{...options,redirect:'manual'});}
    catch(error){
      if(error.message!=='Redirect was cancelled'||options.signal?.aborted)throw error;
      if(allowPrivate&&fetcher!==fetch)return guardedFetch(fetch,url,true,options);
      return publicFetch(url,{...options,timeout:300000});
    }
    const location=response.headers?.get?.('location');
    if([301,302,303,307,308].includes(response.status)&&location){
      await response.body?.cancel?.();
      url=await assertFetchable(new URL(location,url).href,allowPrivate);
      continue;
    }
    return response;
  }
  throw new Error('Too many media redirects.');
}
function instagramTrack(value){
 const url=new URL(webURL(value));
 if(url.protocol!=='https:'||!/(?:^|\.)(?:cdninstagram\.com|fbcdn\.net)$/.test(url.hostname)||!/\.mp4$/i.test(url.pathname))throw new Error('Invalid Instagram media track.');
 return url.href;
}
function captureItem(raw){if(!raw||typeof raw!=='object'||!['image','video','audio','screenshot','content','bookmark'].includes(raw.kind))throw new Error('Unsupported capture type');const item={kind:raw.kind,...(raw.kind==='bookmark'&&raw.book===true?{book:true}:{}),selection:!!raw.selection,title:clean(raw.title),pageTitle:String(raw.pageTitle||raw.title||'').slice(0,500),pageUrl:raw.pageUrl?webURL(raw.pageUrl):'',description:String(raw.description||'').slice(0,4000),author:String(raw.author||'').slice(0,500),alt:String(raw.alt||'').slice(0,1000),capturedAt:new Date().toISOString()};for(const k of ['width','height','duration'])if(Number.isFinite(raw[k])&&raw[k]>0&&raw[k]<1e9)item[k]=raw[k];for(const key of ['previewImage','siteIcon'])if(typeof raw[key]==='string'&&/^https?:\/\//i.test(raw[key]))item[key]=webURL(raw[key]);if(raw.mediaUrl)item.mediaUrl=webURL(raw.mediaUrl);
 if(raw.audioUrl){
   if(item.kind!=='video'||!/(?:^|\.)instagram\.com$/.test(new URL(item.pageUrl).hostname))throw new Error('Separate tracks are supported only for Instagram video.');
   item.mediaUrl=instagramTrack(raw.mediaUrl);
   item.audioUrl=instagramTrack(raw.audioUrl);
 }if(typeof raw.poster==='string'&&/^https?:\/\//i.test(raw.poster))item.poster=webURL(raw.poster);if(raw.kind==='screenshot'||(raw.kind==='image'&&raw.dataUrl)){if(typeof raw.dataUrl!=='string'||!/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(raw.dataUrl)||raw.dataUrl.length>28*1024*1024)throw new Error('Screenshot is too large or has an unsupported format');const data=Buffer.from(raw.dataUrl.split(',')[1],'base64');const type=raw.dataUrl.split(';')[0];if(type.endsWith('png')&&!data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw new Error('Invalid PNG capture');if(type.endsWith('jpeg')&&(data[0]!==255||data[1]!==216))throw new Error('Invalid JPEG capture');if(type.endsWith('gif')&&!['GIF87a','GIF89a'].includes(data.toString('ascii',0,6)))throw new Error('Invalid GIF capture');if(type.endsWith('webp')&&(data.toString('ascii',0,4)!=='RIFF'||data.toString('ascii',8,12)!=='WEBP'))throw new Error('Invalid WebP capture');item.dataUrl=raw.dataUrl;}if(raw.kind==='content'){if(typeof raw.text!=='string'||raw.text.length>2*1024*1024)throw new Error('This page is too large to capture as text');item.text=raw.text;}if(['image','video','audio'].includes(raw.kind)&&!item.mediaUrl&&!item.dataUrl)throw new Error('No downloadable media URL was found. Capture a screenshot or save the page instead.');return item;}
class CaptureBridge {
 constructor({library,directory,fetcher,onChange,onStatus,onReveal,videoDownloader,allowPrivateCapture=false}){Object.assign(this,{library,directory,fetcher,onChange,onStatus,onReveal,videoDownloader,allowPrivateCapture});this.jobs=new Map();this.queue=[];this.active=false;this.server=null;this.sockets=new Set();this.controllers=new Set();this.closing=false;this.drainWaiters=[];}
 async start(){await fs.promises.mkdir(this.directory,{recursive:true,mode:0o700});const windows=process.platform==='win32';
 this.socketPath=windows?String.raw`\\.\pipe\canvas-pro-`+crypto.randomUUID():path.join(this.directory,'capture.sock');
 if(!windows){
  if(Buffer.byteLength(this.socketPath)>100)throw new Error('Browser bridge path is too long');
  try{await fs.promises.unlink(this.socketPath);}catch(e){if(e.code!=='ENOENT')throw e;}
 }
 this.server=net.createServer(socket=>{this.sockets.add(socket);socket.once('close',()=>this.sockets.delete(socket));socket.setTimeout(15000,()=>socket.destroy());let handled=false;socket.on('error',()=>{});socket.on('data',frameReader(request=>{if(handled)return;handled=true;socket.setTimeout(0);Promise.resolve().then(()=>this.handle(request)).then(result=>socket.end(encodeFrame({ok:true,...result})),e=>socket.end(encodeFrame({ok:false,error:e.message})));},e=>socket.end(encodeFrame({ok:false,error:e.message}))));});await new Promise((resolve,reject)=>{this.server.once('error',reject);this.server.listen(this.socketPath,resolve);});if(windows){
  const record=path.join(this.directory,'active-pipe');
  const temp=record+'.'+process.pid;
  await fs.promises.writeFile(temp,this.socketPath);
  await fs.promises.rename(temp,record);
 }else await fs.promises.chmod(this.socketPath,0o600);}
 handle(request){if(this.closing)throw new Error('Canvas Pro is closing.');if(!request||request.version!==1)throw new Error('Please update the Canvas Pro extension.');if(request.op==='ping')return {name:'Canvas Pro',version:require('../package.json').version,folders:this.library.folders()};if(request.op==='instagram-video'){
  return require('./instagram-video.cjs').resolveInstagramVideo(request.pageUrl,request.poster).then(item=>({item}));
 }if(request.op==='reveal'){
   const id=this.jobs.get(request.jobId)?.results.find(result=>result.id)?.id;
   if(!id||!this.onReveal)throw Error('This capture is unavailable. Open your library to find it.');
   return this.onReveal(id);
 }if(request.op==='status'){const job=this.jobs.get(request.jobId);if(!job)throw new Error('This capture session ended. Please capture again.');return {job:this.publicJob(job)};}if(request.op!=='capture')throw new Error('Unknown capture request');if(this.queue.length>=10)throw new Error('Capture queue is full. Wait for the current captures to finish.');if(!Array.isArray(request.items)||request.items.length<1||request.items.length>100)throw new Error('Choose between 1 and 100 items.');const items=request.items.map(captureItem),folder=String(request.folder||'').slice(0,120)||null;if(folder&&!this.library.folders().includes(folder))throw new Error('That collection no longer exists. Choose another.');const job={id:crypto.randomUUID(),state:'queued',total:items.length,done:0,imported:0,duplicates:0,errors:[],results:[],ids:[],items,folder,folderId:folder?this.library.folderRecords?.().find(f=>f.name===folder)?.id:null,bytes:0};this.jobs.set(job.id,job);this.queue.push(job);this.pump();for(const [id,j]of this.jobs)if(this.jobs.size>50&&['complete','failed'].includes(j.state))this.jobs.delete(id);return {jobId:job.id,total:job.total};}
 publicJob(j){return {id:j.id,state:j.state,total:j.total,done:j.done,imported:j.imported,duplicates:j.duplicates,errors:j.errors.slice(0,20),bytes:j.bytes,currentTitle:j.currentTitle||'',currentBytes:j.currentBytes||0,currentTotal:j.currentTotal||0,currentPercent:j.currentPercent||0,phase:j.phase||'queued',results:j.results||[]};}
 status(job){this.onStatus?.(this.publicJob(job));}
 async pump(){if(this.active||this.closing)return;const job=this.queue.shift();if(!job)return;this.active=true;job.state='running';this.status(job);let reported=0;const notify=()=>{const ids=job.ids.slice(reported);reported=job.ids.length;if(ids.length)this.onChange?.(ids);};try{for(const item of job.items){if(this.closing)break;try{job.currentTitle=item.title;job.currentBytes=0;job.currentTotal=0;job.phase='downloading';this.status(job);const result=await this.save(item,job);if(result.imported)job.imported++;else job.duplicates++;job.ids.push(result.imported||result.duplicate);job.results.push({title:item.title,id:result.imported||result.duplicate,state:result.imported?'saved':'duplicate'});}catch(e){job.errors.push(item.title+': '+e.message);job.results.push({title:item.title,state:'failed',error:e.message});}job.done++;this.status(job);if(job.done%5===0)notify();}if(this.closing&&job.done<job.total)job.errors.push('Capture cancelled because Canvas Pro is closing.');job.state=(this.closing&&job.done<job.total)||job.errors.length===job.total?'failed':'complete';}finally{job.items=[];this.active=false;this.status(job);notify();if(this.closing){for(const resolve of this.drainWaiters.splice(0))resolve();}else this.pump();}}
 async save(item,job){const tempDir=await fs.promises.mkdtemp(path.join(this.directory,'capture-'));try{let file,source=item.mediaUrl||item.pageUrl;
 const {extractableVideoURL,isExtractableVideo}=require('./yt-dlp.cjs');
 const extractable=item.kind==='video'&&!item.dataUrl&&!item.audioUrl&&(extractableVideoURL(item.mediaUrl||'')||extractableVideoURL(item.pageUrl||'')||isExtractableVideo(item.mediaUrl||'')||isExtractableVideo(item.pageUrl||''));
 if(item.dataUrl){const match=/^data:image\/(png|jpeg|webp|gif);base64,(.*)$/.exec(item.dataUrl);file=path.join(tempDir,clean(item.title)+'.'+(match[1]==='jpeg'?'jpg':match[1]));await fs.promises.writeFile(file,Buffer.from(match[2],'base64'));}
 else if(item.kind==='content'){file=path.join(tempDir,clean(item.title)+'.md');await fs.promises.writeFile(file,'# '+item.pageTitle+'\n\nSource: '+item.pageUrl+'\nCaptured: '+item.capturedAt+'\n\n'+item.text);}
 else if(item.kind==='bookmark'){if(!item.pageUrl)throw new Error('No page URL');file=path.join(tempDir,clean(item.title)+'.url');await fs.promises.writeFile(file,'[InternetShortcut]\nURL='+item.pageUrl+'\n');}
 else if(extractable){
  if(!this.videoDownloader)throw new Error('Video downloading is not available.');
  const target=extractableVideoURL(item.pageUrl||'')||extractableVideoURL(item.mediaUrl||'')||item.pageUrl||item.mediaUrl;
  source=target||source;
  const controller=new AbortController();this.controllers.add(controller);
  try{
   job.phase='downloading';job.currentTitle=item.title||'Video';job.currentTotal=100;job.currentBytes=0;this.status(job);
   file=await this.videoDownloader.download(target,tempDir,{signal:controller.signal,title:item.title||item.pageTitle||'Video',onProgress:p=>{
    if(p?.phase)job.phase=p.phase;
    if(p?.percent!=null){const pct=Math.max(0,Math.min(99.5,Number(p.percent)||0));job.currentPercent=pct;job.currentBytes=pct;job.currentTotal=100;}
    if(p?.statusText)job.currentStatus=p.statusText;
    this.status(job);
   }});
  }finally{this.controllers.delete(controller);}
 }
 else{const controller=new AbortController();this.controllers.add(controller);const timer=setTimeout(()=>controller.abort(),300000);try{const options={signal:controller.signal,credentials:'omit',...(item.pageUrl?{referrer:item.pageUrl,referrerPolicy:'strict-origin-when-cross-origin'}:{})};
  const response=item.audioUrl?await this.fetcher(await assertFetchable(item.mediaUrl,this.allowPrivateCapture),{...options,redirect:'error'}):await guardedFetch(this.fetcher,item.mediaUrl,this.allowPrivateCapture,options);if(!response.ok)throw new Error('Website blocked this download ('+response.status+'). Try a screenshot or save the page.');const type=(response.headers.get('content-type')||'').split(';')[0].trim();let ext=extensions[type];if(!ext&&type==='application/octet-stream'){const candidate=path.extname(new URL(item.mediaUrl).pathname).slice(1).toLowerCase();if(['mp4','m4v','3gp','webm','mov','avif','jpg','jpeg','png','gif','webp','mp3','m4a','pdf'].includes(candidate))ext=candidate;}if(!ext||((item.kind==='video')&&!['mp4','m4v','3gp','webm','mov'].includes(ext)))throw new Error('This video is streamed or protected rather than a downloadable file. Save the page instead.');const limit=item.kind==='video'?1024*1024*1024:100*1024*1024;if(Number(response.headers.get('content-length'))>limit)throw new Error('Media exceeds the '+(limit/1024/1024)+' MB capture limit');job.currentTotal=Number(response.headers.get('content-length'))||0;this.status(job);file=path.join(tempDir,clean(item.title).replace(/\.[a-z0-9]{1,6}$/i,'')+'.'+ext);let size=0,last=0;const count=new Transform({transform:(chunk,_encoding,callback)=>{size+=chunk.length;if(size>limit)return callback(new Error('Media exceeds the capture size limit'));job.bytes+=chunk.length;job.currentBytes=size;if(Date.now()-last>300){last=Date.now();this.status(job);}callback(null,chunk);}});await pipeline(Readable.fromWeb(response.body),count,fs.createWriteStream(file),{signal:controller.signal});
 if(item.audioUrl)await this.joinInstagramTracks(item,job,file,tempDir,controller.signal);
 }finally{clearTimeout(timer);this.controllers.delete(controller);}}
 job.phase='importing';this.status(job);const destination=job.folderId?this.library.folderRecords().find(f=>f.id===job.folderId):null;if(job.folderId&&!destination)throw new Error('The destination collection no longer exists.');const result=await this.library.importFile(file,destination?.name||job.folder);const id=result.imported||result.duplicate;if(id){const metadata={...item,mediaUrl:(extractable?source:item.mediaUrl)||'',sourceUrl:source||''};delete metadata.dataUrl;if(item.text)metadata.textExcerpt=item.text.slice(0,2000);delete metadata.text;this.library.setCaptureMetadata(id,metadata);if(!this.library.asset(id).url&&item.pageUrl)this.library.update(id,{url:item.pageUrl});if(item.width&&item.height)this.library.setAspectRatios([[id,item.width/item.height]]);}return result;
 }finally{await fs.promises.rm(tempDir,{recursive:true,force:true});}}
  async joinInstagramTracks(item,job,file,tempDir,signal){
    const audioURL=await assertFetchable(item.audioUrl,this.allowPrivateCapture);
    const response=await this.fetcher(audioURL,{signal,credentials:'omit',redirect:'error'});
    if(!response.ok||!response.body)throw new Error('Instagram audio download failed ('+response.status+').');
   const limit=128*1024*1024;
   if(Number(response.headers.get('content-length'))>limit)throw new Error('Instagram audio exceeds the capture size limit.');
   let bytes=0;
   const count=new Transform({transform(chunk,_encoding,done){
     bytes+=chunk.length;
     if(bytes>limit)return done(new Error('Instagram audio exceeds the capture size limit.'));
     job.bytes+=chunk.length;
     done(null,chunk);
   }});
   const tracks=await fs.promises.mkdtemp(path.join(tempDir,'tracks-'));
   const audio=path.join(tracks,'audio.m4a'),video=path.join(tracks,'video.mp4');
   await pipeline(Readable.fromWeb(response.body),count,fs.createWriteStream(audio),{signal});
   await fs.promises.rename(file,video);
   job.phase='importing';this.status(job);
   try{
     const windows=process.platform==='win32';
     const tool=windows?await this.videoDownloader.ensureFFmpeg(signal):path.join(__dirname,'../bin/media-tool');
     const args=windows?['-nostdin','-protocol_whitelist','file,pipe','-i',video,'-protocol_whitelist','file,pipe','-i',audio,'-map','0:v:0','-map','1:a:0','-c','copy',file]:['--join',video,audio,file];
     await execute(tool,args,{signal,timeout:60000,windowsHide:true,maxBuffer:1024*1024});
   }catch(error){throw new Error('Canvas Pro could not join the Instagram video and audio tracks.',{cause:error});}
 }
 async close(){
  this.closing=true;
  for(const job of this.queue.splice(0)){job.state='failed';job.errors.push('Capture cancelled because Canvas Pro is closing.');job.items=[];this.status(job);}
  for(const controller of this.controllers)controller.abort();
  if(this.active)await new Promise(resolve=>this.drainWaiters.push(resolve));
  if(this.server){
   const stopped=new Promise(resolve=>this.server.close(resolve));
   for(const socket of this.sockets)socket.destroy();
   await stopped;this.server=null;if(process.platform!=='win32')try{await fs.promises.unlink(this.socketPath);}catch{}}
 }

}
module.exports={CaptureBridge,captureItem,webURL};

const $=s=>document.querySelector(s);
let collectionId=new URLSearchParams(location.search).get('id');
let record,selected=new Set(),saving=false;
function eligible(){
 const minimum=Number($('#minimum').value);
 return (record?.items||[]).map((item,index)=>({...item,index}))
  .filter(item=>item.kind!=='image'||!item.width||item.width>=minimum);
}
const batchLimit=100;
function render(){const list=eligible();
 $('#all').textContent=list.length>batchLimit?'Select first '+batchLimit:'Select all';
 $('#all').disabled=!list.length;
 const images=$('#images');
 images.replaceChildren();
 for(const item of list){
  const label=document.createElement('label');
  label.className='image-choice';
  const input=document.createElement('input');
  input.type='checkbox';
  input.checked=selected.has(item.index);
  input.onchange=()=>{
   if(input.checked)selected.add(item.index);
   else selected.delete(item.index);
   updateCount();
  };
  const video=item.kind==='video';
  const media=document.createElement(video?'video':'img');
  let kind='Image';
  if(video){
   kind='Video';
   media.muted=true;
   media.preload='none';
   media.playsInline=true;
   media.poster=item.poster||'';
   media.onmouseenter=()=>media.play().catch(()=>{});
   media.onmouseleave=()=>media.pause();
  }else if(/\.gif(?:[?#]|$)/i.test(item.mediaUrl))kind='GIF';
  media.referrerPolicy='no-referrer';
  media.loading='lazy';
  media.alt=item.alt||item.title;
  media.src=item.dataUrl||item.mediaUrl;
  const name=document.createElement('span');
  name.textContent=item.title;
  const details=[kind];
  if(item.width&&item.height)details.push(item.width+' × '+item.height);
  if(item.duration)details.push(Math.round(item.duration)+'s');
  const host=new URL(item.mediaUrl||record.base.pageUrl).hostname;
  if(host)details.push(host);
  const dimensions=document.createElement('small');
  dimensions.textContent=details.join(' · ');
  label.append(input,media,name,dimensions);
  images.append(label);
 }
 updateCount();
}
function updateCount(){
 const count=selected.size,overLimit=count>batchLimit;
 $('#count').textContent=count+' selected'+(overLimit?' · Choose up to '+batchLimit:'');
 $('#none').disabled=!count;
 $('#save').disabled=saving||!count||overLimit;
 $('#save').textContent='Save '+count+' item'+(count===1?'':'s');
}
let activeKey, loadVersion=0, foldersLoaded=false;
async function load(id){
 const version=++loadVersion;
 collectionId=id;
 record=null;
 saving=false;
 selected.clear();
 render();
 $('#source').textContent='';
 showProgress(null);
 try{
  const key='collection:'+id;
  const next=(await chrome.storage.session.get(key))[key];
  if(version!==loadVersion)return;
  record=next;
  if(!record){$('#status').textContent='Return to the page and collect media to get started.';return;}
  const videos=record.mode==='videos';
  $('h1').textContent=videos?'Find videos':'Collect images';
  document.title=$('h1').textContent+' · Canvas Pro';
  $('#minimum').value=videos?0:100;
  $('#status').textContent=record.items.length?'':'No downloadable media found. Play or scroll to the media, then scan again.';
  $('#source').textContent=record.base.pageTitle+' · '+record.base.pageUrl;
  render();
  const response=await chrome.runtime.sendMessage({type:'ping'});
  const stored=await chrome.storage.local.get('folder');
  if(version!==loadVersion||!response?.ok)return;
  const folder=$('#folder'),destination=foldersLoaded?folder.value:stored.folder;
  folder.replaceChildren(new Option('All files',''));
  for(const name of response.result?.folders||[])folder.add(new Option(name,name));
  folder.value=(response.result?.folders||[]).includes(destination)?destination:'';
  foldersLoaded=true;
 }catch(error){if(version===loadVersion)$('#status').textContent=error.message;}
}
(async()=>{
 activeKey='activeCollection:'+(await chrome.windows.getCurrent()).id;
 const version=loadVersion;
 const current=await chrome.storage.session.get(activeKey);
 if(version===loadVersion)load(collectionId||current[activeKey]);
})();
$('#minimum').oninput=()=>{
 const allowed=new Set(eligible().map(a=>a.index));
 selected=new Set([...selected].filter(i=>allowed.has(i)));
 render();
};
$('#rescan').onclick=async()=>{
 if(!record)return;
 const version=loadVersion;
 try{
  const response=await chrome.runtime.sendMessage({type:'action',action:record.mode==='videos'?'videos':'collect',tabId:record.tabId});
  if(!response.ok)throw new Error(response.error);
 }catch(error){if(version===loadVersion)$('#status').textContent=error.message;}
};
$('#all').onclick=()=>{selected=new Set(eligible().slice(0,batchLimit).map(a=>a.index));render();};
$('#none').onclick=()=>{selected.clear();render();};
$('#save').onclick=async()=>{
 if(saving||!selected.size||selected.size>batchLimit)return;
 const version=loadVersion;
 saving=true;
 updateCount();
 $('#status').textContent='Saving to Canvas Pro…';
 try{
  const response=await chrome.runtime.sendMessage({type:'save-batch',collectionId,indices:[...selected],folder:$('#folder').value});
  if(version!==loadVersion)return;
  if(!response.ok)throw new Error(response.error);
  const job=response.result;
  $('#status').textContent=`${job.imported} saved · ${job.duplicates} already in library${job.errors.length?' · '+job.errors.length+' failed: '+job.errors[0]:''}`;
 }catch(error){if(version===loadVersion)$('#status').textContent=error.message;}
 finally{if(version===loadVersion){saving=false;updateCount();}}
};

function showProgress(job){
 const meter=$('#download-progress'),list=$('#download-files');
 list.replaceChildren();
 if(!job){
  meter.value=0;
  $('#status').textContent='';
  return;
 }
 const {state,phase,total,done=0,bytes=0,currentBytes=0,currentTotal}=job;
 if(state==='running'||state==='queued'){
  const progress=phase==='importing'?'Adding to library…':`Saving ${done} of ${total||1} · ${(bytes/1048576).toFixed(1)} MB`;
  $('#status').textContent=(job.currentTitle||'Capture')+' · '+progress;
 }else if(state==='complete'||state==='failed'){
  $('#status').textContent=(job.imported||0)+' saved · '+(job.duplicates||0)+' already in library'+(job.errors?.length?' · '+job.errors.join('; '):'');
 }
 meter.max=total||1;
 if(currentTotal>0&&state==='running')meter.value=done+Math.min(1,currentBytes/currentTotal);
 else if(!total||(state==='running'&&phase==='downloading'))meter.removeAttribute('value');
 else meter.value=state==='complete'?total:done;
 const labels={saved:'Saved',duplicate:'Already saved',failed:'Failed'};
 for(const item of job.items||[]){
  const row=document.createElement('div');
  row.className='download-file';
  row.dataset.state=item.state;
  if(item.thumbnail){
   const img=document.createElement('img');
   img.referrerPolicy='no-referrer';
   img.src=item.thumbnail;
   row.append(img);
  }
  const text=document.createElement('span');
  text.textContent=item.title||'Capture';
  const status=document.createElement('small');
  status.textContent=labels[item.state]||item.state;
  row.append(text,status);
  list.append(row);
 }
}

const scan=document.createElement('button');
scan.textContent='Scan loaded media';
$('.collect-toolbar').prepend(scan);
scan.onclick=async()=>{
 if(!record)return;
 const version=loadVersion;
 try{
  const granted=await chrome.permissions.request({origins:['http://*/*','https://*/*']});
  if(!granted||version!==loadVersion)return;
  const response=await chrome.runtime.sendMessage({type:'watch-media',tabId:record.tabId});
  if(version!==loadVersion)return;
  if(!response.ok)throw Error(response.error);
  $('#status').textContent='Scanning this tab. Play videos or scroll the page to discover media.';
 }catch(error){if(version===loadVersion)$('#status').textContent=error.message;}
};
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area!=='session')return;
  if(changes[activeKey])load(changes[activeKey].newValue);
  if(changes.lastCapture){
   const job=changes.lastCapture.newValue;
   if(!job?.collectionId||job.collectionId===collectionId)showProgress(job);
  }
  if(!record)return;
  const update = changes['media-watch:' + record.tabId]?.newValue;
  if (!update?.items?.length) return;
  const wasEmpty=!record.items.length;
  if (!appendCollectedMedia(record, update.items)) return;
  chrome.storage.session.set({ ['collection:' + collectionId]: record });
  if(wasEmpty)$('#status').textContent='';
  render();
});

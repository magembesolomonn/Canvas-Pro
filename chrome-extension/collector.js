const $=s=>document.querySelector(s);let collectionId=new URLSearchParams(location.search).get('id');let record,selected=new Set(),saving=false;const eligible=()=>(record?.items||[]).map((a,i)=>({...a,index:i})).filter(a=>(a.kind!=='image'||!a.width||a.width>=Number($('#minimum').value||0)));
const batchLimit=100;
function render(){const list=eligible();
 $('#all').textContent=list.length>batchLimit?'Select first '+batchLimit:'Select all';
 $('#all').disabled=!list.length;
 $('#images').replaceChildren();for(const item of list){const label=document.createElement('label');label.className='image-choice';const input=document.createElement('input');input.type='checkbox';input.checked=selected.has(item.index);input.onchange=()=>{input.checked?selected.add(item.index):selected.delete(item.index);updateCount();};const img=document.createElement(item.kind==='video'?'video':'img');if(item.kind==='video'){img.muted=true;img.preload='none';img.playsInline=true;img.poster=item.poster||'';img.onmouseenter=()=>{img.play().catch(()=>{});};img.onmouseleave=()=>{img.pause();};}img.src=item.dataUrl||item.mediaUrl;img.referrerPolicy='no-referrer';img.loading='lazy';img.alt=item.alt||item.title;const name=document.createElement('span');name.textContent=item.title;const dimensions=document.createElement('small');dimensions.textContent=[item.kind==='video'?'Video':/\.gif(?:[?#]|$)/i.test(item.mediaUrl)?'GIF':'Image',item.width&&item.height?item.width+' × '+item.height:'',item.duration?Math.round(item.duration)+'s':'',new URL(item.mediaUrl||record.base.pageUrl).hostname].filter(Boolean).join(' · ');label.append(input,img,name,dimensions);$('#images').append(label);}updateCount();}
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
 try{
  const key='collection:'+id;
  const next=(await chrome.storage.session.get(key))[key];
  if(version!==loadVersion)return;
  collectionId=id;
  record=next;
  selected.clear();
  if(!record){render();$('#source').textContent='';$('#status').textContent='Return to the page and collect media to get started.';return;}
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
 finally{saving=false;updateCount();}
};

chrome.storage.onChanged.addListener((changes,area)=>{
 if(area!=='session')return;
 if(changes[activeKey])load(changes[activeKey].newValue);
 if(!changes.lastCapture)return;
 const job=changes.lastCapture.newValue,meter=$('#download-progress');
 if(!job){
  meter.value=0;
  $('#download-files').replaceChildren();
  $('#status').textContent='';
  return;
 }
 if(job.state==='running'||job.state==='queued')$('#status').textContent=(job.currentTitle||'Capture')+' · '+(job.phase==='importing'?'Adding to library…':`Saving ${job.done||0} of ${job.total||1} · ${((job.bytes||0)/1048576).toFixed(1)} MB`);
 if(job.currentTotal>0&&job.state==='running'){meter.max=job.total||1;meter.value=(job.done||0)+Math.min(1,(job.currentBytes||0)/job.currentTotal);}else if(job.state==='running'&&job.phase==='downloading'){meter.removeAttribute('value');}else if(job.total){meter.max=job.total;meter.value=job.state==='complete'?job.total:job.done||0;}else meter.removeAttribute('value');const list=$('#download-files');list.replaceChildren();for(const item of job.items||[]){const row=document.createElement('div');row.className='download-file';row.dataset.state=item.state;if(item.thumbnail){const img=document.createElement('img');img.src=item.thumbnail;img.referrerPolicy='no-referrer';row.append(img);}const text=document.createElement('span');text.textContent=item.title||'Capture';const status=document.createElement('small');status.textContent=item.state==='saved'?'Saved':item.state==='duplicate'?'Already saved':item.state==='failed'?'Failed':item.state;row.append(text,status);list.append(row);}if(['complete','failed'].includes(job.state))$('#status').textContent=(job.imported||0)+' saved · '+(job.duplicates||0)+' already in library'+(job.errors?.length?' · '+job.errors.join('; '):'');});

const scan=document.createElement('button');scan.textContent='Scan loaded media';document.querySelector('.collect-toolbar').prepend(scan);scan.onclick=async()=>{try{if(!record)return;const granted=await chrome.permissions.request({origins:['http://*/*','https://*/*']});if(!granted)return;const response=await chrome.runtime.sendMessage({type:'watch-media',tabId:record.tabId});if(!response.ok)throw Error(response.error);$('#status').textContent='Scanning this tab. Play videos or scroll the page to discover media.';}catch(e){$('#status').textContent=e.message;}};
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'session' || !record) return;
  const update = changes['media-watch:' + record.tabId]?.newValue;
  if (!update?.items?.length) return;
  if (!appendCollectedMedia(record, update.items)) return;
  chrome.storage.session.set({ ['collection:' + collectionId]: record });
  render();
});

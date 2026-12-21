const SmartSearch=(()=>{
 let worker,modelReady=false,serial=0,pending=new Map(),enabled=localStorage.getItem('local-ai-enabled')!=='false',indexTimer,queryTimer,queryVersion=0;
 let matches=null,matchedQuery='',status='Local search ready',indexing=false,workChanged=false;
 let workerIdleTimer,waitingForVisualRetry=false;
 let descriptionReady=false;
 const canIndex=()=>enabled&&(modelReady||descriptionReady);
 const indexingPause=delay=>new Promise(resolve=>setTimeout(resolve,delay));
 function releaseIdleWorker(){
   clearTimeout(workerIdleTimer);
   if(!worker||indexing||pending.size)return;
   workerIdleTimer=setTimeout(()=>{
     if(worker&&!indexing&&!pending.size){worker.terminate();worker=null;}
   },60000);
 }
 function call(type,data={},{foreground=false}={}){
   clearTimeout(workerIdleTimer);
   if(!worker){
     worker=new Worker('semantic-worker.js',{type:'module'});
     worker.onmessage=({data})=>{
       const item=pending.get(data.id);
       if(!item)return;
       pending.delete(data.id);
       if(data.error)item.reject(Error(data.error));else item.resolve(data);
       releaseIdleWorker();
     };
     worker.onerror=event=>{
       for(const item of pending.values())item.reject(Error(event.message||'Local model could not start'));
       pending.clear();worker.terminate();worker=null;
     };
   }
   const id=++serial;
   return new Promise((resolve,reject)=>{pending.set(id,{resolve,reject,foreground});worker.postMessage({id,type,...data});});
 }
 function updateStatus(text){status=text;const node=$('#smart-search-status');if(node)node.textContent=text;}
 function start(models){
   for(const model of models){
     if(model.name==='clip')modelReady=model.ready;
     if(model.name==='florence-2')descriptionReady=model.ready;
   }
   wakeIndex();
 }
 function wakeIndex(reason){
   if(!canIndex())return;
   workChanged=true;
   if(reason&&indexing&&worker&&[...pending.values()].every(item=>!item.foreground)){
     worker.terminate();worker=null;
     for(const item of pending.values())item.reject(Error('Background indexing paused'));
     pending.clear();
   }
   clearTimeout(indexTimer);
   if(!indexing)indexTimer=setTimeout(index,120);
 }
 async function index(){
   if(!canIndex()||indexing)return;
   indexing=true;
   let retryAt,descriptionError,modelLoaded=false;
   try{
     while(canIndex()){
       workChanged=false;
       const work=await api.smartNextWork({visual:modelReady,description:descriptionReady&&!descriptionError});
       if(!canIndex())break;
       if(workChanged)continue;
       if(work.paused){
         const reason={manual:'manually',battery:'while on battery power',thermal:'while the computer cools down',active:'until the computer is idle'}[work.paused];
         updateStatus('Background indexing paused '+reason);
         break;
       }
       if(work.captionId){
         updateStatus('Naming files locally…');
         let caption;
         try{({caption}=await call('caption',{assetId:work.captionId}));}
         catch(error){
           if(!canIndex()||workChanged)continue;
           if(error.message!=='No preview available'){
             descriptionError=error;
             continue;
           }
         }
         if(!canIndex()||workChanged)continue;
         await api.smartCaption(work.captionId,caption||'');
         if(!workChanged)await indexingPause(work.delay);
         if(!work.ids||workChanged)continue;
       }
       if(!work.ids){
         retryAt=work.retryAt;
         waitingForVisualRetry=!!retryAt;
         updateStatus(descriptionError?'File naming paused: '+descriptionError.message:retryAt?'Some images could not be indexed · waiting to retry':'Local models ready · files stay on this computer');
         break;
       }
       waitingForVisualRetry=false;
       if(!modelLoaded){
         await call('load');
         modelLoaded=true;
         if(workChanged)continue;
       }
       updateStatus('Indexing images locally…');
       for(const id of work.ids){
         if(!enabled||workChanged)break;
         let vector;
         try{({vector}=await call('image',{assetId:id}));}
         catch(error){
           if(!enabled||workChanged)break;
           if(!worker)throw error;
           await api.smartVectorSkip(id);
           if(!workChanged)await indexingPause(work.delay);
           continue;
         }
         if(enabled)await api.smartVector(id,vector);
         if(!workChanged)await indexingPause(work.delay);
       }
     }
   }catch(error){
     if(enabled&&!workChanged)updateStatus('Indexing paused: '+error.message);
   }finally{
     indexing=false;
     releaseIdleWorker();
     if(canIndex()){
       if(workChanged)wakeIndex();
       else if(retryAt)indexTimer=setTimeout(index,Math.max(0,retryAt-Date.now()));
     }
   }
 }
 function stop(){enabled=false;localStorage.setItem('local-ai-enabled','false');workChanged=true;clearTimeout(indexTimer);clearTimeout(workerIdleTimer);for(const item of pending.values())item.reject(Error('Local models paused'));pending.clear();worker?.terminate();worker=null;render();updateStatus('Local models off · text and automatic tags remain searchable');}
  function schedule(){
  clearTimeout(queryTimer);
  const query=$('#search').value.trim();
  const version=++queryVersion;
  matches=null;matchedQuery='';
  updateActivityLabel();
  if(!query){render();return;}
  queryTimer=setTimeout(async()=>{
   try{
    const lexical=await api.smartSearch(query,undefined,version);
    if(version!==queryVersion||query!==$('#search').value.trim())return;
    matches=new Set(lexical);matchedQuery=query;
    render();
   }catch(error){
    if(version===queryVersion)updateStatus(error.message);
   }
  },280);
 }
 function includes(a,query){
   return a.searchText.includes(query)||(matchedQuery.toLowerCase()===query&&matches?.has(a.id));
 }
 function resultIds(query){
   return matchedQuery.toLowerCase()===query&&matches?[...matches]:[];
 }
 let lastIndexState;
 function updateActivityLabel(){
   const button=$('#ai-activity');
   if(!button||!lastIndexState)return;
   const state=lastIndexState,reason=state.paused?'manual':state.powerPause;
   const labels={manual:'Paused manually',battery:'Waiting for power',thermal:'Waiting for the computer to cool',active:'Waiting for 1 minute of idle time'};
   const remaining=Math.max(0,state.total-state.indexed);
   const label=button.querySelector('.ai-activity-label');
   if(label)label.textContent=labels[reason]||(indexing?'Indexing images…':state.running?'Reading files…':remaining?'AI · '+remaining+' left':enabled&&waitingForVisualRetry?'AI · Retry pending':'AI · Ready');
   button.title=remaining+' files left for local analysis'+(modelReady?' · '+state.visualRemaining+' left for visual search':'');
 }
 function init(){
 const box=el('section','smart-settings');
 const progress=el('p','hint');progress.id='smart-index-progress';
 const modelStatus=el('p','hint');modelStatus.id='smart-search-status';
 const pause=el('input','settings-switch');pause.type='checkbox';pause.setAttribute('role','switch');
 const pauseLabel=el('label','ai-idle-policy');pauseLabel.append(pause,el('span','','Pause background indexing'));
 pause.onchange=()=>safe(async()=>{lastIndexState=await api.smartPause(pause.checked);pause.checked=lastIndexState.paused;updateActivityLabel();});
 const idle=el('input','settings-switch');idle.type='checkbox';idle.setAttribute('role','switch');
 const idleLabel=el('label','ai-idle-policy');idleLabel.append(idle,el('span','','Only while idle and plugged in'));
 idle.onchange=()=>safe(async()=>{lastIndexState=await api.smartIdlePolicy(idle.checked);updateActivityLabel();});
 const retry=action('Retry failed indexing',async()=>{await api.workbench('retry-index');});
 const statusHeading = el('strong', 'smart-settings-heading', 'Status');
 const actions=el('div','settings-ai-actions');
 actions.append(retry);
 const MODELS=[
  {name:'clip',title:'Visual similarity',size:'156 MB',icon:'sparkles',
   detail:'Powers Find similar and tag suggestions by comparing images with CLIP vectors.'},
  {name:'florence-2',title:'Description',size:'266 MB',icon:'text',
   detail:'Names files with generic filenames during background indexing and helps suggest tags.'},
  {name:'text',title:'Text understanding',size:api.platform==='win32'?'included with Canvas Pro':'built into macOS',icon:'book',builtin:true,
   detail:'Understands a whole sentence in your documents and notes, so you can search in your own words.'}];
 const modelRows=new Map();
 const modelsBox=el('div','settings-models');
 const modelsLabel=el('h3','settings-section-label','On-device models');
 const modelsSection=el('section','settings-models-section');
 for(const model of MODELS){
  const entry=el('div','settings-card settings-model');
  const icon=el('span','settings-model-icon');
  icon.append(glyph(model.icon));
  const copy=el('span','settings-copy');
  copy.append(el('strong','',model.title),el('small','settings-subtle',model.detail),el('small','settings-model-size',model.size));
  const button=el('button','settings-button');
  button.type='button';
  button.onclick=()=>safe(async()=>{await api.modelDownload(model.name);});
  if(model.builtin){button.textContent='Always available';button.disabled=true;button.classList.add('is-quiet');}
  const meter=el('progress');
  meter.hidden=true;
  meter.setAttribute('aria-label',model.title);
  copy.append(meter);
  entry.append(icon,copy,button);
  modelsBox.append(entry);
  modelRows.set(model.name,{button,model,meter});
 }
 const paintModel=state=>{
  const entry=modelRows.get(state.name);
  if(!entry)return;
  const {button,model,meter}=entry;
  meter.hidden=model.builtin||state.state!=='downloading';
  if(!meter.hidden){
   if(state.total>0){meter.max=state.total;meter.value=state.bytes||0;}
   else meter.removeAttribute('value');
  }
  if(model.builtin){button.textContent='Always available';button.disabled=true;button.classList.add('is-quiet');return;}
  if(state.state==='downloading'){button.textContent=Math.min(100,Math.round(state.bytes/Math.max(1,state.total)*100))+'%';button.disabled=true;return;}
  button.disabled=!!state.ready;
  button.textContent=state.ready?'Installed':state.state==='failed'?'Retry download':'Download';
 };
 Promise.all(MODELS.map(model=>api.modelState(model.name))).then(states=>{
   states.forEach(paintModel);
   start(states);
   if(enabled&&!canIndex())updateStatus('Local model download needed');
 }).catch(()=>{});
 modelsSection.append(modelsLabel,modelsBox);
 $('#settings-local-intelligence').after(modelsSection);
 box.append(statusHeading,progress,modelStatus,pauseLabel,idleLabel,actions);$('#settings-local-intelligence').append(box);
 api.onSmartWork(wakeIndex);
 api.onModelProgress(model=>{paintModel(model);if(model.state==='ready')start([model]);updateStatus(model.state==='downloading'?('Downloading '+(model.model||model.name)+' · '+Math.round(model.bytes/Math.max(1,model.total)*100)+'%'):model.error||status);});
 api.onSmartChanged(({id,smart,name})=>{const a=assetById.get(id);if(!a)return;a.smart=smart;if(name&&name!==a.name){a.name=name;const card=mounted.get(id);const label=card?.querySelector('.card-name');if(label)label.textContent=name;card?.setAttribute('aria-label',name);}a.searchText=SmartCards.enrichSearch(a);if(SmartCards.isNote(a)){const card=mounted.get(id),surface=card?.querySelector('.card-surface');if(surface&&!surface.querySelector('.smart-note-card')){surface.querySelector('img,.file-placeholder')?.remove();surface.prepend(SmartCards.fileVisual(a));layoutDirty=true;scheduleGallery();}}const active=document.activeElement;
 if(selected===id&&!active?.matches('input,textarea,select,[contenteditable=true]')&&!active?.closest('.select')&&!AppSelect.anyOpen())scheduleInspector();});
 const activity=el('div','ai-activity-row');
 activity.id='ai-activity';activity.append(glyph('sparkles'),el('span','ai-activity-label','AI activity'));
 box.append(activity);
 let polling=false,lastPoll=0;
 async function poll(){
   if(polling||document.hidden||(!$('#settings-dialog').open&&Date.now()-lastPoll<10000))return;
   polling=true;lastPoll=Date.now();
   try{
     const state=lastIndexState=await api.smartState();
     idle.checked=state.idleOnly;
     const reason={battery:'On battery power',thermal:'Computer temperature is high',active:'Computer is in use',manual:'Paused manually'}[state.paused?'manual':state.powerPause];
     const remaining=Math.max(0,state.total-state.indexed);
     progress.textContent=(reason|| (indexing?'Indexing images':state.running?'Reading files':remaining?'Waiting to index':'Local analysis complete'))+' · '+remaining+' files left'+(modelReady?' · '+state.visualRemaining+' visual embeddings left':'')+(state.failed?' · '+state.failed+' unavailable':'');
     pause.checked=state.paused;
     updateActivityLabel();
   }finally{polling=false;}
 }
 let pollTimer=0;
 function schedulePoll(delay){
   clearTimeout(pollTimer);
   pollTimer=setTimeout(async()=>{await poll().catch(()=>{});schedulePoll(nextDelay());},delay);
 }
 function nextDelay(){
   if(document.hidden)return 30000;
   const state=lastIndexState;
   return state&&(state.running||indexing)?4000:15000;
 }
 schedulePoll(750);
 }
 async function setEnabled(value){
  if(value===enabled)return enabled;
  if(!value){stop();return false;}
  const models=await Promise.all(['clip','florence-2'].map(name=>api.modelState(name)));
  if(!models.some(model=>model.ready)){notify('Download a local model first.');return enabled;}
  enabled=true;localStorage.setItem('local-ai-enabled','true');start(models);updateActivityLabel();return enabled;
 }
 async function ensureVisualModel(){
  const model=await api.modelState('clip');
  if(model.ready)return true;
  notify('Downloading the local visual model…');
  const next=await api.modelDownload('clip');
  if(next&&next.ready){enabled=true;localStorage.setItem('local-ai-enabled','true');start([next]);updateActivityLabel();}
  return !!(next&&next.ready);
 }
 function libraryTags(){
  const set=new Set();
  for(const asset of (typeof assets!=='undefined'?assets:[]))for(const tag of (asset.tags||[]))if(tag&&tag.length<=40)set.add(tag);
  return [...set];
 }
 function similarity(a,b){
  if(!Array.isArray(a)||!Array.isArray(b)||a.length!==b.length)return 0;
  let sum=0;
  for(let index=0;index<a.length;index++)sum+=a[index]*b[index];
  return sum;
 }
 async function describe(asset){
  const model=await api.modelState('florence-2');
  if(!enabled||!model.ready)return '';
  const {caption}=await call('caption',{assetId:asset.id},{foreground:true});
  const text=String(caption||'').trim();
  if(!text)return '';
  await api.smartCaption(asset.id,text);
  const entry=assetById.get(asset.id);
  if(entry){
   entry.smart={...(entry.smart||{}),caption:text};
   entry.searchText=SmartCards.enrichSearch(entry);
  }
  return text;
 }
 async function suggestTags(asset){
  const disabled={message:'Turn on Semantic search in Search & models to get tag suggestions.',setup:true};
  try{
   const model=await api.modelState('clip');
   if(!model.ready)return {message:model.state==='downloading'?'The visual model is downloading. Try again when it’s installed.':'Download the visual model in Search & models to get tag suggestions.',setup:true};
   if(!enabled)return disabled;
   const {vector}=await call('image',{assetId:asset.id},{foreground:true});
   if(!vector)return {message:'A preview is not available for this file yet.'};
   const caption=asset.smart?.caption||await describe(asset).catch(error=>{console.error('Description failed',error);return '';});
   if(!enabled)return disabled;
   const described=String(caption).toLowerCase().match(/[a-z]{3,}/g)?.slice(0,14)||[];
   const existing=new Set(asset.tags.map(tag=>tag.toLowerCase()));
   const candidates=[...new Set([...described,...libraryTags(),...TAG_VOCABULARY])].filter(tag=>tag&&tag.length<=40&&!existing.has(tag.toLowerCase())).slice(0,80);
   const vectors=[];
   const batch=8;
   for(let i=0;i<candidates.length;i+=batch){
    const slice=candidates.slice(i,i+batch);
    const part=await Promise.all(slice.map(text=>call('text',{text},{foreground:true}).then(result=>result.vector)));
    vectors.push(...part);
   }
   const scored=candidates.map((tag,index)=>({tag,score:similarity(vector,vectors[index])}))
    .filter(item=>item.score>=0.2)
    .sort((a,b)=>b.score-a.score)
    .slice(0,10);
   return {tags:scored.map(item=>item.tag)};
  }catch(error){
   if(!enabled)return disabled;
   if(error.message==='No preview available')return {message:'A preview is not available for this file yet.'};
   console.error('Tag suggestions failed',error);
   return {message:'Could not suggest tags for this file. Click Suggest tags to try again.'};
  }
 }
 return{init,schedule,includes,call,start,resultIds,setEnabled,ensureVisualModel,suggestTags,get status(){return enabled?status:'Visual search is turned off.';},get enabled(){return enabled;},get visualModelReady(){return modelReady;}};
})();

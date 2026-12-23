const VISUAL_EXTENSIONS="'jpg','jpeg','jfif','jpe','png','webp','gif','avif','heic','heif','tiff','tif','bmp','svg','psd','eps','pdf','mp4','mov','m4v','webm'";
const fs=require('node:fs'),path=require('node:path');
const {spawn,execFile}=require('node:child_process'),{promisify}=require('node:util');const execute=promisify(execFile);
const {expand,moodWords,meaninglessName,proposedName,legacyFallbackName,captionName}=require('./smart-language.cjs');
const {readTextPreview}=require('./text-preview.cjs');
function needsCaption(asset,originalName){
 return meaninglessName(asset.name)||(!!originalName&&asset.name===legacyFallbackName(asset));
}
const TEXT_MODEL=process.platform==='win32'?'clip-text-en-v1':'natural-language-en-v1';
const TEXT_CHUNKS=12;
function textChunks(text){
  const value=String(text||'');
  if(!value.trim())return [];
  const sentences=[];
  for(const paragraph of value.split(/\n\s*\n/)){
    const clean=paragraph.replace(/\s+/g,' ').trim();
    if(!clean)continue;
    for(const sentence of clean.split(/(?<=[.!?])\s+(?=[A-Z0-9"'(\u201c])/))
      if(sentence.trim())sentences.push(sentence.trim());
  }
  const parts=[];
  let current='';
  for(const sentence of sentences){
    if(current&&current.length+sentence.length>700){parts.push(current);current='';}
    current+=(current?' ':'')+sentence;
    if(parts.length>=TEXT_CHUNKS)break;
  }
  if(current&&parts.length<TEXT_CHUNKS)parts.push(current);
  return parts.slice(0,TEXT_CHUNKS);
}
const textTool=path.join(__dirname,'../bin/text-tool');
function normalise(values){
  let length=0;
  for(const v of values)length+=v*v;
  length=Math.sqrt(length)||1;
  return values.map(v=>v/length);
}
async function embedText(text){
  const value=String(text||'').trim();
  if(!value)return null;
  try{
    const {stdout}=await execute(textTool,['embed',value.slice(0,4000)],{encoding:'utf8',timeout:15000,maxBuffer:1024*1024});
    const values=JSON.parse(stdout);
    if(!Array.isArray(values)||!values.length)return null;
    return normalise(values);
  }catch(error){
    return null;
  }
}
function embedBatch(input,timeout=30000,maxBuffer=8*1024*1024){
 return new Promise((resolve,reject)=>{
  const child=spawn(textTool,['embed-many'],{stdio:['pipe','pipe','pipe'],windowsHide:true});
  let stdout='',bytes=0,settled=false,timer;
  const finish=(error,value)=>{
   if(settled)return;
   settled=true;clearTimeout(timer);
   if(error){child.kill('SIGKILL');reject(error);}
   else resolve(value);
  };
  timer=setTimeout(()=>finish(Error('Text embedding timed out.')),timeout);timer.unref?.();
  child.stdout.setEncoding('utf8');
  child.stdout.on('data',chunk=>{
   bytes+=Buffer.byteLength(chunk);
   if(bytes>maxBuffer){finish(Error('Text embedding result is too large.'));return;}
   stdout+=chunk;
  });
  child.stderr.resume();
  child.once('error',error=>finish(error));
  child.once('close',(code,signal)=>{
   if(settled)return;
   if(code!==0||signal)finish(Error('Text embedding failed.'));
   else finish(null,stdout);
  });
  child.stdin.on('error',()=>{});
  child.stdin.end(input,'utf8');
 });
}
async function embedTexts(texts){
  const lines=texts.map(text=>String(text||'').replace(/\s+/g,' ').trim()).filter(Boolean);
  if(!lines.length)return [];
  try{
    const stdout=await embedBatch(lines.join('\n'));
    const values=JSON.parse(stdout);
    if(!Array.isArray(values))return [];
    return values.filter(Array.isArray).map(normalise);
  }catch(error){
    return [];
  }
}
const MODEL='clip-vit-base-patch32-q8-v1';
function floatVector(bytes){
  if(!bytes||bytes.byteLength!==2048)return null;
  if(bytes.byteOffset%4===0)return new Float32Array(bytes.buffer,bytes.byteOffset,512);
  return new Float32Array(Uint8Array.from(bytes).buffer);
}
const visualRetryDelays=[1,5,30,60].map(minutes=>minutes*60000);
const colors={red:[210,55,55],orange:[225,135,40],yellow:[220,205,60],green:[65,150,75],blue:[50,110,200],purple:[135,75,175],pink:[215,125,165],brown:[125,90,55],black:[25,25,25],white:[235,235,235],grey:[135,135,135]};
function palette(image){if(!image||image.isEmpty())return [];const {width,height}=image.getSize(),scale=Math.min(1,64/Math.max(width,height));const tiny=scale===1?image:image.resize({width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))});const bytes=tiny.toBitmap(),bins=new Map();for(let i=0;i<bytes.length;i+=4){if(bytes[i+3]<128)continue;const b=bytes[i],g=bytes[i+1],r=bytes[i+2],key=(r>>5)*64+(g>>5)*8+(b>>5),bin=bins.get(key)||[0,0,0,0];bin[0]+=r;bin[1]+=g;bin[2]+=b;bin[3]++;bins.set(key,bin);}const chosen=[];for(const bin of [...bins.values()].sort((a,b)=>b[3]-a[3])){const rgb=bin.slice(0,3).map(v=>Math.round(v/bin[3]));if(chosen.some(c=>c.rgb.reduce((n,v,i)=>n+(v-rgb[i])**2,0)<1800))continue;const hex='#'+rgb.map(v=>v.toString(16).padStart(2,'0')).join('');let color='grey',distance=Infinity;for(const [name,value]of Object.entries(colors)){const d=value.reduce((n,v,i)=>n+(v-rgb[i])**2,0);if(d<distance){distance=d;color=name;}}chosen.push({hex,name:color,rgb});if(chosen.length===6)break;}return chosen.map(({hex,name})=>({hex,name}));}
class SmartIndex{
 captionCandidates;
 captionScanPending=true;
 textBackfillCursor='';
 constructor({library,thumbnail,nativeImage,textEncoder=null,onUpdate=()=>{},onWork=()=>{},delay=()=>650,testMode=false}){Object.assign(this,{library,thumbnail,nativeImage,textEncoder,onUpdate,onWork,delay});this.db=library.db;this.closed=false;this.paused=testMode;this.powerPause=null;this.queue=new Set();this.textQueue=new Set();this.fastQueue=new Set();this.fastTimer=null;this.fastRunning=false;this.stateCache=null;this.db.exec(`CREATE TABLE IF NOT EXISTS asset_analysis(id TEXT PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE,summary TEXT NOT NULL DEFAULT '{}',text TEXT NOT NULL DEFAULT '',vector BLOB,model TEXT,version INTEGER NOT NULL DEFAULT 0,text_vector BLOB);
    CREATE TABLE IF NOT EXISTS asset_chunks(id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,chunk INTEGER NOT NULL,vector BLOB NOT NULL,model TEXT NOT NULL,PRIMARY KEY(id,chunk,model));CREATE VIRTUAL TABLE IF NOT EXISTS smart_fts USING fts5(id UNINDEXED,body,tokenize='unicode61');CREATE TRIGGER IF NOT EXISTS smart_delete AFTER DELETE ON assets BEGIN DELETE FROM smart_fts WHERE id=old.id;END;`);if(!this.db.prepare("SELECT 1 FROM pragma_table_info('asset_analysis') WHERE name='text_vector'").get())this.db.exec('ALTER TABLE asset_analysis ADD COLUMN text_vector BLOB');this.db.prepare("UPDATE asset_analysis SET summary=json_set(summary,'$.visualRetry',MIN(json_extract(summary,'$.visualRetry'),?), '$.visualAttempts',1) WHERE json_extract(summary,'$.visualRetry') IS NOT NULL AND json_extract(summary,'$.visualAttempts') IS NULL").run(Date.now()+visualRetryDelays[0]);if(this.db.prepare("SELECT pk FROM pragma_table_info('asset_chunks') WHERE name='chunk'").get().pk===0){
      this.db.exec('BEGIN; ALTER TABLE asset_chunks RENAME TO asset_chunks_old; CREATE TABLE asset_chunks(id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,chunk INTEGER NOT NULL,vector BLOB NOT NULL,model TEXT NOT NULL,PRIMARY KEY(id,chunk,model)); INSERT INTO asset_chunks SELECT * FROM asset_chunks_old; DROP TABLE asset_chunks_old; COMMIT;');
    }
    library.onAssetChanged=id=>this.changed(id);this.timer=setTimeout(()=>this.pump(),1500);this.timer.unref();}
 info(id){const row=this.db.prepare('SELECT summary FROM asset_analysis WHERE id=?').get(id);return row?JSON.parse(row.summary):null;}
 changed(id){
  if(this.closed)return;
  this.captionScanPending=true;
  try{
   const asset=this.library.asset(id);
   if(this.textQueue.size<2000)this.textQueue.add(id);
   if(['txt','md','csv','json','html','htm','xml','log','js','css','ts','url','webloc'].includes(asset.ext)&&this.fastQueue.size<2000)this.fastQueue.add(id);
   if(this.info(id)?.state!=='indexed'||(['url','webloc'].includes(asset.ext)&&!this.info(id)?.palette?.length)){
    if(this.queue.size<2000)this.queue.add(id);
   }
  }catch{}
  this.schedule();this.scheduleFast();this.onWork();
 }
 scheduleFast(){
  if(this.closed||this.fastTimer||this.fastRunning)return;
  this.fastTimer=setTimeout(()=>{this.fastTimer=null;this.flushFast();},25);
  this.fastTimer.unref?.();
 }
 async flushFast(){
  if(this.closed||this.fastRunning)return;
  this.fastRunning=true;
  try{
   while(!this.closed&&this.fastQueue.size){
    const ids=[...this.fastQueue].slice(0,50);
    for(const id of ids)this.fastQueue.delete(id);
    for(const id of ids){
     if(this.closed)break;
     try{if(await this.indexFast(id))this.textQueue.delete(id);}catch{}
    }
   }
  }finally{
   this.fastRunning=false;
   if(!this.closed&&this.fastQueue.size)this.scheduleFast();
  }
 }
 async indexFast(id){
  const a=this.library.asset(id);
  if(a.trash||this.library.deleting.has(id))return false;
  if(['txt','md','csv','json','html','htm','xml','log','js','css','ts'].includes(a.ext)&&a.size<2*1024*1024){
   const extracted=(await readTextPreview(this.library.file(id))).text.slice(0,50000);
   if(this.closed||this.library.deleting.has(id))return false;
   const current=this.library.asset(id);
   if(current.trash)return false;
   this.put(id,{text:extracted,summary:{excerpt:extracted.replace(/\s+/g,' ').slice(0,500)}});
   return true;
  }
  if(['url','webloc'].includes(a.ext)){
   const row=this.db.prepare('SELECT json FROM capture_metadata WHERE id=?').get(id),m=row?JSON.parse(row.json):{},info=m.linkPreview||{};
   const excerpt=String(info.excerpt||info.description||info.postText||info.title||'').replace(/\s+/g,' ').slice(0,500);
   if(excerpt){this.put(id,{summary:{excerpt}});return true;}
   const smart=this.indexText(id);
   this.onUpdate({id,smart});
   return true;
  }
  return false;
 }
 flushTextQueue(){
  if(!this.textQueue.size)return;
  const ids=[...this.textQueue].slice(0,50);
  for(const id of ids)this.textQueue.delete(id);
  this.db.exec('BEGIN');
  try{for(const id of ids){try{const smart=this.indexText(id);this.onUpdate({id,smart});}catch{}}this.db.exec('COMMIT');}
  catch(e){this.db.exec('ROLLBACK');throw e;}
 }
 indexText(id){const a=this.library.asset(id),analysis=this.db.prepare('SELECT summary,text FROM asset_analysis WHERE id=?').get(id),meta=this.db.prepare('SELECT json FROM capture_metadata WHERE id=?').get(id),m=meta?JSON.parse(meta.json):{},info=m.linkPreview||{},tags=[...new Set([...(analysis?JSON.parse(analysis.summary).tags||[]:[]),...(info.tags||[]),...(m.kind==='content'?[m.selection?'quote':'note','text']:[])])];const summary={...(analysis?JSON.parse(analysis.summary):{}),tags};this.db.prepare("INSERT INTO asset_analysis(id,summary) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET summary=excluded.summary").run(id,JSON.stringify(summary));let articleText='';if(info.article){try{articleText=JSON.parse(fs.readFileSync(path.join(this.library.root,'thumbnails',id+'.reader.json'),'utf8')).blocks.map(b=>b.text).join(' ').slice(0,50000);}catch{}}const body=[articleText,a.name,summary.originalName||'',summary.caption||'',a.notes,a.url,a.tags,a.folders,m.pageTitle,m.author,m.description,m.textExcerpt,info.title,info.description,JSON.stringify(info.details||{}),...tags,...moodWords(summary.palette),analysis?.text||''].filter(Boolean).join(' ').slice(0,120000);this.db.exec('SAVEPOINT smart_text');try{this.db.prepare('DELETE FROM smart_fts WHERE id=?').run(id);this.db.prepare('INSERT INTO smart_fts(id,body) VALUES(?,?)').run(id,body);this.db.exec('RELEASE smart_text');}catch(e){this.db.exec('ROLLBACK TO smart_text; RELEASE smart_text');throw e;}return summary;}
 put(id,patch){
   if(this.library.deleting.has(id))return;
   this.library.asset(id);
   const old=this.db.prepare('SELECT * FROM asset_analysis WHERE id=?').get(id);
   const summary={...(old?JSON.parse(old.summary):{}),...patch.summary};
   if(summary.tags)summary.tags=[...new Set(summary.tags)].slice(0,50);
   let vector=old?.vector||null;
   let model=old?.model||null;
   let textVector=old?.text_vector||null;
   if(patch.vector){
     if(!Array.isArray(patch.vector)||patch.vector.length!==512||patch.vector.some(v=>!Number.isFinite(v)))throw Error('Invalid index vector.');
     vector=Buffer.from(new Float32Array(patch.vector).buffer);
     model=patch.model||MODEL;
     if(model===MODEL){delete summary.visualRetry;delete summary.visualAttempts;}
   }
   if(patch.text_vector){
     if(!Array.isArray(patch.text_vector)||patch.text_vector.length!==512||patch.text_vector.some(v=>!Number.isFinite(v)))throw Error('Invalid index vector.');
     textVector=Buffer.from(new Float32Array(patch.text_vector).buffer);
   }
   this.db.prepare('INSERT INTO asset_analysis(id,summary,text,vector,model,version,text_vector) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET summary=excluded.summary,text=excluded.text,vector=excluded.vector,model=excluded.model,version=excluded.version,text_vector=excluded.text_vector').run(
     id,JSON.stringify(summary),patch.text===undefined?old?.text||'':String(patch.text).slice(0,50000),vector,model,patch.version??old?.version??0,textVector);
   if(old&&patch.text===undefined&&Object.keys(patch.summary||{}).every(key=>key==='visualRetry'||key==='visualAttempts'))return summary;
   const result=this.indexText(id);
   this.onUpdate({id,smart:result});
   return result;
 }
 state(){if(this.stateCache&&this.stateCache.expires>Date.now())return this.stateCache.value;const total=this.db.prepare('SELECT COUNT(*) n FROM assets WHERE trash=0').get().n,indexed=this.db.prepare('SELECT COUNT(*) n FROM asset_analysis s JOIN assets a ON a.id=s.id WHERE s.version=1 AND a.trash=0').get().n,visual=this.db.prepare('SELECT COUNT(*) n FROM asset_analysis s JOIN assets a ON a.id=s.id WHERE s.model=? AND s.vector IS NOT NULL AND a.trash=0').get(MODEL).n;const visualRemaining=this.db.prepare(`SELECT COUNT(*) n FROM assets a LEFT JOIN asset_analysis s ON s.id=a.id
     WHERE a.trash=0 AND s.vector IS NULL AND a.ext IN (${VISUAL_EXTENSIONS})`).get().n;const failed=this.db.prepare("SELECT COUNT(*) n FROM asset_analysis s JOIN assets a ON a.id=s.id WHERE a.trash=0 AND json_extract(s.summary,'$.state')='unavailable'").get().n;const value={total,indexed,visual,visualRemaining,failed,paused:this.paused,powerPause:this.powerPause,running:!!this.active};this.stateCache={expires:Date.now()+500,value};return value;}
 pause(value){this.paused=!!value;if(this.paused)this.activeController?.abort();else this.captionScanPending=true;this.schedule();this.onWork();return this.state();}
 setPowerPause(reason){
   if(this.powerPause===reason)return;
   this.powerPause=reason;
   if(reason)this.activeController?.abort();
   this.schedule();
   this.onWork();
 }
 schedule(){clearTimeout(this.timer);if(!this.closed&&!this.paused&&!this.powerPause)this.timer=setTimeout(()=>this.pump(),this.delay());}
 async pump(){
  if(this.closed||this.paused||this.powerPause||this.active)return;
  this.flushTextQueue();
  let id=this.queue.values().next().value;
  if(id)this.queue.delete(id);
  else id=this.db.prepare('SELECT a.id FROM assets a LEFT JOIN asset_analysis s ON s.id=a.id WHERE a.trash=0 AND COALESCE(s.version,0)<1 LIMIT 1').get()?.id;
  const backfill=id?null:this.db.prepare(`
   SELECT s.id,s.text FROM asset_analysis s JOIN assets a ON a.id=s.id
   WHERE s.id>? AND a.trash=0 AND s.text<>'' AND NOT EXISTS (
    SELECT 1 FROM asset_chunks c WHERE c.id=s.id AND c.model=?
   ) ORDER BY s.id LIMIT 1
  `).get(this.textBackfillCursor,TEXT_MODEL);
  if(!id&&!backfill)return;
  const controller=this.activeController=new AbortController();
  this.active=id?this.analyze(id,controller.signal):this.backfillText(backfill,controller.signal);
  try{await this.active;}finally{
   if(id&&controller.signal.aborted&&!this.closed&&this.queue.size<2000)this.queue.add(id);
   this.activeController=null;this.active=null;this.schedule();
  }
 }
 async textVectors(text){
  const chunks=textChunks(text);
  return this.textEncoder?(await Promise.all(chunks.map(chunk=>this.textEncoder(chunk)))).filter(Boolean):embedTexts(chunks);
 }
 async backfillText({id,text},signal){
  try{
   const vectors=await this.textVectors(text);
   if(this.closed||signal.aborted||this.library.deleting.has(id)||!vectors.length)return;
   const current=this.db.prepare(`
    SELECT s.text FROM asset_analysis s JOIN assets a ON a.id=s.id WHERE a.id=? AND a.trash=0
   `).get(id);
   if(current?.text===text)this.putChunks(id,vectors);
  }catch{
  }finally{
   if(!signal.aborted)this.textBackfillCursor=id;
  }
 }
 async analyze(id,signal){
   try{
     signal?.throwIfAborted();
     const a=this.library.asset(id);
     if(a.trash||this.library.deleting.has(id))return;
     let extracted='',labels=[],swatches=[],error;
     if(['txt','md','csv','json','html','htm','xml','log','js','css','ts'].includes(a.ext)&&a.size<2*1024*1024){
       extracted=(await readTextPreview(this.library.file(id),signal)).text.slice(0,50000);
     }
     const visual=/^(png|jpe?g|jfif|jpe|webp|avif|gif|heic|heif|tiff?|psd|eps|bmp|svg|pdf|mp4|mov|m4v|webm|mp3|m4a|wav|flac|aac|url|webloc)$/.test(a.ext);
     if(visual){
       const file=await this.thumbnail(id);
       signal?.throwIfAborted();
       if(file&&!this.closed){
         swatches=palette(this.nativeImage.createFromPath(file));
         try{
           const windows=process.platform==='win32';
           const tool=windows?path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'):path.join(__dirname,'../bin/analysis-tool');
           const args=windows?['-NoProfile','-NonInteractive','-ExecutionPolicy','RemoteSigned','-File',path.join(__dirname,'windows-ocr.ps1'),file]:[this.library.file(id),file];
           const {stdout}=await execute(tool,args,{timeout:windows?20000:7000,killSignal:'SIGKILL',windowsHide:true,maxBuffer:512*1024,signal});
           const info=JSON.parse(stdout);
           extracted=info.text?.trim()||extracted;
           labels=info.labels||[];
           error=info.ocrError;
         }catch(failure){
           signal?.throwIfAborted();
           error=failure.killed?'Text analysis timed out.':'Text analysis could not read this file.';
         }
       }else if(!file&&!/^(url|webloc|mp3|m4a|wav|flac|aac)$/.test(a.ext)){
         error='No preview was available for text analysis.';
       }
     }
     if(this.closed||signal?.aborted)return;
     const vectors=!error&&extracted?await this.textVectors(extracted):[];
     if(this.closed||signal?.aborted||this.library.deleting.has(id))return;
     const current=this.library.asset(id);
     if(current.trash)return;
     if(vectors.length)this.putChunks(id,vectors);
     let renamed='';
     const old=this.info(id)||{};
     if(meaninglessName(current.name)){
      const proposed=proposedName(current,extracted,labels);
      if(proposed&&proposed!==current.name&&proposed.length<=120){
       this.library.update(id,{name:proposed});renamed=proposed;
      }
     }
     this.put(id,{text:error&&!extracted?undefined:extracted,summary:{
       palette:swatches.length?swatches:old.palette||[],
       ...(error&&!extracted?{}:{excerpt:extracted.replace(/\s+/g,' ').slice(0,500)}),
       tags:[...(old.tags||[]),...labels.map(label=>label.label),...swatches.map(color=>color.name)],
       state:error?'unavailable':'indexed',error,analyzedAt:Date.now(),
       ...(renamed?{originalName:old.originalName||current.name}:{})
     },version:1,...(vectors.length?{text_vector:vectors[0]}:{})});
     if(renamed)this.onUpdate({id,smart:this.indexText(id),name:renamed});
     else if(visual&&needsCaption(current,old.originalName)&&!old.caption&&!old.captionUnavailable){this.captionScanPending=true;this.onWork();}
   }catch(error){
     if(!this.closed&&!signal?.aborted){
       try{this.put(id,{summary:{state:'unavailable',error:error.message},version:1});}catch{}
     }
   }
 }
 putChunks(id,vectors){
  const statement=this.db.prepare('INSERT INTO asset_chunks(id,chunk,vector,model) VALUES(?,?,?,?)');
  this.db.exec('SAVEPOINT replace_text_chunks');
  try{
   this.db.prepare('DELETE FROM asset_chunks WHERE id=? AND model=?').run(id,TEXT_MODEL);
   vectors.forEach((vector,chunk)=>statement.run(id,chunk,Buffer.from(new Float32Array(vector).buffer),TEXT_MODEL));
   this.db.exec('RELEASE replace_text_chunks');
  }catch(error){
   this.db.exec('ROLLBACK TO replace_text_chunks; RELEASE replace_text_chunks');
   throw error;
  }
 }
 async search(query,vector,isCancelled=()=>false){
   const tokens=expand(query),scores=new Map();
   if(isCancelled())return [];
   if(tokens.length){
     const match=tokens.map(group=>'('+group.map(term=>'"'+term+'"*').join(' OR ')+')').join(' OR ');
     for(const row of this.db.prepare('SELECT f.id,bm25(smart_fts) rank FROM smart_fts f JOIN assets a ON a.id=f.id WHERE smart_fts MATCH ? AND a.trash=0 ORDER BY rank LIMIT 1500').all(match)){
       scores.set(row.id,1+Math.min(2,-row.rank));
     }
   }
   if(vector){
     if(!Array.isArray(vector)||vector.length!==512||vector.some(v=>!Number.isFinite(v)))throw Error('Invalid search vector.');
     const queryNorm=vector.reduce((sum,value)=>sum+value*value,0);
     const batchSize=400;
     const lastRow=this.db.prepare('SELECT MAX(rowid) AS id FROM asset_analysis').get().id;
     const select=this.db.prepare(`SELECT s.rowid AS cursor,s.id,s.vector FROM asset_analysis s
       JOIN assets a ON a.id=s.id WHERE s.rowid>? AND s.rowid<=?
       AND s.model=? AND s.vector IS NOT NULL AND a.trash=0 ORDER BY s.rowid LIMIT ?`);
     let cursor=0;
     while(!this.closed&&!isCancelled()&&cursor<lastRow){
       const rows=select.all(cursor,lastRow,MODEL,batchSize);
       for(const row of rows){
         const values=floatVector(row.vector);
         if(!values)continue;
         let dot=0,norm=0;
         for(let i=0;i<512;i++){
           const v=values[i];
           dot+=v*vector[i];norm+=v*v;
         }
         const similarity=dot/Math.sqrt(norm*queryNorm);
         if(similarity>=.23)scores.set(row.id,(scores.get(row.id)||0)+similarity);
       }
       if(rows.length<batchSize)break;
       cursor=rows.at(-1).cursor;
       await new Promise(resolve=>setImmediate(resolve));
     }
   }
   if(isCancelled())return [];
   const words=String(query||'').trim().split(/\s+/).filter(Boolean);
   const understood=words.length>1?await this.understand(query):null;
   if(understood){
     const batchSize=400;
     const lastRow=this.db.prepare('SELECT MAX(rowid) AS id FROM asset_chunks WHERE model=?').get(TEXT_MODEL).id;
     const select=this.db.prepare(`SELECT rowid AS cursor,id,vector FROM asset_chunks
       WHERE rowid>? AND rowid<=? AND model=? ORDER BY rowid LIMIT ?`);
     let cursor=0;
     while(!this.closed&&!isCancelled()&&cursor<lastRow){
       const rows=select.all(cursor,lastRow,TEXT_MODEL,batchSize);
       for(const row of rows){
         const values=floatVector(row.vector);
         if(!values)continue;
         let dot=0,norm=0;
         for(let i=0;i<512;i++){
           const v=values[i];
           dot+=v*understood[i];norm+=v*v;
         }
         const similarity=dot/Math.sqrt(norm||1);
         if(similarity<.25)continue;
         const current=scores.get(row.id)||0;
         scores.set(row.id,Math.max(current,similarity));
       }
       if(rows.length<batchSize)break;
       cursor=rows.at(-1).cursor;
       await new Promise(resolve=>setImmediate(resolve));
     }
   }
   return [...scores].sort((a,b)=>b[1]-a[1]).slice(0,1500).map(([id])=>id);
 }
 async understand(query){
   const count=this.db.prepare('SELECT COUNT(*) n FROM asset_chunks WHERE model=?').get(TEXT_MODEL).n;
   if(!count)return null;
   return this.textEncoder?await this.textEncoder(query):await embedText(query);
 }
 caption(id,text){
  const value=String(text||'').trim().slice(0,400);
  if(this.library.deleting.has(id))return null;
  const asset=this.library.asset(id);
  if(asset.trash)return null;
  if(!value)return this.put(id,{summary:{captionUnavailable:true}});
  const originalName=this.info(id)?.originalName;
  const summary={caption:value,captionUnavailable:undefined};
  const name=needsCaption(asset,originalName)?captionName(asset,value):'';
  if(name&&name!==asset.name){
   this.library.update(id,{name});
   summary.originalName=originalName||asset.name;
  }
  const smart=this.put(id,{summary});
  if(summary.originalName)this.onUpdate({id,smart,name});
  return smart;
 }

 nextCaptionWork(){
  if(this.paused||this.powerPause||!this.captionScanPending)return null;
  if(!this.captionCandidates){
   this.db.function('canvas_needs_caption',{deterministic:true},(name,ext,imported,originalName)=>Number(needsCaption({name,ext,imported},originalName)));
   this.captionCandidates=this.db.prepare(`SELECT a.id FROM assets a JOIN asset_analysis s ON s.id=a.id
    WHERE a.trash=0 AND s.version=1 AND a.ext IN (${VISUAL_EXTENSIONS})
    AND json_extract(s.summary,'$.caption') IS NULL AND json_extract(s.summary,'$.captionUnavailable') IS NULL
    AND canvas_needs_caption(a.name,a.ext,a.imported,json_extract(s.summary,'$.originalName')) LIMIT 1`);
  }
  const id=this.captionCandidates.get()?.id;
  if(!id)this.captionScanPending=false;
  return id;
 }
 deferVisual(id,now=Date.now()){
   const previous=this.info(id)?.visualAttempts||0;
   const index=Math.min(previous,visualRetryDelays.length-1);
   return this.put(id,{summary:{visualRetry:now+visualRetryDelays[index],visualAttempts:index+1}});
 }

 nextVisualWork(){
   const paused=this.paused?'manual':this.powerPause;
   if(paused)return {paused};
   const eligible=`FROM assets a LEFT JOIN asset_analysis s ON s.id=a.id
     WHERE a.trash=0 AND s.vector IS NULL
     AND a.ext IN (${VISUAL_EXTENSIONS})`;
   const retry="COALESCE(json_extract(s.summary,'$.visualRetry'),0)";
   const now=Date.now();
   const rows=this.db.prepare(`SELECT a.id ${eligible} AND ${retry}<=? LIMIT 16`).all(now);
   if(rows.length)return {ids:rows.map(row=>row.id)};
   return this.db.prepare(`SELECT MIN(${retry}) AS retryAt ${eligible} AND ${retry}>?`).get(now);
 }

 async close(){this.closed=true;clearTimeout(this.timer);this.activeController?.abort();await this.active;}
}
module.exports={SmartIndex,palette};

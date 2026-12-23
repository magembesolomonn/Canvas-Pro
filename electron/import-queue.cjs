const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
function importError(error){
 const messages={ENOENT:'The source file is no longer available. Locate it and retry.',EACCES:'Canvas Pro could not read this file. Check its permissions and retry.',EPERM:'Canvas Pro could not read this file. Check its permissions and retry.',ENOSPC:'There is not enough disk space to import this file.',EMFILE:'Too many files are open. Wait a moment and retry.'};
 return messages[error.code]||error.message;
}
class ImportQueue {
  constructor({library,onChange=()=>{}}){this.library=library;this.onChange=onChange;this.jobs=new Map();this.waiting=[];this.active=null;this.closing=false;this.lastEvent=0;}
  enqueue(paths,folder=null){
    if(this.closing)throw new Error('Canvas Pro is closing.');
    if(!Array.isArray(paths)||!paths.length||paths.some(p=>typeof p!=='string'||!path.isAbsolute(p)))throw new Error('Choose valid files or folders.');
    if(this.waiting.length>=20)throw new Error('The import queue is full. Wait for an import to finish.');
    const job={id:crypto.randomUUID(),paths:[...paths],folder,folderId:folder?this.library.folderRecords().find(f=>f.name===folder)?.id:null,state:'queued',entries:[],failedPaths:[],controller:new AbortController(),result:{imported:0,duplicates:0,errors:[],skipped:0,ids:[],cancelled:false},processed:0,name:''};
    job.done=new Promise(resolve=>job.resolve=resolve);this.jobs.set(job.id,job);this.waiting.push(job);this.emit(true);this.pump();return job;
  }
  prune(){const finished=[...this.jobs].filter(([,j])=>!['queued','running','cancelling'].includes(j.state));for(const [id] of finished.slice(0,Math.max(0,finished.length-20)))this.jobs.delete(id);}
  snapshot(){return [...this.jobs.values()].slice(-20).reverse().map(j=>({id:j.id,state:j.state,name:j.name,processed:j.processed,imported:j.result.imported,duplicates:j.result.duplicates,skipped:j.result.skipped,failed:j.result.errors.length,error:j.error||'',canRetry:j.failedPaths.length>0||['cancelling','cancelled','failed'].includes(j.state),entries:(j.entries.length?j.entries.slice(-50):j.paths.slice(0,50).map(p=>({path:p,name:path.basename(p),state:j.state}))).map(e=>({...e}))}));}
  emit(force=false){if(force||Date.now()-this.lastEvent>=100){this.lastEvent=Date.now();this.onChange(this.snapshot());}}
  cancel(id){const job=this.jobs.get(id);if(!job||!['queued','running'].includes(job.state))return;job.controller.abort();if(job.state==='running')job.state='cancelling';if(job.state==='queued'){this.waiting=this.waiting.filter(j=>j!==job);job.state='cancelled';job.result.cancelled=true;job.resolve(job.result);}this.prune();this.emit(true);}
  destination(job){if(!job.folderId)return job.folder;const folder=this.library.folderRecords().find(f=>f.id===job.folderId);if(!folder)throw new Error('The destination collection no longer exists.');return folder.name;}
  retry(id){const job=this.jobs.get(id);if(!job||!['completed','cancelled','failed'].includes(job.state))throw new Error('This import cannot be retried yet.');return this.enqueue(job.state==='cancelled'||!job.failedPaths.length?job.paths:job.failedPaths,this.destination(job));}
  failEntry(job,source,error){
    const entry={path:source,name:path.basename(source),state:'failed',error:importError(error)};
    job.entries.push(entry);if(job.entries.length>300)job.entries.shift();
    job.failedPaths.push(source);job.result.errors.push(entry.name+': '+entry.error);job.processed++;
    this.emit();
  }
  async importOne(source,job,signal){
    signal.throwIfAborted();
    const entry={path:source,name:path.basename(source),state:'importing'};job.entries.push(entry);if(job.entries.length>300)job.entries.shift();job.name=entry.name;this.emit();
    try{
      const result=await this.library.importFile(source,this.destination(job),{signal});
      if(result.imported){job.result.imported++;job.result.ids.push(result.imported);entry.state='completed';}
      else if(result.duplicate){job.result.duplicates++;job.result.ids.push(result.duplicate);entry.state='duplicate';}
      else{job.result.skipped++;entry.state='skipped';}
      job.processed++;
    }catch(error){
      if(signal.aborted){entry.state='cancelled';throw error;}
      entry.state='failed';entry.error=importError(error);job.failedPaths.push(source);job.result.errors.push(entry.name+': '+entry.error);job.processed++;
    }
    this.emit();
  }
  async run(job){
    const signal=job.controller.signal,queue=[],waiters=[];
    let traversalDone=false,failure=null;
    const wake=()=>{while(waiters.length)waiters.shift()();};
    const wait=()=>new Promise(resolve=>waiters.push(resolve));
    const fail=error=>{if(!failure)failure=error;wake();};
    const onAbort=()=>wake();
    signal.addEventListener('abort',onAbort,{once:true});
    const worker=async()=>{
      while(true){
        if(failure)throw failure;
        signal.throwIfAborted();
        if(queue.length){
          const source=queue.shift();wake();
          try{await this.importOne(source,job,signal);}
          catch(error){if(!signal.aborted)fail(error);throw error;}
          continue;
        }
        if(traversalDone)return;
        await wait();
      }
    };
    const workers=Array.from({length:4},()=>worker());
    const walk=async source=>{
      if(failure)throw failure;
      signal.throwIfAborted();
      let stat;
      try{stat=await fs.promises.lstat(source);}
      catch(error){if(signal.aborted)throw error;this.failEntry(job,source,error);return;}
      signal.throwIfAborted();
      if(stat.isSymbolicLink()){job.result.skipped++;return;}
      if(stat.isDirectory()){
        try{
          const directory=await fs.promises.opendir(source);
          for await(const item of directory){signal.throwIfAborted();if(failure)throw failure;if(!item.name.startsWith('.'))await walk(path.join(source,item.name));}
        }catch(error){
          if(signal.aborted||failure)throw error;
          this.failEntry(job,source,error);
        }
        return;
      }
      if(!stat.isFile()){job.result.skipped++;return;}
      queue.push(source);wake();
      while(queue.length>=16&&!failure&&!signal.aborted)await wait();
    };
    let walkError=null;
    try{for(const source of job.paths)await walk(source);}
    catch(error){walkError=error;fail(error);}
    finally{traversalDone=true;wake();}
    const results=await Promise.allSettled(workers);
    signal.removeEventListener('abort',onAbort);
    if(walkError)throw walkError;
    const rejected=results.find(result=>result.status==='rejected');
    if(rejected)throw rejected.reason;
    if(failure)throw failure;
  }
  pump(){
    if(this.active||this.closing)return;
    const job=this.waiting.shift();if(!job)return;this.active=job;job.state='running';this.emit(true);
    this.task=(async()=>{try{if(job.folder&&!this.library.folders().includes(this.destination(job)))throw new Error('The destination collection no longer exists.');await this.run(job);job.state='completed';}catch(error){job.state=job.controller.signal.aborted?'cancelled':'failed';job.result.cancelled=job.state==='cancelled';if(!job.result.cancelled){job.error=error.message;job.result.errors.push(error.message);}}
    finally{this.active=null;job.resolve(job.result);this.prune();this.emit(true);this.pump();}})();
  }
  async close(){this.closing=true;for(const job of this.waiting.slice())this.cancel(job.id);if(this.active)this.cancel(this.active.id);await this.task;}
}
module.exports={ImportQueue};

const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');const {Library}=require('../electron/library.cjs');const {ImportQueue}=require('../electron/import-queue.cjs');
function fixture(){const root=fs.mkdtempSync('/private/tmp/canvas-import-queue-');const library=new Library(path.join(root,'Library'));const file=name=>{const full=path.join(root,name);fs.writeFileSync(full,name);return full;};return {root,library,file};}
test('imports serialize, report per-file outcomes and retry only failed files',async()=>{const f=fixture();let q;try{const first=f.file('first.txt'),second=f.file('second.txt'),missing=path.join(f.root,'missing.txt');q=new ImportQueue({library:f.library});const a=q.enqueue([first,missing]);const b=q.enqueue([second]);const [ra,rb]=await Promise.all([a.done,b.done]);assert.equal(ra.imported,1);assert.equal(ra.errors.length,1);assert.equal(rb.imported,1);assert.equal(q.snapshot().find(j=>j.id===a.id).entries.find(e=>e.path===missing).state,'failed');fs.writeFileSync(missing,'recovered');const retried=await q.retry(a.id).done;assert.equal(retried.imported,1);assert.equal(retried.duplicates,0);assert.equal(f.library.list().length,3);}finally{await q?.close();f.library.close();fs.rmSync(f.root,{recursive:true,force:true});}});
test('cancellation stops queued work and shutdown drains an active copy',async()=>{const f=fixture();let q,release,entered;try{const first=f.file('first.txt'),second=f.file('second.txt');const started=new Promise(r=>entered=r),gate=new Promise(r=>release=r);const original=f.library.importFile.bind(f.library);f.library.importFile=async(...args)=>{entered();await gate;return original(...args);};q=new ImportQueue({library:f.library});const a=q.enqueue([first]);await started;const b=q.enqueue([second]);q.cancel(b.id);const closed=q.close();release();await closed;assert.equal((await a.done).cancelled,true);assert.equal((await b.done).cancelled,true);assert.equal(f.library.list().length,0);assert.throws(()=>q.enqueue([first]),/closing/);}finally{release?.();await q?.close();f.library.close();fs.rmSync(f.root,{recursive:true,force:true});}});

test('folder imports pipeline small files with bounded concurrency',async()=>{
 const f=fixture();let q;
 try{
  const folder=path.join(f.root,'many');fs.mkdirSync(folder);
  for(let i=0;i<12;i++)fs.writeFileSync(path.join(folder,'file-'+i+'.txt'),'body '+i);
  let active=0,peak=0;const original=f.library.importFile.bind(f.library);
  f.library.importFile=async(...args)=>{active++;peak=Math.max(peak,active);await new Promise(resolve=>setTimeout(resolve,20));try{return await original(...args);}finally{active--;}};
  q=new ImportQueue({library:f.library});
  const result=await q.enqueue([folder]).done;
  assert.equal(result.imported,12);
  assert.ok(peak>1,'imports should overlap');
  assert.ok(peak<=4,'imports should stay bounded');
  assert.equal(f.library.list().length,12);
 }finally{await q?.close();f.library.close();fs.rmSync(f.root,{recursive:true,force:true});}
});

const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');const {MediaCache}=require('../electron/media-cache.cjs');
function fixture(){const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'canvas-media-jobs-')),started=[],killed=[],pending=new Map();const library={root,asset:id=>({id}),file:id=>id};const execute=(_command,[id,prefix])=>{started.push(id);let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j;});promise.child={kill(){killed.push(id);reject(Error('cancelled'));}};pending.set(id,()=>{fs.writeFileSync(prefix+'.json',JSON.stringify({duration:5,peaks:[]}));resolve({});});return promise;};return {root,started,killed,pending,cache:new MediaCache(library,'fixture',{execute})};}
test('scrolling away cancels offscreen background analysis and allows a later retry',async()=>{const f=fixture();try{f.cache.setVisible(['a']);const first=f.cache.get('a');f.cache.setVisible([]);const result=await Promise.race([first,new Promise((_,reject)=>setTimeout(()=>reject(Error('Offscreen analysis was not cancelled')),300))]);assert.equal(result.deferred,true);assert.deepEqual(f.killed,['a']);f.cache.setVisible(['a']);const retry=f.cache.get('a');f.pending.get('a')();assert.equal((await retry).duration,5);}finally{await f.cache.cancelAndDrain([...f.cache.pending.keys()]);fs.rmSync(f.root,{recursive:true,force:true});}});
test('preview requests promote queued analysis ahead of gallery work',async()=>{const f=fixture();try{f.cache.setVisible(['a','b','c']);const a=f.cache.get('a'),b=f.cache.get('b'),c=f.cache.get('c');f.cache.get('c',true);f.pending.get('a')();await a;await new Promise(r=>setImmediate(r));assert.deepEqual(f.started,['a','c']);f.pending.get('c')();await c;await new Promise(r=>setImmediate(r));f.pending.get('b')();await b;}finally{await f.cache.cancelAndDrain([...f.cache.pending.keys()]);fs.rmSync(f.root,{recursive:true,force:true});}});

test('bulk cancellation drains active work and preserves unrelated previews', async t => {
  const f = fixture();
  t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  f.cache.setVisible(['a', 'b', 'c']);
  const active = f.cache.get('a');
  const queued = f.cache.get('b');
  const preview = f.cache.get('c', true);
  await f.cache.cancelAndDrain(['a', 'b']);
  assert.equal((await active).unavailable, true);
  assert.equal((await queued).unavailable, true);
  assert.deepEqual(f.started, ['a', 'c']);
  assert.equal((await f.cache.get('b', true)).unavailable, true);
  f.pending.get('c')();
  assert.equal((await preview).duration, 5);
  assert.equal(f.cache.pending.size, 0);
});

test('without a helper, reuse existing metadata and skip process launches', async t => {
  const f = fixture();
  t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  f.cache.executable = null;
  fs.writeFileSync(f.cache.prefix('a') + '.json', '{"duration":8}');
  assert.equal((await f.cache.get('a')).duration, 8);
  assert.equal((await f.cache.get('b', true)).unavailable, true);
  assert.deepEqual(f.started, []);
});

test('repeated visibility updates cancel once and retain priority work', async t => {
  const f = fixture();
  t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  const ids = Array.from({length: 100}, (_, index) => String(index));
  f.cache.setVisible(ids);
  const jobs = ids.map(id => f.cache.get(id));
  const preview = f.cache.get('preview', true);
  f.cache.setVisible([]);
  f.cache.setVisible([]);
  const drained = f.cache.cancelAndDrain(ids);
  assert.deepEqual(f.killed, ['0']);
  await drained;
  assert.ok((await Promise.all(jobs)).every(result => result.deferred));
  assert.deepEqual(f.started, ['0', 'preview']);
  f.pending.get('preview')();
  assert.equal((await preview).duration, 5);
  assert.equal(f.cache.pending.size, 0);
});

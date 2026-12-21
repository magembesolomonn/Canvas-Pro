const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const {Library}=require('../electron/library.cjs');
test('imports arbitrary files, preserves original bytes, deduplicates and persists edits',async()=>{const temp=fs.mkdtempSync(path.join(os.tmpdir(),'agagwu-test-'));let lib;try{const source=path.join(temp,'drawing.design');fs.writeFileSync(source,Buffer.from([0,255,27,31]));const root=path.join(temp,'library');lib=new Library(root);lib.addFolder('References');const r=await lib.importFile(source,'References');assert.ok(r.imported);assert.deepEqual(fs.readFileSync(lib.file(r.imported)),fs.readFileSync(source));const dup=await lib.importFile(source);assert.equal(dup.duplicate,r.imported);assert.equal(lib.list().length,1);lib.update(r.imported,{name:'New name',notes:'A note',tags:[' blue ','blue',''],rating:5,trash:true});assert.deepEqual(lib.list()[0].tags,['blue']);assert.equal(lib.list()[0].trash,1);lib.close();lib=new Library(root);assert.equal(lib.list()[0].notes,'A note');assert.deepEqual(lib.list()[0].folders,['References']);lib.update(r.imported,{trash:false});assert.equal(lib.list()[0].trash,0);assert.equal(fs.existsSync(source),true);assert.throws(()=>lib.update(r.imported,{rating:99}));assert.throws(()=>lib.file('../bad'));}finally{lib?.close();fs.rmSync(temp,{recursive:true,force:true});}});
test('duplicate added to another collection retains both memberships',async()=>{const temp=fs.mkdtempSync(path.join(os.tmpdir(),'agagwu-test-'));const lib=new Library(path.join(temp,'library'));try{const p=path.join(temp,'file.pdf');fs.writeFileSync(p,'sample');const a=await lib.importFile(p,'One');await lib.importFile(p,'Two');assert.deepEqual(lib.list()[0].folders,['One','Two']);assert.equal(lib.list()[0].id,a.imported);}finally{lib.close();fs.rmSync(temp,{recursive:true,force:true});}});

test('aspect ratios persist independently from asset metadata',async()=>{const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'asset-ratio-'));let lib;try{lib=new Library(path.join(tmp,'library'));const source=path.join(tmp,'photo.png');fs.writeFileSync(source,'fixture');const {imported:id}=await lib.importFile(source);lib.setAspectRatios([[id,2/3]]);assert.equal(lib.list()[0].aspectRatio,2/3);lib.close();lib=new Library(path.join(tmp,'library'));assert.equal(lib.list()[0].aspectRatio,2/3);lib.setAspectRatios([[id,-1]]);assert.equal(lib.list()[0].aspectRatio,2/3);}finally{lib?.close();fs.rmSync(tmp,{recursive:true,force:true});}});

test('concurrent identical imports deduplicate and importing a trashed file restores it',async()=>{const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'canvas-race-'));let lib;try{lib=new Library(path.join(tmp,'library'));const file=path.join(tmp,'sample.png');fs.writeFileSync(file,Buffer.alloc(1024,3));const results=await Promise.all([lib.importFile(file),lib.importFile(file)]);assert.equal(lib.list().length,1);assert.equal(results.filter(r=>r.imported).length,1);assert.equal(results.filter(r=>r.duplicate).length,1);const id=lib.list()[0].id;lib.update(id,{trash:true});const again=await lib.importFile(file);assert.equal(again.duplicate,id);assert.equal(lib.asset(id).trash,0);assert.ok(fs.existsSync(file));}finally{lib?.close();fs.rmSync(tmp,{recursive:true,force:true});}});

test('bulk rename only expands placeholders in the pattern and preserves literal filenames', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-rename-'));
  const library = new Library(root);
  t.after(() => { library.close(); fs.rmSync(root, {recursive:true, force:true}); });
  const ids = [];
  for (const name of ['cost $& {n}.png', 'page $1.pdf']) {
    const file = path.join(root, name);
    fs.writeFileSync(file, name);
    ids.push((await library.importFile(file)).imported);
  }
  library.updateMany(ids, {type:'rename', pattern:'{n} - {name} ({n})'});
  assert.deepEqual(ids.map(id => library.asset(id).name), ['1 - cost $& {n} (1).png', '2 - page $1 (2).pdf']);
});

test('bulk restore leaves the whole selection in Trash when one original is missing', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-restore-'));
  const library = new Library(root);
  t.after(() => { library.close(); fs.rmSync(root, {recursive:true, force:true}); });
  const file = path.join(root, 'file.png');
  fs.writeFileSync(file, 'first');
  const {imported:first} = await library.importFile(file);
  fs.writeFileSync(file, 'second');
  const {imported:second} = await library.importFile(file);
  library.update(first, {trash:true});
  fs.unlinkSync(library.file(second));
  library.markMissing(second);
  assert.throws(() => library.updateMany([first, second], {type:'trash', trash:false}), /Nothing was restored/);
  assert.equal(library.asset(first).trash, 1);
  assert.equal(library.asset(second).trash, 1);
});

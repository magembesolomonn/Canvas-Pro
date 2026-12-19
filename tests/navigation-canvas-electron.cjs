const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {app}=require('electron'),{Library}=require('../electron/library.cjs');
const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'canvas-navigation-'));
process.env.ASSET_TEST_MODE='1';
process.env.AGAGWU_DATA_DIR=root;
process.on('exit',()=>fs.rmSync(root,{recursive:true,force:true}));
require('../electron/main.cjs');

const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function poll(check){
 for(let i=0;i<600;i++){const value=await check();if(value)return value;await wait(20);}
 throw Error('Navigation test timed out');
}
(async()=>{
 const library=new Library(path.join(root,'Library'));
 const id=(await library.importFile(path.join(__dirname,'fixtures','Landscape.png'))).imported;
 const asset=library.asset(id);
 library.addFolder('References');
 const insert=library.db.prepare('INSERT INTO assets(id,name,ext,size,hash,stored,created,imported,folders) VALUES(?,?,?,?,?,?,?,?,?)');
 for(let i=0;i<360;i++)insert.run(crypto.randomUUID(),'Fixture '+i+'.png',asset.ext,asset.size,'fixture-'+i,asset.stored,asset.created,asset.imported,'["References"]');
 library.close();
 await app.whenReady();
 const win=global.assetTestWindow;
 win.setSize(960,640);
 win.webContents.setBackgroundThrottling(false);
 if(win.webContents.isLoading())await new Promise(resolve=>win.webContents.once('did-finish-load',resolve));
 const run=code=>win.webContents.executeJavaScript(code);
 const loaded=()=>run('catalogKey===JSON.stringify(catalogQuery())&&!catalogLoading');
 const settledScroll=async()=>{
  let previous=null;
  for(let i=0;i<120;i++){
   const value=await run("$('#gallery').scrollTop");
   if(previous!==null&&Math.abs(value-previous)<1)return value;
   previous=value;
   await new Promise(resolve=>setTimeout(resolve,25));
  }
  return run("$('#gallery').scrollTop");
 };
 await poll(loaded);
 assert.equal(await run('assets.length'),120);
 await run("$('#gallery').scrollTop=$('#gallery').scrollHeight;renderWindow()");
 await poll(()=>run('assets.length===240&&!catalogLoading'));
 await run("$('#gallery').scrollTop=layout.positions[155].y;renderWindow()");
 const allTop=await run("$('#gallery').scrollTop");
 await run("setView('folder','References')");
 await poll(loaded);
 await run("$('#gallery').scrollTop=layout.positions[47].y;renderWindow()");
 const folderTop=await run("$('#gallery').scrollTop");
 await run("setView('all')");
 await poll(loaded);
 assert.ok(Math.abs(await settledScroll()-allTop)<3);
 await run("setView('folder','References')");
 await poll(loaded);
 assert.ok(Math.abs(await settledScroll()-folderTop)<3);
 await run("setView('tags')");
 await poll(loaded);
 assert.equal(await run("$('#empty h2').textContent"),'No tags yet');
 assert.equal(await run('visible.length'),0);
 await run(`(async()=>{await api.bulkUpdate(['${id}'],{type:'tags',tags:['sample']});await refreshCurrent();})()`);
 await poll(()=>run("$('.tag-card img')?.naturalWidth>0"));
 assert.deepEqual(await run("[$('.tag-card strong').textContent,$('.tag-count').textContent,$('#empty').hidden,$('#gallery').hidden]"),['sample','1 item',true,true]);
 const [left,top,bottom]=await run("Array.from(document.querySelectorAll('.tag-tile'),tile=>tile.getBoundingClientRect().toJSON())");
 assert.ok(top.width>0&&Math.abs(left.width-2*top.width)<2);
 assert.ok(left.right<top.left&&top.bottom<bottom.top);
 assert.equal(left.bottom,bottom.bottom);
 await run("$('.tag-card').click()");
 await poll(loaded);
 assert.deepEqual(await run('visible.map(a=>a.id)'),[id]);
 assert.equal(await run("$('#view-title').textContent"),'sample');
 await run("$('#clear-result-filter').click()");
 await poll(loaded);
 assert.equal(await run("document.activeElement===$('.tag-card')"),true);
 await run(`(async()=>{
  const ids=(await api.list(500,0)).assets.map(a=>a.id);
  await api.bulkUpdate(ids.filter(value=>value!=='${id}').slice(0,2),{type:'tags',tags:['Pair']});
  await api.bulkUpdate(ids,{type:'tags',tags:['All references']});
  await refreshCurrent();
 })()`);
 const cards=await run(`Object.fromEntries(Array.from(document.querySelectorAll('.tag-card'),card=>[
  card.querySelector('strong').textContent,[card.querySelector('.tag-count').textContent,card.querySelectorAll('img').length]
 ]))`);
 assert.deepEqual(cards,{'All references':['361 items',3],Pair:['2 items',2],sample:['1 item',1]});
 await run("Array.from(document.querySelectorAll('.tag-card')).find(card=>card.querySelector('strong').textContent==='All references').click()");
 await poll(loaded);
 assert.equal(await run('catalogTotal'),361);
 await run("setView('tags')");
 await poll(loaded);
 assert.equal(await run("$('#tags-bar').hidden"),false);
 await run("$('#search').value='Landscape.png';render()");
 await poll(loaded);
 assert.deepEqual(await run("tagCards.map(card=>card.count)"),[1,1]);
 await run("$('#search').value='';render()");
 await poll(loaded);
 console.log('GALLERY_POSITION_AND_TAGS_OK');

 await run("(async()=>{const board=await api.canvasCreate('Editing audit');await CanvasWorkspace.open(board.id);})()");
 await poll(()=>run("!!CanvasWorkspace.doc"));
 const rect=await run("$('#canvas-viewport').getBoundingClientRect().toJSON()");
 async function click(x,y,count=1){
  win.webContents.sendInputEvent({type:'mouseDown',x,y,button:'left',clickCount:count});
  await wait(25);
  win.webContents.sendInputEvent({type:'mouseUp',x,y,button:'left',clickCount:count});
  await wait(35);
 }
 for(const [tool,dx,dy] of [['text',40,50],['sticky',350,55],['list',60,250]]){
  const x=Math.round(rect.x+dx),y=Math.round(rect.y+dy);
  await run(`document.querySelector('[data-canvas-tool="${tool}"]').click()`);
  await click(x,y);
  await poll(()=>run("document.activeElement?.matches('.board-text[contenteditable=true]')"));
  const itemId=await run('CanvasWorkspace.editing.id');
  if(tool==='text')await run("document.execCommand('insertText',false,'Original text')");
  if(tool==='list')assert.equal(await run('window.getSelection().toString()'),'First item');
  await run("document.activeElement.blur()");
  await click(x+14,y+14,1);
  await click(x+14,y+14,2);
  await poll(()=>run(`CanvasWorkspace.editing?.id==='${itemId}'`));
  await run("(()=>{const selection=window.getSelection();selection.selectAllChildren(document.activeElement);selection.collapseToEnd();})()");
  await run("document.execCommand('insertText',false,' edited');document.activeElement.blur()");
  assert.match(await run(`CanvasWorkspace.doc.items.get('${itemId}').data.text`),/ edited$/);
 }
 await run("document.querySelector('[data-canvas-tool=arrow]').click()");
 const x=Math.round(rect.x+15),y=Math.round(rect.y+200);
 win.webContents.sendInputEvent({type:'mouseDown',x,y,button:'left',clickCount:1});
 await poll(()=>run("CanvasWorkspace.gesture?.type==='stroke'"));
 win.webContents.sendInputEvent({type:'mouseMove',x:x+170,y:y+12,button:'left'});
 await wait(70);
 assert.equal(await run("document.querySelectorAll('.canvas-snap-guide:not([hidden])').length"),0);
 win.webContents.sendInputEvent({type:'mouseUp',x:x+170,y:y+12,button:'left',clickCount:1});
 await poll(()=>run("!CanvasWorkspace.gesture"));
 const zoom=await run('CanvasWorkspace.doc.camera.zoom');
 await run("$('#canvas-zoom-in').click()");
 assert.ok(await run('CanvasWorkspace.doc.camera.zoom')>zoom);
 await run("$('#canvas-zoom-out').click();$('#canvas-fit').click();$('#canvas-undo').click()");
 assert.equal(await run("[...CanvasWorkspace.doc.items.values()].filter(item=>item.data.shape==='arrow').length"),0);
 await run("$('#canvas-redo').click();$('#canvas-library').click()");
 assert.equal(await run("$('#canvas-tray').hidden"),false);
 await run("$('#canvas-tray-close').click()");
 assert.equal(await run("$('#canvas-tray').hidden"),true);
 await run('CanvasWorkspace.flushAll()');
 const board=await run('api.canvasGet(CanvasWorkspace.doc.board.id)');
 assert.equal(board.items.filter(item=>item.data.text?.endsWith(' edited')).length,3);
 assert.equal(board.items.filter(item=>item.data.shape==='arrow').length,1);
 console.log('CANVAS_REAL_DOUBLE_CLICK_AND_ARROW_OK');
 const revealed=await run(`(async()=>{
  const target='${id}',boardId=CanvasWorkspace.doc.board.id;
  const {items}=await CanvasWorkspace.addAssets(boardId,[target])||{items:[]};
  const placement=items[0]||[...CanvasWorkspace.doc.items.values()].find(item=>item.assetId===target);
  const reveal=async()=>{
   const button=[...$('#inspector').querySelectorAll('button')].find(button=>button.textContent==='Show in library');
   button.click();
   const deadline=Date.now()+8000;
   const gallery=$('#gallery');
   const isVisible=()=>{
    const position=layout?.byId.get(target);
    return !!position&&position.y+position.height>gallery.scrollTop&&position.y<gallery.scrollTop+gallery.clientHeight;
   };
   while(Date.now()<deadline){
    if(selected===target&&isVisible())break;
    await new Promise(resolve=>setTimeout(resolve,25));
   }
   return {selected:selected===target,inViewport:isVisible()};
  };
  const unfiltered=await reveal();
  await CanvasWorkspace.open(boardId);
  CanvasWorkspace.select([placement.id]);
  $('#type').value='video';
  return {unfiltered,filtered:await reveal()};
 })()`);
 console.log('CANVAS_SHOW_IN_LIBRARY',JSON.stringify(revealed));
 assert.deepEqual(revealed,{unfiltered:{selected:true,inViewport:true},filtered:{selected:true,inViewport:true}});
 await run("setView('tags',null,false,{clearSearch:true})");
 await poll(loaded);
 win.setSize(1400,780);
 win.webContents.debugger.attach();
 await win.webContents.debugger.sendCommand("Emulation.setFocusEmulationEnabled",{enabled:true});
 await poll(()=>run("document.hasFocus()&&!$('.sidebar').inert"));
 const checkShortcutFocus=require('./shortcut-focus.cjs');
 await checkShortcutFocus(run,'.tag-card');
 await checkShortcutFocus(run,'#navigation button[aria-label="Tags"]');
 win.webContents.debugger.detach();
 app.quit();
})().catch(error=>{console.error(error);app.exit(1);});

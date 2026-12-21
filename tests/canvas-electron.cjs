process.env.ASSET_TEST_MODE='1';process.env.AGAGWU_DATA_DIR='/private/tmp/canvas-board-ui-'+Date.now();
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict'),electron=require('electron'),{app}=electron;let copied='';electron.clipboard.writeText=async text=>{copied=text;};electron.clipboard.readText=async()=>copied;let confirmation=1;electron.dialog.showMessageBox=async()=>({response:confirmation});const{Library}=require('../electron/library.cjs'),{CanvasStore}=require('../electron/canvas-store.cjs');require(process.env.ASSET_LIBRARY_MAIN||'../electron/main.cjs');const wait=ms=>new Promise(r=>setTimeout(r,ms));async function poll(fn,timeout=12000){const end=Date.now()+timeout;while(Date.now()<end){const result=await fn();if(result)return result;await wait(25);}throw Error('Canvas UI test timed out');}
let lib,server;
(async()=>{lib=new Library(path.join(process.env.AGAGWU_DATA_DIR,'Library'));const ids=[];for(const name of ['Square','Portrait','Landscape'])ids.push((await lib.importFile(path.join(__dirname,'fixtures',name+'.png'))).imported);lib.setAspectRatios([[ids[0],1],[ids[1],2/3],[ids[2],16/9]]);const audio=(await lib.importFile(path.join(__dirname,'fixtures/test-tone.wav'))).imported;lib.addFolder('Inspiration');lib.update(ids[0],{folders:['Inspiration']});const store=new CanvasStore(lib);const png=fs.readFileSync(path.join(__dirname,'fixtures/Square.png'));server=http.createServer((req,res)=>{if(req.url==='/cover.png'){res.setHeader('Content-Type','image/png');res.end(png);}else{res.setHeader('Content-Type','text/html');res.end('<title>Board bookmark</title><meta property="og:image" content="/cover.png"><h1>Board inspiration</h1>');}});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;await app.whenReady();const win=global.assetTestWindow;win.webContents.setBackgroundThrottling(false);win.webContents.on('render-process-gone',(_,details)=>console.log('CANVAS_RENDERER_GONE',JSON.stringify(details)));win.webContents.on('will-navigate',(_,url)=>console.log('CANVAS_WILL_NAVIGATE',url));win.on('closed',()=>console.log('CANVAS_WINDOW_CLOSED'));if(win.webContents.isLoading())await new Promise(r=>win.webContents.once('did-finish-load',r));const run=s=>win.webContents.executeJavaScript(s);const errors=[];win.webContents.on('console-message',event=>{if(event.level==='error'&&!event.message.startsWith('Failed to load resource'))errors.push(event.message);});await run('refresh()');
 const settle=()=>run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');function key(keyCode,modifiers=[]){win.webContents.sendInputEvent({type:'keyDown',keyCode,modifiers});win.webContents.sendInputEvent({type:'keyUp',keyCode,modifiers});}
 async function drag(from,to,modifiers=[]){for(const [type,p]of [['mouseMove',from],['mouseDown',from],['mouseMove',to],['mouseUp',to]]){win.webContents.sendInputEvent({type,x:Math.round(p.x),y:Math.round(p.y),button:'left',clickCount:1,modifiers});await wait(35);}await settle();}
 await run(`select('${ids[0]}');select('${ids[1]}',{metaKey:true});renderInspector();api.contextMenu(selection.values())`);const addMenu=global.canvasFileMenu.getMenuItemById('canvas');assert.ok(addMenu);addMenu.submenu.items.find(i=>i.label==='New Canvas…').click();await poll(()=>run("$('#canvas-dialog').open"));await run("$('#canvas-name').value='Open ideas';$('#canvas-dialog-form').requestSubmit()");await poll(()=>run("view==='canvas'&&CanvasWorkspace.doc?.items.size===2"));await settle();const boardId=await run('CanvasWorkspace.doc.board.id');assert.equal(store.get(boardId).items.length,2);assert.equal(lib.list().length,4);assert.equal(await run("$('.filter-bar').hidden"),true);assert.ok(await run("$('#canvas-navigation button.active')!==null"),JSON.stringify(await run(`({view,id:CanvasWorkspace.doc.board.id,boards:CanvasWorkspace.boards,html:$('#canvas-navigation').innerHTML})`)));console.log('CANVAS_CREATE_FROM_SELECTION_OK');
 const originalSize=win.getSize();win.setSize(960,640);await settle();await run('CanvasWorkspace.toggleTray(true)');await settle();const narrowLayout=await run(`(()=>{const dock=$('.canvas-dock').getBoundingClientRect(),tray=$('#canvas-tray').getBoundingClientRect(),root=$('#canvas-workspace').getBoundingClientRect();const overlap=!(dock.right<=tray.left||dock.left>=tray.right||dock.bottom<=tray.top||dock.top>=tray.bottom);return {dock:{width:dock.width,scrollWidth:$('.canvas-dock').scrollWidth,bottom:dock.bottom,left:dock.left,right:dock.right},tray:{left:tray.left,top:tray.top,right:tray.right,bottom:tray.bottom},root:{left:root.left,right:root.right,bottom:root.bottom},viewport:$('#canvas-viewport').getBoundingClientRect().width,overlap,tools:[...document.querySelectorAll('[data-canvas-tool]')].map(button=>({label:button.getAttribute('aria-label'),visible:button.getClientRects().length>0,icon:button.querySelector('.sf-symbol')?.style.getPropertyValue('--symbol')}))};})()`);assert.ok(narrowLayout.dock.scrollWidth<=narrowLayout.dock.width+1,JSON.stringify(narrowLayout));assert.ok(!narrowLayout.overlap,'The tool dock must stay clear of the library tray: '+JSON.stringify(narrowLayout));assert.ok(narrowLayout.dock.bottom<=narrowLayout.root.bottom+1&&narrowLayout.dock.left>=narrowLayout.root.left-1,JSON.stringify(narrowLayout));assert.ok(narrowLayout.tray.right<=narrowLayout.root.right&&narrowLayout.tray.bottom<=narrowLayout.root.bottom,JSON.stringify(narrowLayout));assert.ok(narrowLayout.viewport>200,JSON.stringify(narrowLayout));assert.ok(narrowLayout.tools.every(tool=>tool.visible&&tool.icon&&!tool.icon.includes('file.png')),JSON.stringify(narrowLayout.tools));await run('CanvasWorkspace.toggleTray(false)');win.setSize(...originalSize);await settle();console.log('CANVAS_NARROW_LAYOUT_OK',JSON.stringify(narrowLayout));
 const trayNavigation=await run(`(()=>{
  const w=CanvasWorkspace,item=w.doc.items.values().next().value;
  w.select([item.id]);
  const x=item.data.x;
  w.toggleTray(true);
  const tab=$('#canvas-tab-files');
  tab.focus();
  tab.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
  return [document.activeElement.id,w.doc.items.get(item.id).data.x-x];
 })()`);
 assert.deepEqual(trayNavigation,['canvas-tab-collections',0]);
 await run("$('.canvas-tray-folder').click()");
 await poll(()=>run("!$('#canvas-tray-back').hidden"));
 assert.deepEqual(await run('CanvasWorkspace.trayData.map(asset=>asset.id)'),[ids[0]]);
 assert.equal(await run('CanvasWorkspace.doc.items.size'),2);
 await run("$('#canvas-tray-back').click()");
 assert.equal(await run("$('.canvas-tray-folder').textContent"),'Inspiration');
 await run("$('[data-canvas-tab=files]').click(); CanvasWorkspace.toggleTray(false)");
 const layers=await run("({tray:Number(getComputedStyle($('#canvas-tray')).zIndex),selection:Number(getComputedStyle($('.canvas-selection-tools')).zIndex)})");assert.ok(layers.tray>layers.selection,JSON.stringify(layers));
 const first=await run('CanvasWorkspace.doc.items.values().next().value.id');await run(`CanvasWorkspace.select(['${first}'])`);await settle();const before=await run(`structuredClone(CanvasWorkspace.doc.items.get('${first}').data)`);const pos=await run(`(()=>{const r=CanvasWorkspace.nodes.get('${first}').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);await drag(pos,{x:pos.x+100,y:pos.y+55});const moved=await run(`structuredClone(CanvasWorkspace.doc.items.get('${first}').data)`);assert.ok(moved.x>before.x+20);assert.ok(moved.y>before.y+10);const handle=await run(`(()=>{const r=document.querySelector('.canvas-resize-handle.handle-se').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);await drag(handle,{x:handle.x+70,y:handle.y+50});const resized=await run(`structuredClone(CanvasWorkspace.doc.items.get('${first}').data)`);assert.ok(resized.width>moved.width+10);assert.ok(Math.abs(resized.width/resized.height-moved.width/moved.height)<.01);await run('CanvasWorkspace.undo()');assert.equal(await run(`CanvasWorkspace.doc.items.get('${first}').data.width`),moved.width);await run('CanvasWorkspace.undo(true)');assert.equal(await run(`CanvasWorkspace.doc.items.get('${first}').data.width`),resized.width);console.log('CANVAS_POINTER_MOVE_RESIZE_UNDO_OK');
 const camera=await run('structuredClone(CanvasWorkspace.doc.camera)');const v=await run(`(()=>{const r=$('#canvas-viewport').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);await run("CanvasWorkspace.setTool('hand')");await drag(v,{x:v.x-90,y:v.y+40});assert.ok((await run('CanvasWorkspace.doc.camera.x'))<camera.x-50);await run('CanvasWorkspace.zoom(1.25)');assert.ok(await run(`CanvasWorkspace.doc.camera.zoom>${camera.zoom}`));await run("CanvasWorkspace.setTool('select');CanvasWorkspace.fit()");await settle();console.log('CANVAS_PAN_ZOOM_OK');
 await run("CanvasWorkspace.setTool('text')");await drag({x:v.x,y:v.y},{x:v.x,y:v.y});await poll(()=>run("document.activeElement?.classList.contains('board-text')"));await run(`document.activeElement.textContent='An open canvas for ideas';document.activeElement.dispatchEvent(new InputEvent('input',{bubbles:true}));document.activeElement.blur()`);await run("CanvasWorkspace.setTool('ellipse')");await drag({x:v.x-60,y:v.y-70},{x:v.x+130,y:v.y+50});assert.ok(await run("[...CanvasWorkspace.doc.items.values()].some(i=>i.kind==='text'&&i.data.text==='An open canvas for ideas')"));assert.ok(await run("[...CanvasWorkspace.doc.items.values()].some(i=>i.kind==='shape'&&i.data.shape==='ellipse')"));await run(`const c=$('#inspector input[type=color]');c.value='#c4d7e8';c.dispatchEvent(new Event('change'));CanvasWorkspace.viewport.focus()`);key('D',['meta']);await wait(100);const count=await run('CanvasWorkspace.doc.items.size');key('Backspace',['meta']);await poll(()=>run(`CanvasWorkspace.doc.items.size===${count-1}`));assert.ok(ids.every(id=>lib.asset(id).trash===0));key('Z',['meta']);await poll(()=>run(`CanvasWorkspace.doc.items.size===${count}`));console.log('CANVAS_TEXT_SHAPES_SAFE_DELETE_OK');
 key('C',['meta']);await poll(()=>copied.startsWith('CanvasProItems\n'));await run('CanvasWorkspace.paste()');assert.equal(await run('CanvasWorkspace.doc.items.size'),count+1);console.log('CANVAS_CLIPBOARD_OK');
 await run(`api.collectionMenu('Inspiration')`);global.canvasCollectionMenu.items.find(i=>i.label==='Add to Canvas…').click();await poll(()=>run("$('#canvas-dialog').open"));await run(`$('#canvas-target').value='${boardId}';CanvasWorkspace.updateDialog();$('#canvas-dialog-form').requestSubmit()`);await poll(()=>run("[...CanvasWorkspace.doc.items.values()].some(i=>i.kind==='collection')"));const folderRef=store.get(boardId).items.find(i=>i.kind==='collection').collectionId;await run("api.renameCollection('Inspiration','Renamed inspiration')");await run('refresh()');await settle();assert.equal(lib.folderRecords()[0].id,folderRef);assert.ok(await run("$('#canvas-world').textContent.includes('Renamed inspiration')"));console.log('CANVAS_COLLECTION_REFERENCE_OK');
 await run(`setView('all');select('${ids[2]}');const data=new DataTransfer();mounted.get('${ids[2]}').dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:data,altKey:true}));document.querySelector('[data-canvas-id="${boardId}"]').dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:data}));`);await poll(()=>run(`view==='canvas'&&[...CanvasWorkspace.doc.items.values()].some(i=>i.assetId==='${ids[2]}')`));console.log('CANVAS_SIDEBAR_DRAG_OK');
 await run(`(()=>{const data=new DataTransfer();data.setData('text/uri-list','${base}/page');$('#canvas-viewport').dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:data,clientX:500,clientY:350}));})()`);await poll(()=>run("[...CanvasWorkspace.doc.items.values()].some(i=>assetById.get(i.assetId)?.ext==='url')"));assert.equal(lib.list().filter(a=>a.ext==='url').length,1);await run(`CanvasWorkspace.addAssets('${boardId}',['${audio}'],CanvasWorkspace.center())`);await settle();const audioNode=await run(`[...CanvasWorkspace.doc.items.values()].find(i=>i.assetId==='${audio}').id`);await run(`CanvasWorkspace.select(['${audioNode}']);CanvasWorkspace.fit(['${audioNode}'])`);await settle();await run(`CanvasWorkspace.nodes.get('${audioNode}').querySelector('.board-play').click()`);await poll(()=>run("CanvasWorkspace.activePlayer?.media.readyState>=2"));assert.equal(await run('CanvasWorkspace.activePlayer.media.paused'),false);await run('CanvasWorkspace.stopPlayer();CanvasWorkspace.viewport.focus()');key('Space');await poll(()=>run("$('#preview').hidden===false"));assert.equal(await run("$('#preview').hidden"),false);assert.equal(await run('selected'),audio);assert.equal(await run("Number($('#preview-index').textContent.split(' / ')[1])"),await run('previewScope.length'));await run('closePreview()');console.log('CANVAS_BOOKMARK_AUDIO_PREVIEW_OK');
 await run('CanvasWorkspace.fit();CanvasWorkspace.flushAll()');const saved=store.get(boardId);assert.ok(saved.items.some(i=>i.kind==='text'));const n=saved.items.length;await run(`setView('all');CanvasWorkspace.documents.delete('${boardId}');CanvasWorkspace.open('${boardId}')`);await poll(()=>run(`CanvasWorkspace.doc?.board.id==='${boardId}'&&CanvasWorkspace.doc.items.size===${n}`));assert.deepEqual(await run('structuredClone(CanvasWorkspace.doc.camera)'),saved.viewport);await settle();fs.writeFileSync('/private/tmp/canvas-board-editor.png',(await win.webContents.capturePage()).toPNG());console.log('CANVAS_PERSISTENCE_OK',n);
 console.log('CANVAS_START_BLANK');
 await run("$('#add-canvas').click();$('#canvas-name').value='Blank board';$('#canvas-dialog-form').requestSubmit()");await poll(()=>run("CanvasWorkspace.doc?.board.name==='Blank board'"));await settle();assert.equal(await run("$('#canvas-empty').hidden"),false);console.log('CANVAS_BLANK_READY');const blankId=await run('CanvasWorkspace.doc.board.id');await run("$('#canvas-empty-library').click()");await settle();assert.ok(await run('CanvasWorkspace.trayNodes.size>0'));await run(`(()=>{const data=new DataTransfer();CanvasWorkspace.trayNodes.get('${ids[0]}').dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:data}));$('#canvas-viewport').dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:data,clientX:700,clientY:380}));})()`);await poll(()=>run('CanvasWorkspace.doc.items.size===1'));console.log('CANVAS_TRAY_DROPPED');await run('CanvasWorkspace.flushAll()');await run(`api.canvasMenu('${blankId}')`);global.canvasBoardMenu.getMenuItemById('rename').click();await poll(()=>run("$('#canvas-dialog').open"));await run("$('#canvas-name').value='Renamed board';$('#canvas-dialog-form').requestSubmit()");await poll(()=>store.summary(blankId).name==='Renamed board');assert.equal(await run("$('#view-title').textContent"),'Renamed board');await run("CanvasWorkspace.toggleTray(false)");console.log('CANVAS_BLANK_TRAY_RENAME_OK');
 const external=path.join(process.env.AGAGWU_DATA_DIR,'External portrait.png');fs.writeFileSync(external,electron.nativeImage.createFromPath(path.join(__dirname,'fixtures/Portrait.png')).resize({width:333}).toPNG());await run(`(async()=>{const result=await api.canvasDropPaths('${blankId}',[${JSON.stringify(external)}],{x:300,y:50});await refresh();await CanvasWorkspace.acceptAdded('${blankId}',result);CanvasWorkspace.fit();})()`);await poll(()=>run("[...CanvasWorkspace.doc.items.values()].some(i=>i.data.label==='External portrait.png'&&!i.data.autoSize&&Math.abs(i.data.width/i.data.height-2/3)<.02)"));console.log('CANVAS_EXTERNAL_IMAGE_ASPECT_OK');
 const boardRect=await run("(()=>{const r=CanvasWorkspace.rect();return {x:r.x,y:r.y};})()");
 const toolSpots={
  draw:{x:boardRect.x+120,y:boardRect.y+140},
  arrow:{x:boardRect.x+520,y:boardRect.y+140},
  sticky:{x:boardRect.x+120,y:boardRect.y+460},
  list:{x:boardRect.x+520,y:boardRect.y+460}
 };
 for(const tool of ['draw','arrow','sticky','list']){
  await run(`document.querySelector('[data-canvas-tool="${tool}"]').click()`);
  const start=toolSpots[tool];
  await drag(start,{x:start.x+45,y:start.y+32});
  if(['sticky','list'].includes(tool)){
   await poll(()=>run(`CanvasWorkspace.editing?.doc.items.get(CanvasWorkspace.editing.id)?.data.shape==='${tool}'`));
   if(tool==='list'){
    await run("window.getSelection().collapseToEnd()");
    key('Enter');
    await poll(()=>run("document.activeElement.innerText.split('•').length===3")).catch(async error=>{throw Error(error.message+" list state: "+await run("JSON.stringify({active:document.activeElement.outerHTML.slice(0,300),selected:CanvasWorkspace.selectedItems().map(i=>i.data)})"));});
   }
   await run("document.activeElement.blur()");
  }
 }
 await run('CanvasWorkspace.flushAll()');
 const shapes=store.get(blankId).items.filter(i=>i.kind==='shape');
 for(const tool of ['draw','arrow','sticky','list'])assert.ok(shapes.some(i=>i.data.shape===tool),tool);
 assert.ok(shapes.find(i=>i.data.shape==='draw').data.points.length>=2);
 assert.equal(shapes.find(i=>i.data.shape==='arrow').data.points.length,2);
 assert.match(shapes.find(i=>i.data.shape==='list').data.text,/• /);
 const svg=await run('CanvasExport.build().then(r=>r.svg)');
 assert.match(svg,/Your note/);assert.match(svg,/First item/);assert.match(svg,/<path /);
 await run("$('#canvas-save-files').click();$('.canvas-export-dialog input').value='Design study';$('.canvas-export-actions .primary').click()");
 await poll(()=>lib.list().some(a=>a.name==='Design study.png'));
 const snapshot=lib.list().find(a=>a.name==='Design study.png');
 assert.ok(!electron.nativeImage.createFromPath(lib.file(snapshot.id)).isEmpty());
 await poll(()=>run("!$('.canvas-export-dialog')"));
 await run("$('#canvas-export').click()");
 const checkbox=await run("(()=>{const node=$('.canvas-export-scope');return getComputedStyle(node).display==='flex'&&node.querySelector('input').type==='checkbox';})()");
 assert.equal(checkbox,true);
 const pdf=path.join(process.env.AGAGWU_DATA_DIR,'Design study.pdf');
 electron.dialog.showSaveDialog=async()=>({canceled:false,filePath:pdf});
 const formatSelection=await run(`(()=>{
  const format=$('.canvas-export-options [aria-label=Format]');
  const png=format.querySelector('[role=radio]');
  png.focus();
  png.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true,cancelable:true}));
  return [document.activeElement.textContent,document.activeElement.getAttribute('aria-checked'),$('.canvas-export-options [aria-label=Resolution]').parentElement.hidden];
 })()`);
 assert.deepEqual(formatSelection,['PDF','true',true]);
 await run("$('.canvas-export-actions .primary').click()");
 await poll(()=>fs.existsSync(pdf));
 assert.equal(fs.readFileSync(pdf).subarray(0,5).toString(),'%PDF-');
 await poll(()=>run("!$('.canvas-export-dialog')"));
 console.log('CANVAS_ANNOTATIONS_AND_NAMED_SNAPSHOT_OK');
 const managed=await run(`(()=>{
  const w=CanvasWorkspace,first=w.add('shape',{x:800,y:20}),second=w.add('shape',{x:1100,y:100}),third=w.add('shape',{x:1500,y:220});
  w.select([first.id,second.id,third.id]);
  const align=()=>document.querySelector('[aria-controls=canvas-align-menu]');
  align().click();
  const menu=$('#canvas-align-menu');
  if(!menu.matches(':popover-open')||menu.getAttribute('role')!=='menu')throw Error('Alignment menu did not open');
  [...menu.children].find(item=>item.textContent==='Align top').click();
  if(align().textContent!=='Align…')throw Error('Alignment action replaced its label');
  align().click();
  [...$('#canvas-align-menu').children].find(item=>item.textContent==='Distribute horizontal gaps').click();
  const aligned=[first.id,second.id,third.id].map(id=>w.doc.items.get(id).data);
  w.select([first.id,second.id]);w.setGroup(crypto.randomUUID());w.select([first.id]);
  const grouped=w.doc.selection.size;
  w.setLocked(true);w.removeSelected();
  const locked=w.selectedItems().every(item=>item.data.locked)&&w.doc.items.has(first.id);
  w.setLocked(false);w.setGroup(null);w.select([first.id,second.id,third.id]);w.addSection();
  const section=w.selectedItems().find(item=>item.data.shape==='section');
  return {aligned,grouped,locked,section:section.id};
 })()`);
 assert.equal(managed.grouped,2);assert.equal(managed.locked,true);
 assert.deepEqual(managed.aligned.map(data=>data.y),[20,20,20]);
 assert.equal(managed.aligned[1].x-managed.aligned[0].x,managed.aligned[2].x-managed.aligned[1].x);
 await run('CanvasWorkspace.flushAll()');
 assert.equal(store.get(blankId).items.find(item=>item.id===managed.section).data.text,'Untitled section');
 console.log('CANVAS_GROUP_LOCK_ALIGN_SECTION_OK');
 const large=store.create('Large fixture');const nodes=Array.from({length:10000},(_,i)=>({id:crypto.randomUUID(),kind:'asset',assetId:ids[0],collectionId:null,z:i,data:{x:i%100*300,y:Math.floor(i/100)*300,width:240,height:240,label:'Fixture'}}));store.apply(large.id,{upsert:nodes});await run('refresh()');await run(`CanvasWorkspace.open('${large.id}')`);await settle();const perf=await run(`(()=>{const w=CanvasWorkspace,times=[];w.doc.selection.clear();for(let i=0;i<20;i++){w.doc.camera={x:-i*500,y:-i*400,zoom:1};const t=performance.now();w.paint();times.push(performance.now()-t);}const overviewStart=performance.now();w.fit();w.paint();const overviewMs=performance.now()-overviewStart,first=w.doc.items.values().next().value.data,camera=w.doc.camera,pixel=w.context.getImageData(Math.floor(((first.x+first.width/2)*camera.zoom+camera.x)*Math.min(2,devicePixelRatio)),Math.floor(((first.y+first.height/2)*camera.zoom+camera.y)*Math.min(2,devicePixelRatio)),1,1).data[3];return {overviewMs,overviewPixel:pixel,total:w.doc.items.size,mounted:w.nodes.size,meanMs:times.reduce((a,b)=>a+b)/times.length,maxMs:Math.max(...times),playing:!!w.activePlayer};})()`);assert.equal(perf.total,10000);assert.ok(perf.mounted<=160);assert.equal(perf.playing,false);assert.ok(perf.overviewPixel>0);console.log('CANVAS_LARGE_BOARD',JSON.stringify(perf));
 confirmation=0;await run(`CanvasWorkspace.removeBoard('${large.id}')`);assert.ok(store.list().some(b=>b.id===large.id));confirmation=1;await run(`CanvasWorkspace.removeBoard('${large.id}')`);assert.ok(!store.list().some(b=>b.id===large.id));assert.ok(ids.every(id=>fs.existsSync(lib.file(id))));assert.deepEqual(errors,[]);await run('CanvasWorkspace.flushAll()');console.log('CANVAS_EDITOR_OK');lib.close();lib=null;await new Promise(r=>server.close(r));server=null;app.quit();
})().catch(e=>{console.error('CANVAS_EDITOR_FAILED',e.stack);lib?.close();server?.close();app.exit(1);});

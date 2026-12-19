const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {app,BrowserWindow}=require('electron');

(async()=>{
 await app.whenReady();
 const win=new BrowserWindow({show:false,width:800,height:640,webPreferences:{backgroundThrottling:false}});
 const run=code=>win.webContents.executeJavaScript(code);
 await win.loadURL('data:text/html,'+encodeURIComponent(`<!doctype html><style>
 body{margin:0;color:#222}
 .gallery,.settings-scroll{width:240px;height:180px;overflow:auto;position:relative;}
 .tall{height:190px}
 .long{height:1800px}
 #wide{width:220px;height:400px;overflow-x:auto}
 #wide>div{width:980px;height:390px}
 .workbench-dialog{width:320px;height:220px;overflow:auto}
 .workbench-dialog>div{height:1600px}
 </style>
 <div class="gallery" tabindex="0"><div class="tall"></div></div>
 <div class="settings-scroll" tabindex="0"><section class="settings-pane"><h3 class="settings-section-label">First</h3><div class="long"></div><h3 class="settings-section-label">Second</h3></section></div>
 <div id="wide" data-scroll-wide><div></div></div>
 <dialog class="workbench-dialog"><div></div></dialog>`));
 const base=path.resolve(__dirname,'../chrome-extension');
 await win.webContents.insertCSS(fs.readFileSync(path.join(base,'scroll-area.css'),'utf8'));
 await run(fs.readFileSync(path.join(base,'scroll-area.js'),'utf8'));
 const pause=ms=>new Promise(r=>setTimeout(r,ms));
 const until=async check=>{for(let i=0;i<100;i++){if(await run(check))return;await pause(25);}throw Error('Overlay scrollbar test timed out: '+check);};
 await until("document.querySelectorAll('.overlay-scrollbar.vertical').length>=2");
 assert.ok(await run("document.querySelector('.gallery').clientWidth===240"));
 assert.ok(await run("document.querySelector('.gallery').scrollTop===0"));
 const first=await run(`(()=>{
  const bar=document.querySelector('.overlay-scrollbar.vertical');
  return {length:bar.querySelector('.overlay-scroll-thumb').getBoundingClientRect().height,max:bar.clientHeight*.4,shown:bar.classList.contains('shown'),classic:ScrollAreas.classic};
 })()`);
 assert.ok(first.length<=first.max+1);
 assert.equal(first.shown,first.classic);
 await run("document.querySelector('.gallery').scrollTop=10");
 await until("document.querySelector('.overlay-scrollbar.vertical').classList.contains('shown')");
 assert.ok(await run("document.querySelector('.gallery').scrollTop===10"));
 assert.ok(await run("ScrollAreas.math.offset(50,100,100)===50"));
 await run("document.querySelector('.settings-scroll').scrollTop=0");
 const dbg=win.webContents.debugger;
 dbg.attach();
 await dbg.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
 const point=await run(`(()=>{
  const bounds=document.querySelectorAll('.overlay-scrollbar.vertical')[1].querySelector('.overlay-scroll-thumb').getBoundingClientRect();
  return {x:bounds.right-2,y:bounds.top+bounds.height/2};
 })()`);
 await dbg.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',...point,button:'none',buttons:0});
 await dbg.sendCommand('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',buttons:1,clickCount:1});
 await until("document.querySelectorAll('.overlay-scrollbar.vertical')[1].classList.contains('dragging')");
 await dbg.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x,y:point.y+1,button:'none',buttons:1});
 await run(`(()=>{
  const bar=document.querySelectorAll('.overlay-scrollbar.vertical')[1];
  if(bar.hasPointerCapture(1))bar.releasePointerCapture(1);
 })()`);
 await dbg.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x,y:point.y+70,button:'none',buttons:1});
 await until("document.querySelector('.settings-scroll').scrollTop>300");
 await dbg.sendCommand('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x,y:point.y+70,button:'left',buttons:0,clickCount:1});
 assert.equal(await run("document.querySelector('.settings-scroll').clientWidth"),240);
 await dbg.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'forced-colors',value:'active'}]});
 await until("!document.querySelector('.gallery').hasAttribute('data-scroll-managed')");
 assert.equal(await run("getComputedStyle(document.querySelector('.gallery')).scrollbarWidth"),'auto');
 assert.ok(await run("[...document.querySelectorAll('.overlay-scrollbar')].every(bar=>bar.hidden||getComputedStyle(bar).display==='none')"));
 await dbg.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 await until("document.querySelector('.gallery').hasAttribute('data-scroll-managed')");
 assert.equal(await run("getComputedStyle(document.querySelector('.overlay-scroll-ink')).transitionDuration"),'0s');
 dbg.detach();
 assert.ok(await run("document.querySelectorAll('.overlay-scroll-mark.landmark').length===2"));
 await run(`ScrollAreas.setSearch(document.querySelector('.settings-scroll'),()=>[
 {kind:'search',position:400,label:'Result',before:'A ',match:'match',after:' example',selected:true,activate:()=>{document.querySelector('.settings-scroll').scrollTop=400;}}
 ])`);
 await until("!!document.querySelector('.overlay-scroll-mark.search')");
 await run("document.querySelector('.overlay-scroll-mark.search').click();true");
 assert.equal(await run("document.querySelector('.settings-scroll').scrollTop"),400);
 await run("document.querySelector('dialog').showModal()");
 await until("!!document.querySelector('dialog .overlay-scrollbar.vertical')");
 assert.equal(await run("document.querySelector('dialog .overlay-scrollbar').getAttribute('aria-hidden')"),'true');
 await run("document.querySelector('dialog').close()");
 await until("document.querySelector('dialog .overlay-scrollbar').hidden");
 assert.ok(await run("!!document.querySelector('.overlay-scrollbar.horizontal')"));
 assert.ok(await run("document.querySelector('.overlay-scrollbar.horizontal').getBoundingClientRect().bottom<=innerHeight+1"));
 await run("window.scrollTo(0,100)");
 await until("document.querySelector('.overlay-scrollbar.horizontal').getBoundingClientRect().bottom<=innerHeight+1");
 const keyboard=await run(`(()=>{
  const gallery=document.querySelector('.gallery');
  gallery.focus();gallery.scrollTop=0;
  return document.activeElement===gallery;
 })()`);
 assert.equal(keyboard,true);
 console.log('OVERLAY_SCROLL_AREAS_OK',first);
 app.exit(0);
})().catch(error=>{console.error(error);app.exit(1);});

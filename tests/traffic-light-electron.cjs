const assert = require('node:assert/strict');
const fs = require('node:fs');
const { app, Menu, screen } = require('electron');
const profile = fs.mkdtempSync('/private/tmp/canvas-traffic-light-');
process.env.ASSET_TEST_MODE = '1';
process.env.AGAGWU_DATA_DIR = profile;
require('../electron/main.cjs');
let win;
const run = code => win.webContents.executeJavaScript(code);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label) {
  for (let i = 0; i < 400; i++) { if (await check()) return; await pause(20); }
  throw Error(label + ' timed out');
}
const toolbar = "(()=>{const bar=$('.filter-bar.library-header');const t=$('#view-title').getBoundingClientRect();const s=$('#show-sidebar').getBoundingClientRect();return {pad:parseFloat(getComputedStyle(bar).paddingLeft),title:t.left,show:s.left,showVisible:getComputedStyle($('#show-sidebar')).display!=='none'};})()";
const toggleCentre = selector => run(`(()=>{const r=$('${selector}').getBoundingClientRect();return r.top+r.height/2;})()`);
async function assertAligned(selector, label) {
  const y = await toggleCentre(selector);
  assert.ok(Math.abs(y - 28) <= 2, `${label}: ${selector} centre is ${y}, traffic lights are at 28`);
};

(async () => {
  await app.whenReady();
  win = global.assetTestWindow;
  win.webContents.setBackgroundThrottling(false);
  if (win.webContents.isLoading()) await new Promise(resolve => win.webContents.once('did-finish-load', resolve));
  await until(() => run("!!$('#view-title') && !!$('#show-sidebar')"), 'startup');

  win.setSize(1440, 900);
  await pause(250);
  const wide = await run(toolbar);
  assert.ok(wide.pad < 40, `Wide toolbar should keep the normal inset, got ${wide.pad}`);
  await assertAligned('#toggle-sidebar', 'wide');
  win.setSize(1600, 1000);
  await pause(250);
  await assertAligned('#toggle-sidebar', 'large');

  await run("document.body.classList.add('hide-sidebar')");
  await pause(250);
  const compact = await run(toolbar);
  assert.ok(compact.pad >= 100, `Toolbar must clear the traffic lights, got ${compact.pad}`);
  assert.ok(compact.show >= 100, `Show-sidebar button is under the traffic lights at ${compact.show}`);
  assert.ok(compact.title >= 100, `Library title is under the traffic lights at ${compact.title}`);
  await assertAligned('#show-sidebar', 'hidden sidebar');
  await run("document.body.classList.remove('hide-sidebar')");
  await pause(250);

  win.setSize(900, 700);
  await until(() => run("matchMedia('(max-width:1040px)').matches"), 'narrow media query');
  await pause(250);
  const narrow = await run(toolbar);
  assert.ok(narrow.pad >= 100, `Narrow toolbar must clear the traffic lights, got ${narrow.pad}`);
  assert.ok(narrow.showVisible, 'Show-sidebar button must be visible in drawer mode');
  assert.ok(narrow.show >= 100, `Drawer toggle is under the traffic lights at ${narrow.show}`);
  assert.ok(narrow.title >= 100, `Library title is under the traffic lights at ${narrow.title}`);
  await assertAligned('#show-sidebar', 'narrow');
  await run("document.body.classList.add('sidebar-drawer-open')");
  await pause(250);
  await assertAligned('#toggle-sidebar', 'open drawer');
  await run("document.body.classList.remove('sidebar-drawer-open')");
  await pause(250);

  win.setSize(1100, 720);
  await pause(30);
  assert.equal(await run("document.body.classList.contains('resizing')"), true, 'Resize state should be active during a drag');
  await until(() => run("!document.body.classList.contains('resizing')"), 'resize settle');
  console.log('TRAFFIC_LIGHT_AND_RESIZE_STATE_OK');

  const shortcut = (keyCode, modifiers = ['meta']) => {
    for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode, modifiers });
  };
  const originalBounds = win.getBounds();
  const workArea = screen.getDisplayMatching(originalBounds).workArea;
  const sameBounds = expected => ['x','y','width','height'].every(key => win.getBounds()[key] === expected[key]);
  shortcut('F', ['meta','shift']);
  await until(() => sameBounds(workArea), 'fill window shortcut');
  shortcut('F', ['meta','shift']);
  await until(() => sameBounds(originalBounds), 'restore window shortcut');
  if(process.platform==='darwin'){
    const native=require('../bin/window-shortcuts.node');
    native.postTestKey(false);
    await pause(80);
    assert.ok(sameBounds(originalBounds),'Shift+F alone should leave the window size unchanged');
    native.postTestKey(true);
    await until(() => sameBounds(workArea), 'Fn+Shift+F fills the window');
    native.postTestKey(true);
    await until(() => sameBounds(originalBounds), 'Fn+Shift+F restores the window');
  }
  await run("setZoomSize(230);$('#gallery').focus()");
  const size = () => run("Number($('#zoom').value)");
  shortcut('=');
  shortcut('=');
  await until(async () => await size() === 290, 'repeated Zoom In');
  shortcut('-');
  await until(async () => await size() === 260, 'reverse to Zoom Out');
  const menu = Menu.getApplicationMenu();
  const zoomOut = menu.getMenuItemById('zoom-view-out');
  zoomOut.click(zoomOut, win, {});
  await until(async () => await size() === 230, 'native menu Zoom Out');
  assert.equal(win.webContents.getZoomFactor(),1);
  console.log('FILL_WINDOW_AND_VIEW_ZOOM_SHORTCUTS_OK');

  await run("(async()=>{const board=await api.canvasCreate('Canvas menu audit');await CanvasWorkspace.open(board.id);})()");
  const blank = await run(`(()=>{
    const r=CanvasWorkspace.viewport.getBoundingClientRect();
    for(let y=Math.ceil(r.top+24);y<r.bottom-24;y+=32)for(let x=Math.ceil(r.left+24);x<r.right-24;x+=32){
      if(document.elementFromPoint(x,y)?.closest('#canvas-viewport'))return {x,y};
    }
  })()`);
  assert.ok(blank,'No canvas surface available for right-click');
  for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,...blank,button:'right',clickCount:1});
  await until(()=>run("!!$('#canvas-item-menu')?.matches(':popover-open')"),'canvas context menu');
  const actions=await run("[...$('#canvas-item-menu').querySelectorAll('button')].map(button=>button.textContent)");
  assert.deepEqual(actions,['Add text','Named section','Add rectangle','Add ellipse','Browse library','Fit content']);
  console.log('CANVAS_BLANK_CONTEXT_OK');
  app.quit();
})().catch(error => { console.error(error); app.exit(1); });
app.on('will-quit',()=>fs.rmSync(profile,{recursive:true,force:true}));

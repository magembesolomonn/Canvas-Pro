const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, Menu } = require('electron');
const profile = fs.mkdtempSync('/private/tmp/canvas-native-');
process.env.ASSET_TEST_MODE = '1';
process.env.AGAGWU_DATA_DIR = profile;
require('../electron/main.cjs');

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  await app.whenReady();
  const win = global.assetTestWindow;
  if (win.webContents.isLoading()) await new Promise(resolve => win.webContents.once('did-finish-load', resolve));
  const run = code => win.webContents.executeJavaScript(code);
  for (let i = 0; i < 200 && !(await run("!!document.querySelector('#show-sidebar')")); i++) await pause(20);

  const menu = Menu.getApplicationMenu();
  const aboutItem = menu.items[0].submenu.items.find(item => item.label === 'About Canvas Pro');
  aboutItem.click();
  const about = BrowserWindow.getAllWindows().find(window => window.getTitle() === 'About Canvas Pro');
  assert.ok(about);
  if (about.webContents.isLoading()) await new Promise(resolve => about.webContents.once('did-finish-load', resolve));
  const details = await about.webContents.executeJavaScript(`({
    version:document.querySelector('#version').textContent,
    credit:document.querySelector('footer').textContent,
    centered:[...document.querySelector('main').children].every(node=>{
      const rect=node.getBoundingClientRect();
      return Math.abs(rect.left+rect.width/2-innerWidth/2)<1;
    })
  })`);
  assert.equal(details.version, 'Version ' + require('../package.json').version);
  assert.match(details.credit, /Made by Solomon Magembe/);
  assert.ok(details.centered);
  const interLoaded = await about.webContents.executeJavaScript(`(async()=>{
    const faces=await document.fonts.load('600 16px Inter');
    return getComputedStyle(document.body).fontFamily.startsWith('Inter')&&faces.some(face=>face.family==='Inter'&&face.status==='loaded');
  })()`);
  assert.equal(interLoaded,true,'About window should use the bundled Inter font');
  about.close();
  win.focus();
  const settings = menu.items[0].submenu.items.find(item => item.label && item.label.startsWith('Settings'));
  assert.ok(settings, 'the app menu must contain Settings…');
  assert.equal(settings.accelerator, 'CmdOrCtrl+,');
  const help = menu.items.find(item => item.label === 'Help');
  assert.ok(help, 'the app must have a Help menu');
  assert.ok(help.submenu.items.some(item => item.accelerator === 'CmdOrCtrl+/'), 'Help must list the shortcuts chord');

  const seen = new Map();
  const walk = items => {
    for (const item of items) {
      if (item.accelerator) {
        assert.ok(!seen.has(item.accelerator), `${item.accelerator} is bound to both ${seen.get(item.accelerator)} and ${item.label}`);
        seen.set(item.accelerator, item.label);
      }
      if (item.submenu) walk(item.submenu.items);
    }
  };
  walk(menu.items);

  win.webContents.send('menu-settings');
  await pause(300);
  assert.equal(await run("document.querySelector('#settings-dialog').open"), true, 'Settings… must open Settings');
  await run("document.querySelector('#settings-dialog').close()");
  win.webContents.send('show-shortcuts');
  await pause(300);
  assert.equal(await run("document.querySelector('#settings-dialog').open && !document.querySelector('#settings-pane-shortcuts').hidden"), true, 'Keyboard Shortcuts must open the list');
  await run("document.querySelector('#settings-dialog').close()");

  assert.equal(await run("document.body.classList.contains('window-inactive')"), false);
  const foreground = new BrowserWindow({ width: 320, height: 200, show: false });
  foreground.show();
  foreground.focus();
  await pause(250);
  assert.equal(await run("document.body.classList.contains('window-inactive')"), true, 'a blurred window must mark itself inactive');
  assert.equal(await run("getComputedStyle(document.querySelector('.sidebar')).opacity"), '1', 'the inactive sidebar must keep its opaque surface');
  foreground.destroy();
  win.focus();
  await pause(80);
  assert.equal(await run("document.body.classList.contains('window-inactive')"), false, 'a focused window must clear it');

  win.setBounds({ x: 120, y: 90, width: 1200, height: 800 });
  win.emit('resized');
  await pause(600);
  const saved = JSON.parse(fs.readFileSync(path.join(profile, 'window-state.json'), 'utf8'));
  assert.equal(saved.width, 1200);
  assert.equal(saved.height, 800);

  await run("(async()=>{const board=await api.canvasCreate('Drag check');await refresh();CanvasWorkspace.open(board.id);})()");
  await pause(300);
  const withSidebar = await run("getComputedStyle($('#canvas-workspace'),'::before').content");
  assert.equal(withSidebar, 'none', 'the board must stay interactive while the sidebar can drag the window');
  await run("document.body.classList.add('hide-sidebar')");
  await pause(200);
  const drag = await run(`(()=>{const region=getComputedStyle($('#canvas-workspace'),'::before');const actions=$('.canvas-actions').getBoundingClientRect();return {region:region.webkitAppRegion,height:parseFloat(region.height),actionsRegion:getComputedStyle($('.canvas-actions')).webkitAppRegion};})()`);
  assert.equal(drag.region, 'drag', 'a hidden sidebar must leave the board a drag region');
  assert.ok(drag.height <= 20, `the drag strip must stay thin, got ${drag.height}px`);
  assert.equal(drag.actionsRegion, 'no-drag', 'the canvas actions must stay clickable');
  await run("document.body.classList.remove('hide-sidebar')");

  assert.equal(await run("getComputedStyle($('#show-sidebar')).cursor"), 'default');
  assert.equal(await run("getComputedStyle(document.querySelector('#import-menu-button')).cursor"), 'default');

  console.log('NATIVE_MACOS_OK');
  app.exit(0);
})().catch(error => { console.error(error); app.exit(1); });

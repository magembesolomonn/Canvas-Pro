const assert = require('node:assert/strict');
const fs = require('node:fs');
const {app,nativeTheme} = require('electron');
const path = require('node:path');
const {tmpdir} = require('node:os');
const windows = process.platform === 'win32';
const shortcut = [windows ? 'control' : 'meta'];
const profile = fs.mkdtempSync(path.join(tmpdir(), 'canvas-sidebar-'));
process.env.ASSET_TEST_MODE = '1';
process.env.AGAGWU_DATA_DIR = profile;
require('../electron/main.cjs');
let win;
const run = code => win.webContents.executeJavaScript(code);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check) {
  for (let i=0; i<400; i++) { if (await check()) return; await pause(20); }
  console.error(await run("JSON.stringify({mode:document.body.className,hover:$('.sidebar-hover-pill').outerHTML,focus:document.activeElement.id})"));
  throw Error('Sidebar check timed out');
}
function key(keyCode,modifiers=[]) {
  win.webContents.sendInputEvent({type:'keyDown',keyCode,modifiers});
  win.webContents.sendInputEvent({type:'keyUp',keyCode,modifiers});
}
async function checkWindowsInspector() {
  const layouts = await run(`(()=>{
    const body = document.body;
    const inspector = $('#inspector');
    const hidden = body.classList.contains('hide-inspector');
    const native = body.classList.contains('windows');
    const probe = document.createElement('div');
    probe.style.height = '200vh';
    try {
      body.classList.add('windows');
      body.classList.remove('hide-inspector');
      inspector.prepend(probe);
      const heights = native ? [null, 32, 40, 56, 72] : [32, 40, 56, 72];
      return heights.map(height=>{
        if (height !== null) body.style.setProperty('--caption-height', height + 'px');
        const sidebar = $('.sidebar').getBoundingClientRect();
        const panel = inspector.getBoundingClientRect();
        const caption = height ?? navigator.windowControlsOverlay.getTitlebarAreaRect().height;
        inspector.scrollTop = 150;
        const hit = document.elementFromPoint(panel.left + 40, caption - 2);
        return {caption, top:panel.top, bottom:panel.bottom, sidebarTop:sidebar.top,
          sidebarBottom:sidebar.bottom, scrollStart:panel.top + inspector.clientTop,
          scrolled:inspector.scrollTop > 0, covered:inspector.contains(hit)};
      });
    } finally {
      probe.remove();
      inspector.scrollTop = 0;
      body.style.removeProperty('--caption-height');
      body.classList.toggle('hide-inspector', hidden);
      body.classList.toggle('windows', native);
    }
  })()`);
  if (windows) {
    assert.equal(layouts.length, 5, 'Windows must also test the native title bar');
    assert.ok(Math.abs(layouts[0].caption * win.webContents.getZoomFactor() - 32) <= 2, 'Native caption buttons must use the compact 32px strip');
    console.log('WINDOWS_INSPECTOR_LAYOUT', layouts[0]);
  }
  for (const layout of layouts) {
    assert.ok(Math.abs(layout.top - layout.caption - layout.sidebarTop) <= 1, 'The entire inspector must clear the caption buttons by one panel gap');
    assert.equal(layout.bottom, layout.sidebarBottom);
    assert.ok(layout.scrollStart >= layout.caption - 1, 'Window buttons must stay above the scrollable details');
    assert.ok(layout.scrolled && !layout.covered);
  }
}
async function assertSidebarAlignment() {
  for (const size of [28, 40, 32]) {
    const layout = await run(`(()=>{
      const style = document.body.style;
      if (${size} === 32) style.removeProperty('--sb-row');
      else style.setProperty('--sb-row', '${size}px');
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      const centerX = r => r.left + r.width / 2;
      const centerY = r => r.top + r.height / 2;
      const sidebar = rect('.sidebar');
      const first = rect('#navigation button');
      const icon = rect('#navigation button > :first-child');
      const right = sidebar.left + sidebar.right - centerX(icon);
      const rows = ['#import-menu-button','#navigation button','#folders button','#canvas-navigation button','#show-settings'];
      const actions = ['#toggle-sidebar','.section-add','#navigation .badge','#folders .badge'];
      if (!document.body.classList.contains('windows')) actions.push('.sidebar-import-chevron');
      return {
        rows: rows.map(selector => [rect(selector).left, centerX(rect(selector + ' > :first-child')),
          rect(selector + ' > :nth-child(2)').left, rect(selector).height]),
        right, actions: actions.map(selector => centerX(rect(selector))),
        heading: rect('.sidebar-section summary > span').left, icon: icon.left,
        gap: rect('#navigation button:nth-child(2)').top - first.bottom,
        toolbar: centerY(rect('.library-header')), toggle: centerY(rect('#toggle-sidebar')),
        bottom: sidebar.bottom, viewport: innerHeight
      };
    })()`);
    for (const row of layout.rows) assert.deepEqual(row, layout.rows[0], 'Leading icons and labels');
    assert.equal(layout.rows[0][3], size);
    for (const x of layout.actions) assert.ok(Math.abs(x-layout.right)<0.05, 'Trailing controls');
    assert.equal(layout.heading, layout.icon);
    assert.equal(layout.gap, 0);
    assert.equal(layout.toggle, layout.toolbar);
    assert.ok(layout.bottom <= layout.viewport, 'Sidebar footer must fit in the window');
  }
}
async function checkSettingsSidebar() {
  await run("$('#show-settings').click()");
  await until(()=>run("$('#settings-dialog').open"));
  await pause(250);
  for (const size of [28, 40, 32]) {
    const layout = await run(`(()=>{
      const style = document.body.style;
      if (${size} === 32) style.removeProperty('--sb-row');
      else style.setProperty('--sb-row', '${size}px');
      const rect = (selector, root = document) => root.querySelector(selector).getBoundingClientRect();
      const midY = selector => rect(selector).top + rect(selector).height / 2;
      const groups = [...document.querySelectorAll('.settings-nav-group')];
      const items = [...document.querySelectorAll('.settings-nav-item')];
      return {
        search: [rect('.settings-search-icon').left, rect('#settings-search').left, rect('.settings-search').height],
        rows: items.map(item => [rect('.settings-nav-icon', item).left,
          rect('.settings-nav-label', item).left, item.getBoundingClientRect().height]),
        titles: groups.map(group => rect('.settings-nav-title', group).left),
        gaps: items.filter(item => item.previousElementSibling.matches('button')).map(item =>
          item.getBoundingClientRect().top - item.previousElementSibling.getBoundingClientRect().bottom),
        sections: groups.slice(1).map(group =>
          group.getBoundingClientRect().top - group.previousElementSibling.getBoundingClientRect().bottom),
        centers: ['.settings-search','#settings-title','#settings-close'].map(selector => midY(selector)),
        first: rect('.settings-nav-title').top
      };
    })()`);
    assert.equal(layout.search[2], size);
    assert.ok(layout.rows.length > 0);
    for (const row of layout.rows) assert.deepEqual(row, layout.search, 'Settings icons, labels and row height');
    for (const left of layout.titles) assert.equal(left, layout.search[0]);
    for (const gap of layout.gaps) assert.equal(gap, 0);
    for (const gap of layout.sections) assert.equal(gap, size / 4);
    for (const y of layout.centers) assert.ok(Math.abs(y - layout.centers[0]) < 0.1);
    if (size === 32) {
      const filtered = await run(`(()=>{
        const search = $('#settings-search');
        search.focus();
        search.value = 'Search & models';
        search.dispatchEvent(new Event('input'));
        return document.querySelector('.settings-nav-group:not([hidden]) .settings-nav-title').getBoundingClientRect().top;
      })()`);
      assert.equal(filtered, layout.first, 'Filtering should leave no space for hidden groups');
    }
  }
  key('Enter');
  await until(()=>run("document.activeElement.id==='settings-title'"));
  assert.equal(await run("$('.settings-nav-item[aria-current=true]').dataset.settingsPane"), 'search-models');
  const shortcutLayout=await run(`(()=>{
    SettingsUI.show('shortcuts');
    const rows=[...document.querySelectorAll('#settings-shortcuts .settings-row')];
    return rows.length>0&&rows.every(row=>{
      const style=getComputedStyle(row);
      return row.offsetHeight>=44&&row.scrollWidth<=row.clientWidth+1&&
        style.paddingLeft==='16px'&&style.paddingRight==='16px';
    });
  })()`);
  assert.ok(shortcutLayout,'Shortcut rows need balanced insets and room for platform-specific keys');
  await run("$('#settings-close').click()");
  await until(()=>run("!$('#settings-dialog').open"));
  console.log('SETTINGS_SIDEBAR_LAYOUT_SEARCH_KEYBOARD_OK');
}
(async()=>{
  await app.whenReady();
  win = global.assetTestWindow;
  win.webContents.setBackgroundThrottling(false);
  win.setSize(1280, 800);
  if(win.webContents.isLoading()) await new Promise(resolve=>win.webContents.once('did-finish-load',resolve));
  nativeTheme.themeSource = 'dark';
  await until(()=>run("!!$('#navigation button') && !$('.sidebar-active-pill').hidden"));
  const keys=await run("Array.from(document.querySelectorAll('#settings-shortcuts kbd'),key=>key.textContent)");
  assert.ok(keys.includes(windows?'Ctrl+Shift+Z':'⇧⌘Z'));
  assert.ok(keys.includes(windows?'Alt+O':'⌥O'));
  if(windows)assert.ok(!keys.some(key=>/[⌘⇧⌥⌫]/.test(key)));
  await checkWindowsInspector();
  const keyboardRow=await run(`(()=>{
    const rows=[...$('#navigation').querySelectorAll('button')];
    rows[0].focus();
    rows[0].dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));
    return document.activeElement===rows[1]&&view==='all';
  })()`);
  assert.equal(keyboardRow,true,'Arrow keys should move focus between sidebar rows without changing the view');
  const sectionSpacing = await run("(()=>{const library=$('#navigation').getBoundingClientRect(),collections=$('[data-section=collections] > summary').getBoundingClientRect(),canvas=$('[data-section=canvas] > summary').getBoundingClientRect();return {libraryGap:collections.top-library.bottom,sectionGap:canvas.top-collections.bottom};})()");
  assert.ok(sectionSpacing.libraryGap < 36, `Collections is too far from the Library: ${sectionSpacing.libraryGap}px`);
  assert.ok(sectionSpacing.sectionGap < 36, `The section after Collections is too far: ${sectionSpacing.sectionGap}px`);
  await run("api.addFolder('Alignment Collection').then(()=>api.canvasCreate('Alignment Canvas')).then(refreshCurrent)");
  await until(()=>run("!!$('#folders button') && !!$('#canvas-navigation button')"));
  await assertSidebarAlignment();
  await checkSettingsSidebar();
  const initial = await run("$('.sidebar-active-pill').style.transform");
  await run("$('#navigation button:nth-child(2)').click()");
  await until(()=>run("view==='favorites' && $('.sidebar-active-pill').style.transform!=="+JSON.stringify(initial)));
  await run("$('#navigation button:nth-child(3)').dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}))");
  await until(()=>run("!$('.sidebar-hover-pill').hidden"));
  await run("$('.sidebar').dispatchEvent(new PointerEvent('pointerleave'))");
  await until(()=>run("$('.sidebar-hover-pill').hidden"));
  await run("$('#gallery').focus()");
  key('B',shortcut);
  await until(()=>run("document.body.classList.contains('hide-sidebar')"));
  await until(()=>run("$('main').getBoundingClientRect().left===0 && getComputedStyle($('.sidebar')).visibility==='hidden'"));
  assert.equal(await run("$('main').getBoundingClientRect().left"),0);
  assert.equal(await run("$('.sidebar').inert"),true);
  assert.equal(await run("getComputedStyle($('.sidebar')).visibility"),'hidden');
  assert.equal(await run("document.activeElement.id"),'show-sidebar');
  await run("$('#show-sidebar').click()");
  await until(()=>run("!document.body.classList.contains('hide-sidebar')"));
  await pause(240);
  key('B',shortcut);
  await until(()=>run("document.body.classList.contains('hide-sidebar') && $('.sidebar').inert"));
  key('B',shortcut);
  await until(()=>run("!document.body.classList.contains('hide-sidebar') && !$('.sidebar').inert"));
  key('S',shortcut);
  await until(()=>run("document.body.classList.contains('hide-sidebar') && $('.sidebar').inert"));
  key('S',shortcut);
  await until(()=>run("!document.body.classList.contains('hide-sidebar') && !$('.sidebar').inert"));
  await pause(240);
  await run("$('[data-section=collections] > summary').click()");
  await pause(150);
  assert.equal(await run("$('[data-section=collections]').open"),true,'Collections section must stay open');
  assert.equal(await run("localStorage.getItem('sidebar-section-collections')"),null,'Section state is no longer stored');
  await run("$('#gallery').focus()");
  key('B',shortcut);
  await until(()=>run("document.body.classList.contains('hide-sidebar') && $('[data-section=collections]').open"));
  key('B',shortcut);
  await until(()=>run("!document.body.classList.contains('hide-sidebar') && $('[data-section=collections]').open"));
  await run("$('[data-section=collections] > summary').click()");
  await run("$('#add-folder').click()");
  assert.ok(await run("!!document.querySelector('#folders .inline-create input')"),'Inline collection field must open');
  await run("document.querySelector('#folders .inline-create input').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
  console.log('SIDEBAR_PILLS_FULL_HIDE_CMDS_SECTIONS_OK');

  await run("$('#gallery').focus()");
  key('B',shortcut);
  await until(()=>run("document.body.classList.contains('hide-sidebar') && $('.sidebar').inert"));
  await pause(240);
  assert.equal(await run("$('.sidebar-active-pill').hidden"),true);
  key('B',shortcut);
  await until(()=>run("!document.body.classList.contains('hide-sidebar')"));
  win.setSize(1000,800);
  await until(()=>run("matchMedia('(max-width:1040px)').matches && $('.sidebar').inert"));
  await run("$('#show-sidebar').click()");
  await until(()=>run("document.body.classList.contains('sidebar-drawer-open') && $('main').inert"));
  assert.equal(await run("$('.sidebar').getAttribute('aria-modal')"),'true');
  assert.ok(await run("$('main').getBoundingClientRect().width > 350"));
  await pause(350);
  await assertSidebarAlignment();
  await run("$('#import-menu-button').click()");
  await until(()=>run("$('#import-menu').matches(':popover-open') && document.activeElement.id==='import'"));
  key('Down');
  await until(()=>run("document.activeElement.id==='import-folder'"));
  key('Escape');
  await until(()=>run("!$('#import-menu').matches(':popover-open') && document.activeElement.id==='import-menu-button' && document.body.classList.contains('sidebar-drawer-open')"));
  fs.writeFileSync(path.join(tmpdir(), 'canvas-sidebar-drawer.png'),(await win.webContents.capturePage()).toPNG());
  await run("$('#show-settings').focus()");
  key('Tab');
  const firstControl = windows ? 'import-menu-button' : 'toggle-sidebar';
  await until(async()=>await run("document.activeElement.id") === firstControl);
  key('Escape');
  await until(()=>run("$('.sidebar').inert && !$('main').inert"));
  await pause(120);
  assert.equal(await run("document.activeElement.id"),'show-sidebar');
  await run("$('#show-sidebar').click()");
  await pause(240);
  const point = await run("(()=>{const r=$('.sidebar-drawer-handle').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
  win.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...point});
  win.webContents.sendInputEvent({type:'mouseMove',x:point.x-115,y:point.y,button:'left'});
  win.webContents.sendInputEvent({type:'mouseUp',x:point.x-115,y:point.y,button:'left',clickCount:1});
  await until(()=>run("!document.body.classList.contains('sidebar-drawer-open')"));
  await run("$('#show-sidebar').click();$('#navigation button').click()");
  await until(()=>run("view==='all' && !document.body.classList.contains('sidebar-drawer-open')"));
  console.log('SIDEBAR_DRAWER_FOCUS_DRAG_NAVIGATION_OK');

  win.setSize(1400,900);
  win.webContents.debugger.attach();
  await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  nativeTheme.themeSource='light';
  await until(()=>run("document.body.classList.contains('light-mode') && !matchMedia('(max-width:1040px)').matches"));
  await checkWindowsInspector();
  await run("$('#navigation button:nth-child(2)').click()");
  await until(()=>run("view==='favorites'"));
  const duration=await run("getComputedStyle($('.sidebar-active-pill')).transitionDuration");
  assert.ok(duration.split(',').every(value=>parseFloat(value)<.002));
  assert.notEqual(await run("getComputedStyle($('.sidebar-active-pill')).backgroundColor"),'rgba(0, 0, 0, 0)');
  console.log('SIDEBAR_LIGHT_MODE_REDUCED_MOTION_OK');
  await checkSettingsSidebar();
  app.quit();
})().catch(error=>{console.error(error);app.exit(1)});
app.on('will-quit',()=>fs.rmSync(profile,{recursive:true,force:true,maxRetries:3}));

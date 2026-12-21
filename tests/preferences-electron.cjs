process.env.ASSET_TEST_MODE='1';process.env.AGAGWU_DATA_DIR='/private/tmp/canvas-preferences-test-'+Date.now();
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');const {app}=require('electron');const {Library}=require('../electron/library.cjs');require(process.env.ASSET_LIBRARY_MAIN||'../electron/main.cjs');
(async()=>{
 const base=process.env.AGAGWU_DATA_DIR,lib=new Library(path.join(base,'Library'));
 for(const name of ['Portrait','Square','Landscape']){const id=(await lib.importFile(path.join(__dirname,'fixtures',name+'.png'))).imported;lib.update(id,{name:'Layout example '+name+'.png'});}
 const old=path.join(base,'first-import.txt'),newest=path.join(base,'last-import.txt');fs.writeFileSync(old,'old import');fs.writeFileSync(newest,'new import');const first=(await lib.importFile(old)).imported,last=(await lib.importFile(newest)).imported;
 lib.db.prepare('UPDATE assets SET imported=?').run('2020-01-01T00:00:00.000Z');lib.db.prepare('UPDATE assets SET imported=? WHERE id=?').run('2019-01-01T00:00:00.000Z',first);lib.db.prepare('UPDATE assets SET imported=? WHERE id=?').run('2021-01-01T00:00:00.000Z',last);
 const square=lib.list().find(a=>a.name.includes('Square'));const insert=lib.db.prepare('INSERT INTO assets(id,name,ext,size,hash,stored,created,imported) VALUES(?,?,?,?,?,?,?,?)');lib.db.exec('BEGIN');for(let i=0;i<10000;i++)insert.run(crypto.randomUUID(),'Performance '+i+'.png','png',square.size,'fixture-'+i,square.stored,'2020-01-01','2020-01-01T00:00:00.000Z');lib.db.exec('COMMIT');lib.close();
 await app.whenReady();const win=global.assetTestWindow;win.webContents.setBackgroundThrottling(false);if(win.webContents.isLoading())await new Promise(r=>win.webContents.once('did-finish-load',r));const js=s=>win.webContents.executeJavaScript(s),wait=ms=>new Promise(r=>setTimeout(r,ms));const errors=[];win.webContents.on('console-message',e=>{if(e.level==='error'&&!e.message.startsWith('Failed to load resource'))errors.push(e.message);});await js('refresh()');
 await js("localStorage.setItem('gallery-layout','list')");
 await new Promise(resolve=>{win.webContents.once('did-finish-load',resolve);win.reload();});
 await js('refresh()');
 const migratedLayout=await js(`({
   mode:galleryLayout,saved:localStorage.getItem('gallery-layout'),options:document.querySelectorAll('[data-view-layout="list"],#settings-layouts [data-layout="list"]').length
 })`);
 assert.deepEqual(migratedLayout,{mode:'masonry',saved:'masonry',options:0});
 const galleryMotion=await js(`(()=>{
  const gallery=$('#gallery');
  const originalTop=gallery.scrollTop;
  const previous=new Set(mounted.keys());
  gallery.scrollTop=Math.min(layout.height-gallery.clientHeight,originalTop+gallery.clientHeight*4);
  renderWindow();
  const arriving=[...mounted].filter(([id])=>!previous.has(id)).map(([,card])=>card);
  const animated=arriving.some(card=>card.getAnimations().length>0);
  document.body.classList.add('reduce-motion');
  gallery.scrollTop=originalTop;
  const beforeReduced=new Set(mounted.keys());
  renderWindow();
  const reduced=[...mounted].filter(([id])=>!beforeReduced.has(id)).map(([,card])=>card);
  const quiet=reduced.every(card=>card.getAnimations().length===0);
  document.body.classList.remove('reduce-motion');
  return {arriving:arriving.length,animated,reduced:reduced.length,quiet};
 })()`);
 assert.ok(galleryMotion.arriving>0&&galleryMotion.animated,JSON.stringify(galleryMotion));
 assert.ok(galleryMotion.reduced>0&&galleryMotion.quiet,JSON.stringify(galleryMotion));
 console.log('GALLERY_ENTRANCE_MOTION_OK',JSON.stringify(galleryMotion));
 const layouts=await js(`(async()=>{const results=[];for(const mode of ['masonry','waterfall','justified']){$('#view-menu-button').click();await new Promise(r=>setTimeout(r,20));const open=$('#view-menu').matches(':popover-open');$('#view-menu [data-view-layout='+mode+']').click();await new Promise(r=>requestAnimationFrame(r));renderWindow();results.push({mode,open,current:layout.mode,saved:localStorage.getItem('gallery-layout'),mounted:mounted.size,total:Math.max(visible.length,catalogTotal||0),checked:$('#view-menu [data-view-layout='+mode+']').getAttribute('aria-checked'),closed:!$('#view-menu').matches(':popover-open')});}return results;})()`);console.log('LAYOUT_PICKER',JSON.stringify(layouts));assert.equal(layouts.length,3);for(const result of layouts){assert.equal(result.open,true);assert.equal(result.mode,result.current);assert.equal(result.saved,result.mode);assert.equal(result.checked,'true');assert.equal(result.closed,true);
  assert.ok(result.total>10000&&result.mounted<100);}
 const sort=await js(`(async()=>{const old=await api.libraryPage({limit:1,sort:'old'});const fresh=await api.libraryPage({limit:1,sort:'new'});return {oldest:old.assets?.[0]?.id,newest:fresh.assets?.[0]?.id,oldImported:old.assets?.[0]?.imported,newImported:fresh.assets?.[0]?.imported,oldTotal:old.total,newTotal:fresh.total};})()`);console.log('IMPORT_SORT',JSON.stringify(sort));assert.equal(sort.oldest,first);assert.equal(sort.newest,last);await js("$('#sort').value='old';localStorage.setItem('sort-order','old');");
 const keyboardMenu=await js(`(async()=>{$('#view-menu-button').click();await new Promise(r=>setTimeout(r,20));const openFocus=document.activeElement.dataset.viewLayout;document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true}));const focused=document.activeElement.dataset.viewLayout;document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));return {openFocus,focused,mode:galleryLayout,closed:!$('#view-menu').matches(':popover-open'),returned:document.activeElement.id};})()`);
assert.deepEqual(keyboardMenu,{openFocus:'justified',focused:'waterfall',mode:'waterfall',closed:true,returned:'view-menu-button'});await js("setGalleryLayout('justified');$('#gallery').focus()");
 function shortcut(key){win.webContents.sendInputEvent({type:'keyDown',keyCode:key,modifiers:['meta']});win.webContents.sendInputEvent({type:'keyUp',keyCode:key,modifiers:['meta']});}
const before=await js("document.body.classList.contains('hide-sidebar')");shortcut('B');await wait(80);assert.equal(await js("document.body.classList.contains('hide-sidebar')"),!before);shortcut('B');await wait(200);assert.equal(await js("document.body.classList.contains('hide-sidebar')"),before);shortcut('S');await wait(80);assert.equal(await js("document.body.classList.contains('hide-sidebar')"),!before,'⌘S must toggle the sidebar');shortcut('S');await wait(200);assert.equal(await js("document.body.classList.contains('hide-sidebar')"),before);console.log('SIDEBAR_SHORTCUT_OK',true);
 const ids=await js(`(()=>{select(visible[0].id);select(visible[1].id,{metaKey:true});$('#gallery').focus();return selection.values();})()`);shortcut('Backspace');let trashed;for(let i=0;i<100;i++){trashed=await js(`(async()=>{const data=await api.list();return data.assets.filter(a=>${JSON.stringify(ids)}.includes(a.id)).map(a=>({id:a.id,trash:a.trash,stored:a.stored}));})()`);if(trashed.every(a=>a.trash))break;await wait(20);}assert.equal(trashed.length,2);assert.ok(trashed.every(a=>a.trash));for(const row of trashed)assert.ok(fs.existsSync(path.join(base,'Library',row.stored)));console.log('CMD_DELETE_TRASH',true);
 await js(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));setView('trash');for(let i=0;i<60&&(catalogKey!==JSON.stringify(catalogQuery())||!visible.length);i++)await wait(40);select(visible[0].id);$('#gallery').focus();})()`);shortcut('Backspace');await wait(60);assert.equal((await js('api.list()')).assets.filter(a=>ids.includes(a.id)).length,2);
 const typingId=await js(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));setView('all');for(let i=0;i<60&&(catalogKey!==JSON.stringify(catalogQuery())||!visible.length);i++)await wait(40);const a=visible[0];select(a.id);await new Promise(r=>requestAnimationFrame(r));renderInspector();const field=$('#inspector input[aria-label="File name"]');field.focus();field.select();return a.id;})()`);shortcut('Backspace');await wait(40);assert.equal((await js('api.list()')).assets.find(a=>a.id===typingId).trash,0);await js(`(()=>{const field=$('#inspector input[aria-label="File name"]');field.value=assetById.get('${typingId}').name;$('#gallery').focus();})()`);console.log('TEXT_EDIT_SAFE',true);
 shortcut('F');await wait(30);assert.equal(await js("document.activeElement.id"),'search');shortcut(',');await wait(30);assert.equal(await js("$('#settings-dialog').open"),true);const updateUI=await js(`(()=>{SettingsUI.pendingUpdateVersion='1.1.4';SettingsUI.updateProgress({phase:'download',percent:42,received:1,total:2});const status=$('#settings-update-status').textContent,bar=$('#settings-update-progress');const result={status,hidden:bar.hidden,value:bar.value};bar.hidden=true;bar.value=0;SettingsUI.pendingUpdateVersion='';return result;})()`);console.log('UPDATE_PROGRESS_UI',JSON.stringify(updateUI));assert.match(updateUI.status,/Downloading Canvas Pro 1\.1\.4/);assert.match(updateUI.status,/42%/);assert.equal(updateUI.hidden,false);assert.equal(updateUI.value,42);const updateFlow=await js(`(async()=>{let unsubscribe=false;const fake={onUpdateProgress:fn=>{fake.progress=fn;return()=>{unsubscribe=true;};},updateCheck:async()=>({available:true,version:'1.1.4',currentVersion:'1.1.3',installable:true}),updateDownload:async()=>{fake.progress({phase:'download',percent:55,received:1,total:2});return{};},updateInstall:async()=>({installing:true})};SettingsUI.updateApi=fake;await SettingsUI.checkUpdates('1.1.4');const result={status:$('#settings-update-status').textContent,disabled:$('#settings-check-updates').disabled,hidden:$('#settings-update-progress').hidden,value:$('#settings-update-progress').value,updating:SettingsUI.updating,unsubscribe};SettingsUI.updateApi={onUpdateProgress:()=>()=>{},updateCheck:async()=>({available:true,version:'1.1.4',currentVersion:'1.1.3',installable:false,reason:'Move Canvas Pro to Applications.'}),updateDownload:async()=>{},updateInstall:async()=>{}};await SettingsUI.checkUpdates();result.blocked=$('#settings-update-status').textContent;SettingsUI.updateApi={onUpdateProgress:()=>()=>{},updateCheck:async()=>({available:false,version:'1.1.3',currentVersion:'1.1.3',installable:false,reason:null}),updateDownload:async()=>{},updateInstall:async()=>{}};await SettingsUI.checkUpdates();result.current=$('#settings-update-status').textContent;delete SettingsUI.updateApi;$('#settings-update-progress').hidden=true;$('#settings-update-progress').value=0;$('#settings-update-status').textContent='';return result;})()`);console.log('UPDATE_FLOW_UI',JSON.stringify(updateFlow));assert.match(updateFlow.status,/restarting with version 1\.1\.4/);assert.equal(updateFlow.disabled,false);assert.equal(updateFlow.hidden,false);assert.equal(updateFlow.value,55);assert.equal(updateFlow.updating,false);assert.equal(updateFlow.unsubscribe,true);assert.match(updateFlow.blocked,/Move Canvas Pro to Applications/);assert.match(updateFlow.current,/1\.1\.3 is up to date/);await js("$('#settings-dialog').close();$('#gallery').focus()");
 const searchRecovery=await js(`(()=>{
  SettingsUI.open('about');
  const search=$('#settings-search');
  const type=value=>{search.value=value;search.dispatchEvent(new Event('input'));};
  type('nomatchingpaneforthisquery');
  const empty=!$('#settings-no-results').hidden&&!document.querySelector('.settings-pane:not([hidden])');
  type('');
  const restored=!$('#settings-pane-about').hidden&&$('#settings-no-results').hidden;
  $('#settings-dialog').close();
  return {empty,restored};
 })()`);
 assert.deepEqual(searchRecovery,{empty:true,restored:true});
 const updateNotice=await js(`(async()=>{
  let downloads=0,installs=0,passive=false,downloadedVersion,installedVersion;
  SettingsUI.updateApi={
   updateCheck:async background=>{passive ||= !!background;return {available:true,version:'1.2.0',currentVersion:'1.1.15',installable:true};},
   updateDownload:async version=>{downloads++;downloadedVersion=version;},
   updateInstall:async version=>{installs++;installedVersion=version;},
  };
  window.dispatchEvent(new Event('online'));
  await SettingsUI.updateCheckInFlight;
  const notice=$('#sidebar-update');
  notice.focus();notice.click();
  const result={visible:!notice.hidden,title:notice.dataset.hoverLabel,pane:SettingsUI.currentPane,
   action:$('#settings-check-updates').textContent,downloads,installs,passive};
  await SettingsUI.checkUpdates();
  result.installsAfterCheck=installs;
  await $('#settings-check-updates').onclick();
  result.installsAfterAction=installs;
  result.downloadedVersion=downloadedVersion;
  result.installedVersion=installedVersion;
  SettingsUI.showUpdateAvailability({available:false});
  result.hiddenAfterCheck=notice.hidden;
  delete SettingsUI.updateApi;
  $('#settings-dialog').close();
  return result;
 })()`);
 assert.deepEqual(updateNotice,{visible:true,title:'Canvas Pro 1.2.0 is available',pane:'about',
  action:'Update to 1.2.0',downloads:0,installs:0,passive:true,installsAfterCheck:0,installsAfterAction:1,
  downloadedVersion:'1.2.0',installedVersion:'1.2.0',hiddenAfterCheck:true});
 const accessibility=await js(`(()=>{
  SettingsUI.open('appearance');
  const focused=document.activeElement.dataset.settingsPane;
  const size=$('#settings-interface-size'),motion=$('#settings-reduce-motion');
  size.value='1.15';size.dispatchEvent(new Event('change'));
  motion.click();
  return {focused,size:localStorage.getItem('interface-size'),motion:Motion.reduced(),
   role:motion.getAttribute('role'),
   readable:$('#settings-interface-size-help').getBoundingClientRect().width>120};
 })()`);
 await wait(100);
 assert.deepEqual(accessibility,{focused:'appearance',size:'1.15',motion:true,role:'switch',readable:true});
 assert.equal(win.webContents.getZoomFactor(),1.15);
 await js("$('#settings-interface-size').value='1';$('#settings-interface-size').dispatchEvent(new Event('change'));$('#settings-reduce-motion').click();$('#settings-dialog').close()");
 await wait(150);
 console.log('SIDEBAR_UPDATE_AND_ACCESSIBILITY_OK');
 const glass=await js(`(async()=>{const state=await api.appearanceSet({theme:'dark'});applyAppearance(state);return {state,enabled:document.body.classList.contains('native-glass'),background:getComputedStyle($('.sidebar')).backgroundColor,main:getComputedStyle($('main')).backgroundColor,window:getComputedStyle(document.body).backgroundColor};})()`);console.log('SIDEBAR_SOLID',JSON.stringify(glass));assert.equal(glass.enabled,false,'The window still paints a translucent sidebar.');assert.equal(glass.state.nativeGlass,undefined,'The appearance state still carries a glass choice.');assert.equal(glass.state.reducedTransparency,undefined,'The appearance state still carries a transparency choice.');assert.equal(glass.background,'rgb(33, 33, 33)');assert.equal(glass.main,'rgba(0, 0, 0, 0)');
assert.equal(glass.window,'rgb(10, 10, 10)');
 const darkSettings=await js(`(()=>{SettingsUI.open('library');const read=selector=>getComputedStyle($(selector)).backgroundColor;const palette={rail:read('.settings-sidebar'),content:read('.settings-body'),card:read('.settings-card'),selected:read('.settings-nav-item.active')};$('#settings-dialog').close();return palette;})()`);
 assert.deepEqual(darkSettings,{rail:'rgb(39, 39, 40)',content:'rgb(34, 34, 35)',card:'rgb(37, 37, 38)',selected:'rgb(53, 53, 55)'});
 await js(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));pagedCatalog=true;catalogKey='';$('#search').value='Layout example';render();for(let i=0;i<50&&!document.querySelector('.card-surface');i++)await wait(40);$('#view-menu-button').click();})()`);await wait(150);fs.writeFileSync('/private/tmp/canvas-layout-picker.png',(await win.webContents.capturePage()).toPNG());await js(`$('#view-menu').hidePopover();setGalleryLayout('justified')`);await wait(120);fs.writeFileSync('/private/tmp/canvas-justified-view.png',(await win.webContents.capturePage()).toPNG());
 await js(`(async()=>{await api.appearanceSet({theme:'light'});await new Promise(r=>setTimeout(r,120));$('#view-menu-button').click();})()`);await wait(200);fs.writeFileSync('/private/tmp/canvas-layout-picker-light.png',(await win.webContents.capturePage()).toPNG());
 const lightPalette=await js(`(()=>{const read=selector=>{const node=$(selector);return node?getComputedStyle(node).backgroundColor:'missing:'+selector};return {sidebar:read('.sidebar'),inspector:read('#inspector'),main:read('main'),menu:read('#view-menu'),card:read('.card-surface'),body:read('body')};})()`);console.log('LIGHT_PALETTE',JSON.stringify(lightPalette));

assert.equal(lightPalette.sidebar,'rgb(242, 242, 242)');assert.equal(lightPalette.inspector,'rgb(242, 242, 242)');assert.equal(lightPalette.main,'rgba(0, 0, 0, 0)');assert.equal(lightPalette.menu,'rgb(255, 255, 255)');assert.equal(lightPalette.card,'rgb(255, 255, 255)');assert.equal(lightPalette.body,'rgb(255, 255, 255)');
 await js(`(()=>{$('#view-menu').hidePopover();SettingsUI.open('about');SettingsUI.pendingUpdateVersion='1.1.4';SettingsUI.updateProgress({phase:'download',percent:42,received:1,total:2});})()`);await wait(200);const alignment=await js(`(()=>{
  const rect=id=>document.getElementById(id).getBoundingClientRect();
  const button=rect('settings-check-updates'),status=rect('settings-update-status'),bar=rect('settings-update-progress');
  const row=$('.settings-update').getBoundingClientRect(),center=row.left+row.width/2;
  return {aligned:[button,status,bar].every(rect=>Math.abs(rect.left+rect.width/2-center)<1),stacked:button.bottom<status.top&&status.bottom<bar.top,
   inset:bar.width<=360&&bar.width<=row.width*0.8};
 })()`);
 assert.deepEqual(alignment,{aligned:true,stacked:true,inset:true});
 const settingsPalette=await js(`(()=>{
  const read=(selector,property)=>getComputedStyle($(selector))[property];
  const search=$('#settings-search');
  search.focus();
  const focus=read('.settings-search','borderColor');
  search.blur();
  return {rail:read('.settings-sidebar','backgroundColor'),content:read('.settings-body','backgroundColor'),card:read('.settings-card','backgroundColor'),selected:read('.settings-nav-item.active','backgroundColor'),search:read('.settings-search','backgroundColor'),focus};
 })()`);
 assert.deepEqual(settingsPalette,{rail:'rgb(242, 242, 242)',content:'rgb(255, 255, 255)',card:'rgb(242, 242, 242)',selected:'rgb(229, 229, 229)',search:'rgb(255, 255, 255)',focus:'rgb(104, 104, 104)'});
 const grouping=await js(`(()=>{
  SettingsUI.show('shortcuts');
  const row=$('#settings-shortcuts .settings-row + .settings-row');
  const line=getComputedStyle(row,'::before');
  return [row.offsetHeight,getComputedStyle(row).borderTopWidth,line.left,line.right,line.borderTopWidth];
 })()`);
 assert.deepEqual(grouping,[44,'0px','16px','16px','1px']);
 const settingsNavigation=await js(`(async()=>{
  SettingsUI.show('library');SettingsUI.show('appearance');
  const previews=[...$('#settings-theme').querySelectorAll('.settings-theme-preview')];
  const previewLayout=previews.length===3&&previews.every(preview=>preview.getBoundingClientRect().width>0);
  const intro=$('#settings-pane-appearance .settings-intro');
  const introduction=intro.querySelector('h3').textContent==='Appearance'&&!intro.querySelector('.settings-category-icon');
  const icons=[...document.querySelectorAll('.settings-sidebar .settings-nav-icon .sf-symbol,.settings-history .sf-symbol')];
  const loaded=await Promise.all(icons.map(async icon=>{const image=new Image();image.src=icon.style.getPropertyValue('--symbol').split('"')[1];await image.decode();return image.naturalWidth>0;}));
  const iconAssets=loaded.length===9&&loaded.every(Boolean);
  const monochrome=[...document.querySelectorAll('.settings-nav-icon')].every(icon=>getComputedStyle(icon).backgroundColor==='rgba(0, 0, 0, 0)'&&getComputedStyle(icon).color===getComputedStyle(icon.parentElement).color);
  $('#settings-back').click();const back=SettingsUI.currentPane==='library'&&!$('#settings-forward').disabled;
  $('#settings-forward').click();const forward=SettingsUI.currentPane==='appearance'&&$('#settings-forward').disabled;
  $('#settings-back').click();SettingsUI.show('galleries');const branch=$('#settings-forward').disabled;
  SettingsUI.show('about');
  return {previewLayout,introduction,iconAssets,monochrome,back,forward,branch};
 })()`);
 assert.deepEqual(settingsNavigation,{previewLayout:true,introduction:true,iconAssets:true,monochrome:true,back:true,forward:true,branch:true});
 fs.writeFileSync('/private/tmp/canvas-settings-update-light.png',(await win.webContents.capturePage()).toPNG());await js(`(()=>{$('#settings-dialog').close();$('#settings-update-progress').hidden=true;$('#settings-update-status').textContent='';SettingsUI.pendingUpdateVersion='';})()`);
 await js(`(async()=>{await api.appearanceSet({theme:'system'});})()`);await wait(100);
 win.webContents.reload();await new Promise(r=>win.webContents.once('did-finish-load',r));await js('refresh()');const persisted=await js(`({layout:galleryLayout,sort:$('#sort').value,mode:layout.mode})`);assert.deepEqual(persisted,{layout:'justified',sort:'old',mode:'justified'});console.log('PERSISTED_VIEW',JSON.stringify(persisted));assert.deepEqual(errors,[]);console.log('PREFERENCES_OK');app.quit();
})().catch(error=>{console.error(error.stack);app.exit(1);});

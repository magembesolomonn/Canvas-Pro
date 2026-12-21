const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {app,nativeImage}=require('electron');
const {Library}=require('../electron/library.cjs');
const {palette}=require('../electron/smart-index.cjs');
const profile=fs.mkdtempSync('/private/tmp/canvas-ui-audit-');
process.env.ASSET_TEST_MODE='1';
process.env.AGAGWU_DATA_DIR=profile;
const lib=new Library(path.join(profile,'Library'));
require('../electron/main.cjs');
(async()=>{
 const ids={};
 const insertPalette=lib.db.prepare('INSERT INTO asset_analysis(id,summary,version) VALUES(?,?,1)');
 for(const name of ['Landscape.png','Portrait.png','Square.png']){
  const file=path.join(__dirname,'fixtures',name);
  const {imported:id}=await lib.importFile(file);
  ids[name]=id;
  insertPalette.run(id,JSON.stringify({palette:palette(nativeImage.createFromPath(file))}));
 }
 lib.db.prepare("UPDATE asset_analysis SET vector=?,model='fixture'").run(Buffer.from(new Float32Array(512).fill(1).buffer));
 lib.close();
 await app.whenReady();
 const win=global.assetTestWindow;
 win.webContents.setBackgroundThrottling(false);
 if(win.webContents.isLoading())await new Promise(r=>win.webContents.once('did-finish-load',r));
 const run=code=>win.webContents.executeJavaScript(code);
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const until=async(check,label,time=20000)=>{
  const end=Date.now()+time;
  while(Date.now()<end){if(await check())return;await wait(40);}
  throw Error('Timed out: '+label);
 };
 await win.setSize(1400,900);
 await run('refresh()');
 await run(`handleContextAction({action:'visual-search',ids:${JSON.stringify(Object.values(ids))}})`);
 assert.equal(await run("document.querySelectorAll('.vs-rail button').length"),3);
 assert.equal(await run("document.querySelector('.vs-rail [aria-current=true]').dataset.hoverLabel"),'Landscape.png');
 await run("document.querySelector('.visual-search').close()");


 const spacing=JSON.parse(await run(`(()=>{
  const sidebar=$('.sidebar').getBoundingClientRect();
  const badge=$('#navigation button .badge').getBoundingClientRect();
  const add=$('#add-folder').getBoundingClientRect();
  const row=$('#navigation button').getBoundingClientRect();
  return JSON.stringify({sidebarRight:sidebar.right,badgeRight:badge.right,addRight:add.right,rowRight:row.right,badgeGap:sidebar.right-badge.right,addGap:sidebar.right-add.right,rowGap:sidebar.right-row.right});
 })()`));
 console.log('SIDEBAR_SPACING',JSON.stringify(spacing));
 assert.ok(spacing.badgeGap>=8,'The count badge crowds the sidebar edge: '+spacing.badgeGap+'px');
 assert.ok(spacing.addGap>=8,'The collection add button crowds the sidebar edge: '+spacing.addGap+'px');
 assert.ok(spacing.badgeRight<=spacing.sidebarRight,'The count badge overflows the sidebar');

 await run("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))");
 win.webContents.debugger.attach();
 await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
 const drag=await run(`(()=>{
  const gallery=$('#gallery').getBoundingClientRect(),second=layout.positions[1];
  return {start:{x:Math.round(gallery.left+4),y:Math.round(gallery.top+4)},
   end:{x:Math.round(gallery.left+second.x+20),y:Math.round(gallery.top+second.y+20)}};
 })()`);
 const mouse=(type,point,buttons)=>win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{
  type,...point,buttons,button:type==='mouseMoved'?'none':'left',clickCount:type==='mouseMoved'?0:1
 });
 async function dragTo(point){
  await mouse('mouseMoved',drag.start,0);
  await mouse('mousePressed',drag.start,1);
  await mouse('mouseMoved',point,1);
 }
 await dragTo(drag.end);
 await until(()=>run("!!$('.gallery-selection')&&selection.ids.size===2"),'drag across two cards');
 await mouse('mouseReleased',drag.end,0);
 await until(()=>run("!$('.gallery-selection')&&!!$('.selection-title')"),'drag selection inspector');
 assert.equal(await run("document.querySelectorAll('.card[aria-selected=true]').length"),2);
 const narrow={x:drag.start.x+40,y:drag.start.y+40};
 await dragTo(narrow);
 await until(()=>run("!!$('.gallery-selection')&&selection.ids.size===1"),'narrow drag');
 await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
 await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
 await until(()=>run("!$('.gallery-selection')&&selection.ids.size===2"),'Escape restores selection');
 await mouse('mouseReleased',narrow,0);
 win.webContents.debugger.detach();
 const galleryA11y=await run(`(()=>{
  const gallery=$('#gallery');
  select('${ids['Landscape.png']}');
  gallery.focus();
  const option=document.getElementById(gallery.getAttribute('aria-activedescendant'));
  return {role:gallery.getAttribute('role'),option:option?.getAttribute('role'),
   selected:option?.getAttribute('aria-selected'),size:option?.getAttribute('aria-setsize')};
 })()`);
 assert.deepEqual(galleryA11y,{role:'listbox',option:'option',selected:'true',size:'3'});
 const selectionBorder=await run(`(()=>{
  const item=mounted.get('${ids['Landscape.png']}').querySelector('.card-surface');
  const edge=getComputedStyle(item,'::after');
  const light=document.body.classList.contains('light-mode');
  return {content:edge.content,color:edge.borderColor,style:edge.borderStyle,outline:edge.outlineStyle,shadow:edge.boxShadow,light};
 })()`);
 const {light,...border}=selectionBorder;
 assert.deepEqual(border,{content:'""',color:light?'rgb(121, 181, 246)':'rgb(154, 203, 255)',style:'solid',outline:'none',shadow:'none'});
 await run("$('#gallery').dispatchEvent(new KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true,cancelable:true}))");
 await until(()=>global.canvasFileMenu?.getMenuItemById('preview'),'keyboard file actions open');

 await run(`select('${ids['Landscape.png']}');openPreview()`);
 await until(()=>run("!$('#preview').hidden"),'preview opens');
 const viewer=JSON.parse(await run(`JSON.stringify({mainInert:$('main').inert,inspectorInert:$('#inspector').inert,inspectorVisible:!$('#inspector').hidden})`));
 console.log('VIEWER_INERT',JSON.stringify(viewer));
 assert.equal(viewer.mainInert,true,'The gallery should be inert behind the viewer');
 assert.equal(viewer.inspectorInert,false,'File Details must stay interactive during the viewer');
 const backdrop=await run(`(()=>{
  const body=document.body,dark=!body.classList.contains('light-mode'),preference=body.dataset.thumbnailBackground;
  const read=()=>{
   const preview=$('#preview');
   return {window:getComputedStyle(body).backgroundColor,viewer:getComputedStyle(preview).backgroundColor,
    stage:getComputedStyle($('.preview-body')).backgroundColor,closeButton:!!$('#close-preview')};
  };
  body.dataset.thumbnailBackground='automatic';
  applyAppearance({dark:true});
  const darkPreview=read();
  applyAppearance({dark:false});
  const lightPreview=read();
  body.dataset.thumbnailBackground='grey';
  const custom=read();
  body.dataset.thumbnailBackground=preference;
  applyAppearance({dark});
  return {dark:darkPreview,light:lightPreview,custom};
 })()`);
 for(const style of Object.values(backdrop)){
  assert.equal(style.window,style.viewer,'The preview surface should extend behind both side panels');
  assert.equal(style.stage,'rgba(0, 0, 0, 0)','The media stage should use the shared surface');
  assert.equal(style.closeButton,false);
 }
 assert.notEqual(backdrop.light.viewer,backdrop.dark.viewer);
 assert.equal(backdrop.custom.viewer,'rgb(146, 146, 146)');
 const blank=JSON.parse(await run(`(()=>{const r=document.querySelector('#preview-content .raster-preview').getBoundingClientRect();for(const [fx,fy] of [[.5,.02],[.02,.5],[.98,.5],[.5,.98]]){const x=Math.round(r.left+r.width*fx),y=Math.round(r.top+r.height*fy);if(document.elementFromPoint(x,y)?.classList.contains('raster-preview'))return JSON.stringify({x,y,hit:'raster-preview'});}return JSON.stringify({hit:document.elementFromPoint(r.left+8,r.top+8)?.className});})()`));
 assert.equal(blank.hit,'raster-preview','The viewer stage is not exposed around the picture');
 win.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,x:blank.x,y:blank.y});
 win.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,x:blank.x,y:blank.y});
 await until(()=>run("$('#preview').hidden"),'viewer closes on a stage click');
 console.log('VIEWER_BACKDROP_CLOSE_OK');
 for(const key of ['Escape','Space']){
  await run(`openPreview(); $('#preview').dispatchEvent(new KeyboardEvent('keydown',{key:'${key==='Space'?' ':key}',code:'${key}',bubbles:true,cancelable:true}))`);
  assert.equal(await run("$('#preview').hidden"),true,'Viewer should close with '+key);
  assert.equal(await run("document.activeElement.id"),'gallery');
 }

 await require('./compact-layout.cjs')(run);
 const paletteHex=await run(`assetById.get('${ids['Landscape.png']}').smart.palette[0].hex`);
 await run(`select('${ids['Landscape.png']}');renderInspector()`);
 assert.equal(await run("!![...document.querySelectorAll('#inspector h3')].find(heading=>heading.textContent==='Properties')?.nextElementSibling?.checkVisibility()"),true);
 const paletteStyle=()=>run(`(()=>{
  const palette=$('#inspector .color-palette'),style=getComputedStyle(palette);
  return [style.borderRadius,style.borderWidth,style.padding,style.gap,getComputedStyle(palette.querySelector('button')).width];
 })()`);
 const filePalette=await paletteStyle();
 assert.equal(await run(`[...document.querySelectorAll('#inspector > section')].every(section=>{
  const style=getComputedStyle(section);
  return style.borderTopWidth==='0px'&&style.paddingTop==='0px'&&parseFloat(style.marginTop)<=8;
 })`),true,'File sections should be compact and divider-free');
 const editors=await run(`(()=>{
  const previous=document.body.classList.contains('light-mode');
  document.body.classList.add('light-mode');
  try{
   return [...document.querySelectorAll('#inspector .inspector-add')].map(button=>{
    const editor=document.getElementById(button.getAttribute('aria-controls'));
    const input=editor.querySelector('input'),hidden=!editor.matches(':popover-open');
    button.scrollIntoView({block:'center'});
    const restingFill=getComputedStyle(button).backgroundColor;
    button.click();
    const bounds=editor.getBoundingClientRect();
    const opened=editor.matches(':popover-open')&&document.activeElement===input&&bounds.width>140&&bounds.right<=innerWidth&&bounds.bottom<=innerHeight&&bounds.top>=0;
    const hasCreate=editor.querySelector('.inspector-create').checkVisibility();
    const fills=[input,$('.inspector-name-input'),$('.inspector-notes'),$('.find-similar')].map(node=>getComputedStyle(node).backgroundColor).concat(restingFill);
    editor.querySelector('.inspector-create').click();
    const style=getComputedStyle(input);
    const focusedField=style.borderColor==='rgb(104, 104, 104)'&&style.outlineStyle==='none'&&
     style.boxShadow==='none'&&getComputedStyle(editor).borderWidth==='0px';
    input.value='cancelled';
    input.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    return {hidden,opened,fills,hasCreate,focusedField,closed:!editor.matches(':popover-open')&&!input.value};
   });
  }finally{document.body.classList.toggle('light-mode',previous);}
 })()`);
 assert.equal(editors.length,2);
 for(const editor of editors)assert.deepEqual(editor,{hidden:true,opened:true,hasCreate:true,focusedField:true,fills:['rgb(242, 242, 242)',...Array(2).fill('rgb(247, 247, 247)'),'rgb(255, 255, 255)','rgba(0, 0, 0, 0)'],closed:true});
 const lightControls=await run(`(()=>{
  const previous=document.body.classList.contains('light-mode');
  document.body.classList.add('light-mode');
  try{
   const read=(selector,property)=>getComputedStyle($(selector))[property];
   const properties=read('#inspector .properties','backgroundColor');
   const field=read('.inspector-name-input','borderColor')!=='rgba(0, 0, 0, 0)';
   const search=read('.library-header .search','borderColor');
   CommandPalette.open();
   const command=read('.command-palette','backgroundColor');
   const selection=getComputedStyle($('.command-palette')).getPropertyValue('--command-selection').trim();
   CommandPalette.close();
   openPreview();
   const nav=!$('.preview-bottom button')&&$('#preview-index').classList.contains('sr-only');
   closePreview();
   return {properties,field,search,command,selection,nav};
  }finally{document.body.classList.toggle('light-mode',previous);}
 })()`);
 assert.deepEqual(lightControls,{properties:'rgba(0, 0, 0, 0)',field:true,search:'rgba(0, 0, 0, 0)',command:'rgb(255, 255, 255)',selection:'#e5e5e5',nav:true});
 const prompts=await run(`(async()=>{
  const previous=document.body.classList.contains('light-mode'),results=[];
  try{
   for(const light of [false,true]){
    document.body.classList.toggle('light-mode',light);
    showActionDialog('rename',['${ids['Landscape.png']}']);
    const dialog=$('#action-dialog'),icon=dialog.querySelector('.dialog-app-icon'),title=$('#action-title'),input=$('#action-value'),buttons=[...dialog.querySelectorAll('.dialog-actions button')];
    await icon.decode();
    const box=node=>node.getBoundingClientRect();
    const style=getComputedStyle(input);
    results.push({icon:icon.naturalWidth>0&&box(icon).bottom<=box(title).top+1,heading:title.textContent==='Rename file',field:box(input).top>=box(title).bottom,buttons:buttons.length===2&&Math.abs(box(buttons[0]).width-box(buttons[1]).width)<1&&box(buttons[0]).top>box(input).bottom,focused:document.activeElement===input,border:style.borderColor,outline:style.outlineColor});
    dialog.close();
   }
   return results;
  }finally{document.body.classList.toggle('light-mode',previous);}
 })()`);
 assert.deepEqual(prompts,[{icon:true,heading:true,field:true,buttons:true,focused:true,border:'rgba(0, 0, 0, 0)',outline:'rgb(169, 169, 173)'},{icon:true,heading:true,field:true,buttons:true,focused:true,border:'rgba(0, 0, 0, 0)',outline:'rgb(104, 104, 104)'}]);
 const fontFaces=await run(`(async()=>{
  const faces=await Promise.all(['400 13px Inter','500 13px Inter','600 16px Inter','italic 400 13px Inter'].map(font=>document.fonts.load(font)));
  await document.fonts.ready;
  return faces.map(group=>group.some(face=>face.family==='Inter'&&face.status==='loaded'));
 })()`);
 assert.deepEqual(fontFaces,[true,true,true,true],'Bundled Inter faces must load locally for each interface weight and italic style');
 const typeStyles=await run(`(()=>{
  const previous=document.body.classList.contains('light-mode');
  try{
   return [false,true].map(light=>{
    document.body.classList.toggle('light-mode',light);
    const check=(selector,size,weight,ink)=>{
     const style=getComputedStyle($(selector));
     const probe=document.createElement('span');
     probe.style.color='var('+ink+')';
     document.body.append(probe);
     const expected=getComputedStyle(probe).color;
     probe.remove();
     return style.fontFamily.startsWith('Inter')&&style.fontSize===size+'px'&&style.fontWeight===String(weight)
       &&style.color===expected;
    };
    return [
     check('#view-title',16,600,'--text'),
     check('.sidebar nav button',13,400,'--text'),
     check('.inspector-name-input',13,400,'--text'),
     check('#inspector h3',12,400,'--muted'),
     check('#count',12,400,'--tertiary')
    ];
   });
  }finally{document.body.classList.toggle('light-mode',previous);}
 })()`);
 assert.deepEqual(typeStyles,Array.from({length:2},()=>Array(5).fill(true)),'Interface typography and colour roles should match in both themes');
 await run("$('#search').value='Portrait'; $('#inspector .color-palette .color-swatch').click()");
 await until(()=>run(`view==='smart' && !catalogHydration && visible.some(asset=>asset.id==='${ids['Landscape.png']}') && mounted.has('${ids['Landscape.png']}')`),'first swatch shows matching images');
 assert.equal(await run("$('#search').value"),'');
 await run(`showColorDetails('${paletteHex}')`);
 await until(()=>run("!!document.querySelector('#inspector .color-palette .color-swatch')"),'nearby colours render');
 const colours=JSON.parse(await run(`(()=>{
  const swatches=[...document.querySelectorAll('#inspector .color-palette .color-swatch')];
  return JSON.stringify({
   count:swatches.length,
   radii:swatches.map(s=>getComputedStyle(s).borderRadius),
   sizes:swatches.map(s=>getComputedStyle(s).width),
   rows:[...new Set(swatches.map(s=>s.offsetTop))],
   colours:swatches.map(s=>getComputedStyle(s).backgroundColor),
   section:[...document.querySelectorAll('#inspector h3,#inspector .section-label')].map(n=>n.textContent.trim())
  });
 })()`));
 console.log('NEARBY_COLOURS',JSON.stringify({count:colours.count,radii:[...new Set(colours.radii)],sizes:[...new Set(colours.sizes)],distinct:new Set(colours.colours).size,section:colours.section}));
 assert.equal(colours.count,6,'The test palette should show six nearby colours');
 assert.equal(colours.rows.length,1,'Nearby colours should stay on one row');
 assert.ok(colours.radii.every(radius=>radius==='50%'),'Nearby colour swatches are not circular');
 assert.deepEqual(await paletteStyle(),filePalette,'Nearby colours should match the selected file palette');
 assert.ok(colours.sizes.every(size=>size==='14px'),'Nearby colour swatches should be compact');
 assert.equal(new Set(colours.colours).size,colours.count,'Nearby colours repeat, so the set is not varied');
 assert.ok(colours.section.includes('Nearby colours'),'The Nearby colours section is missing');

 const detail=JSON.parse(await run(`(()=>{const dividers=[...document.querySelectorAll('#inspector .color-detail-divider')];const row=getComputedStyle(document.querySelector('#inspector .color-stat'));return JSON.stringify({dividers:dividers.length,rowPadding:row.paddingTop,rowFont:row.fontSize});})()`));
 console.log('COLOUR_DETAIL_SPACING',JSON.stringify(detail));
 assert.equal(detail.dividers,1,'The colour panel draws more than one explicit divider');
 assert.equal(detail.rowPadding,'7px','The colour stat rows are still cramped');

 const viewButton=await run(`(()=>{
  const button=$('#view-menu-button');
  return {text:button.textContent.trim(),label:button.getAttribute('aria-label'),hasIcon:!!button.querySelector('.sf-symbol')};
 })()`);
 assert.deepEqual(viewButton,{text:'',label:'View options',hasIcon:true});
 await run(`$('#view-menu-button').click()`);
 await until(()=>run("$('#view-menu').matches(':popover-open')"),'view menu opens');
 const menu=JSON.parse(await run(`(()=>{const groups=[...document.querySelectorAll('#view-menu .view-menu-group')];const rows=groups.map(g=>[...g.querySelectorAll('button')]);const joins=[];for(let i=1;i<rows.length;i++){const a=rows[i-1].at(-1).getBoundingClientRect(),b=rows[i][0].getBoundingClientRect();joins.push(Math.round((b.top-a.bottom)*10)/10);}const before=getComputedStyle(rows[0][0],'::before');return JSON.stringify({groups:groups.length,joins,padding:groups.map(g=>getComputedStyle(g).paddingTop).join(','),fillInset:before.inset,fillTop:before.top,rowGap:Math.round((rows[0][1].getBoundingClientRect().top-rows[0][0].getBoundingClientRect().bottom)*10)/10});})()`));
 console.log('MENU_ROWS',JSON.stringify(menu));
 assert.equal(menu.groups,4);
 assert.ok(menu.joins.every(gap=>gap>=16&&gap<=44),'Each divider should have room for its group label: '+menu.joins);
 assert.ok(Math.abs(menu.rowGap)<=1,'The view menu leaves a dead band between rows: '+menu.rowGap);
 assert.equal(menu.padding,'0px,8px,8px,8px','Each divider gets the same top inset');
 assert.equal(menu.fillTop,'2px','The menu highlight is not inset from the full-height row');
 const titleBar=await run(`(()=>{const r=$('.library-header h1').getBoundingClientRect();return {x:Math.round(r.x+3),y:Math.round(r.y+r.height/2)};})()`);
 win.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...titleBar});
 win.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...titleBar});
 await until(()=>run("!$('#view-menu').matches(':popover-open')"),'View closes from the title bar');
 assert.equal(await run("$('#toggle-inspector').dataset.hoverLabel"),'File details');
 assert.match(await run("$('#toggle-inspector .sf-symbol').style.getPropertyValue('--symbol')"),/info.circle/);


 await run("window.colourDetailsBeforeSwitch=$('#inspector .colour-details')");
 const point=JSON.parse(await run(`(()=>{const r=document.querySelector('#inspector .color-palette .color-swatch').getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2,hex:document.querySelector('#inspector .color-swatch').dataset.hex});})()`));
 win.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,x:Math.round(point.x),y:Math.round(point.y)});
 win.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,x:Math.round(point.x),y:Math.round(point.y)});
 await until(()=>run(`view==='smart'&&WorkbenchUI.color==='${point.hex}'`),'colour navigation');
 assert.equal(await run("$('#inspector .colour-details')===window.colourDetailsBeforeSwitch && !catalogHydration"),true,'Nearby colours should reuse the inspector and the loaded catalog');
 console.log('COLOUR_NAV',await run("JSON.stringify({view,title:WorkbenchUI.title})"));

 await run(`$('#gallery .card').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))`);
 await until(()=>global.canvasFileMenu?.getMenuItemById('preview'),'the card menu opens');
 let display=global.canvasFileMenu;
 assert.ok(!display.items.some(item=>item.id?.startsWith('background-')));
 await run(`$('#gallery').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))`);
 await until(()=>global.canvasFileMenu!==display,'the library background opens its display menu');
 display=global.canvasFileMenu;
 assert.deepEqual(display.items.map(item=>item.label),['Show file names','Show dimensions']);
 display.getMenuItemById('show-dimensions').click();
 await until(()=>run("!!$('#gallery .thumbnail-dimensions:not([hidden])')?.textContent.includes(' × ')"),'thumbnail dimensions show');
 assert.equal(await run(`(async()=>{
  const asset={ext:'png'},host=document.createElement('div');
  const unavailable=Promise.resolve(null);
  thumbnailDimensions.set(asset,unavailable);
  showThumbnailDimensions(asset,host);
  await unavailable;
  Object.assign(asset,{width:800,height:600});
  showThumbnailDimensions(asset,host);
  return host.textContent;
 })()`),'800 × 600','The dimensions badge should recover after an unavailable result');
 const nameToggle=display.getMenuItemById('show-file-names');
 const namesWereVisible=nameToggle.checked;
 nameToggle.click();
 await until(()=>run(`showFileNamesEnabled()===${!namesWereVisible}`),'file name preference changes');
 await run(`select(visible[0].id);openPreview();$('#preview-content').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))`);
 await until(()=>global.canvasFileMenu!==display,'file preview opens its display menu');
 assert.deepEqual(global.canvasFileMenu.items.map(item=>item.label),['Show file names','Show dimensions']);
 const blankFooter=await run(`(()=>{
  const dark=!document.body.classList.contains('light-mode');
  const results=[false,true].map(theme=>{
   applyAppearance({dark:theme});
   const footer=$('.preview-bottom'),counter=$('#preview-index');
   return !footer.querySelector('button')&&counter.classList.contains('sr-only')&&counter.getBoundingClientRect().width<=1&&counter.getAttribute('role')==='status';
  });
  applyAppearance({dark});
  return results;
 })()`);
 assert.deepEqual(blankFooter,[true,true],'The preview footer stays visually blank in both themes, with an accessible count');
 await run('closePreview()');
 await run("setShowDimensions(false);setShowFileNames("+namesWereVisible+")");

 const appearance=await run(`(()=>{
  const theme=document.body.classList.contains('light-mode'),result=[];
  for(const light of [false,true]){
   applyAppearance({dark:!light});
   const nav=$('#navigation button'),icon=nav.querySelector('.sf-symbol');
   const input=SidebarUI.inlineCreate('collections'),style=getComputedStyle(input);
   result.push({icon:getComputedStyle(icon).color,text:getComputedStyle(nav).color,outline:style.outlineStyle,border:style.borderTopWidth});
   input.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  }
  applyAppearance({dark:!theme});
  return result;
 })()`);
 for(const style of appearance){
  assert.equal(style.icon,style.text);
  assert.equal(style.outline,'none');
  assert.equal(style.border,'1px');
 }
 await run(`setView('all')`);
 await until(()=>run("visible.length===3&&mounted.size===3&&!catalogLoading&&!document.body.classList.contains('resizing')"),'all tiles render for zoom');
 const zoom=await run(`(()=>{
  setZoomSize(140);
  for(const card of mounted.values())card._zoomMotion?.cancel();
  const card=mounted.values().next().value;
  const from=card.getBoundingClientRect().width;
  setZoomSize(360);
  return {from,to:card._position.width,target:layout.target,animated:card.getAnimations().length>0,reduced:Motion.reduced()};
 })()`);
 assert.equal(zoom.target,360);
 assert.ok(zoom.to>zoom.from);
 assert.equal(zoom.animated,!zoom.reduced);
 console.log('DISPLAY_AND_ZOOM_OK');
 const {clipboard}=require('electron');
 const writeText=clipboard.writeText;
 try{
  clipboard.writeText=async()=>{throw Error('Clipboard busy');};
  await assert.rejects(run('api.copyPath('+JSON.stringify(ids['Landscape.png'])+')'),/Clipboard busy/);
 }finally{clipboard.writeText=writeText;}
 const readText=clipboard.readText;
 try{
  const url='https://youtu.be/testFixture';
  clipboard.readText=async()=>`  ${url}  `;
  const pasted=await run('api.paste(null)');
  assert.equal(pasted.imported,1);
  const rows=await run('api.captureAssets('+JSON.stringify(pasted.ids)+')');
  assert.equal(rows[0].url,url);
 }finally{clipboard.readText=readText;}
 await run(`setView('all');true`);
 await until(()=>run(`assetById.has('${ids['Landscape.png']}') && visible.some(a=>a.id==='${ids['Landscape.png']}')`),'source file visible');
 await run(`select('${ids['Landscape.png']}');renderInspector()`);
 await run(`(()=>{
  $('#inspector .inspector-add[aria-label="Add tags"]').click();
  const input=document.activeElement;
  input.parentElement.querySelector('.inspector-create').click();
  input.value='Gallery test';
  input.dispatchEvent(new Event('input',{bubbles:true}));
  input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
 })()`);
 await until(()=>run("current()?.tags.includes('Gallery test')&&!current().tags.includes('cancelled')"),'save tag');
 await run(`(()=>{
  $('#inspector .inspector-add[aria-label="Add to collection"]').click();
  const input=document.activeElement;
  input.value='Gallery collection';
  input.dispatchEvent(new Event('input',{bubbles:true}));
  input.parentElement.querySelector('.inspector-create').click();
 })()`);
 await until(()=>run("current()?.folders.includes('Gallery collection')&&document.querySelectorAll('#inspector .inspector-chip-row .chip').length>=2"),'create collection');
 await run(`select('${ids['Portrait.png']}');renderInspector()`);
 for(const [label,value,key] of [['Add tags','Gallery test','tags'],['Add to collection','Gallery collection','folders']]){
  const chosen=await run(`(()=>{
   const button=$('#inspector .inspector-add[aria-label="${label}"]');
   button.scrollIntoView({block:'center'});
   button.click();
   const options=document.querySelectorAll('.inspector-editor:popover-open .select-list button');
   const match=[...options].find(node=>node.textContent==='${value}');
   if(!match?.checkVisibility())return false;
   match.click();
   return true;
  })()`);
  assert.ok(chosen,'select existing '+value+' without typing');
  await until(()=>run(`current()?.${key}.includes('${value}')`),'assign '+value);
 }
 await run(`select('${ids['Landscape.png']}');renderInspector()`);
 const bulkOptions=await run(`(()=>{
  select('${ids['Square.png']}',{metaKey:true});
  renderInspector();
  const options=[...document.querySelectorAll('#inspector .inspector-add')].map(button=>{
   button.scrollIntoView({block:'center'});
   button.click();
   const menu=$('.inspector-editor:popover-open');
   const names=[...menu.querySelectorAll('.select-list button')].map(node=>node.textContent);
   menu.hidePopover();
   return names;
  });
  select('${ids['Landscape.png']}');
  renderInspector();
  return options;
 })()`);
 assert.ok(bulkOptions[0].includes('Gallery test')&&bulkOptions[1].includes('Gallery collection'));
 let copied;
 try{
  clipboard.writeText=async value=>{copied=value;};
  await run("$('#inspector .color-swatch').dispatchEvent(new MouseEvent('click',{altKey:true}))");
  await until(()=>copied===paletteHex,'Alt-click copies the selected colour');
 }finally{clipboard.writeText=writeText;}
 await run("$('#inspector .find-similar').click()");
 await until(()=>run("$('#view-title').textContent==='Similar at Landscape.png'"),'similar items heading uses the source filename');
 console.log('UI_AUDIT_OK');
 app.quit();
})().catch(error=>{console.error('UI_AUDIT_FAILED',error.stack);try{lib.close();}catch{}app.exit(1);});
app.on('will-quit',()=>fs.rmSync(profile,{recursive:true,force:true}));

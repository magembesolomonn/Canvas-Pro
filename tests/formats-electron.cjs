process.env.ASSET_TEST_MODE='1';process.env.AGAGWU_DATA_DIR='/private/tmp/canvas-formats-test-'+Date.now();
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');const {app}=require('electron');const {Library}=require('../electron/library.cjs');require(process.env.ASSET_LIBRARY_MAIN||'../electron/main.cjs');
(async()=>{const lib=new Library(path.join(process.env.AGAGWU_DATA_DIR,'Library'));for(const name of ['Native-preview.psd','Preview.html','Preview.mhtml','Preview.epub','Preview.stl','Preview.ply','Preview.3mf','Preview.swf','Preview.glb','Preview.3ds','Preview.dae','Preview.ifc','Preview.eps','Preview.insp'])await lib.importFile(path.join(__dirname,'fixtures',name));lib.close();await app.whenReady();const win=global.assetTestWindow;win.webContents.setBackgroundThrottling(false);if(win.webContents.isLoading())await new Promise(r=>win.webContents.once('did-finish-load',r));win.webContents.on('console-message',e=>{if(e.level==='error')console.log('CONSOLE',e.message)});await win.webContents.executeJavaScript('refresh()');await win.webContents.executeJavaScript(`window.modelWorkerEvents=[];window.NativeWorker=window.Worker;window.Worker=class extends NativeWorker{constructor(url,options){super(url,options);if(String(url).includes('model-worker')){const record={url:String(url),terminated:false};modelWorkerEvents.push(record);const stop=this.terminate.bind(this);this.terminate=()=>{record.terminated=true;return stop();};}}};void 0;`);
for(const ext of ['psd','html','mhtml','epub','stl','ply','3mf','glb','3ds','dae','ifc','eps','insp','swf']){const result=await win.webContents.executeJavaScript(`(async()=>{const a=assets.find(a=>a.ext==='${ext}');setView('all');select(a.id);openPreview();const wait=ms=>new Promise(r=>setTimeout(r,ms));let ready=false;for(let i=0;i<160;i++){await wait(100);const content=$('#preview-content');if(['psd','eps','insp'].includes('${ext}'))ready=!!content.querySelector('img')?.naturalWidth;else if(['html','mhtml','epub'].includes('${ext}'))ready=!!content.querySelector('.document-reader');else if('${ext}'==='swf')ready=!!content.querySelector('ruffle-player')?.shadowRoot?.querySelector('canvas');else ready=!!content.querySelector('.model-viewer canvas');if(ready)break;if(content.querySelector('.format-status')?.textContent&&!content.textContent.includes('Preparing'))break;}return {ready,text:$('#preview-content').textContent.slice(0,400),scripts:!!$('#preview-content .document-reader script'),evil:!!window.evil};})()`);console.log(ext,JSON.stringify(result));if(!result.ready||result.scripts||result.evil)throw Error(ext+' preview failed');if(ext==='psd'||ext==='stl'){await new Promise(r=>setTimeout(r,250));fs.writeFileSync('/private/tmp/canvas-'+ext+'-preview.png',(await win.webContents.capturePage()).toPNG());}await win.webContents.executeJavaScript('closePreview()');}
const workerUse=await win.webContents.executeJavaScript(`modelWorkerEvents`);console.log('MODEL_WORKERS',JSON.stringify(workerUse));if(workerUse.length<4||workerUse.some(w=>!w.terminated))throw Error('Model decoding must use disposable background workers');
const cancellation=await win.webContents.executeJavaScript(`(async()=>{const count=modelWorkerEvents.length;select(assets.find(a=>a.ext==='ifc').id);openPreview();for(let i=0;i<100&&modelWorkerEvents.length===count;i++)await new Promise(r=>setTimeout(r,5));closePreview();await new Promise(r=>setTimeout(r,30));return {started:modelWorkerEvents.length>count,terminated:modelWorkerEvents.at(-1)?.terminated};})()`);console.log('MODEL_CANCEL',JSON.stringify(cancellation));if(!cancellation.started||!cancellation.terminated)throw Error('Model worker was not cancelled on close');
const run=code=>win.webContents.executeJavaScript(code);
const folder=process.env.AGAGWU_DATA_DIR;
const {execFileSync}=require('node:child_process');
const {BrowserWindow,Menu}=require('electron');
const source=path.join(folder,'Long document.txt'),sourceLog=path.join(folder,'Long document.log');
const longText=['First paragraph',...Array(300).fill('A line of document content.'),'Last paragraph'].join('\n');
fs.writeFileSync(source,longText);fs.writeFileSync(sourceLog,'Log copy\n'+longText);
const documents=['doc','docx'].map(ext=>{
 const output=path.join(folder,'Long document.'+ext);
 execFileSync('/usr/bin/textutil',['-convert',ext,'-output',output,source]);
 return output;
});
const {unzipSync,zipSync,strToU8,strFromU8}=require('fflate');
const coveredBook=path.join(folder,'Covered book.epub');
fs.writeFileSync(coveredBook,zipSync({
 'META-INF/container.xml':strToU8('<container><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>'),
 'OPS/book.opf':strToU8('<package><manifest><item id="cover" href="cover.png" properties="cover-image"/></manifest></package>'),
 'OPS/cover.png':fs.readFileSync(path.join(__dirname,'fixtures/Square.png'))
}));
await run(`api.importPaths(${JSON.stringify([coveredBook])},null).then(()=>refresh())`);
for(const name of ['Covered book.epub','Native-preview.psd']){
 assert.ok(await run(`(async()=>{const asset=assets.find(a=>a.name===${JSON.stringify(name)});const image=new Image();image.src='asset://thumb/'+asset.id;await image.decode();return image.naturalWidth>0;})()`),name+' gallery artwork');
}
const ns='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
for(const [ext,entries,expected] of [
 ['xlsx',{'xl/workbook.xml':'<workbook xmlns:r="'+ns+'"><sheets><sheet name="Budget" r:id="sheet"/></sheets></workbook>','xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="sheet" Target="worksheets/sheet1.xml"/></Relationships>','xl/worksheets/sheet1.xml':'<worksheet><row><c r="A1" t="inlineStr"><is><t>Quarterly budget</t></is></c><c r="B1"><v>75</v></c></row></worksheet>'},'Quarterly budget'],
 ['pptx',{'ppt/presentation.xml':'<presentation xmlns:r="'+ns+'"><sldIdLst><sldId r:id="slide"/></sldIdLst></presentation>','ppt/_rels/presentation.xml.rels':'<Relationships><Relationship Id="slide" Target="slides/slide1.xml"/></Relationships>','ppt/slides/slide1.xml':'<slide><p><r><t>Presentation content</t></r></p></slide>'},'Presentation content']
]) {
 const file=path.join(folder,'Office preview.'+ext);
 fs.writeFileSync(file,zipSync(Object.fromEntries(Object.entries(entries).map(([key,value])=>[key,strToU8(value)]))));
 await run(`api.importPaths(${JSON.stringify([file])},null).then(()=>refresh())`);
 assert.ok(await run(`(async()=>{const asset=assets.find(a=>a.ext==='${ext}');select(asset.id);openPreview();
  for(let i=0;i<100;i++){if(document.querySelector('.document-reader')?.textContent.includes('${expected}'))return true;await new Promise(r=>setTimeout(r,40));}return false;})()`),ext+' reader');
 await run('closePreview()');
}
console.log('OFFICE_PREVIEWS_OK');
const parts=unzipSync(fs.readFileSync(documents[1]));
const appendXml=(file,end,extra)=>{parts[file]=strToU8(strFromU8(parts[file]).replace(end,extra+end));};
appendXml('word/document.xml','</w:body>','<w:p><w:r><w:br w:type="page"/></w:r></w:p><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="48"/><w:color w:val="0055AA"/></w:rPr><w:t>Formatted title</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Table cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p><w:r><w:pict><v:shape style="width:32pt;height:32pt"><v:imagedata r:id="fixtureImage"/></v:shape></w:pict></w:r></w:p>');
appendXml('word/_rels/document.xml.rels','</Relationships>','<Relationship Id="fixtureImage" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/fixture.png"/>');
appendXml('[Content_Types].xml','</Types>','<Default Extension="png" ContentType="image/png"/>');
parts['word/media/fixture.png']=fs.readFileSync(path.join(__dirname,'fixtures/Square.png'));
fs.writeFileSync(documents[1],zipSync(parts));
const jpg=path.join(folder,'Preview.jpeg');
fs.writeFileSync(jpg,require('electron').nativeImage.createFromPath(path.join(__dirname,'fixtures/Square.png')).toJPEG(80));
const project=path.join(folder,'Project.aepx');
fs.writeFileSync(project,'<?xml version="1.0"?><AfterEffectsProject/>');
const pdf=path.join(folder,'Document preview.pdf');
const generator=new BrowserWindow({show:false});
try{
 await generator.loadURL('data:text/html,'+encodeURIComponent('<h1 style="color:red">PDF page preview</h1><h2 style="break-before:page">Second PDF page</h2>'));
 fs.writeFileSync(pdf,await generator.webContents.printToPDF({printBackground:true}));
}finally{generator.destroy();}
const samples=[source,sourceLog,...documents,pdf,jpg,project,...['Preview.avif','Silence.ogg','test-tone.wav'].map(name=>path.join(__dirname,'fixtures',name))];
await run(`api.importPaths(${JSON.stringify(samples)},null).then(()=>refresh())`);
for(const ext of ['doc','avif','jpeg','wav','ogg','aepx']){
 const result=await run(`(async()=>{
  select(assets.find(a=>a.ext==='${ext}').id);openPreview();
  const content=$('#preview-content');
  for(let i=0;i<200;i++){
   const reader=content.querySelector('.document-reader');
   if(reader?.textContent.includes('Last paragraph')){
    const viewer=reader.parentElement;viewer.scrollTop=viewer.scrollHeight;
    if(viewer.scrollTop>0)return true;
   }
   if(['avif','jpeg'].includes('${ext}')&&content.querySelector('.raster-preview img')?.naturalWidth)return true;
   const audio=content.querySelector('audio');
   if(audio?.readyState>=2&&audio.duration>0){await audio.play();audio.pause();return true;}
   if('${ext}'==='aepx'&&content.querySelector('.reader-toolbar')?.textContent==='Open With…')return true;
   await new Promise(r=>setTimeout(r,30));
  }
  return content.textContent.slice(-250);
 })()`);
 assert.equal(result,true,ext+' preview: '+result);
 await run('closePreview()');
}
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitFor(check){
 for(let i=0;i<200;i++){
  if(await check())return true;
  await wait(30);
 }
 return false;
}
await run("select(assets.find(asset=>asset.ext==='docx').id);openPreview()");
assert.ok(await waitFor(()=>run("!!$('#preview-content .word-preview-frame:not([hidden])')")),'Word page preview did not load');
const wordFrame=win.webContents.mainFrame.frames.find(frame=>frame.url==='asset://word-viewer/');
const word=await wordFrame.executeJavaScript(`(()=>{
 const pages=[...document.querySelectorAll('#word-pages section')];
 const title=[...pages.at(-1).querySelectorAll('p')].find(p=>p.textContent==='Formatted title');
 const runStyle=getComputedStyle(title.firstElementChild);
 return {pages:pages.map(page=>page.dataset.pageNumber),beginning:pages[0].textContent.includes('First paragraph'),title:getComputedStyle(title).textAlign,
  color:runStyle.color,font:runStyle.fontSize,paper:getComputedStyle(pages[0]).backgroundColor,
  table:pages.at(-1).querySelector('td')?.textContent,sandbox:!!window.library};
})()`);
assert.deepEqual(word,{pages:['1','2'],beginning:true,title:'center',color:'rgb(0, 85, 170)',font:'32px',paper:'rgb(255, 255, 255)',table:'Table cell',sandbox:false});
await run("$('#preview-content .word-preview-frame').style.width='420px'");
assert.ok(await waitFor(()=>wordFrame.executeJavaScript(`(()=>{
 const page=document.querySelector('#word-pages section').getBoundingClientRect();
 return innerWidth===420&&page.left>=0&&page.right<=innerWidth;
})()`)),'Word pages should fit in a narrow preview');
assert.ok(await waitFor(()=>wordFrame.executeJavaScript("!!document.querySelector('#word-pages svg image')?.getAttribute('href')?.startsWith('blob:')")),'Embedded image did not load');
await run(`(()=>{
 previewPlayer.find();
 const field=$('.document-find input');
 field.value='Formatted title';
 field.dispatchEvent(new Event('input'));
})()`);
assert.ok(await waitFor(()=>wordFrame.executeJavaScript("getSelection()?.toString()==='Formatted title'")),'Find in DOCX did not select the matching text');
await run('previewPlayer.closeFind()');
await wordFrame.executeJavaScript("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));true");
assert.ok(await waitFor(()=>run("$('#preview').hidden")),'Escape should close the Word preview');
const layoutFixture=path.join(folder,'Floating Word layout.docx');
const floatingBox='<w:p><w:r><w:pict><v:shape id="FloatingTitle" style="position:absolute;width:108pt;height:24pt" fillcolor="#f9e7d8"><v:textbox><w:txbxContent><w:p><w:r><w:t>Floating title</w:t></w:r></w:p></w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p>';
const complexParts={...parts,'word/document.xml':strToU8(strFromU8(parts['word/document.xml']).replace('<w:body>','<w:body>'+floatingBox))};
fs.writeFileSync(layoutFixture,zipSync(complexParts));
await run(`api.importPaths(${JSON.stringify([layoutFixture])},null).then(()=>refresh())`);
await run("select(assets.find(asset=>asset.name==='Floating Word layout.docx').id);openPreview()");
assert.ok(await waitFor(()=>run("!!$('#preview-content .word-preview-frame:not([hidden])')")),'System Word layout preview did not load');
const systemWordFrame=win.webContents.mainFrame.frames.find(frame=>frame.url==='asset://word-viewer/');
assert.ok(await systemWordFrame.executeJavaScript("document.querySelector('.system-word-pages [data-page-number=\"1\"]')?.textContent.includes('Floating title')"),'The system layout should preserve floating text boxes');
assert.ok(await run(`(()=>{
 const controls=$('#preview-content .reader-toolbar');
 const previous=document.body.classList.contains('light-mode');
 try{
  return [...controls.querySelectorAll('button')].some(button=>button.textContent==='Open With…')&&[false,true].every(light=>{
   document.body.classList.toggle('light-mode',light);
   return getComputedStyle(controls).backgroundColor==='rgba(0, 0, 0, 0)';
  });
 }finally{document.body.classList.toggle('light-mode',previous);}
})()`),'Open With should sit on a transparent toolbar in both themes');
await run('closePreview()');
const exactLetter=process.env.CANVAS_TEST_STUDENT_WARNING_LETTER;
if(exactLetter){
 win.showInactive();
 const fixture=path.join(folder,'Student Warning Letter.docx');
 fs.copyFileSync(exactLetter,fixture);
 await run(`api.importPaths(${JSON.stringify([fixture])},null).then(()=>refresh())`);
 await run("select(assets.find(asset=>asset.name==='Student Warning Letter.docx').id);openPreview()");
 assert.ok(await waitFor(()=>run("!!$('#preview-content .word-preview-frame:not([hidden])')")),'Student Warning Letter layout did not load');
 const letterFrame=win.webContents.mainFrame.frames.find(frame=>frame.url==='asset://word-viewer/');
 assert.ok(await letterFrame.executeJavaScript(`(()=>{
  const pages=document.querySelector('.system-word-pages');
  return pages?.textContent.includes('OFFICIAL WARNING REGARDING STUDENT CONDUCT')&&
   [...pages.querySelectorAll('img')].some(image=>image.complete&&image.naturalWidth>0);
 })()`),'Student Warning Letter should preserve the subject and artwork');
 await wait(350);
 const frameBounds=await run("$('.word-preview-frame').getBoundingClientRect().toJSON()");
 const area={x:Math.ceil(frameBounds.x),y:Math.ceil(frameBounds.y),width:Math.floor(frameBounds.width),height:Math.floor(frameBounds.height)};
 const artwork=await win.webContents.capturePage(area);
 const pixels=artwork.toBitmap();
 let peach=0,orange=0;
 for(let i=0;i<pixels.length;i+=4){
  const [blue,green,red]=pixels.subarray(i,i+3);
  if(red>=230&&green>=205&&green<=237&&blue>=185&&blue<=224)peach++;
  if(red>=165&&green>=50&&green<=142&&blue<50)orange++;
 }
 assert.ok(peach>pixels.length*.02&&orange>100,'Letter preview should visibly paint the original peach background and orange artwork');
 fs.writeFileSync(path.join(folder,'Student Warning Letter preview.png'),(await win.webContents.capturePage()).toPNG());
 console.log('STUDENT_WARNING_LETTER_PREVIEW_OK',folder);
 await run('closePreview()');
}
await run("select(assets.find(asset=>asset.ext==='pdf').id);renderInspector()");
assert.ok(await waitFor(()=>run(`(() => {
 const frame=$('.inspector-media'),cover=frame?.querySelector(':scope > img');
 return frame?.dataset.format==='PDF' && cover?.naturalWidth>0 &&
  frame.clientHeight===cover.clientHeight &&
  Math.abs(cover.clientHeight-cover.clientWidth*cover.naturalHeight/cover.naturalWidth)<2 &&
  $('#inspector .properties')?.textContent.includes('PDF');
})()`)),'PDF details should show a full proportional cover, format badge and properties');
await run("openPreview()");
assert.ok(await waitFor(()=>run("!!$('.pdfViewer .page canvas') && !!$('.pdfViewer .textLayer span')")),'PDF pages and text layer did not load');
assert.equal(await run("$('.document-page-total').textContent"),'/ 2');
await run(`(()=>{
 const input=$('.document-page-number');input.value='2';input.dispatchEvent(new Event('change'));
 document.dispatchEvent(new KeyboardEvent('keydown',{key:'f',ctrlKey:true}));
 const find=$('.document-find input');find.value='Second PDF page';find.dispatchEvent(new Event('input'));
})()`);
assert.ok(await waitFor(()=>run("$('.document-find-count').textContent==='1 / 1'")),'Find in PDF did not locate the second page');
assert.ok(await waitFor(()=>run("!!$('.overlay-scroll-mark.search.current')")),'PDF search marker was not shown');
await run("$('.document-find input').value='PDF';$('.document-find input').dispatchEvent(new Event('input'))");
assert.ok(await waitFor(()=>run("document.querySelectorAll('.overlay-scroll-mark.search').length===2")),'PDF search markers should cover both pages');
await run("document.querySelectorAll('.overlay-scroll-mark.search')[0].click()");
assert.ok(await waitFor(()=>run("$('.document-page-number').value==='1'&&$('.document-find-count').textContent==='1 / 2'")),'Clicking the first marker should navigate to the first result');
await run("document.querySelectorAll('.overlay-scroll-mark.search')[1].click()");
assert.ok(await waitFor(()=>run("$('.document-page-number').value==='2'&&$('.document-find-count').textContent==='2 / 2'")),'Clicking the second marker should navigate to the second result');
await run('closePreview();openPreview()');
assert.ok(await waitFor(()=>run("$('.document-page-number').value==='2'")),'PDF should reopen on the last page');
const menus=[];
const popup=Menu.prototype.popup;
try{
 Menu.prototype.popup=function(){menus.push(this.items.map(item=>item.label));};
 await run("[...$('#preview-content .reader-toolbar').querySelectorAll('button')].find(button=>button.textContent==='Open With…').click()");
 assert.ok(await waitFor(()=>menus.length>0),'Open With did not show a menu');
 assert.ok(menus[0].some(label=>label==='Preview'||label==='Preview.app'),'The system PDF app was missing from the chooser');
 assert.ok(menus[0].includes('Other App…'));
 assert.ok((await run("openLibraryItemMenu([selected])")).some(item=>item.id==='open-with'));
}finally{Menu.prototype.popup=popup;}
await run('closePreview()');
console.log('WORD_AND_PDF_PAGE_PREVIEWS_AND_OPEN_WITH_OK');
await run("select(assets.find(asset=>asset.ext==='log').id);openPreview()");
assert.ok(await waitFor(()=>run("$('.text-preview')?.textContent.endsWith('Last paragraph')")),'Text preview did not load');
await run(`(()=>{
 document.dispatchEvent(new KeyboardEvent('keydown',{key:'f',ctrlKey:true}));
 const find=$('.document-find input');find.value='Last paragraph';find.dispatchEvent(new Event('input'));
})()`);
assert.equal(await run("$('.document-find-count').textContent"),'1 / 1');
assert.ok(await waitFor(()=>run("!!$('.overlay-scroll-mark.search.current')")),'Text search marker was not shown');
assert.ok(await run("$('.text-reader-scroll').scrollTop>0"),'Find in TXT should reveal the match');
await run(`(()=>{
 const text=$('.text-preview');const range=document.createRange();range.setStart(text.firstChild,0);range.setEnd(text.firstChild,5);
 const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
 return document.dispatchEvent(new KeyboardEvent('keydown',{key:'c',ctrlKey:true,cancelable:true}));
})()`).then(result=>assert.ok(result,'Copy should preserve the document text selection'));
await run('closePreview();openPreview()');
assert.ok(await waitFor(()=>run("$('.text-reader-scroll').scrollTop>0")),'TXT should reopen at its last scroll position');
await run('closePreview()');
console.log('TXT_FIND_COPY_AND_POSITION_OK');
const webp=await run(`(()=>{
 const canvas=document.createElement('canvas');
 canvas.width=32;canvas.height=24;
 canvas.getContext('2d').fillRect(0,0,32,24);
 return canvas.toDataURL('image/webp');
})()`);
assert.match(webp,/^data:image\/webp;/);
const images={
 webp:Buffer.from(webp.split(',')[1],'base64'),
 gif:Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64'),
 svg:'<svg xmlns="http://www.w3.org/2000/svg" width="32" height="24"><rect width="32" height="24"/></svg>'
};
const files=Object.entries(images).map(([ext,data])=>{
 const file=path.join(process.env.AGAGWU_DATA_DIR,'Zoom.'+ext);
 fs.writeFileSync(file,data);
 return file;
});
await run(`api.importPaths(${JSON.stringify(files)},null).then(()=>refresh())`);
for(const ext of ['webp','gif','svg','psd']){
 const zoom=await run(`(async()=>{
  select(assets.find(asset=>asset.ext==='${ext}').id);
  openPreview();
  const image=$('#preview-content .raster-preview img');
  await image.decode();
  const scale=()=>new DOMMatrix(image.style.transform).a;
  const source=image.src;
  const key=key=>$('#preview').dispatchEvent(new KeyboardEvent('keydown',{key,metaKey:true,bubbles:true,cancelable:true}));
  key('+');
  const enlarged=scale();
  key('-');
  const reduced=scale();
  const stage=image.parentElement;
  stage.dispatchEvent(new WheelEvent('wheel',{ctrlKey:true,deltaY:-50,bubbles:true,cancelable:true}));
  const pinched=scale();
  key('0');
  const reset=scale(),sameSource=image.src===source;
  closePreview();
  return {source,enlarged,reduced,pinched,reset,sameSource};
 })()`);
 assert.match(zoom.source,ext==='psd'?/^asset:\/\/preview\//:/^asset:\/\/file\//);
 assert.ok(zoom.enlarged>1&&zoom.reduced<zoom.enlarged&&zoom.pinched>zoom.reduced,JSON.stringify({ext,...zoom}));
 assert.equal(zoom.reset,1);
 assert.equal(zoom.sameSource,true);
}
console.log('IMAGE_PREVIEW_ZOOM_OK');
console.log('FORMATS_OK');app.quit();})().catch(e=>{console.error(e);app.exit(1);});

process.env.ASSET_TEST_MODE='1';process.env.ASSET_MODEL_DIR||='/private/tmp/canvas-smart-model';process.env.AGAGWU_DATA_DIR='/private/tmp/canvas-smart-ui-'+Date.now()+'-'+process.pid;const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),{app}=require('electron'),{Library}=require('../electron/library.cjs');require('../electron/main.cjs');let server,lib;const wait=ms=>new Promise(r=>setTimeout(r,ms));async function poll(fn,time=20000){const end=Date.now()+time;while(Date.now()<end){if(await fn())return;await wait(40);}throw Error('Smart UI timed out');}
(async()=>{const cover=fs.readFileSync(path.join(__dirname,'fixtures/Portrait.png')),schemas={book:{'@type':'Book',name:'A Good Book',author:{name:'Ada Reader'},isbn:'1234567890'},movie:{'@type':'Movie',name:'A Good Film',duration:'PT2H8M',contentRating:'PG',aggregateRating:{ratingValue:8.3,bestRating:10}},album:{'@type':'MusicAlbum',name:'Evening Sounds',byArtist:{name:'Fixture Artist'}},song:{'@type':'MusicRecording',name:'One Good Song',byArtist:{name:'Fixture Artist'}},playlist:{'@type':'MusicPlaylist',name:'Focus Music'},recipe:{'@type':'Recipe',name:'Tomato Soup',recipeIngredient:['Tomatoes','Water'],recipeInstructions:[{'@type':'HowToStep',text:'Simmer gently.'}]},product:{'@type':'Product',name:'Studio Lamp',offers:{price:'49.00',priceCurrency:'USD'}},social:{'@type':'SocialMediaPosting',headline:'A saved post',description:'A thoughtful post about design.',author:{name:'Fixture Person'}},article:{'@type':'Article',headline:'Electric cars explained',author:{name:'Ada Writer'}}};server=http.createServer((req,res)=>{if(req.url==='/cover.png'){res.setHeader('Content-Type','image/png');res.end(cover);return;}const key=req.url.slice(1),schema=schemas[key]||schemas.article;res.setHeader('Content-Type','text/html');res.end('<html><head><title>'+schema.name+'</title><script type="application/ld+json">'+JSON.stringify({...schema,image:'/cover.png'})+'</script></head><body><nav>Buy advertising</nav><article><h1>'+schema.name+'</h1>'+('<p>Electric cars are changing how people travel. Better batteries and thoughtful design can improve transport. This long article discusses charging and modern technology for curious readers.</p>'.repeat(10))+'</article><aside>ADVERTISEMENT</aside></body></html>');});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;await app.whenReady();const win=global.assetTestWindow;if(win.webContents.isLoading())await new Promise(r=>win.webContents.once('did-finish-load',r));win.webContents.setBackgroundThrottling(false);const run=s=>win.webContents.executeJavaScript(s),settle=()=>run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');const ids={};for(const key of Object.keys(schemas)){const result=await run(`api.importURL('${base}/${key}',null)`);ids[key]=result.ids[0];await run(`api.linkInfo('${ids[key]}',true)`);}await run('refresh()');await run('api.smartPause(false)');for(const [key,id]of Object.entries(ids)){assert.equal(await run(`assetById.get('${id}').captureMetadata.linkPreview.type`),key);await poll(()=>run(`(assetById.get('${id}').smart?.tags?.length||0)>0`));assert.ok(await run(`assetById.get('${id}').smart.tags.length>0`));}console.log('SMART_BOOKMARK_TYPES_AND_TAGS_OK');
 await run(`select('${ids.article}');openPreview()`);await poll(()=>run("!!document.querySelector('.smart-reader')"));assert.ok(await run("document.querySelector('.smart-reader').textContent.includes('Electric cars')"));assert.equal(await run("document.querySelector('.smart-reader').textContent.includes('ADVERTISEMENT')"),false);await run('closePreview()');await run(`select('${ids.movie}');openPreview()`);await poll(()=>run("!!document.querySelector('.smart-poster')"));assert.ok(await run("document.querySelector('.smart-preview-details').textContent.includes('2h 8m')"));assert.ok(await run("document.querySelector('.smart-preview-details').textContent.includes('8.3 / 10')"));await run('closePreview()');await run(`select('${ids.song}');openPreview()`);await poll(()=>run("!!document.querySelector('.smart-preview-music-artwork')"));await run('closePreview()');console.log('READER_FILM_AND_MUSIC_PREVIEWS_OK');
 lib=new Library(path.join(process.env.AGAGWU_DATA_DIR,'Library'));const noteFile=path.join(process.env.AGAGWU_DATA_DIR,'Quote.md');fs.writeFileSync(noteFile,'A good idea deserves room to grow.');const note=(await lib.importFile(noteFile)).imported;lib.setCaptureMetadata(note,{kind:'content',selection:true,textExcerpt:'A good idea deserves room to grow.'});await run('refresh()');await run(`select('${note}');openPreview()`);await poll(()=>run("!!document.querySelector('.smart-note-paper')"));assert.ok(await run("document.querySelector('.smart-note-paper').textContent.includes('room to grow')"));await run('closePreview()');console.log('QUOTE_CARD_PREVIEW_OK');
 await run('api.smartPause(true)');
 const plainFiles=['Imported.md','Imported.txt'].map((name,index)=>{const file=path.join(process.env.AGAGWU_DATA_DIR,name);fs.writeFileSync(file,'Imported document '+index+' becomes a readable card immediately.');return file;});
 const plainIds=(await run(`api.importPaths(${JSON.stringify(plainFiles)},null)`)).ids;
 await run('setView("all");refresh()');
 for(const [index,plain]of plainIds.entries()){
  await poll(()=>run(`assetById.get('${plain}')?.smart?.excerpt?.includes('document ${index}')`));
  await poll(()=>run(`!!mounted.get('${plain}')?.querySelector('.smart-note-card')`));
 }
 await run('api.smartPause(false)');
 console.log('IMPORTED_NOTE_CARD_OK');
 const photo=(await lib.importFile(path.join(__dirname,'fixtures','Portrait.png'))).imported;await run('refresh()');await global.smartAnalyze(photo);await run('refresh()');const smart=await run(`assetById.get('${photo}').smart`);assert.ok(smart.palette.length>1);assert.ok(smart.tags.length>0);console.log('LOCAL_OCR_CLASSIFICATION_PALETTE_OK',JSON.stringify({colors:smart.palette.length,tags:smart.tags}));
 await run("applyAppearance({dark:false,nativeGlass:false,reducedTransparency:false})");assert.equal(await run("document.body.classList.contains('light-mode')"),true);await settle();fs.writeFileSync('/private/tmp/canvas-smart-light.png',(await win.webContents.capturePage()).toPNG());await run("applyAppearance({dark:true,nativeGlass:true,reducedTransparency:false})");await settle();fs.writeFileSync('/private/tmp/canvas-smart-dark.png',(await win.webContents.capturePage()).toPNG());console.log('SYSTEM_APPEARANCE_SWITCH_OK');
 await run("$('#search').value='films';$('#search').dispatchEvent(new Event('input'))");await poll(()=>run(`visible.some(a=>a.id==='${ids.movie}')`));await run("$('#search').value='';SmartSearch.schedule();render()");
 const model=(await run('api.modelState()'));
 if(!model.ready){console.log('CLIP_MODEL_NOT_INSTALLED_SKIPPED',JSON.stringify({dir:process.env.ASSET_MODEL_DIR,hint:'Point ASSET_MODEL_DIR at an installed visual model to test inference'}));}
 else{const started=Date.now();await run("SmartSearch.call('load')");const imageResult=await run(`SmartSearch.call('image',{assetId:'${photo}'})`),queryResult=await run("SmartSearch.call('text',{text:'a photo of a portrait study'})");const imageVector=imageResult.vector,query=queryResult.vector;assert.equal(imageVector.length,512);assert.equal(query.length,512);await run(`api.smartVector('${photo}',${JSON.stringify(imageVector)})`);const results=await run(`api.smartSearch('sport on grass',${JSON.stringify(imageVector)})`);assert.ok(results.includes(photo));const similarity=imageVector.reduce((n,v,i)=>n+v*query[i],0);console.log('REAL_LOCAL_CLIP_SEARCH_OK',JSON.stringify({similarity,elapsedMs:Date.now()-started}));}
 await run(`select('${photo}')`);
 await settle();
 await run("$('.ai-suggest').click();renderInspector()");
 if(model.ready){
  assert.equal(await run("$('.ai-suggest').disabled"),true,'Tag request should survive an inspector redraw');
  await poll(()=>run("!$('.ai-suggest').disabled"),60000);
  const suggested=await run("$('.chip-suggestion')?.textContent");
  assert.ok(suggested,await run("$('.ai-suggestions').textContent"));
  await run("$('.chip-suggestion').click()");
  await poll(()=>JSON.parse(lib.asset(photo).tags).includes(suggested));
  console.log('REAL_LOCAL_TAG_SUGGESTION_OK',suggested);
 }else{
  await poll(()=>run("!!$('.ai-suggestions button')"));
  assert.match(await run("$('.ai-suggestions').textContent"),/download the visual model/i);
  await run("$('.ai-suggestions button').click()");
  assert.equal(await run("$('#settings-dialog').open && SettingsUI.currentPane"),'search-models');
  console.log('TAG_SUGGESTION_MODEL_SETUP_OK');
 }
 const description=await run("api.modelState('florence-2')");
 if(description.ready){
  await run('api.smartPause(true)');
  const original='IMG_1234.png';
  const source=path.join(process.env.AGAGWU_DATA_DIR,original);
  fs.copyFileSync(path.join(__dirname,'fixtures/Landscape.png'),source);
  const generic=(await lib.importFile(source)).imported;
  const legacyName='File · '+lib.asset(generic).imported.slice(0,10);
  lib.update(generic,{name:legacyName});
  lib.db.prepare('INSERT INTO asset_analysis(id,summary,version) VALUES(?,?,1)').run(generic,JSON.stringify({originalName:original}));
  await run(`refreshCaptured(['${generic}'])`);
  await run('api.smartPause(false)');
  await poll(()=>lib.asset(generic).name!==legacyName,60000);
  const [renamed]=lib.list([generic]);
  assert.match(renamed.name,/\.png$/);
  assert.ok(renamed.smart.caption);
  assert.equal(renamed.smart.originalName,original);
  assert.equal(lib.asset(photo).name,'Portrait.png');
  console.log('REAL_LOCAL_AUTOMATIC_RENAME_OK',renamed.name);
 }
 await new Promise(r=>server.close(r));server=null;lib.close();lib=null;app.quit();})().catch(error=>{console.error('SMART_FEATURES_FAILED',error.stack);lib?.close();server?.close();app.exit(1);});

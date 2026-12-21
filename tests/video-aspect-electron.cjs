process.env.ASSET_TEST_MODE='1';process.env.AGAGWU_DATA_DIR='/private/tmp/canvas-video-ratios-'+Date.now();
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{app}=require('electron');require(process.env.ASSET_LIBRARY_MAIN||'../electron/main.cjs');const wait=ms=>new Promise(r=>setTimeout(r,ms));
const { once } = require('node:events');
const luma = value => ((value / 255 + .055) / 1.055) ** 2.4;
const transparent = 'rgba(0, 0, 0, 0)';
const darkInk = 'rgb(36, 36, 36)';
const videoInk = 'rgb(242, 241, 240)';
const warmWhite = 'rgb(242, 241, 240)';

async function verifyFlatControls(run, selector, ink) {
 const styles=await run(`(()=>{
  const controls=document.querySelector(${JSON.stringify(selector)});
  const style=getComputedStyle(controls), seek=getComputedStyle(controls.querySelector('.seek'));
  const icons=[...controls.querySelectorAll('.player-button')].filter(button=>button.checkVisibility()).map(button=>{
   const style=getComputedStyle(button);
   const symbol=getComputedStyle(button.firstElementChild);
   return {surface:style.backgroundColor,ink:style.color,filter:style.filter,symbolFilter:symbol.filter,shadow:style.boxShadow};
  });
  return {surface:style.backgroundColor,gradient:style.backgroundImage,icons,trackBorder:seek.borderWidth,
   trackShadow:seek.boxShadow,track:seek.backgroundImage};
 })()`);
 assert.deepEqual([styles.surface,styles.gradient,styles.trackBorder,styles.trackShadow],[transparent,'none','0px','none']);
 assert.ok(styles.icons.length>0);
 for(const icon of styles.icons)assert.deepEqual(icon,{surface:transparent,ink,filter:'none',symbolFilter:'none',shadow:'none'});
 assert.ok(styles.track.includes(ink),styles.track);
}

async function verifyControlsOverWhite(win, run) {
 const originalTheme = await run("document.body.classList.contains('light-mode')");
 for (const light of [false, true]) {
  const { crop, shadeX, trackX, trackY, iconColor, buttonBackground, border, shadow } = await run(`(() => {
   document.body.classList.toggle('light-mode', ${light});
   const bar = document.querySelector('#preview .player-controls').getBoundingClientRect();
   const button = document.querySelector('#preview .player-button');
   const icon = getComputedStyle(button.firstElementChild);
   const input = document.querySelector('#preview .seek');
   const seek = input.getBoundingClientRect(), style = getComputedStyle(input);
   const x = Math.ceil(bar.left), y = Math.ceil(bar.top) - 8;
   return {
    crop: { x, y, width: Math.floor(bar.right) - x, height: Math.floor(bar.bottom) - y },
    shadeX: 4,
    trackX: Math.round(seek.right - 8) - x,
    trackY: Math.round((seek.top + seek.bottom) / 2) - y,
    iconColor: icon.backgroundColor,
    buttonBackground: getComputedStyle(button).backgroundColor,
    border: style.borderWidth,
    shadow: style.boxShadow
   };
  })()`);
  const frame = await win.webContents.capturePage(crop);
  const pixels = frame.resize({ width: crop.width, height: crop.height }).toBitmap();
  const sample = (x, y) => pixels[(y * crop.width + x) * 4];
  const video = sample(shadeX, trackY);
  const track = sample(trackX, trackY);
  assert.deepEqual([buttonBackground,border,shadow], ['rgba(0, 0, 0, 0)','0px','none']);
  assert.ok(video >= 248, `The controls shade the white video frame: ${video}`);
  const contrast = (luma(video) + .05) / (luma(track) + .05);
  assert.ok(contrast >= 3, `White-frame seek contrast: ${contrast.toFixed(2)} (${track} over ${video})`);
  assert.equal(iconColor,darkInk);
 }
 await run(`document.body.classList.toggle('light-mode', ${originalTheme})`);
}

async function verifyFullscreenControls(win, run) {
 const originalTheme = await run("document.body.classList.contains('light-mode')");
 async function until(check, message) {
  for(let i=0;i<150;i++){
   if(await run(check))return;
   await wait(30);
  }
  assert.fail(message);
 }
 try {
  await run("document.body.classList.add('light-mode'); previewPlayer.media.pause()");
  await verifyFlatControls(run,'#preview .player-controls',darkInk);
  const entered = once(win,'enter-full-screen',{signal:AbortSignal.timeout(7000)});
  await win.webContents.executeJavaScript("$('#preview [aria-label=\"Full screen\"]').click()",true);
  await entered;
  await until(`(()=>{
   const player=document.fullscreenElement;
   const video=player?.querySelector('video');
   if(!video)return false;
   const box=video.getBoundingClientRect();
   const videoHeight=Math.min(box.height,box.width*video.videoHeight/video.videoWidth);
   const bottom=box.top+(box.height+videoHeight)/2;
   return [...player.querySelectorAll('.player-button,.seek')].every(control=>control.getBoundingClientRect().top>bottom);
  })()`,'The wide video should place its fullscreen controls over the black letterbox');
  await until(`getComputedStyle($('.media-player:fullscreen .player-button')).color===${JSON.stringify(videoInk)}`,'Fullscreen controls should use light ink on the black letterbox');
  await verifyFlatControls(run,'.media-player:fullscreen .player-controls',videoInk);
  const track = await run("getComputedStyle($('.media-player:fullscreen .seek')).backgroundImage");
  assert.match(track,/rgb\(113, 109, 104\)/);
  assert.equal(await run("getComputedStyle(document.fullscreenElement).backgroundColor"),'rgb(0, 0, 0)');
  assert.ok(await run("!!$('.media-player:fullscreen [aria-label=\"Exit full screen\"]')"));
  const exited = once(win,'leave-full-screen',{signal:AbortSignal.timeout(7000)});
  await win.webContents.executeJavaScript("$('#preview [aria-label=\"Exit full screen\"]').click()",true);
  await exited;
  await until(`!document.fullscreenElement && getComputedStyle($('#preview .player-button')).color===${JSON.stringify(darkInk)}`,'Exiting fullscreen should restore contrast over the white video');
  await verifyFlatControls(run,'#preview .player-controls',darkInk);
 }finally{
  await run(`if(document.fullscreenElement)void document.exitFullscreen(); document.body.classList.toggle('light-mode', ${originalTheme})`);
 }
}

(async()=>{await app.whenReady();const win=global.assetTestWindow;if(win.webContents.isLoading())await new Promise(r=>win.webContents.once('did-finish-load',r));win.webContents.setBackgroundThrottling(false);const run=async s=>{try{return await win.webContents.executeJavaScript(s);}catch(error){console.error('Renderer operation failed:',s);throw error;}};win.setSize(960,640);
await run("$('#toast').style.display='none'");
for(const [width,height]of [[320,180],[640,160],[180,320],[240,240],[100,480]]){const bytes=await run(`(async()=>{const c=document.createElement('canvas');c.width=${width};c.height=${height};const stream=c.captureStream(10),rec=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8'}),chunks=[];rec.ondataavailable=e=>chunks.push(e.data);const done=new Promise(r=>rec.onstop=r);rec.start();const ctx=c.getContext('2d');for(let i=0;i<5;i++){ctx.fillStyle=${width===320||width===640||width===100}? '#fff' : ${width===180}? '#232323' : i%2?'#d85':'#58d';ctx.fillRect(0,0,c.width,c.height);if(c.width===240){ctx.fillStyle="#000";ctx.fillRect(0,0,120,c.height);ctx.fillStyle="#fff";ctx.fillRect(120,0,120,c.height);}await new Promise(r=>setTimeout(r,110));}rec.stop();await done;stream.getTracks().forEach(t=>t.stop());return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));})()`);const file=path.join(process.env.AGAGWU_DATA_DIR,`${width}-${height}.webm`);fs.writeFileSync(file,Buffer.from(bytes));const result=await run(`api.importPaths([${JSON.stringify(file)}],null)`);await run(`refresh().then(()=>{select('${result.ids[0]}');openPreview();})`);for(let i=0;i<200;i++){if(await run("document.querySelector('#preview video')?.readyState>=2"))break;await wait(30);}await run("Promise.allSettled($('#preview').getAnimations({subtree:true}).filter(animation=>animation.effect.getTiming().iterations!==Infinity).map(animation=>animation.finished)).then(()=>true)");await wait(100);const sizes=await run(`(()=>{const v=document.querySelector('#preview video'),r=v.closest('.media-player').getBoundingClientRect(),s=v.parentElement.getBoundingClientRect();return {native:v.videoWidth/v.videoHeight,root:r.width/r.height,stage:s.width/s.height,rootWidth:r.width,stageWidth:s.width,parentWidth:v.closest('.media-player').parentElement.getBoundingClientRect().width};})()`);assert.ok(Math.abs(sizes.native-width/height)<.01,JSON.stringify({width,height,...sizes}));assert.ok(Math.abs(sizes.rootWidth-Math.max(sizes.stageWidth,Math.min(sizes.parentWidth,260)))<1,JSON.stringify(sizes));assert.ok(Math.abs(sizes.stage-width/height)<.01,JSON.stringify(sizes));const controls=await run(`(()=>{const p=document.querySelector('#preview .media-player'),c=p.querySelector('.player-controls'),a=p.getBoundingClientRect(),b=c.getBoundingClientRect(),s=getComputedStyle(c);return {delta:Math.abs(a.x+a.width/2-b.x-b.width/2),background:s.backgroundImage,blur:s.backdropFilter,radius:s.borderRadius,reduced:document.body.classList.contains('reduced-transparency'),parent:{x:a.x,w:a.width},controls:{x:b.x,w:b.width},transform:s.transform,left:s.left};})()`);assert.ok(controls.delta<1,JSON.stringify(controls));assert.equal(controls.radius,'0px');assert.equal(controls.background,'none',JSON.stringify(controls));assert.equal(controls.blur,'none',JSON.stringify(controls));const clipped=await run(`(()=>{const bar=document.querySelector('#preview .player-controls'),bounds=bar.getBoundingClientRect();return [...bar.querySelectorAll('button,input')].filter(control=>{if(!control.offsetWidth)return false;const box=control.getBoundingClientRect();return box.left<bounds.left-1||box.right>bounds.right+1;}).map(control=>control.getAttribute('aria-label'));})()`);assert.deepEqual(clipped,[]);
 const playerBar=await run(`(()=>{
  const bar=$('#preview .player-controls');
  return {
   labels:[...bar.querySelectorAll('button,input')].map(control=>control.getAttribute('aria-label')),
   times:bar.querySelectorAll('.player-time').length,
   rate:previewPlayer.media.playbackRate,
   muted:previewPlayer.media.muted
  };
 })()`);
 assert.deepEqual(playerBar.labels.slice(1),['Playback position','Loop video','Full screen','Floating player']);
 assert.match(playerBar.labels[0],/^(Play|Pause)$/);
 assert.equal(playerBar.times,0);
 assert.equal(playerBar.rate,1);
 assert.equal(playerBar.muted,false);
 if(width===320||width===180){
  const ink=width===320?darkInk:videoInk;
  for(let attempt=0;attempt<80;attempt++){
   if(await run(`Array.from(document.querySelectorAll('#preview .player-controls .player-button')).filter(button=>button.checkVisibility()).every(button=>getComputedStyle(button).color===${JSON.stringify(ink)})`))break;
   await wait(25);
  }
  assert.ok(await run(`[...document.querySelectorAll('#preview .player-button')].filter(button=>button.checkVisibility()).length>=${width===320?4:2}`));
  await verifyFlatControls(run,'#preview .player-controls',ink);
 }
 if(width===320){
  await run("previewPlayer.media.pause(); previewPlayer.media.currentTime = 0");
  await run("Promise.allSettled($('#preview').getAnimations({subtree:true}).filter(animation=>animation.effect.getTiming().iterations!==Infinity).map(animation=>animation.finished)).then(()=>true)");
  await wait(100);
  await verifyControlsOverWhite(win,run);
  console.log('VIDEO_WHITE_FRAME_CONTROLS_OK');
 }
 if(width===320||width===180){
  await run('previewPlayer.media.pause()');
  if(width===320){
   const scrub=await run(`(()=>{
    const seek=$('#preview .seek'), box=seek.getBoundingClientRect();
    return {x:Math.round(box.left+box.width*.6),y:Math.round(box.top+box.height/2)};
   })()`);
   win.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...scrub});
   win.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...scrub});
  }else{
   await run("const seek=$('#preview .seek'); seek.value=600; seek.dispatchEvent(new Event('input'))");
  }
  await wait(120);
  const timeline=await run(`(()=>{
   const seek=$('#preview .seek'), style=getComputedStyle(seek);
   return {position:previewPlayer.media.currentTime/previewPlayer.media.duration,
    fill:parseFloat(style.getPropertyValue('--position'))/100,height:style.height};
  })()`);
  assert.ok(Math.abs(timeline.position-.6)<.04,JSON.stringify(timeline));
  assert.ok(Math.abs(timeline.fill-timeline.position)<.01,JSON.stringify(timeline));
  assert.equal(timeline.height,'4px');
  win.webContents.sendInputEvent({type:'mouseMove',x:4,y:4});
  await run("$('#preview').focus()");
  const strip=await run(`(()=>{
   const box=$('#preview .seek').getBoundingClientRect();
   return {x:Math.ceil(box.left)+2,y:Math.floor((box.top+box.bottom)/2)-1,width:Math.floor(box.width)-4,height:2};
  })()`);
  const pixels=(await win.webContents.capturePage(strip)).resize({width:strip.width,height:strip.height}).toBitmap();
  const played=pixels[Math.floor(strip.width*.20)*4],unplayed=pixels[Math.floor(strip.width*.95)*4];
  assert.ok((luma(Math.max(played,unplayed))+.05)/(luma(Math.min(played,unplayed))+.05)>=3, JSON.stringify({width,played,unplayed,strip}));
  if(width===320)assert.ok(played < 64, `White-frame played progress (${played})`);
  console.log('VIDEO_TIMELINE_SEEK_OK');
 }
 if(width===640){
  await verifyFullscreenControls(win,run);
  console.log('VIDEO_FULLSCREEN_LETTERBOX_CONTRAST_OK');
 }
 if(width===240){
  const contrast=await run(`(()=>{
   const buttons=$('#preview .player-controls').querySelectorAll('.player-button');
   const seek=$('#preview .seek');
   return {play:getComputedStyle(buttons[0]).color,pip:getComputedStyle(buttons[buttons.length-1]).color,
    split:seek.classList.contains('mixed-player-ink'),valueText:seek.getAttribute('aria-valuetext')};
  })()`);
  assert.equal(contrast.play,videoInk);
  assert.equal(contrast.pip,darkInk);
  assert.equal(contrast.split,true);
  assert.match(contrast.valueText,/ of /);
  console.log('VIDEO_MIXED_FRAME_CONTRAST_OK');
 }
 if(width===100){
 await run("previewPlayer.media.pause(); $('.player-floating').click()");
 for(let i=0;i<150&&!global.floatingWindow;i++)await wait(20);
 const pip=global.floatingWindow.webContents;
 if(pip.isLoading())await new Promise(resolve=>pip.once('did-finish-load',resolve));
 assert.equal(await pip.executeJavaScript(`(async()=>{
  const faces=await document.fonts.load('400 12px Inter');
  return getComputedStyle(document.body).fontFamily.startsWith('Inter')&&faces.some(face=>face.family==='Inter'&&face.status==='loaded');
 })()`),true,'Floating player should use bundled Inter');
 const icons=await pip.executeJavaScript(`Promise.all([...document.querySelectorAll('button .sf-symbol')].map(async symbol=>{
  const style=getComputedStyle(symbol);
  const url=style.getPropertyValue('--symbol').match(/"([^"]+)"/)?.[1];
  const image=new Image();
  image.src=url;
  await image.decode();
  const button=getComputedStyle(symbol.parentElement);
  return {id:symbol.parentElement.id,mask:style.maskImage,color:style.backgroundColor,
   buttonBackground:button.backgroundColor,buttonFilter:button.filter,symbolFilter:style.filter};
 }))`);
 assert.deepEqual(icons.map(icon=>icon.id),['close','expand','back','play','forward']);
 for(const icon of icons){
  assert.match(icon.mask,/symbol:\/\/render/);
  if(icon.id==='play')assert.equal(icon.color,darkInk);
  assert.equal(icon.buttonBackground,'rgba(0, 0, 0, 0)');
  assert.equal(icon.buttonFilter,'none');
  assert.equal(icon.symbolFilter,'none');
 }
 await pip.executeJavaScript("document.querySelector('.floating-card').classList.remove('controls-visible')");
 await wait(180);
 const pipControls=await pip.executeJavaScript(`(()=>{
  const card=document.querySelector('.floating-card'), center=document.querySelector('.floating-center');
  const style=getComputedStyle(center), play=document.getElementById('play');
  const seek=getComputedStyle(document.getElementById('seek'));
  return {paused:card.classList.contains('paused'), opacity:style.opacity, surface:style.backgroundColor, gradient:style.backgroundImage,
   toolbarFits:center.getBoundingClientRect().width<=card.clientWidth, playSize:play.getBoundingClientRect().width,
   backdrop:getComputedStyle(card).backgroundColor,border:seek.borderWidth,shadow:seek.boxShadow,overlay:!!document.querySelector('.floating-wash')};
 })()`);
 assert.deepEqual(pipControls,{paused:true,opacity:'1',surface:transparent,gradient:'none',toolbarFits:true,playSize:44,backdrop:transparent,border:'0px',shadow:'none',overlay:false});
 await pip.executeJavaScript("document.getElementById('play').click()");
 await run("api.floating('close')");
 console.log('FLOATING_PLAYER_ICONS_OK');
 }
 await run("if(!$('#preview').hidden)closePreview()");
 if(width===320){
  await run(`mounted.get('${result.ids[0]}').dispatchEvent(new PointerEvent('pointerenter',{pointerType:'mouse'}))`);
  await wait(1050);
  await verifyFlatControls(run,'.card .compact-player.video-player .player-controls',darkInk);
  const overlays=await run(`(()=>{
   const surface=mounted.get('${result.ids[0]}').querySelector('.card-surface');
   return [...surface.querySelectorAll('.duration,.favorite-toggle')].map(node=>getComputedStyle(node).backgroundColor);
  })()`);
  assert.deepEqual(overlays,[transparent]);
  await run('stopHover()');
 }
 console.log('VIDEO_NATIVE_ASPECT_OK',width,height);
}
const audio=await run(`api.importPaths([${JSON.stringify(path.join(__dirname,'fixtures/test-tone.wav'))}],null)`);
await run(`refresh().then(()=>{select('${audio.ids[0]}');openPreview()})`);
for(const light of [false,true]){
 await run(`document.body.classList.toggle('light-mode',${light})`);
 await verifyFlatControls(run,'#preview .audio-player .player-controls',warmWhite);
}
await run(`closePreview(); mounted.get('${audio.ids[0]}').dispatchEvent(new PointerEvent('pointerenter',{pointerType:'mouse'}))`);
await wait(1050);
assert.equal(await run('hoverPlayer'),null);
await run("mounted.get('"+audio.ids[0]+"').querySelector('.tile-play').click()");
await verifyFlatControls(run,'#preview .audio-player .player-controls',warmWhite);
console.log('AUDIO_FLAT_CONTROLS_OK');
app.quit();})().catch(e=>{console.error(e);app.exit(1);});

process.env.ASSET_TEST_MODE='1';process.env.AGAGWU_DATA_DIR='/private/tmp/canvas-video-ratios-'+Date.now();
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{app}=require('electron');require('../electron/main.cjs');const wait=ms=>new Promise(r=>setTimeout(r,ms));

async function verifyWhiteFrameGradient(win, run) {
 const originalTheme = await run("document.body.classList.contains('light-mode')");
 const luma = value => ((value / 255 + .055) / 1.055) ** 2.4;
 for (const light of [false, true]) {
  const { crop, shadeX, trackX, trackY, gradientHeight } = await run(`(() => {
   document.body.classList.toggle('light-mode', ${light});
   const bar = document.querySelector('#preview .player-controls').getBoundingClientRect();
   const seek = document.querySelector('#preview .seek').getBoundingClientRect();
   const x = Math.ceil(bar.left), y = Math.ceil(bar.top) - 8;
   return {
    crop: { x, y, width: Math.floor(bar.right) - x, height: Math.floor(bar.bottom) - y },
    shadeX: 4,
    trackX: Math.round(seek.right - 8) - x,
    trackY: Math.round((seek.top + seek.bottom) / 2) - y,
    gradientHeight: bar.height
   };
  })()`);
  const frame = await win.webContents.capturePage(crop);
  const pixels = frame.resize({ width: crop.width, height: crop.height }).toBitmap();
  const sample = (x, y) => pixels[(y * crop.width + x) * 4];
  const white = sample(shadeX, 2);
  const fadeStart = sample(shadeX, Math.round(8 + gradientHeight * .12));
  const aboveControls = sample(shadeX, Math.round(8 + gradientHeight * .30));
  const edge = sample(shadeX, crop.height - 3);
  const backdrop = sample(shadeX, trackY);
  const track = sample(trackX, trackY);
  assert.ok(white >= 248 && white - fadeStart <= 10, `Visible gradient edge over white: ${white} → ${fadeStart}`);
  assert.ok(aboveControls >= 230 && edge >= 112, `The gradient darkens too much of the frame: ${aboveControls}, ${edge}`);
  const contrast = (luma(track) + .05) / (luma(backdrop) + .05);
  assert.ok(contrast >= 3, `White-frame seek contrast: ${contrast.toFixed(2)} (${track} over ${backdrop})`);
 }
 await run(`document.body.classList.toggle('light-mode', ${originalTheme})`);
}

(async()=>{await app.whenReady();const win=global.assetTestWindow;if(win.webContents.isLoading())await new Promise(r=>win.webContents.once('did-finish-load',r));win.webContents.setBackgroundThrottling(false);const run=s=>win.webContents.executeJavaScript(s);win.setSize(960,640);
for(const [width,height]of [[320,180],[180,320],[240,240],[100,480]]){const bytes=await run(`(async()=>{const c=document.createElement('canvas');c.width=${width};c.height=${height};const stream=c.captureStream(10),rec=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8'}),chunks=[];rec.ondataavailable=e=>chunks.push(e.data);const done=new Promise(r=>rec.onstop=r);rec.start();const ctx=c.getContext('2d');for(let i=0;i<5;i++){ctx.fillStyle=${width===320}? '#fff' : i%2?'#d85':'#58d';ctx.fillRect(0,0,c.width,c.height);await new Promise(r=>setTimeout(r,110));}rec.stop();await done;stream.getTracks().forEach(t=>t.stop());return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));})()`);const file=path.join(process.env.AGAGWU_DATA_DIR,`${width}-${height}.webm`);fs.writeFileSync(file,Buffer.from(bytes));const result=await run(`api.importPaths([${JSON.stringify(file)}],null)`);await run(`refresh().then(()=>{select('${result.ids[0]}');openPreview();})`);for(let i=0;i<200;i++){if(await run("document.querySelector('#preview video')?.readyState>=2"))break;await wait(30);}await wait(100);const sizes=await run(`(()=>{const v=document.querySelector('#preview video'),r=v.closest('.media-player').getBoundingClientRect(),s=v.parentElement.getBoundingClientRect();return {native:v.videoWidth/v.videoHeight,root:r.width/r.height,stage:s.width/s.height};})()`);assert.ok(Math.abs(sizes.native-width/height)<.01,JSON.stringify({width,height,...sizes}));assert.ok(width===100?sizes.root>sizes.stage:Math.abs(sizes.root-width/height)<.01,JSON.stringify(sizes));assert.ok(Math.abs(sizes.stage-width/height)<.01,JSON.stringify(sizes));const controls=await run(`(()=>{const p=document.querySelector('#preview .media-player'),c=p.querySelector('.player-controls'),a=p.getBoundingClientRect(),b=c.getBoundingClientRect(),s=getComputedStyle(c);return {delta:Math.abs(a.x+a.width/2-b.x-b.width/2),background:s.backgroundImage,blur:s.backdropFilter,radius:s.borderRadius,reduced:document.body.classList.contains('reduced-transparency'),parent:{x:a.x,w:a.width},controls:{x:b.x,w:b.width},transform:s.transform,left:s.left};})()`);assert.ok(controls.delta<1,JSON.stringify(controls));assert.equal(controls.radius,'0px');assert.match(controls.background,/linear-gradient/,JSON.stringify(controls));assert.equal(controls.blur,'none',JSON.stringify(controls));const clipped=await run(`(()=>{const bar=document.querySelector('#preview .player-controls'),bounds=bar.getBoundingClientRect();return [...bar.querySelectorAll('button,input')].filter(control=>{if(!control.offsetWidth)return false;const box=control.getBoundingClientRect();return box.left<bounds.left-1||box.right>bounds.right+1;}).map(control=>control.getAttribute('aria-label'));})()`);assert.deepEqual(clipped,[]);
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
 if(width===320){
  await run("previewPlayer.media.pause(); previewPlayer.media.currentTime = 0");
  await wait(100);
  await verifyWhiteFrameGradient(win,run);
  console.log('VIDEO_WHITE_FRAME_GRADIENT_OK');
 }
 if(width===100){
 await run("$('.player-floating').click()");
 for(let i=0;i<150&&!global.floatingWindow;i++)await wait(20);
 const pip=global.floatingWindow.webContents;
 if(pip.isLoading())await new Promise(resolve=>pip.once('did-finish-load',resolve));
 const icons=await pip.executeJavaScript(`Promise.all([...document.querySelectorAll('button .sf-symbol')].map(async symbol=>{
  const style=getComputedStyle(symbol);
  const url=style.getPropertyValue('--symbol').match(/"([^"]+)"/)?.[1];
  const image=new Image();
  image.src=url;
  await image.decode();
  return {id:symbol.parentElement.id,mask:style.maskImage,color:style.backgroundColor};
 }))`);
 assert.deepEqual(icons.map(icon=>icon.id),['close','expand','back','play','forward']);
 for(const icon of icons){
  assert.match(icon.mask,/symbol:\/\/render/);
  assert.equal(icon.color,'rgb(255, 255, 255)');
 }
 await pip.executeJavaScript("document.getElementById('play').click()");
 await run("api.floating('close')");
 console.log('FLOATING_PLAYER_ICONS_OK');
 }await run("if(!$('#preview').hidden)closePreview()");console.log('VIDEO_NATIVE_ASPECT_OK',width,height);}
app.quit();})().catch(e=>{console.error(e);app.exit(1);});

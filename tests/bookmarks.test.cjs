const{test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');const{Bookmarks,metadata,embedURL}=require('../electron/bookmarks.cjs'),{Library}=require('../electron/library.cjs');
test('bookmark metadata resolves relative covers/icons and decodes titles without executing markup',()=>{const result=metadata(`<title>Fallback</title><meta content="A &amp; B" property="og:title"><meta property="og:image" content="/cover.jpg"><meta name='description' content='A useful page'><link href='/icon.png' rel='shortcut icon'><script>throw Error('never run')</script>`,'https://example.com/article');assert.equal(result.title,'A & B');assert.equal(result.imageURL,'https://example.com/cover.jpg');assert.equal(result.iconURL,'https://example.com/icon.png');assert.equal(metadata('<title>Plain</title>','https://example.com').imageURL,'');});
test('YouTube and Vimeo bookmarks resolve to in-place players while ordinary pages stay intact',()=>{assert.equal(embedURL('https://youtu.be/dQw4w9WgXcQ'),'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1');assert.equal(embedURL('https://www.youtube.com/watch?v=dQw4w9WgXcQ'),'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1');assert.equal(embedURL('https://vimeo.com/123456789'),'https://player.vimeo.com/video/123456789?autoplay=1');assert.equal(embedURL('https://example.com/page'),'https://example.com/page');assert.throws(()=>embedURL('file:///etc/passwd'));});
test('URL bookmark saves immediately, preserves folders and deduplicates without fetching a page',async()=>{const dir=fs.mkdtempSync('/private/tmp/canvas-bookmark-unit-'),library=new Library(dir);let requests=0;const service=new Bookmarks({library,fetcher:()=>{requests++;throw Error('offline');}});try{library.addFolder('Reading');const saved=await service.save('https://example.com/story?a=1&b=2','Reading');assert.equal(requests,0);assert.equal(saved.imported,1);const a=library.list()[0];assert.equal(a.ext,'url');assert.match(fs.readFileSync(library.file(a.id),'utf8'),/^\[InternetShortcut\]\nURL=https:\/\/example.com/);assert.equal(a.url,'https://example.com/story?a=1&b=2');assert.deepEqual(a.folders,['Reading']);assert.equal((await service.save(a.url)).duplicates,1);const first=await service.get(a.id);assert.equal(first.state,'fallback');const count=requests;await service.get(a.id);assert.equal(requests,count,'Failed sites have a retry cooldown');}finally{await service.close();library.close();fs.rmSync(dir,{recursive:true,force:true});}});
test('favorites are explicit and independent of ratings, including bulk changes',async()=>{const dir=fs.mkdtempSync('/private/tmp/canvas-fav-unit-'),lib=new Library(dir);try{const file=path.join(dir,'test.txt');fs.writeFileSync(file,'test');const {imported:id}=await lib.importFile(file);lib.updateMany([id],{type:'favorite',favorite:true});assert.equal(lib.asset(id).favorite,1);assert.equal(lib.asset(id).rating,0);lib.update(id,{rating:2});assert.equal(lib.asset(id).favorite,1);lib.updateMany([id],{type:'favorite',favorite:false});assert.equal(lib.asset(id).favorite,0);assert.equal(lib.asset(id).rating,2);}finally{lib.close();fs.rmSync(dir,{recursive:true,force:true});}});
test('migration keeps legacy four-star favourites and local shortcut imports resolve URLs',async()=>{const dir=fs.mkdtempSync('/private/tmp/canvas-bookmark-migrate-');let lib=new Library(dir);try{const file=path.join(dir,'legacy.url');fs.writeFileSync(file,'[InternetShortcut]\r\nURL=https://example.com/legacy\r\n');const {imported:id}=await lib.importFile(file);assert.equal(lib.asset(id).url,'https://example.com/legacy');lib.update(id,{rating:4});lib.db.exec('ALTER TABLE assets DROP COLUMN favorite');lib.close();lib=new Library(dir);assert.equal(lib.asset(id).favorite,1);}finally{lib.close();fs.rmSync(dir,{recursive:true,force:true});}});
test('scrolling away drops queued bookmark work and aborts invisible fetches without caching failures',async()=>{const dir=fs.mkdtempSync('/private/tmp/canvas-bookmark-queue-'),library=new Library(dir);let service;try{service=new Bookmarks({library,fetcher:async(url,{signal})=>{if(url.endsWith('/4'))return new Response('<title>Visible page</title>',{headers:{'content-type':'text/html'}});if(url.endsWith('favicon.ico'))return new Response('',{status:404});return new Promise((resolve,reject)=>{signal.addEventListener('abort',()=>reject(Error('Aborted')),{once:true});});}});const ids=[];for(let i=1;i<=4;i++)ids.push((await service.save('https://example.com/'+i)).ids[0]);service.setVisible(ids.slice(0,3));const old=ids.slice(0,3).map(id=>service.get(id));assert.equal(service.active,2);assert.equal(service.queue.length,1);service.setVisible([ids[3]]);const info=await service.get(ids[3]);assert.equal(info.title,'Visible page');assert.deepEqual(await Promise.all(old),[null,null,null]);assert.ok(library.list().filter(a=>ids.slice(0,3).includes(a.id)).every(a=>!a.captureMetadata.linkPreview));}finally{await service?.close();library.close();fs.rmSync(dir,{recursive:true,force:true});}});
test('legacy shortcuts recover missing URL metadata and malformed shortcuts do not trigger network retries',async()=>{const dir=fs.mkdtempSync('/private/tmp/canvas-shortcut-recover-'),library=new Library(dir);let requests=0;const service=new Bookmarks({library,fetcher:()=>{requests++;throw Error('Offline');}});try{const file=path.join(dir,'legacy.webloc');fs.writeFileSync(file,'<plist><dict><key>URL</key><string>https://example.com/old?a=1&amp;b=2</string></dict></plist>');const {imported:id}=await library.importFile(file);library.update(id,{url:''});const info=await service.get(id);assert.equal(info.url,'https://example.com/old?a=1&b=2');assert.equal(library.asset(id).url,info.url);const invalid=path.join(dir,'bad.url');fs.writeFileSync(invalid,'Not a shortcut');const {imported:bad}=await library.importFile(invalid);const count=requests;assert.equal((await service.get(bad)).state,'invalid');assert.equal(requests,count);}finally{await service.close();library.close();fs.rmSync(dir,{recursive:true,force:true});}});

test('social bookmarks keep post text separate from page chrome and retain gallery order',async()=>{
 const dir=fs.mkdtempSync('/private/tmp/canvas-social-card-'),library=new Library(dir);
 const reddit='https://www.reddit.com/r/design/comments/abc123/post/';
 const x='https://x.com/design/status/1234567890123456789';
 const instagram='https://www.instagram.com/p/Fixture/';
 const photos=['https://i.redd.it/second.jpg','https://i.redd.it/first.jpg'];
 const service=new Bookmarks({library,fetcher:async url=>{
  if(url.includes('tweet-result'))return Response.json({text:'Actual X post',photos:[{url:'https://pbs.twimg.com/media/photo?format=jpg'}]});
  if(url.includes('.json?'))return Response.json([{data:{children:[{data:{
   title:'Reddit title',selftext:'Reddit body',gallery_data:{items:[{media_id:'b'},{media_id:'a'}]},
   media_metadata:{a:{s:{u:photos[1]}},b:{s:{u:photos[0]}}}
  }}]}}]);
  if(url.endsWith('/embed/'))return new Response('<meta property="og:description" content="12 likes, 2 comments - design on November 2: &quot;Actual Instagram caption&quot;"><meta property="og:image" content="https://scontent.cdninstagram.com/fixture.jpg">',{headers:{'content-type':'text/html'}});
  return new Response(null,{status:404});
 }});
 try{
  const preview=async url=>service.get((await service.save(url)).ids[0]);
  assert.equal((await preview(x)).postText,'Actual X post');
  const redditPreview=await preview(reddit);
  assert.equal(redditPreview.postText,'Reddit title\n\nReddit body');
  assert.deepEqual(redditPreview.postImages,photos);
  const igPreview=await preview(instagram);
  assert.equal(igPreview.postText,'Actual Instagram caption');
  assert.deepEqual(igPreview.postImages,['https://scontent.cdninstagram.com/fixture.jpg']);
 }finally{
  await service.close();
  library.close();
  fs.rmSync(dir,{recursive:true,force:true});
 }
});

test('cached previews across extractor versions stay offline until explicitly upgraded',async()=>{
 const dir=fs.mkdtempSync('/private/tmp/canvas-bookmark-upgrade-'),library=new Library(dir);
 const html='<html><head><title>Chili</title><script type="application/ld+json">'+JSON.stringify({'@type':'Recipe',name:'Chili',recipeIngredient:['Salt','Pepper'],recipeInstructions:['Cook.']})+'</script></head></html>';
 let requests=0;
 const service=new Bookmarks({library,fetcher:async target=>{
  requests++;
  if(/\.ico$|favicon/.test(String(target)))return new Response('',{status:404});
  return new Response(html,{headers:{'content-type':'text/html'},url:String(target)});
 }});
 try{
  for (const version of [undefined, 0, 4, 9]) {
   const url=`https://recipes.example.com/chili?version=${version}`;
   const before=requests;
   const {ids:[id]}=await service.save(url,null);
   library.setCaptureMetadata(id,{kind:'bookmark',pageUrl:url,capturedAt:new Date().toISOString(),
    linkPreview:{url,type:'webpage',title:'Chili',site:'recipes.example.com',state:'ready',smartVersion:0,extractorVersion:version,updatedAt:Date.now()}});
   assert.equal((await service.get(id)).type,'webpage');
   assert.equal(requests,before,'launch and grid mounts must not refetch');
   const upgraded=await service.get(id,{force:true});
   assert.equal(upgraded.type,'recipe');
   assert.ok(upgraded.extractorVersion>(version ?? 0));
   assert.deepEqual(upgraded.details.ingredients,['Salt','Pepper']);
   assert.ok(requests>before);
   const after=requests;
   assert.equal((await service.get(id)).type,'recipe');
   assert.equal(requests,after);
  }
 }finally{
  await service.close();library.close();fs.rmSync(dir,{recursive:true,force:true});
 }
});

test('parsed bookmark metadata is saved and published before slow cover downloads finish',async()=>{
 const dir=fs.mkdtempSync('/private/tmp/canvas-bookmark-early-'),library=new Library(dir),updates=[];
 let releaseCover;
 const coverGate=new Promise(resolve=>releaseCover=resolve);
 let coverStarted=false;
 const service=new Bookmarks({library,fetcher:async target=>{
  if(String(target)==='https://example.com/page')return new Response('<html><head><title>Page</title><meta property="og:title" content="Early title"><meta property="og:description" content="A useful early description"><meta property="og:image" content="https://example.com/slow.png"></head></html>',{headers:{'content-type':'text/html'},url:String(target)});
  return new Response('',{status:404});
 },onUpdate:(id,info)=>updates.push([id,info])});
 service.image=async(url,id,kind)=>{if(kind==='cover'){coverStarted=true;await coverGate;return true;}return false;};
 const poll=async(check,timeout=5000)=>{const end=Date.now()+timeout;while(Date.now()<end){if(check())return;await new Promise(r=>setTimeout(r,20));}throw Error('Bookmark metadata timed out');};
 try{
  const {ids:[id]}=await service.save('https://example.com/page');
  let settled=false;const pending=service.get(id).then(info=>{settled=true;return info;});
  await poll(()=>service.cached(id).info?.title==='Early title'&&coverStarted);
  const early=service.cached(id).info;
  assert.equal(early.description,'A useful early description');
  assert.equal(early.cover,false);
  assert.equal(early.imageURL,'https://example.com/slow.png');
  assert.equal(settled,false);
  assert.ok(updates.some(([updatedId,info])=>updatedId===id&&info.title==='Early title'&&info.cover===false));
  releaseCover();
  const final=await pending;
  assert.equal(final.cover,true);
  assert.equal(service.cached(id).info.cover,true);
  assert.ok(final.updatedAt>early.updatedAt);
  assert.ok(updates.some(([updatedId,info])=>updatedId===id&&info.cover===true));
 }finally{releaseCover();await service.close();library.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test('bookmark preview fetches overlap across sites while limiting per-host work',async()=>{
 const dir=fs.mkdtempSync('/private/tmp/canvas-bookmark-concurrency-'),library=new Library(dir);
 let current=0,peak=0,hostPeak=0;const hosts=new Map();
 const service=new Bookmarks({library,fetcher:async target=>{
  const url=new URL(target),host=url.hostname;
  if(url.pathname==='/page'){
   current++;peak=Math.max(peak,current);
   const count=(hosts.get(host)||0)+1;hosts.set(host,count);hostPeak=Math.max(hostPeak,count);
   await new Promise(resolve=>setTimeout(resolve,30));
   hosts.set(host,(hosts.get(host)||1)-1);current--;
   return new Response('<html><head><title>'+host+'</title></head></html>',{headers:{'content-type':'text/html'},url:String(target)});
  }
  return new Response('',{status:404});
 }});
 service.image=async()=>false;
 try{
  const ids=[];
  for(const host of ['a.example','b.example','c.example','d.example','e.example'])ids.push((await service.save('https://'+host+'/page')).ids[0]);
  await Promise.all(ids.map(id=>service.get(id)));
  assert.equal(peak,5);
  assert.equal(hostPeak,1);
  const same=[];
  for(let i=0;i<4;i++)same.push((await service.save('https://same.example/page?'+i)).ids[0]);
  peak=0;hostPeak=0;hosts.clear();
  await Promise.all(same.map(id=>service.get(id)));
  assert.equal(hostPeak,2);
  assert.equal(peak,2);
 }finally{await service.close();library.close();fs.rmSync(dir,{recursive:true,force:true});}
});

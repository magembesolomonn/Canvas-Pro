const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawn, execFileSync} = require('node:child_process');

const [binary, root] = process.argv.slice(2);
const mac = process.platform === 'darwin';
const profile = path.join(root, 'profile');
const env = {...process.env, AGAGWU_DATA_DIR:profile, ASSET_TEST_MODE:'1', CANVAS_TEST_BROWSER_HOME:path.join(root,'browser-home')};
const installedPackage = mac
  ? path.resolve(binary, '../../Resources/app/package.json')
  : path.join(path.dirname(binary), 'resources/app/package.json');
const file = path.join(root,'Update library fixture.txt');
const contents = 'Canvas Pro in-app update persistence fixture\n';
const collection = 'Update Test Collection';
const notes = 'This note was saved in Canvas Pro 1.1.23.';
const tags = ['update-persistence'];
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
fs.mkdirSync(profile,{recursive:true});
fs.writeFileSync(file,contents);

async function until(name, check, timeout=60000) {
  const end = Date.now()+timeout;
  while (Date.now()<end) {
    const value=await check();
    if(value)return value;
    await wait(500);
  }
  throw Error('Timed out waiting for '+name);
}

function runApp(port) {
  const output=fs.openSync(path.join(root,'app-'+port+'.log'),'a');
  try { return spawn(binary,['--remote-debugging-port='+port],{env,stdio:['ignore',output,output]}); }
  finally { fs.closeSync(output); }
}

async function attach(port) {
  const page=await until('the library window',async()=>{
    try { return (await(await fetch('http://127.0.0.1:'+port+'/json/list')).json())
      .find(target=>target.type==='page'&&target.url.endsWith('/src/index.html')); }
    catch { return null; }
  });
  const socket=new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  let sequence=0;
  const pending=new Map();
  socket.addEventListener('close',()=>{
    for(const {reject,timer} of pending.values()){
      clearTimeout(timer);
      reject(Error('The app closed its debugger connection.'));
    }
    pending.clear();
  });
  socket.addEventListener('message',event=>{
    const data=JSON.parse(event.data);
    const entry=pending.get(data.id);
    if(!entry)return;
    pending.delete(data.id);
    clearTimeout(entry.timer);
    const error=data.error||data.result?.exceptionDetails;
    if(error)entry.reject(Error(JSON.stringify(error)));
    else entry.resolve(data.result.result.value);
  });
  const evaluate=expression=>new Promise((resolve,reject)=>{
    const id=++sequence;
    const timer=setTimeout(()=>{
      pending.delete(id);
      reject(Error('The app did not answer its debugger.'));
    },15000);
    pending.set(id,{resolve,reject,timer});
    try{socket.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,returnByValue:true,awaitPromise:true}}));}
    catch(error){clearTimeout(timer);pending.delete(id);reject(error);}
  });
  await until('the Canvas Pro library renderer',()=>evaluate("typeof api==='object' && typeof SettingsUI==='object' && !!document.querySelector('#settings-check-updates')"));
  return {evaluate,close:()=>socket.close()};
}

function installedVersion() {
  try{return JSON.parse(fs.readFileSync(installedPackage)).version;}catch{return null;}
}

function appPids() {
  if(mac) {
    return execFileSync('ps',['-axo','pid=,command='],{encoding:'utf8'}).split('\n').flatMap(line=>{
      const match=/^\s*(\d+)\s+(.*)$/.exec(line);
      return match&&(match[2]===binary||match[2].startsWith(binary+' '))?[Number(match[1])]:[];
    });
  }
  const output=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
    "Get-CimInstance Win32_Process -Filter \"Name='Canvas Pro.exe'\" | Where-Object { $_.ExecutablePath -eq $env:CANVAS_TEST_BINARY } | ForEach-Object { $_.ProcessId }"],
    {env:{...env,CANVAS_TEST_BINARY:binary},encoding:'utf8',windowsHide:true});
  return output.trim().split(/\s+/).map(Number).filter(Boolean);
}

let initial, current, debuggerConnection;
async function main() {
  assert.equal(installedVersion(),'1.1.23');
  initial=runApp(19324);
  debuggerConnection=await attach(19324);
  const {evaluate}=debuggerConnection;
  assert.equal(await evaluate('api.appVersion()'),'1.1.23');
  const seeded=await evaluate(`(async()=>{
    await api.addFolder(${JSON.stringify(collection)});
    const result=await api.importPaths([${JSON.stringify(file)}],${JSON.stringify(collection)});
    const fileId=result.ids[0];
    await api.update(fileId,{tags:${JSON.stringify(tags)},notes:${JSON.stringify(notes)},favorite:1});
    const board=await api.canvasCreate('Update Test Canvas');
    await CanvasWorkspace.open(board.id);
    await CanvasWorkspace.addAssets(board.id,[fileId]);
    await CanvasWorkspace.flushAll();
    const library=await api.list();
    const saved=(await api.canvasGet(board.id)).items;
    return {fileId,boardId:board.id,root:library.root,itemId:saved[0]?.id};
  })()`);
  assert.ok(seeded.itemId,'The 1.1.23 canvas item was not saved');
  assert.equal(fs.realpathSync(seeded.root),fs.realpathSync(path.join(profile,'Library')));
  fs.writeFileSync(path.join(profile,'libraries.json'),JSON.stringify({root:seeded.root,recent:[seeded.root]}));
  console.log('SEEDED_1_1_23_LIBRARY',seeded.fileId,seeded.boardId);
  await evaluate("SettingsUI.open('about'); $('#settings-check-updates').click(); true");
  await until('the Settings update offer',()=>evaluate("$('#settings-check-updates').textContent.includes('1.1.24') && !$('#settings-check-updates').disabled"),90000);
  console.log('LIVE_1_1_24_UPDATE_OFFERED');
  await evaluate("$('#settings-check-updates').click(); true");
  let previousStatus='';
  await until('the old app to exit after installing',async()=>{
    if(initial.exitCode!==null||initial.signalCode!==null)return true;
    try {
      const status=await evaluate("$('#settings-update-status').textContent");
      if(status!==previousStatus&&!status.startsWith('Downloading')) console.log('UPDATE_STATUS',status);
      previousStatus=status;
      const failed=await evaluate("!SettingsUI.updating && !$('#settings-check-updates').disabled && !$('#settings-update-status').textContent.startsWith('Canvas Pro is restarting')");
      if(failed)throw Error('The Settings update stopped: '+status);
    } catch(error) {if(String(error.message).startsWith('The Settings update stopped'))throw error;}
    return false;
  },720000);
  debuggerConnection.close();
  debuggerConnection=null;
  const automaticPid=await until('1.1.24 to relaunch automatically',()=>{
    if(installedVersion()!=='1.1.24')return null;
    return appPids().find(pid=>pid!==initial.pid);
  },180000);
  console.log('AUTOMATIC_RELAUNCH_1_1_24',automaticPid);
  await wait(3500);
  assert.ok(appPids().includes(automaticPid),'The automatically relaunched app stopped');
  assert.ok(fs.existsSync(path.join(seeded.root,'library.sqlite')));
  if(mac) {
    const files=execFileSync('/usr/sbin/lsof',['-p',String(automaticPid),'-Fn'],{encoding:'utf8'});
    assert.ok(files.includes(path.join(seeded.root,'library.sqlite')),'The automatically relaunched app did not open the original database');
    console.log('AUTOMATIC_RELAUNCH_OPENED_SAME_DATABASE');
  }
  process.kill(automaticPid,'SIGTERM');
  await until('the automatic instance to close',()=>!appPids().includes(automaticPid),20000);

  current=runApp(19325);
  debuggerConnection=await attach(19325);
  const reopened=await debuggerConnection.evaluate(`(async()=>{
    const library=await api.list();
    const record=library.assets.find(asset=>asset.id===${JSON.stringify(seeded.fileId)});
    const canvas=await api.canvasGet(${JSON.stringify(seeded.boardId)});
    return {version:await api.appVersion(),root:library.root,record,
      contents:await api.readText(${JSON.stringify(seeded.fileId)}),
      canvasItem:canvas.items.find(item=>item.id===${JSON.stringify(seeded.itemId)}),
      canvasName:canvas.name};
  })()`);
  assert.equal(reopened.version,'1.1.24');
  assert.equal(fs.realpathSync(reopened.root),fs.realpathSync(seeded.root));
  assert.equal(reopened.contents,contents);
  assert.deepEqual(reopened.record.tags,tags);
  assert.deepEqual(reopened.record.folders,[collection]);
  assert.equal(reopened.record.notes,notes);
  assert.equal(Number(reopened.record.favorite),1);
  assert.equal(reopened.canvasName,'Update Test Canvas');
  assert.equal(reopened.canvasItem.assetId,seeded.fileId);
  console.log('LIBRARY_PERSISTENCE_VERIFIED',process.platform,'original bytes, tags, notes, favourite, collection, canvas and asset placement');
}
let verified=false;
process.on('beforeExit',()=>{
  if(!verified&&!process.exitCode){
    console.error('The test exited before it verified the restarted library.');
    process.exitCode=1;
  }
});
main().then(()=>{verified=true;}).catch(error=>{
  console.error(error);
  for(const port of [19324,19325]){
    const log=path.join(root,'app-'+port+'.log');
    if(fs.existsSync(log))console.error(fs.readFileSync(log,'utf8').slice(-4000));
  }
  process.exitCode=1;
}).finally(()=>{
  debuggerConnection?.close();
  if(initial?.exitCode===null&&initial?.signalCode===null)initial.kill();
  if(current?.exitCode===null&&current?.signalCode===null)current.kill();
});

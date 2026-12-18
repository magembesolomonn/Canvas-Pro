const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawn, execFileSync} = require('node:child_process');

const http = require('node:http');
const os = require('node:os');
const {version} = require('../package.json');
const {names, verify} = require('../scripts/release-manifest.cjs');
assert.equal(process.env.GITHUB_ACTIONS, 'true', 'Use only on a disposable Actions runner');
const {compareVersions, parseChecksums, verifyUpdateSignature, RELEASE_API} = require('../electron/updater.cjs');
const baseline = process.env.BASELINE_VERSION;
const live = process.env.LIVE_UPDATE === 'true';
assert.match(baseline, /^\d+\.\d+\.\d+$/);
assert.ok(compareVersions(baseline, version) < 0);
const packages = path.resolve('packages');
const root = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP, 'update-'));
const install = process.platform === 'darwin'
  ? path.join(os.homedir(), 'Applications', path.basename(root) + '.app')
  : path.join(root, 'Installed Canvas Pro');
const binary = process.platform === 'darwin'
  ? path.join(install, 'Contents/MacOS/Electron')
  : path.join(install, 'Canvas Pro.exe');
const server = http.createServer();
const mac = process.platform === 'darwin';
const quitMacApp = require('./quit-mac-app.cjs');
function quitApp(pid) {
  if (mac) quitMacApp(pid);
  else process.kill(pid, 'SIGTERM');
}
const profile = path.join(root, 'profile');
const env = {...process.env, AGAGWU_DATA_DIR:profile, ASSET_TEST_MODE:'1', CANVAS_TEST_BROWSER_HOME:path.join(root,'browser-home')};
const installedPackage = mac
  ? path.resolve(binary, '../../Resources/app/package.json')
  : path.join(path.dirname(binary), 'resources/app/package.json');
const file = path.join(root,'Update library fixture.txt');
const contents = 'Canvas Pro in-app update persistence fixture\n';
const collection = 'Update Test Collection';
const notes = `This note was saved in Canvas Pro ${baseline}.`;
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

async function verifiedInstaller() {
  const name = `Canvas-Pro-${baseline}-${mac ? 'apple-silicon.dmg' : 'windows-x64.exe'}`;
  const installer = path.resolve('baseline',name);
  const sums = fs.readFileSync('baseline/SHA256SUMS.txt');
  assert.ok(verifyUpdateSignature(sums,fs.readFileSync('baseline/update.sig')), 'Invalid baseline signature');
  const hash = require('node:crypto').createHash('sha256');
  for await (const chunk of fs.createReadStream(installer)) hash.update(chunk);
  assert.equal(hash.digest('hex'), parseChecksums(sums).get(name), 'Baseline checksum mismatch');
  console.log('VERIFIED_BASELINE', name, live ? 'public feed' : 'staged feed');
  return installer;
}

async function serveCandidate(served) {
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const files = [...names, 'SHA256SUMS.txt', 'update.sig'];
  server.on('request',(request,response)=>{
    if (request.url === '/latest') {
      const assets = files.map(name => ({
        name, size:fs.statSync(path.join(packages,name)).size, browser_download_url:base+'/'+name
      }));
      response.setHeader('Content-Type','application/json');
      return response.end(JSON.stringify({tag_name:'v'+version,assets}));
    }
    const name = request.url.slice(1);
    if (!files.includes(name)) return response.writeHead(404).end();
    served.add(name);
    const file = path.join(packages,name);
    response.setHeader('Content-Length',fs.statSync(file).size);
    fs.createReadStream(file).pipe(response);
  });
  return base + '/latest';
}

function verifyRunningLibrary(seeded) {
  const {DatabaseSync} = require('node:sqlite');
  const db = new DatabaseSync(path.join(seeded.root,'library.sqlite'), {readOnly:true});
  try {
    const record = db.prepare('SELECT * FROM assets WHERE id=?').get(seeded.fileId);
    assert.deepEqual(fs.readFileSync(path.join(seeded.root,record.stored)), Buffer.from(contents));
    assert.deepEqual(JSON.parse(record.tags),tags);
    assert.deepEqual(JSON.parse(record.folders),[collection]);
    assert.equal(record.notes,notes);
    assert.equal(record.favorite,1);
    const board = db.prepare(`SELECT c.name FROM canvases c JOIN canvas_items i ON i.canvas_id=c.id
      WHERE c.id=? AND i.id=? AND i.asset_id=?`).get(seeded.boardId,seeded.itemId,seeded.fileId);
    assert.equal(board.name,'Update Test Canvas');
    console.log('RUNNING_LIBRARY_VERIFIED',process.platform,installedVersion());
  } finally {
    db.close();
  }
}

let initial, current, debuggerConnection;
async function main() {
  if (!live) await verify(packages);
  const installer = await verifiedInstaller();
  assert(!fs.existsSync(install));
  if (mac) {
    const mount = path.join(root, 'image');
    fs.mkdirSync(mount);
    fs.mkdirSync(path.dirname(install), {recursive:true});
    execFileSync('hdiutil', ['attach','-readonly','-nobrowse','-mountpoint',mount,installer]);
    try { execFileSync('ditto', [path.join(mount,'Canvas Pro.app'), install]); }
    finally { execFileSync('hdiutil', ['detach',mount]); }
  } else {
    execFileSync(installer, ['/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART','/DIR='+install]);
  }
  assert.equal(installedVersion(),baseline);
  const updater = path.join(path.dirname(installedPackage),'electron/updater.cjs');
  const served = new Set();
  if (!live) {
    const source = fs.readFileSync(updater,'utf8');
    assert(source.includes(RELEASE_API));
    fs.writeFileSync(updater, source.replace(RELEASE_API,await serveCandidate(served)));
  }
  initial=runApp(19324);
  debuggerConnection=await attach(19324);
  const evaluate=expression=>debuggerConnection.evaluate(expression);
  assert.equal(await evaluate('api.appVersion()'),baseline);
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
  assert.ok(seeded.itemId,'The baseline canvas item was not saved');
  assert.equal(fs.realpathSync(seeded.root),fs.realpathSync(path.join(profile,'Library')));
  fs.writeFileSync(path.join(profile,'libraries.json'),JSON.stringify({root:seeded.root,recent:[seeded.root]}));
  console.log('SEEDED_TEST_LIBRARY',seeded.fileId,seeded.boardId);
  if (live) {
    debuggerConnection.close();
    quitApp(initial.pid);
    await until('the fixture process to exit',()=>initial.exitCode!==null||initial.signalCode!==null);
    delete env.ASSET_TEST_MODE;
    initial=runApp(19326);
    debuggerConnection=await attach(19326);
    assert.equal(await evaluate('api.appVersion()'),baseline);
  }
  if (live && process.env.DISCOVERY!=='settings') {
    let lastState;
    await until('automatic update detection',async()=>{
      const state=await evaluate(`({
        hidden:$('#sidebar-update').hidden,
        version:SettingsUI.installableUpdateVersion,
        checking:!!SettingsUI.updateCheckInFlight,
        status:$('#settings-update-status').textContent
      })`);
      if (JSON.stringify(state)!==lastState) {
        lastState=JSON.stringify(state);
        console.log('BACKGROUND_CHECK',lastState);
      }
      return !state.hidden && state.version===version;
    },180000).catch(async error=>{
      const result=await evaluate('api.updateCheck(true)');
      console.log('BACKGROUND_RETRY',result?.version,result?.reason);
      throw error;
    });
    console.log('AUTOMATIC_UPDATE_DETECTED',baseline,version);
    await evaluate("$('#sidebar-update').click(); true");
    assert.ok(await evaluate("$('#settings-dialog').open && SettingsUI.currentPane==='about'"));
  } else {
    console.log('SETTINGS_UPDATE_CHECK',baseline,version);
    await evaluate("SettingsUI.open('about'); true");
    await until('the startup update check to settle',()=>evaluate("!SettingsUI.updateCheckInFlight"));
    if (!await evaluate('SettingsUI.installableUpdateVersion')) {
      await evaluate("$('#settings-check-updates').click(); true");
    }
  }
  await until('the Settings update offer',()=>evaluate(`$('#settings-check-updates').textContent.includes(${JSON.stringify(version)}) && !$('#settings-check-updates').disabled`),90000);
  console.log('SIGNED_UPDATE_OFFERED');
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
  const automaticPid=await until('the candidate to relaunch automatically',()=>{
    if(installedVersion()!==version)return null;
    return appPids().find(pid=>pid!==initial.pid);
  },180000);
  console.log('AUTOMATIC_RELAUNCH',automaticPid);
  await wait(3500);
  assert.ok(appPids().includes(automaticPid),'The automatically relaunched app stopped');
  assert.ok(fs.existsSync(path.join(seeded.root,'library.sqlite')));
  if(mac) {
    const files=execFileSync('/usr/sbin/lsof',['-p',String(automaticPid),'-Fn'],{encoding:'utf8'});
    assert.ok(files.includes(path.join(seeded.root,'library.sqlite')),'The automatically relaunched app did not open the original database');
    console.log('AUTOMATIC_RELAUNCH_OPENED_SAME_DATABASE');
  }
  verifyRunningLibrary(seeded);
  quitApp(automaticPid);
  await until('the automatic instance to close',()=>!appPids().includes(automaticPid),90000);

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
  assert.equal(reopened.version,version);
  console.log('UPGRADE_VERIFIED',process.platform,baseline,'->',reopened.version);
  assert.equal(fs.readFileSync(updater,'utf8'),fs.readFileSync(require.resolve('../electron/updater.cjs'),'utf8'));
  if (!live) for (const file of ['SHA256SUMS.txt','update.sig',names[mac?0:1]]) assert(served.has(file),file);
  assert.equal(fs.realpathSync(reopened.root),fs.realpathSync(seeded.root));
  assert.deepEqual(reopened.contents, {text:contents, truncated:false});
  const originalFile = path.join(reopened.root, reopened.record.stored);
  assert.deepEqual(fs.readFileSync(originalFile), Buffer.from(contents));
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
  for(const port of [19324,19325,19326]){
    const log=path.join(root,'app-'+port+'.log');
    if(fs.existsSync(log))console.error(fs.readFileSync(log,'utf8').slice(-4000));
  }
  process.exitCode=1;
}).finally(()=>{
  server.close();
  debuggerConnection?.close();
  if(initial?.exitCode===null&&initial?.signalCode===null)quitApp(initial.pid);
  if(current?.exitCode===null&&current?.signalCode===null)quitApp(current.pid);
});

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const quitMacApp = require('./quit-mac-app.cjs');
const path = require('node:path');
const {execFileSync, spawn} = require('node:child_process');
const {once} = require('node:events');
const {Library} = require('../electron/library.cjs');
const {RELEASE_API} = require('../electron/updater.cjs');

async function main() {
  assert.equal(process.platform, 'darwin');
  const root = fs.mkdtempSync('/private/tmp/canvas-background-');
  const bundle = path.join(root, 'Applications', 'Canvas Pro.app');
  const profile = path.join(root, 'Profile');
  const server = http.createServer();
  let app;
  try {
    new Library(path.join(profile, 'Library')).close();
    fs.mkdirSync(path.dirname(bundle));
    execFileSync('ditto', [process.argv[2], bundle]);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const updater = path.join(bundle, 'Contents/Resources/app/electron/updater.cjs');
    const source = fs.readFileSync(updater, 'utf8');
    assert.ok(source.includes(RELEASE_API));
    fs.writeFileSync(updater, source.replace(RELEASE_API, 'http://127.0.0.1:' + server.address().port + '/latest'));
    execFileSync('codesign', ['--force', '--sign', '-', bundle]);

    const env = {...process.env, HOME:root, AGAGWU_DATA_DIR:profile, CANVAS_PROTOTYPE:'1'};
    delete env.ASSET_TEST_MODE;
    const request = once(server, 'request', {signal:AbortSignal.timeout(20000)});
    app = spawn(path.join(bundle, 'Contents/MacOS/Electron'), [], {env, stdio:'inherit'});
    const [req, res] = await request;
    const assets = ['Canvas-Pro-apple-silicon.dmg', 'SHA256SUMS.txt', 'update.sig'].map(name=>({name}));
    res.writeHead(200, {'Content-Type':'application/json'});
    res.end(JSON.stringify({tag_name:'v' + require('../package.json').version, assets}));
    assert.equal(req.url, '/latest');
    console.log('PACKAGED_BACKGROUND_UPDATE_CHECK_OK');
  } finally {
    server.close();
    if (app && app.exitCode === null && app.signalCode === null) {
      const closed = once(app, 'exit');
      quitMacApp(app.pid);
      await closed;
    }
    fs.rmSync(root, {recursive:true, force:true});
  }
}
main().catch(error=>{console.error(error); process.exitCode=1;});

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const {version} = require('../electron/yt-dlp-release.json');

const windows = process.platform === 'win32';
const name = windows ? 'yt-dlp_win.zip' : 'yt-dlp_macos.zip';
const expected = windows ? 'fd51b212cf8380c7a52ee08c0d6be7f3c59b2f2c832eaf7b45acfae6eab57419' : '20d98fa608998eff87d1d35a6e9fb65e4b874639a6cc89addc19da3becde3ef1';
const cache = path.resolve(__dirname,'../dist/tool-cache',version);
fs.mkdirSync(cache,{recursive:true});
const archive = path.join(cache,name);
const stage = fs.mkdtempSync(path.join(cache,'prepare-'));
const digest = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
try {
  if (!fs.existsSync(archive) || digest(archive)!==expected) {
    const download = path.join(stage,name);
    execFileSync(windows?'curl.exe':'/usr/bin/curl',['--fail','--location','--retry','3','--output',download,'https://github.com/yt-dlp/yt-dlp/releases/download/'+version+'/'+name],{stdio:'inherit'});
    if (digest(download)!==expected) throw Error('Unexpected yt-dlp archive checksum.');
    fs.renameSync(download,archive);
  }
  execFileSync(windows?'tar.exe':'/usr/bin/tar',['-xf',archive,'-C',stage]);
  const bin = windows?'yt-dlp.exe':'yt-dlp';
  const folders = [stage,...fs.readdirSync(stage,{withFileTypes:true}).filter(e=>e.isDirectory()).map(e=>path.join(stage,e.name))];
  const names = windows ? ['yt-dlp.exe'] : ['yt-dlp_macos','yt-dlp'];
  const source = folders.find(folder=>names.some(name=>fs.existsSync(path.join(folder,name))));
  if (!source) throw Error('Missing unpacked yt-dlp executable.');
  const original = names.find(name=>fs.existsSync(path.join(source,name)));
  const target = path.join(process.argv[2],'video-downloader');
  fs.mkdirSync(target);
  for (const entry of fs.readdirSync(source)) fs.renameSync(path.join(source,entry),path.join(target,entry===original?bin:entry));
  const reported = execFileSync(path.join(target,bin),['--version'],{encoding:'utf8',timeout:60000}).trim();
  if (reported!==version) throw Error('Unexpected bundled yt-dlp version: '+reported);
} finally { fs.rmSync(stage,{recursive:true,force:true}); }

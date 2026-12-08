const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { createHash } = require('node:crypto');
const { createWriteStream } = require('node:fs');
const { pipeline } = require('node:stream/promises');
const { Readable, Transform } = require('node:stream');
const run = require('node:util').promisify(require('node:child_process').execFile);
const version = '26.8.3';
const filename = 'LibreOffice_26.8.3_Win_x86-64.msi';
const expected = '0e6918c273eabbdbbd800ee0dacbbf130a14c13c2e4cec861b06dd59e015bf94';
let installing;

async function findProgram(root) {
  for (const directory of ['', 'LibreOffice', 'PFiles/LibreOffice', 'Program Files/LibreOffice']) {
    const exe = path.join(root, directory, 'program', 'soffice.com');
    if (await fs.stat(exe).then(s => s.isFile(), () => false)) return exe;
  }
  return null;
}

async function prepare(root) {
  const target = path.join(root, version);
  const cached = await findProgram(target);
  if (cached) return cached;
  await fs.mkdir(root, { recursive: true });
  const stage = await fs.mkdtemp(path.join(root,'prepare-'));
  try {
    const msi = path.join(stage, filename);
    const response = await fetch('https://download.documentfoundation.org/libreoffice/stable/'+version+'/win/x86_64/'+filename, {signal: AbortSignal.timeout(600000)});
    if (!response.ok) throw Error('Converter download failed.');
    const hash = createHash('sha256');
    await pipeline(Readable.fromWeb(response.body),new Transform({transform(chunk,encoding,done){hash.update(chunk);done(null,chunk);}}),createWriteStream(msi));
    if (hash.digest('hex')!==expected) throw Error('Converter verification failed.');
    const image = path.join(stage,'image');
    await run(path.join(process.env.SystemRoot,'System32','msiexec.exe'),['/a',msi,'/qn','/norestart','TARGETDIR='+image],{timeout:300000,windowsHide:true});
    if (!await findProgram(image)) throw Error('Converter extraction failed.');
    await fs.rename(image,target);
    return await findProgram(target);
  } finally { await fs.rm(stage,{recursive:true,force:true}); }
}

async function convert(file, userData) {
  installing ??= prepare(path.join(userData,'Document Converter')).finally(()=>{installing=null;});
  const exe = await installing;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'canvas-document-'));
  try {
    const profile = pathToFileURL(path.join(dir,'profile')).href;
    await run(exe,['-env:UserInstallation='+profile,'--headless','--norestore','--convert-to','docx','--outdir',dir,file],{timeout:60000,windowsHide:true});
    const output = path.join(dir,path.parse(file).name+'.docx');
    if ((await fs.stat(output)).size>32*1024*1024) throw Error('Converted document exceeds the reader limit.');
    return await fs.readFile(output);
  } finally { await fs.rm(dir,{recursive:true,force:true}); }
}
module.exports={convert};

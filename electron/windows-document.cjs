const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { createHash } = require('node:crypto');
const { createReadStream, createWriteStream } = require('node:fs');
const { pipeline } = require('node:stream/promises');
const { Readable, Transform } = require('node:stream');
const run = require('node:util').promisify(require('node:child_process').execFile);
const { sharedWork } = require('./shared-work.cjs');
const version = '26.8.3';
const filename = 'LibreOffice_26.8.3_Win_x86-64.msi';
const converterPackage = {
  version,
  filename,
  sha256: '0e6918c273eabbdbbd800ee0dacbbf130a14c13c2e4cec861b06dd59e015bf94',
  url: 'https://download.documentfoundation.org/libreoffice/stable/'+version+'/win/x86_64/'+filename
};
const install = sharedWork();

async function findProgram(root) {
  for (const directory of ['', 'LibreOffice', 'PFiles/LibreOffice', 'Program Files/LibreOffice']) {
    const exe = path.join(root, directory, 'program', 'soffice.com');
    if (await fs.stat(exe).then(s => s.isFile(), () => false)) return exe;
  }
  return null;
}

async function prepare(root, signal) {
  const target = path.join(root, version);
  const cached = await findProgram(target);
  if (cached) return cached;
  await fs.mkdir(root, { recursive: true });
  const stage = await fs.mkdtemp(path.join(root,'prepare-'));
  try {
    const resources=path.resolve(__dirname,'../..');
    const bundled=path.join(resources,'document-converter',filename);
    let msi=bundled;
    const hash=createHash('sha256');
    if(await fs.stat(bundled).then(stat=>stat.isFile(),()=>false)){
      for await(const bytes of createReadStream(bundled,{signal})) hash.update(bytes);
    }else{
      msi=path.join(stage,filename);
      const response=await fetch(converterPackage.url,{signal:AbortSignal.any([signal,AbortSignal.timeout(600000)])});
      if(!response.ok)throw Error('Converter download failed.');
      await pipeline(Readable.fromWeb(response.body),new Transform({
        transform(chunk,encoding,done){hash.update(chunk);done(null,chunk);}
      }),createWriteStream(msi),{signal});
    }
    if(hash.digest('hex')!==converterPackage.sha256)throw Error('Converter verification failed.');
    const image=path.join(stage,'image');
    const extractor=path.join(resources,'lessmsi','lessmsi.exe');
    await run(extractor,['x',msi,image+path.sep],{signal,timeout:300000,windowsHide:true,maxBuffer:16*1024*1024});
    const queue=[image];
    let program;
    while(queue.length&&!program){
      signal.throwIfAborted();
      const directory=queue.shift();
      if(path.basename(directory).toLowerCase()==='program' && await fs.stat(path.join(directory,'soffice.com')).then(s=>s.isFile(),()=>false)){
        program=directory;break;
      }
      for(const entry of await fs.readdir(directory,{withFileTypes:true})){
        if(entry.isDirectory())queue.push(path.join(directory,entry.name));
      }
    }
    if(!program)throw Error('Converter extraction failed.');
    signal.throwIfAborted();
    try{await fs.rename(path.dirname(program),target);}
    catch(error){if(!await findProgram(target))throw error;}
    return await findProgram(target);
  } finally { await fs.rm(stage,{recursive:true,force:true,maxRetries:3}); }
}

async function runConversion(exe,args,signal){
  const timeout=AbortSignal.timeout(60000);
  const lifetime=signal?AbortSignal.any([signal,timeout]):timeout;
  lifetime.throwIfAborted();
  const conversion=run(exe,args,{windowsHide:true});
  let stopping;
  const stop=()=>{
    const pid=conversion.child.pid;
    if(!pid)return;
    stopping=run(path.join(process.env.SystemRoot,'System32','taskkill.exe'),['/PID',String(pid),'/T','/F'],{timeout:5000,windowsHide:true})
      .catch(()=>conversion.child.kill());
  };
  lifetime.addEventListener('abort',stop,{once:true});
  try{
    await conversion;
    lifetime.throwIfAborted();
  }finally{
    lifetime.removeEventListener('abort',stop);
    await stopping;
  }
}

async function convert(file, userData, format = 'docx', signal) {
  signal?.throwIfAborted();
  const bundled = path.resolve(__dirname,'../../document-converter',version);
  const root=path.join(userData,'Document Converter');
  const exe=await findProgram(bundled) ?? await install(root,innerSignal=>prepare(root,innerSignal),signal);
  signal?.throwIfAborted();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'canvas-document-'));
  try {
    const profile = pathToFileURL(path.join(dir,'profile')).href;
    await runConversion(exe,['-env:UserInstallation='+profile,'--headless','--norestore','--convert-to',format,'--outdir',dir,file],signal);
    const output = path.join(dir,path.parse(file).name+'.'+format);
    if ((await fs.stat(output)).size>32*1024*1024) throw Error('Converted document exceeds the reader limit.');
    return await fs.readFile(output,{signal});
  } finally { await fs.rm(dir,{recursive:true,force:true,maxRetries:3}); }
}
module.exports={convert,converterPackage};

const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const run=require('node:util').promisify(require('node:child_process').execFile);

const maxAttachmentBytes=8*1024*1024;
const maxPreviewBytes=24*1024*1024;

async function readLimited(file,limit){
  const stat=await fs.lstat(file);
  if(!stat.isFile()||stat.size>limit)throw Error('Invalid document preview file.');
  return fs.readFile(file);
}

async function renderMacWordPreview(file,signal){
  const deadline=AbortSignal.timeout(20000);
  signal=signal?AbortSignal.any([signal,deadline]):deadline;
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-word-preview-'));
  try{
    await run('/usr/bin/qlmanage',['-p','-o',directory,file],{signal,timeout:12000,maxBuffer:65536});
    const output=path.join(directory,path.basename(file)+'.qlpreview');
    if(!(await fs.lstat(output)).isDirectory())throw Error('Invalid document preview directory.');
    const html=(await readLimited(path.join(output,'Preview.html'),2*1024*1024)).toString('utf8');
    const attachments=Object.create(null);
    let bytes=Buffer.byteLength(html);
    const mime={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif'};
    const entries=(await fs.readdir(output)).filter(name=>/^Attachment\d+\.(?:pdf|png|jpe?g|gif|tiff?)$/i.test(name));
    if(entries.length>64)throw Error('Too many document preview attachments.');
    for(const name of entries){
      signal?.throwIfAborted();
      const ext=path.extname(name).slice(1).toLowerCase();
      let data;
      if(mime[ext]){
        data=await readLimited(path.join(output,name),maxAttachmentBytes);
      }else{
        const input=path.join(output,name),image=path.join(directory,'attachment.png');
        const stat=await fs.lstat(input);
        if(!stat.isFile()||stat.size>maxAttachmentBytes)throw Error('Invalid document preview attachment.');
        await run('/usr/bin/sips',['-s','format','png','-Z','1800',input,'--out',image],{signal,timeout:5000,maxBuffer:65536});
        data=await readLimited(image,maxAttachmentBytes);
        await fs.unlink(image);
      }
      bytes+=data.length;
      if(bytes>maxPreviewBytes)throw Error('Document preview exceeds the size limit.');
      attachments[name]='data:'+(mime[ext]||'image/png')+';base64,'+data.toString('base64');
    }
    return {html,attachments};
  }finally{await fs.rm(directory,{recursive:true,force:true});}
}

module.exports={renderMacWordPreview};

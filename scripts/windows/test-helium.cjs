const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawn}=require('node:child_process');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function verifyHelium(install) {
  const {encodeFrame}=require('../../electron/framing.cjs');
  const probe=require('node:child_process').spawnSync(path.join(install,'CanvasHost.exe'),[],{input:encodeFrame({version:1,op:'ping'}),timeout:16000});
  assert.equal(probe.status,0,'Installed capture host ping failed: '+probe.error+' '+probe.stderr);
  assert.equal(JSON.parse(probe.stdout.subarray(4)).ok,true);
  console.log('WINDOWS_HOST_PING_OK');
  const extension=path.join(install,'resources','app','chrome-extension');
  const id=fs.readFileSync(path.join(extension,'extension-id.txt'),'utf8').trim();
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'helium-capture-'));
  const browser=spawn(process.env.CANVAS_HELIUM_EXE,['--user-data-dir='+profile,'--headless=new','--no-first-run','--enable-unsafe-extension-debugging','--remote-debugging-port=19238','about:blank'],{stdio:'ignore'});
  let ws;
  try{
    let version;
    for(let i=0;i<100&&!version;i++){
      try{version=await (await fetch('http://127.0.0.1:19238/json/version')).json();}catch{await sleep(300);}
    }
    assert.ok(version,'Helium did not start');
    const control=new WebSocket(version.webSocketDebuggerUrl);
    try{
      await new Promise((ok,fail)=>{control.onopen=ok;control.onerror=fail;});
      const loaded=new Promise((ok,fail)=>{control.onmessage=event=>{
        const data=JSON.parse(event.data);
        if(data.id===1){if(data.error)fail(Error(JSON.stringify(data.error)));else ok(data.result);}
      };});
      control.send(JSON.stringify({id:1,method:'Extensions.loadUnpacked',params:{path:extension}}));
      assert.equal((await loaded).id,id);
      const opened=new Promise((ok,fail)=>{control.onmessage=event=>{const reply=JSON.parse(event.data);if(reply.id===2){if(reply.error)fail(Error(JSON.stringify(reply.error)));else ok();}};});
      control.send(JSON.stringify({id:2,method:'Target.createTarget',params:{url:'chrome-extension://'+id+'/setup.html'}}));
      await opened;
    }finally{control.close();}
    let page;
    for(let i=0;i<100&&!page;i++){
      try{page=(await (await fetch('http://127.0.0.1:19238/json/list')).json()).find(p=>p.type==='page' && p.url==='chrome-extension://'+id+'/setup.html');}catch{}
      if(!page)await sleep(300);
    }
    assert.ok(page,'Helium did not load the installed extension');
    ws=new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
    const capture=async function(){
      const send=data=>new Promise((ok,fail)=>chrome.runtime.sendNativeMessage('com.canvaspro.capture',{version:1,...data},reply=>{if(chrome.runtime.lastError)fail(Error(chrome.runtime.lastError.message));else ok(reply);}));
      const ping=await send({op:'ping'});
      if(!ping.ok)throw Error(JSON.stringify(ping));
      const result=await send({op:'capture',items:[{kind:'bookmark',title:'Helium verification',pageUrl:'https://example.org/helium-verification'}]});
      if(!result.jobId)throw Error(JSON.stringify(result));
      for(let i=0;i<60;i++){
        const {job}=await send({op:'status',jobId:result.jobId});
        if(job.state==='complete')return job.imported===1 && !!job.results[0].id;
        if(job.state==='failed')throw Error(JSON.stringify(job.errors));
        await new Promise(resolve=>setTimeout(resolve,200));
      }
      throw Error('Capture timed out');
    };
    const response=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Helium native messaging timed out')),60000);
      ws.onmessage=event=>{const reply=JSON.parse(event.data);if(reply.id===1){clearTimeout(timer);resolve(reply);}};
    });
    ws.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression:'('+capture.toString()+')()',awaitPromise:true,returnByValue:true}}));
    const reply=await response;
    assert.equal(reply.result?.result?.value,true,JSON.stringify(reply));
    console.log('HELIUM_EXTENSION_SAVED_BOOKMARK_OK');
  }finally{ws?.close();browser.kill();}
}
module.exports={verifyHelium};

const path=require('node:path'),fs=require('node:fs/promises'),assert=require('node:assert/strict');
async function main(){
  const root=process.env.RUNNER_TEMP;
  const installation=path.join(root,'Canvas Pro smoke installation/resources');
  const {convert,converterPackage}=require(path.join(installation,'app/electron/windows-document.cjs'));
  const source=path.join(root,'conversion sample.rtf');
  await fs.writeFile(source,'{\\rtf1\\ansi Canvas Pro conversion test\\par Second paragraph}');
  const profile=await fs.mkdtemp(path.join(root,'canvas-converter-test-'));
  try{
    const bundled=await fs.stat(path.join(installation,'document-converter',converterPackage.version,'program','soffice.com')).then(stat=>stat.isFile(),()=>false);
    if(process.env.CANVAS_TEST_PREINSTALLED_CONVERTER==='1')assert.ok(bundled,'The installer must contain the extracted converter');
    if(bundled)globalThis.fetch=()=>{throw Error('The bundled converter must work on first use without a download.');};
    for(let i=0;i<2;i++){
      const result=await convert(source,profile);
      assert.equal(result.readUInt32LE(0),0x04034b50);
      assert.ok(result.includes(Buffer.from('word/document.xml')));
    }
    if(bundled){
      assert.deepEqual(await fs.readdir(profile),[],'The bundled converter should run without installing anything to the user profile');
      console.log('WINDOWS_PREINSTALLED_CONVERTER_OFFLINE_OK');
    }
  }finally{await fs.rm(profile,{recursive:true,force:true,maxRetries:3});}
}
main().catch(error=>{console.error(error);process.exitCode=1;});

const path=require('node:path'),fs=require('node:fs/promises'),assert=require('node:assert/strict');
async function main(){
  const root=process.env.RUNNER_TEMP;
  const {convert}=require(path.join(root,'Canvas Pro smoke installation/resources/app/electron/windows-document.cjs'));
  const source=path.join(root,'conversion sample.rtf');
  await fs.writeFile(source,'{\\rtf1\\ansi Canvas Pro conversion test\\par Second paragraph}');
  for(let i=0;i<2;i++){
    const result=await convert(source,root);
    assert.equal(result.readUInt32LE(0),0x04034b50);
    assert.ok(result.includes(Buffer.from('word/document.xml')));
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});

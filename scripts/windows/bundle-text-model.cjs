const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const manifest = require('../../electron/clip-manifest.json');

async function main() {
  const root = process.argv[2];
  for (const file of manifest.files.filter(item => !item.path.includes('vision_model'))) {
    const url = 'https://huggingface.co/'+manifest.repository+'/resolve/'+manifest.revision+'/'+file.path;
    const response = await fetch(url, {signal: AbortSignal.timeout(120000)});
    if (!response.ok) throw Error('Failed to fetch '+file.path+' (HTTP '+response.status+')');
    const bytes = Buffer.from(await response.arrayBuffer());
    const hash = createHash(file.algorithm==='git-sha1'?'sha1':'sha256');
    if (file.algorithm==='git-sha1') hash.update('blob '+bytes.length+'\0');
    if (bytes.length!==file.size || hash.update(bytes).digest('hex')!==file.hash) throw Error('Checksum mismatch for '+file.path);
    const target = path.join(root, 'text-model', 'clip', file.path);
    await fs.mkdir(path.dirname(target), {recursive:true});
    await fs.writeFile(target,bytes);
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {verifyUpdateSignature} = require('../electron/update-signing.cjs');
const {version} = require('../package.json');
const capture = require('../chrome-extension/manifest.json').version;

const names = [
  `Canvas-Pro-${version}-apple-silicon.dmg`,
  `Canvas-Pro-${version}-windows-x64.exe`,
  `Canvas-Pro-Capture-${capture}.zip`
];

async function manifest(directory) {
  let text = '';
  for (const name of names) {
    const file = path.join(directory, name);
    const stat = fs.lstatSync(file);
    assert(stat.isFile() && stat.size > 0, 'Missing package ' + name);
    const hash = crypto.createHash('sha256');
    for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
    text += hash.digest('hex') + '  ' + name + '\n';
  }
  return Buffer.from(text);
}

async function verify(directory) {
  const data = fs.readFileSync(path.join(directory, 'SHA256SUMS.txt'));
  assert(verifyUpdateSignature(data, fs.readFileSync(path.join(directory, 'update.sig'))), 'Invalid update signature');
  assert.deepEqual(await manifest(directory), data, 'Package checksums changed');
  console.log('Verified the signature and all three package checksums for', version);
}

if (require.main === module) {
  const directory = process.argv[2];
  const action = process.argv[3] === '--create'
    ? manifest(directory).then(data => fs.writeFileSync(path.join(directory, 'SHA256SUMS.txt'), data))
    : verify(directory);
  action.catch(error => { console.error(error); process.exitCode = 1; });
}
module.exports = { names, verify };

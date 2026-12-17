const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { verifyUpdateSignature } = require('../electron/update-signing.cjs');

const file = process.argv[2];
if (!file) throw Error('Pass the path to SHA256SUMS.txt.');
const keyFile = process.env.CANVAS_UPDATE_KEY || process.argv[3] || path.join(__dirname, '../audits/update-signing.key');
const signatureFile = process.argv[4] || path.join(path.dirname(file), 'update.sig');
const payload = fs.readFileSync(file);
const key = process.env.CANVAS_UPDATE_KEY_B64
  ? Buffer.from(process.env.CANVAS_UPDATE_KEY_B64, 'base64')
  : fs.readFileSync(keyFile);
try {
  const signature = crypto.sign(null, payload, crypto.createPrivateKey(key));
  if (!verifyUpdateSignature(payload, signature)) throw Error('The signing key does not match the application public key.');
  fs.writeFileSync(signatureFile, signature);
  console.log('Verified update signature written to ' + signatureFile);
} finally {
  key.fill(0);
}

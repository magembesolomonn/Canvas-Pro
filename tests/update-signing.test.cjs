const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const signing = require('../electron/update-signing.cjs');

test('a node:crypto Ed25519 signature verifies and a tampered payload is rejected', () => {
  const payload = Buffer.from('sha256  Canvas-Pro-1.1.11.dmg\n');
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const signature = crypto.sign(null, payload, privateKey);

  const createPublicKey = crypto.createPublicKey;
  try {
    crypto.createPublicKey = () => publicKey;
    assert.equal(signing.verifyUpdateSignature(payload, signature), true);
    assert.equal(signing.verifyUpdateSignature(Buffer.from('sha256  tampered.dmg\n'), signature), false);
  } finally {
    crypto.createPublicKey = createPublicKey;
  }
});

test('a signature from an unrelated temporary key is not trusted', () => {
  const payload = Buffer.from('checksums\n');
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  const signature = crypto.sign(null, payload, privateKey);
  assert.equal(signing.verifyUpdateSignature(payload, signature), false);
  assert.equal(crypto.createPublicKey(signing.PUBLIC_KEY).asymmetricKeyType, 'ed25519');
});

test('release signing rejects a mismatched private key without replacing a signature', t => {
  const fs = require('node:fs');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'canvas-sign-test-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const file = path.join(dir, 'SHA256SUMS.txt');
  const output = path.join(dir, 'update.sig');
  fs.writeFileSync(file, 'test');
  fs.writeFileSync(output, 'existing');
  const {privateKey} = crypto.generateKeyPairSync('ed25519');
  const secret = privateKey.export({format:'pem', type:'pkcs8'});
  const result = require('node:child_process').spawnSync(process.execPath,
    [require.resolve('../scripts/sign-update.cjs'), file], {
      encoding: 'utf8',
      env: {...process.env, CANVAS_UPDATE_KEY_B64: Buffer.from(secret).toString('base64')}
    });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /does not match/);
  assert.equal(fs.readFileSync(output, 'utf8'), 'existing');
});

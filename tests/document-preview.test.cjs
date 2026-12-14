const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createDocumentPreview } = require('../electron/document-preview.cjs');

test('closing Word previews cancels native rendering only after the last reader leaves', async t => {
  const library = {
    asset: () => ({ ext: 'docx', size: 100 }),
    file: () => 'sample.docx',
    deleting: new Set()
  };
  let calls = 0;
  let renderSignal;
  const documents = createDocumentPreview({
    thumbnail: () => null,
    platform: 'darwin',
    nativePreview: (_file, signal) => {
      calls++;
      renderSignal = signal;
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    }
  });
  const open = () => {
    const token = crypto.randomUUID();
    return { token, result: documents.request(library, 'id', token) };
  };
  const first = open(), second = open();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 1);
  documents.cancel(first.token);
  assert.equal(await first.result, null);
  assert.equal(renderSignal.aborted, false);
  documents.cancel(second.token);
  assert.equal(await second.result, null);
  assert.equal(renderSignal.aborted, true);
  const third = open();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 2);
  documents.cancel(third.token);
  assert.equal(await third.result, null);
});

test('Windows documents bypass native conversion and thumbnail generation', async () => {
  const documents = createDocumentPreview({
    platform: 'win32',
    thumbnail: () => assert.fail('unexpected thumbnail'),
    nativePreview: () => assert.fail('unexpected native rendering')
  });
  for (const ext of ['docx', 'doc', 'rtf', 'odt', 'xls', 'ppt']) {
    const library = { asset: () => ({ ext, size: 100 }), file: () => 'sample.' + ext, deleting: new Set() };
    assert.equal(await documents.preview(library, 'id'), null);
  }
});

test('text previews decode byte-order marks and preserve complete characters at the preview boundary', async t => {
  const { readTextPreview } = require('../electron/text-preview.cjs');
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'canvas-text-preview-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'preview.txt');
  await fs.writeFile(file, Buffer.from('\ufeffFirst line\nSecond line', 'utf16le'));
  assert.deepEqual(await readTextPreview(file), { text: 'First line\nSecond line', truncated: false });
  const prefix = 'a'.repeat(2 * 1024 * 1024 - 1);
  await fs.writeFile(file, prefix + 'é and more text');
  const partial = await readTextPreview(file);
  assert.equal(partial.text, prefix);
  assert.equal(partial.truncated, true);
});

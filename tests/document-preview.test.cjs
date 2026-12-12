const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createDocumentPreview } = require('../electron/document-preview.cjs');

test('closing Word previews cancels conversion only after the last reader leaves', async () => {
  const library = {
    asset: () => ({ ext: 'docx', size: 100 }),
    file: () => 'sample.docx',
    deleting: new Set()
  };
  let calls = 0;
  let conversion;
  const documents = createDocumentPreview({
    thumbnail: () => null,
    userData: '/unused',
    platform: 'win32',
    convert: (_file, _userData, _format, signal) => {
      calls++;
      conversion = signal;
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
  assert.equal(conversion.aborted, false);
  documents.cancel(second.token);
  assert.equal(await second.result, null);
  assert.equal(conversion.aborted, true);
  const third = open();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 2);
  documents.cancel(third.token);
  assert.equal(await third.result, null);
});

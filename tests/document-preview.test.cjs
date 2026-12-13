const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createDocumentPreview } = require('../electron/document-preview.cjs');

test('closing Word previews cancels conversion only after the last reader leaves', async t => {
  t.mock.method(fs, 'stat', async () => ({ dev: 0n, ino: 1n, size: 100n, mtimeNs: 0n, ctimeNs: 0n }));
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

test('Windows Word previews survive a restart, regenerate after edits, and leave with permanent deletion', async t => {
  const { Library } = require('../electron/library.cjs');
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'canvas-word-preview-test-'));
  const root = path.join(directory, 'Library');
  let library = new Library(root);
  t.after(async () => {
    library?.close();
    await fs.rm(directory, { recursive: true, force: true });
  });
  const file = path.join(directory, 'sample.docx');
  await fs.writeFile(file, 'original');
  const { imported: id } = await library.importFile(file);
  const stored = library.file(id);
  const cache = path.join(root, 'thumbnails', id + '.word-preview.cache');
  let conversions = 0;
  const pdf = value => ({ kind: 'pdf', bytes: Buffer.from('%PDF-1.7\n' + value + '\n%%EOF\n') });
  const start = () => createDocumentPreview({
    thumbnail: () => assert.fail('Full pages should take precedence over thumbnail artwork'),
    userData: directory,
    platform: 'win32',
    convert: async (source, _userData, format) => {
      assert.equal(format, 'pdf');
      conversions++;
      return pdf(await fs.readFile(source, 'utf8')).bytes;
    }
  });
  let documents = start();
  assert.deepEqual(await documents.preview(library, id), pdf('original'));
  assert.deepEqual(await documents.preview(library, id), pdf('original'));
  assert.ok((await fs.stat(cache)).size > 65);
  library.close();
  library = new Library(root);
  documents = start();
  assert.deepEqual(await documents.preview(library, id), pdf('original'));
  assert.equal(conversions, 1);
  await fs.writeFile(stored, 'modified');
  await fs.utimes(stored, 100, 100);
  assert.deepEqual(await documents.preview(library, id), pdf('modified'));
  assert.equal(conversions, 2);

  await fs.writeFile(cache, 'corrupt cache');
  documents = start();
  assert.deepEqual(await documents.preview(library, id), pdf('modified'));
  assert.equal(conversions, 3);
  library.update(id, { trash: true });
  await library.permanentDelete([id], { beforeRemove: () => documents.drainCacheWrites(library) });
  await assert.rejects(fs.stat(cache), { code: 'ENOENT' });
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

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../chrome-extension/collection-filter.js'), 'utf8');
const append = vm.runInNewContext(source + '\nappendCollectedMedia');

test('collector merges repeated scans once per URL and preserves page metadata', () => {
  const record = { mode: 'images', base: { pageTitle: 'Gallery' }, items: [{ mediaUrl: 'a' }] };
  const batch = ['a', 'b', 'b'].map(mediaUrl => ({ kind: 'image', mediaUrl }));
  batch.push({ kind: 'video', mediaUrl: 'c' }, { kind: 'image', dataUrl: 'data:image/png,1' });
  assert.equal(append(record, batch), true);
  assert.equal(append(record, batch), false);
  assert.equal(record.items.length, 3);
  assert.equal(record.items[1].pageTitle, 'Gallery');
  assert.equal(record.items[2].dataUrl, 'data:image/png,1');
});

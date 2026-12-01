const { test } = require('node:test');
const assert = require('node:assert/strict');

const { SpatialIndex, intersects } = require('../src/canvas-model.js');
const { isPublicAddress } = require('../electron/public-fetch.cjs');
const { compareVersions, parseChecksums, releaseAssets } = require('../electron/updater.cjs');
const { analyzePage } = require('../electron/smart-page.cjs');
const Layout = require('../src/layout.js');

test('the canvas spatial index answers exactly like a linear scan', () => {
  let seed = 0x4ca89f75;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const make = (id, x, y, width, height, z) => ({ id, z, data: { x, y, width, height } });
  for (let trial = 0; trial < 120; trial += 1) {
    const items = [make('large', -5000, -5000, 10000, 10000, 0)];
    const count = 1 + Math.floor(random() * 40);
    for (let index = 0; index < count; index += 1) {
      items.push(make('i' + index, random() * 3000 - 1500, random() * 3000 - 1500, random() * 250 + 1, random() * 250 + 1, index));
    }
    const index = new SpatialIndex(items, 1024);
    index.remove(items.pop().id);
    const moved = make('large', -1024, 0, 1024, trial % 2 === 0 ? 40000 : 1024, 1);
    index.update(moved);
    items[0] = moved;
    const rects = [{ x: 0, y: 1024, width: 0, height: 0 }, { x: -2000, y: -2000, width: 80000, height: 80000 }];
    for (let query = 0; query < 12; query += 1) {
      rects.push({ x: random() * 3000 - 1500, y: random() * 3000 - 1500, width: random() * 600, height: random() * 600 });
    }
    for (const rect of rects) {
      const found = index.query(rect).map(item => item.id);
      const expected = new Set(items.filter(item => intersects(item.data, rect)).map(item => item.id));
      assert.equal(found.length, expected.size, 'index returned a different number of items than a linear scan');
      assert.deepEqual(new Set(found), expected, `trial ${trial}, query ${JSON.stringify(rect)}`);
    }
  }
});

test('hit testing returns the topmost item', () => {
  const index = new SpatialIndex([
    { id: 'under', z: 1, data: { x: 0, y: 0, width: 100, height: 100 } },
    { id: 'over', z: 9, data: { x: 0, y: 0, width: 100, height: 100 } }
  ], 1024);
  assert.equal(index.hit(50, 50).id, 'over');
  assert.equal(index.hit(500, 500), null);
});

test('the automatic-preview guard refuses every private and reserved address', () => {
  const blocked = [
    '0.0.0.0', '10.0.0.1', '127.0.0.1', '127.255.255.255', '169.254.169.254',
    '172.16.0.1', '172.31.255.255', '192.168.1.1', '100.64.0.1', '100.127.255.255',
    '224.0.0.1', '255.255.255.255', '198.18.0.1', '198.19.255.255', '192.0.0.1',
    '192.0.2.1', '198.51.100.1', '203.0.113.1', '192.88.99.1',
    '::1', '::', 'fe80::1', 'fc00::1', 'fd00::1', 'ff00::1', '2001:db8::1', '2002::1', '3fff::1'
  ];
  for (const address of blocked) assert.equal(isPublicAddress(address), false, `${address} must not be fetchable`);
  const allowed = ['8.8.8.8', '1.1.1.1', '93.184.216.34', '172.32.0.1', '100.63.255.255', '100.128.0.1', '2606:4700:4700::1111'];
  for (const address of allowed) assert.equal(isPublicAddress(address), true, `${address} must be fetchable`);
});

test('version comparison orders numbers, not strings', () => {
  assert.equal(compareVersions('1.1.11', '1.1.9'), 1);
  assert.equal(compareVersions('1.1.9', '1.1.11'), -1);
  assert.equal(compareVersions('1.0.0', '1.0.0'), 0);
  assert.equal(compareVersions('v1.2.3', '1.2.3'), 0);
  assert.equal(compareVersions('2', '1.9.9'), 1);
  assert.equal(compareVersions('', '1'), -1);
});

test('checksum parsing accepts the real formats and ignores junk', () => {
  const digest = 'a'.repeat(64);
  assert.equal(parseChecksums(`${digest}  Canvas Pro.dmg`).get('Canvas Pro.dmg'), digest);
  assert.equal(parseChecksums(`${digest.toUpperCase()} *Canvas Pro.dmg\r\n`).get('Canvas Pro.dmg'), digest);
  assert.equal(parseChecksums('not a checksum').size, 0);
  assert.equal(parseChecksums('').size, 0);
});

test('release selection prefers the Apple Silicon disk image', () => {
  const release = { assets: [
    { name: 'Canvas Pro-1.2.0-x64.dmg' },
    { name: 'Canvas Pro-1.2.0-arm64.dmg' },
    { name: 'SHA256SUMS.txt' },
    { name: 'update.sig' }
  ] };
  const picked = releaseAssets(release);
  assert.match(picked.dmg.name, /arm64/);
  assert.match(picked.sums.name, /SHA256SUMS/);
  assert.match(picked.sig.name, /update\.sig/);
  assert.deepEqual(releaseAssets({}), { dmg: undefined, sums: undefined, sig: undefined });
});

test('the gallery layout survives missing and nonsensical aspect ratios', () => {
  for (const mode of ['masonry', 'waterfall', 'justified']) {
    for (const ratio of [undefined, null, NaN, 0, -2, Infinity, Number.MIN_VALUE, 1e-305]) {
      const layout = Layout.createLayout(mode, [{ id: 'a', aspectRatio: ratio }, { id: 'b', aspectRatio: 99999 }], 900);
      assert.ok(Number.isFinite(layout.height), `${mode}, ratio ${ratio} produced total height ${layout.height}`);
      for (const { width, surfaceHeight } of layout.positions) {
        assert.ok(Number.isFinite(width) && width > 0, `${mode}, ratio ${ratio} produced width ${width}`);
        assert.ok(Number.isFinite(surfaceHeight) && surfaceHeight > 0, `${mode}, ratio ${ratio} produced height ${surfaceHeight}`);
      }
    }
  }
  assert.equal(Layout.createLayout('masonry', [], 1000, 230).positions.length, 0);
});

test('recipe sections preserve the order of every leaf under nested encodings', () => {
  const steps = ['Chop the onion.', 'Add the oil.', 'Stir.', 'Serve.'];
  for (const separator of ['\n', '\r\n']) {
    for (const first of ['itemListElement', 'steps']) {
      for (const second of ['itemListElement', 'steps']) {
        for (let split = 1; split < steps.length; split++) {
          const section = { '@type': 'HowToSection', name: 'Section', [first]: [
            { '@type': 'HowToStep', text: steps.slice(0, split).join(separator) },
            { [second]: [steps.slice(split).map(name => ({ name }))] }
          ] };
          const recipe = { '@type': 'Recipe', name: 'Fixture', recipeInstructions: [section] };
          const html = `<script type="application/ld+json">${JSON.stringify(recipe)}</script>`;
          assert.deepEqual(analyzePage(html, 'https://example.com/recipe').details.instructions, steps);
        }
      }
    }
  }
});

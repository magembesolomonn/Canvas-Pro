const {test}=require('node:test'),assert=require('node:assert/strict');
const {DEFAULT_DISTANCE,distance,bands,signature,token}=require('../electron/perceptual-hash.cjs');

test('fingerprint distance counts differing bits',()=>{
  assert.equal(distance('0f0f0f0f0f0f0f0f','0f0f0f0f0f0f0f0f'),0);
  assert.equal(distance('0f0f0f0f0f0f0f0f','0f0f0f0f0f0f0f0e'),1);
  assert.equal(distance('0000000000000000','ffffffffffffffff'),64);
  assert.equal(DEFAULT_DISTANCE,6);
});

test('malformed fingerprints are never mistaken for copies',()=>{
  assert.equal(distance('',''),64);
  assert.equal(distance('abc','abc'),64);
  assert.equal(distance(null,undefined),64);
  assert.equal(distance(null,'0f0f0f0f0f0f0f0f'),64);
  assert.equal(distance('0f0f0f0f0f0f0f0f',undefined),64);
  assert.equal(distance('zzzzzzzzzzzzzzzz','zzzzzzzzzzzzzzzz'),64);
});

test('the number of matching bands is bounded below by eight minus the Hamming distance', () => {
  const hex = value => value.toString(16).padStart(16, '0');
  const base = 0x0123456789abcdefn;
  const baseBands = bands(hex(base));
  const shared = other => bands(hex(other)).filter((band, index) => band === baseBands[index]).length;
  for (let bit = 0; bit < 64; bit++) assert.equal(shared(base ^ (1n << BigInt(bit))), 7);
  for (let mask = 0; mask < 256; mask++) {
    let other = base, flipped = 0;
    for (let band = 0; band < 8; band++) {
      if (!(mask & (1 << band))) continue;
      other ^= 1n << BigInt(band * 8);
      flipped++;
    }
    assert.equal(distance(hex(base), hex(other)), flipped);
    assert.equal(shared(other), 8 - flipped);
    if (flipped <= DEFAULT_DISTANCE) assert.ok(shared(other) >= 2);
  }
});

test('a group token ignores order and duplicates but changes with membership',()=>{
  assert.equal(signature(['b','a','a']),'a:b');
  assert.equal(token(['b','a']),token(['a','b','a']));
  assert.notEqual(token(['a','b']),token(['a','b','c']));
  assert.match(token(['a','b']),/^[0-9a-f]{32}$/);
});

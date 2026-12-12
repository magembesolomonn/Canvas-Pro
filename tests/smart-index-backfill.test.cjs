const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Library } = require('../electron/library.cjs');
const { SmartIndex } = require('../electron/smart-index.cjs');

test('model backfill preserves other models and rolls back incomplete replacements', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'canvas-model-backfill-'));
  const library = new Library(path.join(root, 'Library'));
  const index = new SmartIndex({ library, testMode: true, textEncoder: async () => Array(512).fill(0.5) });
  try {
    const file = path.join(root, 'Saved document.txt');
    await fs.writeFile(file, 'Saved document contents');
    const { imported: id } = await library.importFile(file);
    index.queue.clear();
    library.db.prepare("INSERT INTO asset_analysis(id,text,version) VALUES(?, ?, 1) ON CONFLICT(id) DO UPDATE SET text=excluded.text,version=1").run(id, 'Indexed contents');
    library.db.prepare("INSERT INTO asset_chunks VALUES(?,0,?,'another-model')").run(id, Buffer.alloc(2048));
    index.paused = false;
    await index.pump();
    const rows = () => library.db.prepare('SELECT model,chunk,hex(vector) AS vector FROM asset_chunks WHERE id=? ORDER BY model,chunk').all(id);
    const before = rows();
    assert.equal(before.length, 2);
    assert.ok(before.some(row => row.model === 'another-model'));
    library.db.exec("CREATE TRIGGER reject_second_chunk BEFORE INSERT ON asset_chunks WHEN new.chunk=1 BEGIN SELECT RAISE(ABORT,'failed chunk'); END;");
    assert.throws(() => index.putChunks(id, [[0.2], [0.4]]), /failed chunk/);
    assert.deepEqual(rows(), before);
  } finally {
    await index.close();
    library.close();
    await fs.rm(root, { recursive: true, force: true });
  }
});

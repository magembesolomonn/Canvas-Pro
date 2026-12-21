const fs = require('node:fs');
const path = require('node:path');

const ASSET_ID = /^[a-f0-9-]{36}$/;

function createOriginalsWatch({ library, onChange = () => {}, debounce = 90 }) {
  const directory = path.join(library.root, 'originals');
  const pending = new Set();
  let watcher = null;
  let timer = null;
  let closed = false;
  let rescan = false;
  let checkedMtime = null;
  try { checkedMtime = fs.statSync(directory).mtimeMs; } catch { }
  const fallback = setInterval(async () => {
    if (closed || timer) return;
    const stat = await fs.promises.stat(directory).catch(() => null);
    if (stat && stat.mtimeMs !== checkedMtime && !timer) schedule();
  }, 1500);
  fallback.unref();

  function originalPath(stored) {
    return path.join(library.root, stored);
  }

  function report(ids) {
    if (closed || !ids.length) return;
    try { onChange([...new Set(ids)]); } catch {  }
  }

  function apply(id) {
    if (closed || library.deleting.has(id)) return false;
    let row;
    try { row = library.db.prepare('SELECT stored,trash,missing FROM assets WHERE id=?').get(id); } catch { return false; }
    if (!row) return false;
    try {
      fs.accessSync(originalPath(row.stored), fs.constants.F_OK);
    } catch (error) {
      if (error.code !== 'ENOENT' || row.trash || row.missing) return false;
      return fs.existsSync(directory) && library.markMissing(id);
    }
    return row.missing && library.markPresent(id);
  }

  function flush() {
    timer = null;
    try { checkedMtime = fs.statSync(directory).mtimeMs; } catch { return; }
    const ids = [...pending];
    pending.clear();
    if (rescan) {
      rescan = false;
      scan().catch(error => console.error('Could not check library originals:', error.message));
    } else {
      report(ids.filter(apply));
    }
  }

  function schedule(id) {
    if (closed) return;
    if (id) pending.add(id);
    else rescan = true;
    if (!timer) timer = setTimeout(flush, debounce);
  }

  async function scan() {
    if (closed) return [];
    try { await fs.promises.access(directory); } catch { return []; }
    if (closed) return [];
    let rows;
    try { rows = library.db.prepare('SELECT id,stored,missing FROM assets WHERE trash=0 OR missing=1').all(); }
    catch { return []; }
    const changed = [];
    const batchSize = 250;
    for (let i = 0; i < rows.length; i += batchSize) {
      if (closed) break;
      const batch = rows.slice(i, i + batchSize);
      const present = [], missing = [];
      await Promise.all(batch.map(async row => {
        if (closed || library.deleting.has(row.id)) return;
        try {
          await fs.promises.access(originalPath(row.stored));
          if (row.missing) present.push(row.id);
        } catch (error) {
          if (error.code === 'ENOENT' && !row.missing) missing.push(row.id);
        }
      }));
      if (missing.length) {
        try { await fs.promises.access(directory); } catch { break; }
      }
      if (closed) break;
      if (present.length || missing.length) changed.push(...library.applyPresence(present, missing));
      if (i + batchSize < rows.length) await new Promise(resolve => setImmediate(resolve));
    }
    report(changed);
    return changed;
  }

  try {
    watcher = fs.watch(directory, { persistent: false }, (event, filename) => {
      if (!filename) return schedule();
      const id = String(filename).split('.')[0];
      if (ASSET_ID.test(id)) schedule(id);
    });
    watcher.on('error', () => {
      watcher?.close();
      watcher = null;
      schedule();
    });
  } catch {  }

  return {
    scan,
    close() {
      closed = true;
      clearInterval(fallback);
      if (timer) clearTimeout(timer);
      timer = null;
      try { watcher?.close(); } catch {  }
      watcher = null;
    },
    get watching() { return !!watcher; },
  };
}

module.exports = { createOriginalsWatch };

const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { managedPath } = require('./deletion.cjs');

const assetName = /^[a-f0-9-]{36}$/;
const cacheName = /^([a-f0-9-]{36})\.word-preview\.cache$/;
const temporaryName = /^([a-f0-9-]{36})\.word-preview\.[a-f0-9-]{36}\.part$/;
const maxPdfBytes = 32 * 1024 * 1024;
const maxCacheBytes = 256 * 1024 * 1024;
const maxCacheEntries = 128;
const headerBytes = 65;

function cacheFile(library, id) {
  if (!assetName.test(id)) return null;
  try { return managedPath(library, path.join('thumbnails', id + '.word-preview.cache')); }
  catch { return null; }
}

function previewSignature(sourceKey) {
  const { converterPackage } = require('./windows-document.cjs');
  return createHash('sha256').update('word-preview-v1\0').update(converterPackage.sha256).update('\0').update(sourceKey).digest('hex') + '\n';
}

function isPdf(bytes) {
  return bytes.byteLength <= maxPdfBytes && bytes.subarray(0, 5).toString() === '%PDF-' && bytes.subarray(-1024).includes('%%EOF');
}

async function prune(library, directory) {
  const entries = [];
  let size = 0;
  for (const item of await fs.readdir(directory, { withFileTypes: true })) {
    if (!item.isFile()) continue;
    const match = cacheName.exec(item.name) || temporaryName.exec(item.name);
    if (!match || library.deleting.has(match[1])) continue;
    const file = path.join(directory, item.name);
    const stat = await fs.lstat(file).catch(() => null);
    if (!stat?.isFile()) continue;
    if (temporaryName.test(item.name)) {
      if (Date.now() - stat.mtimeMs > 86400000 && !library.deleting.has(match[1]))
        await fs.rm(file, { force: true }).catch(() => {});
      continue;
    }
    entries.push({ id: match[1], file, size: stat.size, time: stat.mtimeMs });
    size += stat.size;
  }
  entries.sort((a, b) => a.time - b.time);
  let count = entries.length;
  for (const entry of entries) {
    if (count <= maxCacheEntries && size <= maxCacheBytes) break;
    if (library.deleting.has(entry.id)) continue;
    try {
      await fs.rm(entry.file, { force: true });
      count--;
      size -= entry.size;
    } catch {}
  }
}

function createWordPreviewCache() {
  const writes = new WeakMap();

  return {
    async read(library, id, key, signal) {
      const file = cacheFile(library, id);
      if (!file) return null;
      try {
        const stat = await fs.lstat(file);
        if (!stat.isFile() || stat.size <= headerBytes || stat.size > maxPdfBytes + headerBytes) return null;
        const fingerprint = previewSignature(key);
        const cached = await fs.readFile(file, { signal });
        const pdf = cached.subarray(headerBytes);
        if (cached.subarray(0, headerBytes).toString() !== fingerprint || !isPdf(pdf)) return null;
        const now = new Date();
        await fs.utimes(file, now, now).catch(() => {});
        return pdf;
      } catch { return null; }
    },
    write(library, id, key, bytes, signal, isCurrent) {
      if (!isPdf(bytes) || library.deleting.has(id)) return;
      const file = cacheFile(library, id);
      if (!file) return;
      const directory = path.dirname(file);
      const previous = writes.get(library) || Promise.resolve();
      const pending = previous.then(async () => {
        if (signal.aborted || library.deleting.has(id)) return;
        const temp = path.join(directory, id + '.word-preview.' + randomUUID() + '.part');
        try {
          const data = Buffer.concat([Buffer.from(previewSignature(key)), bytes]);
          await fs.writeFile(temp, data, { flag: 'wx', mode: 0o600, signal });
          if (!await isCurrent()) return;
          if (signal.aborted || library.deleting.has(id)) return;
          await fs.rename(temp, file);
          await prune(library, directory);
        } finally {
          await fs.rm(temp, { force: true }).catch(() => {});
        }
      }).catch(() => {}).finally(() => {
        if (writes.get(library) === pending) writes.delete(library);
      });
      writes.set(library, pending);
      return pending;
    },
    drain(library) { return writes.get(library); }
  };
}

module.exports = { createWordPreviewCache };

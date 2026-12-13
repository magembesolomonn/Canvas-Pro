const fs = require('node:fs/promises');
const path = require('node:path');
const run = require('node:util').promisify(require('node:child_process').execFile);
const { fileResponse } = require('./file-response.cjs');
const { sharedWork } = require('./shared-work.cjs');
const { createWordPreviewCache } = require('./word-preview-cache.cjs');

const viewerFiles = {
  '/': ['src/word-preview.html', 'text/html'],
  '/word-preview.css': ['src/word-preview.css', 'text/css'],
  '/word-preview.js': ['src/word-preview.js', 'text/javascript'],
  '/docx-preview.js': ['node_modules/docx-preview/dist/docx-preview.min.js', 'text/javascript'],
  '/jszip.js': ['node_modules/jszip/dist/jszip.min.js', 'text/javascript']
};

async function wordViewerResource(pathname) {
  if (!Object.hasOwn(viewerFiles, pathname)) return new Response(null, { status: 404 });
  const [file, type] = viewerFiles[pathname];
  return new Response(await fs.readFile(path.join(__dirname, '..', file)), {
    headers: { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' }
  });
}

async function documentRevision(file) {
  const { dev, ino, size, mtimeNs, ctimeNs } = await fs.stat(file, { bigint: true });
  return `${dev}:${ino}:${size}:${mtimeNs}:${ctimeNs}`;
}

function createDocumentPreview({
  thumbnail, userData, platform = process.platform,
  nativePreview = (...args) => require('./mac-word-preview.cjs').renderMacWordPreview(...args),
  convert = (...args) => require('./windows-document.cjs').convert(...args)
}) {
  const previews = sharedWork();
  const requests = new Map();
  const wordPdfs = new Map();
  const wordPreviewCache = createWordPreviewCache();
  const wordPdfLimit = 64 * 1024 * 1024;
  let wordPdfBytes = 0;

  function rememberWordPdf(key, bytes) {
    wordPdfs.set(key, bytes);
    wordPdfBytes += bytes.byteLength;
    while (wordPdfBytes > wordPdfLimit || wordPdfs.size > 64) {
      const oldest = wordPdfs.keys().next().value;
      wordPdfBytes -= wordPdfs.get(oldest).byteLength;
      wordPdfs.delete(oldest);
    }
  }

  const service = {
    async pdf(library, id, request) {
      const { ext } = library.asset(id);
      if (ext !== 'ai') return new Response(null, { status: 415 });
      const file = library.file(id);
      const handle = await fs.open(file);
      try {
        const header = Buffer.alloc(5);
        await handle.read(header);
        if (header.toString() !== '%PDF-') return new Response(null, { status: 415 });
      } finally { await handle.close(); }
      const response = await fileResponse(file, request);
      response.headers.set('Content-Type', 'application/pdf');
      return response;
    },
    async preview(library, id, signal) {
      const { ext, size } = library.asset(id);
      if (size > 100 * 1024 * 1024 || library.deleting.has(id)) return null;
      const file = library.file(id);
      let revision = null;
      if (platform === 'win32' && ext === 'docx') {
        signal?.throwIfAborted();
        revision = await documentRevision(file);
        signal?.throwIfAborted();
        if (library.deleting.has(id)) return null;
      }
      const key = revision === null ? file : JSON.stringify([file, revision]);
      if (revision !== null) {
        const cached = wordPdfs.get(key);
        if (cached) {
          wordPdfs.delete(key);
          wordPdfs.set(key, cached);
          return { kind: 'pdf', bytes: cached };
        }
      }
      return previews(key, async lifetime => {
        if (platform === 'win32' && ['xls','ppt'].includes(ext)) {
          return { kind: 'pdf', bytes: await convert(file, userData, 'pdf', lifetime) };
        }
        if (['doc','rtf','odt'].includes(ext)) {
          if ((await fs.stat(file)).size > 100 * 1024 * 1024) return null;
          if (platform === 'win32') return { kind: 'docx', bytes: await convert(file, userData, 'docx', lifetime) };
          const { stdout } = await run('/usr/bin/textutil', ['-format',ext,'-convert','docx','-stdout','-strip','-noload','-nostore','--',file], {
            signal: lifetime, timeout: 20000, maxBuffer: 32 * 1024 * 1024, encoding: 'buffer'
          });
          return { kind: 'docx', bytes: stdout };
        }
        if (ext !== 'docx') return null;
        if (platform === 'darwin' && size <= 32 * 1024 * 1024) {
          const document = await nativePreview(file, lifetime).catch(() => null);
          lifetime.throwIfAborted();
          if (document?.html) return { kind: 'system', document };
        }
        if (platform === 'win32') {
          try {
            const cached = await wordPreviewCache.read(library, id, key, lifetime);
            lifetime.throwIfAborted();
            if (library.deleting.has(id)) return null;
            if (cached) {
              if (await documentRevision(file) !== revision) return null;
              lifetime.throwIfAborted();
              if (library.deleting.has(id)) return null;
              rememberWordPdf(key, cached);
              return { kind: 'pdf', bytes: cached };
            }
            const bytes = await convert(file, userData, 'pdf', lifetime);
            const isCurrent = async () => await documentRevision(file) === revision;
            const unchanged = await isCurrent();
            lifetime.throwIfAborted();
            if (!unchanged || library.deleting.has(id)) return null;
            await wordPreviewCache.write(library, id, key, bytes, lifetime, isCurrent);
            lifetime.throwIfAborted();
            if (library.deleting.has(id)) return null;
            rememberWordPdf(key, bytes);
            return { kind: 'pdf', bytes };
          } catch {
            lifetime.throwIfAborted();
          }
        }
        const image = await thumbnail(library, id);
        lifetime.throwIfAborted();
        if (image) return { kind: 'image', bytes: await fs.readFile(image, { signal: lifetime }) };
        return null;
      }, signal);
    },
    async request(library, id, token) {
      if (typeof token !== 'string' || !/^[a-f0-9-]{36}$/.test(token) || requests.has(token)) return null;
      const controller = new AbortController();
      requests.set(token, controller);
      try { return await service.preview(library, id, controller.signal); }
      catch (error) {
        if (!controller.signal.aborted) throw error;
        return null;
      } finally { requests.delete(token); }
    },
    cancel(token) {
      requests.get(token)?.abort();
    },
    drainCacheWrites: wordPreviewCache.drain
  };
  return service;
}

module.exports = { createDocumentPreview, wordViewerResource };

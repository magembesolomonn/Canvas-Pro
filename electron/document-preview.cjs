const fs = require('node:fs/promises');
const path = require('node:path');
const run = require('node:util').promisify(require('node:child_process').execFile);
const { fileResponse } = require('./file-response.cjs');
const { sharedWork } = require('./shared-work.cjs');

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

function createDocumentPreview({
  thumbnail, userData, platform = process.platform,
  nativePreview = (...args) => require('./mac-word-preview.cjs').renderMacWordPreview(...args),
  convert = (...args) => require('./windows-document.cjs').convert(...args)
}) {
  const previews = sharedWork();
  const requests = new Map();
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
    preview(library, id, signal) {
      const { ext, size } = library.asset(id);
      if (size > 100 * 1024 * 1024 || library.deleting.has(id)) return null;
      const file = library.file(id);
      return previews(file, async lifetime => {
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
        const image = await thumbnail(library, id);
        lifetime.throwIfAborted();
        if (image) return { kind: 'image', bytes: await fs.readFile(image, { signal: lifetime }) };
        if (platform !== 'win32') return null;
        const bytes = await convert(file, userData, 'pdf', lifetime);
        return { kind: 'pdf', bytes };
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
    }
  };
  return service;
}

module.exports = { createDocumentPreview, wordViewerResource };

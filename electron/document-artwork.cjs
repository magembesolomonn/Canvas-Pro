const fs = require('node:fs');
const path = require('node:path').posix;
const { parentPort, workerData } = require('node:worker_threads');
const { readPsd, initializeCanvas } = require('ag-psd');
const { unzipSync } = require('fflate');
const { DOMParser } = require('linkedom');

function archiveArtwork(bytes, extension) {
  const entries = new Map();
  unzipSync(bytes, { filter(entry) { entries.set(entry.name, entry.originalSize); return false; } });
  const extract = name => {
    const size = entries.get(name);
    if (!size || size > 12 * 1024 * 1024) return null;
    return unzipSync(bytes, { filter: entry => entry.name === name })[name];
  };
  if (extension !== 'epub') {
    for (const name of ['docProps/thumbnail.jpeg', 'docProps/thumbnail.jpg', 'docProps/thumbnail.png']) {
      const image = extract(name);
      if (image) return image;
    }
    return null;
  }
  const xml = name => {
    const value = extract(name);
    return value && new DOMParser().parseFromString(Buffer.from(value).toString(), 'application/xml');
  };
  const packagePath = xml('META-INF/container.xml')?.querySelector('rootfile')?.getAttribute('full-path');
  if (!packagePath) return null;
  const manifest = xml(packagePath);
  const legacy = manifest?.querySelector('meta[name="cover"]')?.getAttribute('content');
  const items = [...(manifest?.querySelectorAll('manifest item') || [])];
  const cover = items.find(item => (item.getAttribute('properties') || '').split(/\s+/).includes('cover-image'))
    || items.find(item => legacy && item.getAttribute('id') === legacy);
  const href = cover?.getAttribute('href');
  if (!href || !/\.(png|jpe?g|webp|gif|avif)$/i.test(href)) return null;
  return extract(path.normalize(path.join(path.dirname(packagePath), decodeURIComponent(href))));
}

function photoshopArtwork(bytes) {
  if (bytes.length < 26 || bytes.toString('ascii', 0, 4) !== '8BPS') return null;
  const width = bytes.readUInt32BE(18), height = bytes.readUInt32BE(14);
  if (!width || !height || width * height > 24_000_000 || bytes.readUInt16BE(12) > 8) return null;
  initializeCanvas(undefined, (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w*h*4) }));
  const { imageData } = readPsd(bytes, {
    skipLayerImageData: true, skipThumbnail: true, skipLinkedFilesData: true, useImageData: true
  });
  if (!(imageData?.data instanceof Uint8ClampedArray)) return null;
  const { data } = imageData;
  for (let i = 0; i < data.length; i += 4) {
    const red = data[i];
    data[i] = data[i+2];
    data[i+2] = red;
    const alpha = data[i+3] / 255;
    data[i] *= alpha;
    data[i+1] *= alpha;
    data[i+2] *= alpha;
  }
  return { width, height, bitmap: data };
}

try {
  const { file, extension } = workerData;
  if (fs.statSync(file).size > 150 * 1024 * 1024) throw Error('Document exceeds artwork limit.');
  const bytes = fs.readFileSync(file);
  const result = /^(psd|psb)$/.test(extension) ? photoshopArtwork(bytes) : archiveArtwork(bytes, extension);
  parentPort.postMessage(result, result?.bitmap ? [result.bitmap.buffer] : []);
} catch {
  parentPort.postMessage(null);
}

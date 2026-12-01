const fs = require('node:fs');
const crypto = require('node:crypto');

const HASHED_EXTENSIONS = ['jpg', 'jpeg', 'jfif', 'jpe', 'png', 'webp', 'gif', 'avif', 'heic', 'heif', 'tiff', 'tif', 'bmp'];
const HASHED_SQL = HASHED_EXTENSIONS.map(ext => `'${ext}'`).join(',');
const DEFAULT_DISTANCE = 6;
const MAX_BYTES = 96 * 1024 * 1024;

function luminance(bmp, index, alpha) {
  const blue = bmp[index], green = bmp[index + 1], red = bmp[index + 2];
  const value = 0.114 * blue + 0.587 * green + 0.299 * red;
  return alpha >= 255 ? value : value + 255 * (1 - alpha / 255);
}

function hashFile(nativeImage, file) {
  try {
    if (fs.statSync(file).size > MAX_BYTES) return '';
    const image = nativeImage.createFromPath(file);
    if (image.isEmpty()) return '';
    const small = image.resize({ width: 9, height: 8, quality: 'good' });
    const { width, height } = small.getSize();
    if (width < 9 || height < 8) return '';
    const bmp = small.toBitmap();
    let hex = '', nibble = 0, bits = 0, previous = null;
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 9; x++) {
        const index = (y * width + x) * 4;
        const value = luminance(bmp, index, bmp[index + 3]);
        if (x > 0) {
          nibble = (nibble << 1) | (value > previous ? 1 : 0);
          if (++bits === 4) { hex += nibble.toString(16); nibble = 0; bits = 0; }
        }
        previous = value;
      }
    }
    return hex.length === 16 ? hex : '';
  } catch {
    return '';
  }
}

function validFingerprint(value) {
  return typeof value === 'string' && /^[0-9a-f]{16}$/.test(value);
}

function distance(a, b) {
  if (!validFingerprint(a) || !validFingerprint(b)) return 64;
  let value = BigInt('0x' + a) ^ BigInt('0x' + b);
  let bits = 0;
  while (value) { value &= value - 1n; bits++; }
  return bits;
}

function bands(hash) {
  if (!validFingerprint(hash)) return [];
  return Array.from({ length: 8 }, (_, index) => (index << 8) | parseInt(hash.slice(index * 2, index * 2 + 2), 16));
}

function signature(ids) {
  return [...new Set(ids.map(String))].sort().join(':');
}

function token(ids) {
  return crypto.createHash('sha256').update(signature(ids)).digest('hex').slice(0, 32);
}

module.exports = { HASHED_SQL, DEFAULT_DISTANCE, hashFile, distance, bands, signature, token };

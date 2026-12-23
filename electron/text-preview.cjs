const fs = require('node:fs/promises');

const maxPreviewBytes = 2 * 1024 * 1024;

async function readTextPreview(file,signal) {
 signal?.throwIfAborted();
 const handle = await fs.open(file,'r');
 try {
  const bytes = Buffer.allocUnsafe(maxPreviewBytes + 1);
  let length = 0;
  while (length < bytes.length) {
   signal?.throwIfAborted();
   const { bytesRead } = await handle.read(bytes,length,bytes.length-length,length);
   if (!bytesRead) break;
   length += bytesRead;
  }
  signal?.throwIfAborted();
  const truncated = length > maxPreviewBytes;
  const data = bytes.subarray(0,Math.min(length,maxPreviewBytes));
  const encoding = data[0] === 0xff && data[1] === 0xfe ? 'utf-16le'
   : data[0] === 0xfe && data[1] === 0xff ? 'utf-16be' : 'utf-8';
  return { text:new TextDecoder(encoding).decode(data,{stream:truncated}),truncated };
 } finally {
  await handle.close();
 }
}

module.exports = { readTextPreview };

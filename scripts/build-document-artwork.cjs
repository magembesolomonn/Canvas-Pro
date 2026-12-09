const path = require('node:path');
require('esbuild').buildSync({
  entryPoints: [path.join(__dirname, '../electron/document-artwork.cjs')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: path.resolve(process.argv[2], 'document-artwork.cjs'),
  external: ['canvas']
});

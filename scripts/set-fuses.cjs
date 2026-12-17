const fs = require('node:fs');
const path = require('node:path');
const { flipFuses, FuseV1Options, FuseVersion } = require('@electron/fuses');

if (process.platform !== 'darwin') throw new Error('This script targets the macOS Electron binary.');
const root = path.resolve(__dirname, '..');
const binary = path.join(root, 'dist/Canvas Pro.app/Contents/MacOS/Electron');
if (!fs.existsSync(binary)) throw new Error('Stage the macOS app with npm run build:mac first.');

flipFuses(binary, {
  version: FuseVersion.V1,
  [FuseV1Options.RunAsNode]: true,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
  [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: false,
  [FuseV1Options.OnlyLoadAppFromAsar]: false
}).then(() => {
  console.log('Electron fuses configured (RunAsNode kept for native messaging).');
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});

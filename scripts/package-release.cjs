const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
if (process.platform !== 'darwin') throw new Error('Package this release on macOS.');
const root = path.resolve(__dirname, '..');
const stageOnly = process.argv.includes('--stage-only');
const updateKey = process.env.CANVAS_UPDATE_KEY || process.argv[3] || path.join(root, 'audits/update-signing.key');
if (!stageOnly && (!fs.existsSync(updateKey) || !fs.statSync(updateKey).isFile()))
  throw new Error('Update signing key not found: ' + updateKey + '. Set CANVAS_UPDATE_KEY to an Ed25519 private key path, or pass the path as the second argument, before packaging.');
const pkg = require(path.join(root, 'package.json'));
const manifest = require(path.join(root, 'chrome-extension/manifest.json'));
const bundle = path.join(root, 'dist/Canvas Pro.app');
const appSource = path.join(bundle, 'Contents/Resources/app');
if (JSON.parse(fs.readFileSync(path.join(appSource, 'package.json'))).version !== pkg.version) throw new Error('Update the dist app before packaging.');
function verifyTree(source, target) {
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name), to = path.join(target, entry.name);
    if (entry.isDirectory()) verifyTree(from, to);
    else if (entry.isFile() && (!fs.existsSync(to) || !fs.readFileSync(from).equals(fs.readFileSync(to)))) throw new Error('The dist app is stale: ' + from);
  }
}
function verifyNoExtraFiles(source, target) {
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    const from = path.join(source, entry.name), to = path.join(target, entry.name);
    if (entry.isDirectory()) {
      if (!fs.existsSync(from) || !fs.statSync(from).isDirectory())
        throw new Error('The dist app contains a file that is not in the source tree: ' + to);
      verifyNoExtraFiles(from, to);
    } else if (entry.isFile() && !fs.existsSync(from)) {
      throw new Error('The dist app contains a file that is not in the source tree: ' + to);
    }
  }
}
for (const name of ['src', 'electron', 'chrome-extension']) {
  verifyTree(path.join(root, name), path.join(appSource, name));
  verifyNoExtraFiles(path.join(root, name), path.join(appSource, name));
}
function verifyNativeHelpers() {
  const manifestPath = path.join(appSource, 'native-manifest.json');
  if (!fs.existsSync(manifestPath)) throw new Error('The dist app was built without a native manifest. Rebuild it with npm run build:mac.');
  const recorded = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  for (const [name, hashes] of Object.entries(recorded)) {
    const source = path.join(root, 'bin', name), built = path.join(appSource, 'bin', name);
    if (!hashes?.sourceHash || !hashes?.signedHash || !fs.existsSync(built))
      throw new Error('Invalid native manifest entry for ' + name + '. Rebuild the app.');
    if (sha256(source) !== hashes.sourceHash) throw new Error('The native helper changed after the dist app was built: ' + source + '. Rebuild the app.');
    if (sha256(built) !== hashes.signedHash) throw new Error('The dist app has a stale native helper: ' + name + '. Rebuild the app.');
  }
}
verifyNativeHelpers();
execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle], { stdio: 'inherit' });
for (const file of [path.join(bundle, 'Contents/MacOS/Electron'), path.join(appSource, 'bin/media-tool'), path.join(appSource, 'bin/analysis-tool'), path.join(appSource, 'bin/symbols-tool'), path.join(appSource, 'bin/window-shortcuts.node')]) {
  if (execFileSync('/usr/bin/lipo', ['-archs', file], { encoding: 'utf8' }).trim() !== 'arm64') throw new Error('Expected an Apple Silicon binary: ' + file);
}
const helperBuild=execFileSync('/usr/bin/otool',['-l',path.join(appSource,'bin/media-tool')],{encoding:'utf8'});const helperMinimum=helperBuild.match(/\bminos\s+(\d+(?:\.\d+)*)/)?.[1];if(!helperMinimum||Number(helperMinimum.split('.')[0])>13)throw new Error('Rebuild media-tool for macOS 13 before packaging.');
const release = path.join(root, 'dist/releases', pkg.version);
const dmg = path.join(release, 'Canvas-Pro-' + pkg.version + '-apple-silicon.dmg');
const zip = path.join(release, 'Canvas-Pro-Capture-' + manifest.version + '.zip');
if ([dmg, zip].some(file => fs.existsSync(file))) throw new Error('Release files already exist; move them aside before rebuilding.');
fs.mkdirSync(release, { recursive: true });
const instructions = `CANVAS PRO ${pkg.version} — MAC AND WINDOWS

App: ${pkg.version}. Extension: ${manifest.version}.
WINDOWS x64
Quit Canvas Pro and run Canvas-Pro-${pkg.version}-windows-x64.exe. Open Canvas Pro from the Start menu. The installer registers the browser connection for your Windows account.

MAC
Requires an Apple Silicon Mac (M1 or newer), macOS 13 or later.
This build is ad-hoc signed and is not notarized by Apple.

INSTALL ON MAC
1. Quit any running Canvas Pro instance.
2. Open the DMG and drag Canvas Pro.app onto Applications.
3. Eject the disk image. Open Canvas Pro from Applications.
4. If macOS blocks this build, use System Settings → Privacy & Security → Open Anyway after attempting to open it. Approve only the build you intended to install.
Apple's instructions: https://support.apple.com/en-gb/102445

LIBRARIES
A fresh account offers a default library location, a custom location, or an existing library. For a disposable test, create a new library in Documents. Existing users keep their current library automatically.
To select another library: File → New Library / Open Library, or Settings.
To back up, use Settings → Library & backups → Back up now and choose a destination outside the library. After reinstalling, copy it back and choose Open existing library. Do not import the library's internal files individually. Installing/replacing the app does not replace your library.

INSTALL THE EXTENSION
1. Open Canvas Pro → Settings → Extensions → Browser capture extension.
2. In Helium or Chrome, open chrome://extensions and enable Developer mode.
3. Click Load unpacked. Select the folder from step 1 or the extracted Capture ZIP folder containing manifest.json.
4. Open the extension popup and check that it says Connected.
If you already loaded Canvas Pro Capture from the app-managed folder, click Reload on its card.

QUICK TEST
- Import images, a video, audio and a PDF into your disposable library.
- Select files, preview with Space, navigate with arrows, and test hover playback/Loop.
- Create a canvas, drag multiple items onto it, add text, resize and reopen it.
- Capture a webpage image, screenshot and bookmark through the extension.
- Quit/reopen, then copy the closed disposable library and open the copy; verify files, tags, collections and canvas layouts.

UPDATES
Open Settings → About → Check for Updates. Automatic installation requires a signed checksum manifest. On Windows, you can also rerun the latest installer. On Mac, keep Canvas Pro in Applications. For a manual Mac update, quit Canvas Pro and replace the app in Applications. Your library stays in its current location. For an extension update, reload the app-managed extension on chrome://extensions, or replace the files in the folder you loaded from the ZIP and then click Reload.
`;
fs.writeFileSync(path.join(release, 'START HERE.txt'), instructions);
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-dmg-stage-'));
try {
  execFileSync('/usr/bin/ditto', [bundle, path.join(stage, 'Canvas Pro.app')]);
  fs.symlinkSync('/Applications', path.join(stage, 'Applications'));
  fs.writeFileSync(path.join(stage, 'START HERE.txt'), instructions);
  execFileSync('/usr/bin/hdiutil', ['create', '-volname', 'Canvas Pro ' + pkg.version, '-srcfolder', stage, '-format', 'UDZO', '-fs', 'HFS+', dmg], { stdio: 'inherit' });
} finally { fs.rmSync(stage, { recursive: true, force: true }); }
execFileSync('/usr/bin/zip', ['-q', '-X', '-r', zip, '.', '-x', '*/.DS_Store', '.DS_Store'], { cwd: path.join(root, 'chrome-extension') });
const sums = [dmg, zip].map(file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') + '  ' + path.basename(file));
const sumsFile = path.join(release, 'SHA256SUMS.txt');
fs.writeFileSync(sumsFile, sums.join('\n') + '\n');
if (stageOnly) {
  console.log('Packages staged. Finalize the checksums and update signature after adding the Windows installer.');
  process.exit(0);
}
execFileSync(process.execPath, [path.join(root, 'scripts/sign-update.cjs'), sumsFile, updateKey], { stdio: 'inherit' });
fs.copyFileSync(zip, path.join(root, 'Canvas Pro Capture.zip'));
console.log('Release ready: ' + release);

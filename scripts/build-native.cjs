const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

if (process.platform !== 'darwin') throw new Error('Build the native helpers on macOS.');

const root = path.resolve(__dirname, '..');
const moduleCache = '/private/tmp/asset-swift-module-cache';
const swiftTools = {
  media: ['native/Media.swift', 'bin/media-tool'],
  analysis: ['native/Analyze.swift', 'bin/analysis-tool'],
  text: ['native/Text.swift', 'bin/text-tool'],
  symbols: ['native/Symbols.swift', 'bin/symbols-tool', false]
};
const requested = process.argv.slice(2);
const selected = requested.length ? requested : [...Object.keys(swiftTools), 'window-shortcuts'];

for (const name of selected) {
  if (name === 'window-shortcuts') {
    const nodeRoot = process.env.npm_config_nodedir || path.dirname(path.dirname(fs.realpathSync(process.execPath)));
    const headers = path.join(nodeRoot, 'include/node');
    if (!fs.existsSync(path.join(headers, 'node_api.h'))) throw new Error('Install Node.js headers or set npm_config_nodedir to their Node.js installation directory.');
    fs.mkdirSync(path.join(root, 'bin'), { recursive: true });
    execFileSync('clang', [
      '-target', 'arm64-apple-macosx13.0', '-O2', '-fobjc-arc',
      '-bundle', '-undefined', 'dynamic_lookup', '-framework', 'AppKit',
      '-I', headers, path.join(root, 'native/WindowShortcuts.m'), '-o', path.join(root, 'bin/window-shortcuts.node')
    ], { stdio: 'inherit' });
    continue;
  }
  const tool = swiftTools[name];
  if (!tool) throw new Error(`Unknown native helper: ${name}`);
  const [source, output] = tool;
  fs.mkdirSync(path.dirname(path.join(root, output)), { recursive: true });
  fs.mkdirSync(moduleCache, { recursive: true });
  execFileSync('swiftc', [
    '-target', 'arm64-apple-macosx13.0',
    '-O',
    ...(tool[2] === false ? [] : ['-parse-as-library']),
    path.join(root, source),
    '-o', path.join(root, output),
    '-module-cache-path', moduleCache
  ], { stdio: 'inherit' });
}

console.log(`Built native helper${selected.length === 1 ? '' : 's'}: ${selected.join(', ')}`);

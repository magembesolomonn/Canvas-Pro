const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { EXPECTED_TEAM_ID, verifyUpdateSignature } = require('./update-signing.cjs');

const execFileAsync = promisify(execFile);
const RELEASE_API = 'https://api.github.com/repos/magembesolomonn/Canvas-Pro/releases/latest';
const RELEASES_API = RELEASE_API.replace(/\/latest$/, '');
const DOWNLOAD_HEADERS = {
  'User-Agent': 'Canvas-Pro',
  Accept: 'application/octet-stream'
};
const JSON_HEADERS = {
  'User-Agent': 'Canvas-Pro',
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28'
};

class UpdateError extends Error {
  constructor(message, code = 'update-failed') {
    super(message);
    this.name = 'UpdateError';
    this.code = code;
  }
}

function versionParts(value) {
  const text = String(value || '').trim().replace(/^v/i, '').split(/[+-]/)[0];
  return text.split('.').map(part => {
    const number = Number.parseInt(part, 10);
    return Number.isFinite(number) ? number : 0;
  });
}

function compareVersions(a, b) {
  const left = versionParts(a), right = versionParts(b);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const difference = (left[index] || 0) - (right[index] || 0);
    if (difference) return difference > 0 ? 1 : -1;
  }
  return 0;
}

function parseChecksums(text) {
  const sums = new Map();
  for (const line of String(text || '').split(/\r?\n/)) {
    const match = line.trim().match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
    if (match) sums.set(path.basename(match[2].trim()), match[1].toLowerCase());
  }
  return sums;
}

function releaseAssets(release, platform, version) {
  const assets = Array.isArray(release?.assets) ? release.assets : [];
  const dmg = platform === 'win32'
    ? assets.find(asset => asset.name === 'Canvas-Pro-' + version + '-windows-x64.exe')
    : assets.find(asset => /\.dmg$/i.test(asset.name || '') && /apple[-\s]?silicon|arm64/i.test(asset.name || ''))
      || assets.find(asset => /\.dmg$/i.test(asset.name || ''));
  const sums = assets.find(asset => /^SHA256SUMS\.txt$/i.test(asset.name || ''))
    || assets.find(asset => /sha256/i.test(asset.name || '') && /\.txt$/i.test(asset.name || ''));
  const sig = assets.find(asset => /^update\.sig$/i.test(asset.name || ''));
  return { dmg, sums, sig };
}

function releaseCandidate(release, platform) {
  const version = String(release?.tag_name || release?.name || '').trim().replace(/^v/i, '');
  if (release?.draft || release?.prerelease || !/^\d+(?:\.\d+)*$/.test(version)) return null;
  return { release, version, assets: releaseAssets(release, platform, version) };
}

function xmlText(value) {
  return String(value || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}

function mountPointFromPlist(text) {
  const matches = [...String(text || '').matchAll(/<key>mount-point<\/key>\s*<string>([^<]*)<\/string>/g)];
  return matches.length ? xmlText(matches[matches.length - 1][1]) : null;
}

const SWAP_SCRIPT = `#!/bin/bash
# Written by Canvas Pro. Wait for the running app to exit, then replace it.
set -u
pid=$1
target=$2
staged=$3
old=$4
log=$5
open_command=$6
exec >>"$log" 2>&1
: >"$log.started"
echo "Canvas Pro update $(date)"
for _ in $(seq 1 1500); do
  kill -0 "$pid" 2>/dev/null || break
  sleep 0.2
done
if kill -0 "$pid" 2>/dev/null; then
  echo "Canvas Pro did not quit; the update was cancelled."
  rm -rf "$staged"
  exit 1
fi
rm -rf "$old"
if ! mv "$target" "$old"; then
  echo "Could not move the current app aside."
  rm -rf "$staged"
  exit 1
fi
if ! mv "$staged" "$target"; then
  echo "Could not put the new app in place; restoring the previous app."
  mv "$old" "$target"
  exit 1
fi
"$open_command" "$target"
sleep "\${CANVAS_UPDATE_SLEEP:-5}"
rm -rf "$old"
rm -f "$0"
rm -rf "$(dirname "$0")"
`;

function defaultSpawnDetached(command, args) {
  const { spawn } = require('node:child_process');
  const child = spawn(command, args, { detached: true, stdio: 'ignore' });
  child.unref();
  return child;
}

async function fileSha256(file, signal) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file, { signal })) hash.update(chunk);
  return hash.digest('hex');
}

function waitForFile(file, timeout = 4000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const check = () => {
      if (fs.existsSync(file)) return resolve();
      if (Date.now() - started >= timeout) return reject(new UpdateError('The update helper did not start. Canvas Pro was not changed.', 'helper-failed'));
      setTimeout(check, 50);
    };
    check();
  });
}

function applicationsPath(bundle) {
  const resolved = path.resolve(bundle);
  const home = path.join(os.homedir(), 'Applications');
  return path.dirname(resolved) === '/Applications' || path.dirname(resolved) === home;
}

class Updater {
  constructor({
    currentVersion,
    appBundle,
    isPackaged = true,
    platform = process.platform,
    fetchImpl = globalThis.fetch,
    tempRoot = os.tmpdir(),
    onProgress = () => {},
    runCommand = execFileAsync,
    spawnDetached = defaultSpawnDetached,
    quit = () => {},
    openCommand = '/usr/bin/open',
    allowAnyLocation = false,
    allowUnsigned = false,
    requireSignedManifest = false,
    verifySignature = verifyUpdateSignature,
    now = Date.now
  }) {
    this.currentVersion = String(currentVersion || '0.0.0');
    this.appBundle = appBundle ? path.resolve(appBundle) : '';
    this.isPackaged = isPackaged;
    this.platform = platform;
    this.fetchImpl = fetchImpl;
    this.tempRoot = tempRoot;
    this.onProgress = onProgress;
    this.runCommand = runCommand;
    this.spawnDetached = spawnDetached;
    this.quit = quit;
    this.openCommand = openCommand;
    this.allowAnyLocation = allowAnyLocation;
    this.allowUnsigned = allowUnsigned;
    this.requireSignedManifest = (platform === 'win32' || (!!requireSignedManifest && !allowUnsigned));
    this.verifySignature = verifySignature;
    this.now = now;
    this.release = null;
    this.downloaded = null;
    this.controller = null;
    this.installing = false;
  }

  progress(value) {
    try { this.onProgress(value); } catch {}
  }

  installBlocker() {
    if (this.platform === 'win32') {
      return this.isPackaged && path.basename(this.appBundle) === 'Canvas Pro.exe' && fs.existsSync(this.appBundle)
        ? null : 'Updates require an installed copy of Canvas Pro.';
    }
    if (this.platform !== 'darwin') return 'Automatic updates are available on macOS only.';
    if (!this.isPackaged) return 'Automatic updates need the installed Canvas Pro app. This development copy cannot replace itself.';
    if (!this.appBundle || !this.appBundle.endsWith('.app')) return 'Canvas Pro could not locate its application bundle.';
    if (this.appBundle.startsWith('/Volumes/') || this.appBundle.includes('/AppTranslocation/')) {
      return 'Canvas Pro is running from a read-only disk image or a temporary location. Move Canvas Pro to Applications, then open it again.';
    }
    if (!this.allowAnyLocation && !applicationsPath(this.appBundle)) {
      return 'Automatic updates only work when Canvas Pro is installed in Applications. Move Canvas Pro to Applications, then open it again.';
    }
    if (!fs.existsSync(this.appBundle)) return 'The Canvas Pro application bundle could not be found.';
    try {
      fs.accessSync(path.dirname(this.appBundle), fs.constants.W_OK);
    } catch {
      return 'Canvas Pro cannot replace the app in ' + path.dirname(this.appBundle) + '. Move Canvas Pro to Applications, or grant write access to that folder.';
    }
    return null;
  }

  async fetchReleaseJSON(url) {
    let response;
    try {
      response = await this.fetchImpl(url, {
        headers: JSON_HEADERS,
        signal: AbortSignal.timeout(20000)
      });
    } catch (error) {
      throw new UpdateError('GitHub could not be reached. Check your internet connection and try again.', 'network');
    }
    if (response.status === 404) return null;
    if (!response.ok) {
      if (response.status === 403 || response.status === 429) {
        throw new UpdateError('GitHub is limiting update checks right now. Try again in a little while.', 'rate-limit');
      }
      throw new UpdateError('GitHub could not be reached (HTTP ' + response.status + '). Try again later.', 'network');
    }
    try { return await response.json(); } catch {
      throw new UpdateError('GitHub returned an unreadable update response.', 'bad-response');
    }
  }

  async check() {
    this.progress({ phase: 'check', message: 'Checking GitHub for the latest release…' });
    this.release = null;
    const eligible = candidate => candidate?.assets.dmg && candidate.assets.sums &&
      (!this.requireSignedManifest || candidate.assets.sig);
    const latest = releaseCandidate(await this.fetchReleaseJSON(RELEASE_API), this.platform);
    let selected = latest;
    if (!eligible(latest)) {
      selected = null;
      const pageSize = 100;
      for (let page = 1;; page++) {
        const releases = await this.fetchReleaseJSON(RELEASES_API + '?per_page=' + pageSize + '&page=' + page);
        if (releases === null) break;
        if (!Array.isArray(releases)) throw new UpdateError('GitHub returned an unreadable release list.', 'bad-response');
        for (const item of releases) {
          const candidate = releaseCandidate(item, this.platform);
          if (eligible(candidate) && (!selected || compareVersions(candidate.version, selected.version) > 0)) selected = candidate;
        }
        if (releases.length < pageSize) break;
      }
    }
    if (!selected && latest?.assets.dmg && compareVersions(latest.version, this.currentVersion) > 0) {
      return { available: true, currentVersion: this.currentVersion, version: latest.version, installable: false,
        reason: !latest.assets.sums ? 'The latest release does not include a SHA-256 checksum, so it cannot be installed automatically.'
          : 'The latest release does not include a signed checksum manifest, so it cannot be installed automatically.' };
    }
    if (!selected) return { available: false, currentVersion: this.currentVersion, version: null, installable: false,
      reason: latest ? 'No installable release is available for this platform.' : 'No public release is available yet.' };
    const { release, version, assets } = selected;
    const available = compareVersions(version, this.currentVersion) > 0;
    const blocker = available ? this.installBlocker() : null;
    const reason = blocker;
    this.release = available && !reason ? {
      version,
      notes: String(release.body || '').slice(0, 8000),
      page: String(release.html_url || ''),
      publishedAt: String(release.published_at || ''),
      dmg: { name: assets.dmg.name, url: assets.dmg.browser_download_url, size: Number(assets.dmg.size) || 0 },
      sums: { name: assets.sums.name, url: assets.sums.browser_download_url },
      sig: assets.sig ? { name: assets.sig.name, url: assets.sig.browser_download_url } : null
    } : null;
    return {
      available,
      currentVersion: this.currentVersion,
      version,
      notes: String(release.body || '').slice(0, 8000),
      page: String(release.html_url || ''),
      publishedAt: String(release.published_at || ''),
      size: Number(assets.dmg?.size) || 0,
      installable: available && !reason,
      reason: reason || null
    };
  }

  cancel() {
    this.controller?.abort();
  }

  async fetchFile(url, destination, { name, signal, totalHint = 0, quiet = false }) {
    let response;
    try {
      response = await this.fetchImpl(url, { headers: DOWNLOAD_HEADERS, signal });
    } catch (error) {
      if (signal.aborted || error?.name === 'AbortError') throw new UpdateError('The update was cancelled.', 'cancelled');
      throw new UpdateError('The update download could not start. Check your internet connection and try again.', 'network');
    }
    if (!response.ok || !response.body) throw new UpdateError('GitHub could not deliver the update (HTTP ' + response.status + ').', 'download');
    const total = Number(response.headers.get('content-length')) || totalHint || 0;
    let received = 0, lastProgressAt = 0;
    const progress = new Transform({
      transform: (chunk, _encoding, done) => {
        received += chunk.byteLength;
        const timestamp = this.now();
        if (!quiet && timestamp - lastProgressAt >= 100) {
          lastProgressAt = timestamp;
          this.progress({ phase: 'download', name, received, total,
            percent: total ? Math.min(100, Math.floor((received / total) * 100)) : null });
        }
        done(null, chunk);
      }
    });
    try {
      await pipeline(Readable.fromWeb(response.body), progress, fs.createWriteStream(destination), { signal });
    } catch (error) {
      if (signal.aborted || error?.name === 'AbortError') throw new UpdateError('The update was cancelled.', 'cancelled');
      throw new UpdateError('The update download stopped before it finished. Try again.', 'download');
    }
    if (total && received !== total) throw new UpdateError('The update download was incomplete. Try again.', 'download');
    if (totalHint && received !== totalHint) throw new UpdateError('The downloaded update does not match the size GitHub published. Try again.', 'download');
    if (!quiet) this.progress({ phase: 'download', name, received, total: total || received, percent: 100 });
    return received;
  }

  async download(version = this.release?.version) {
    if (this.controller || this.installing) throw new UpdateError('An update is already in progress.', 'busy');
    const release = this.release;
    if (!release || version !== release.version) {
      throw new UpdateError('The selected release is no longer ready to download. Check for updates again.', 'no-release');
    }
    const blocker = this.installBlocker();
    if (blocker) throw new UpdateError(blocker, 'not-installable');
    if (this.downloaded?.version === version) return { version, size: this.downloaded.size };
    const controller = this.controller = new AbortController();
    const { signal } = controller;
    this.progress({ phase: 'download', name: release.dmg.name, received: 0, total: release.dmg.size, percent: 0 });
    let directory;
    try {
      directory = await fs.promises.mkdtemp(path.join(this.tempRoot, 'canvas-pro-update-'));
      const sumsPath = path.join(directory, release.sums.name);
      const dmgPath = path.join(directory, release.dmg.name);
      await this.fetchFile(release.sums.url, sumsPath, { name: release.sums.name, quiet: true, signal });
      const sumsBytes = await fs.promises.readFile(sumsPath, { signal });
      if (release.sig) {
        const sigPath = path.join(directory, release.sig.name);
        await this.fetchFile(release.sig.url, sigPath, { name: release.sig.name, quiet: true, signal });
        if (!this.verifySignature(sumsBytes, await fs.promises.readFile(sigPath, { signal }))) {
          throw new UpdateError('The checksum manifest has an invalid signature. The update was discarded and nothing was installed.', 'signature');
        }
      } else if (this.requireSignedManifest) {
        throw new UpdateError('This release has no signed checksum manifest. The update was discarded and nothing was installed.', 'signature');
      }
      const sums = parseChecksums(sumsBytes.toString('utf8'));
      const expected = sums.get(path.basename(release.dmg.name));
      if (!expected) throw new UpdateError('The release checksum does not list the downloaded disk image, so the update was not installed.', 'checksum-missing');
      const size = await this.fetchFile(release.dmg.url, dmgPath, { name: release.dmg.name, totalHint: release.dmg.size, signal });
      this.progress({ phase: 'verify', message: 'Verifying the download…' });
      const actual = await fileSha256(dmgPath, signal);
      if (actual !== expected) throw new UpdateError('The downloaded update did not match its SHA-256 checksum. It was discarded and nothing was installed.', 'checksum');
      signal.throwIfAborted();
      const previous = this.downloaded;
      this.downloaded = { version, dmgPath, sumsPath, directory, expected, size };
      if (previous) await fs.promises.rm(previous.directory, { recursive: true, force: true }).catch(() => {});
      return { version, size };
    } catch (error) {
      if (directory) await fs.promises.rm(directory, { recursive: true, force: true }).catch(() => {});
      if (signal.aborted) throw new UpdateError('The update was cancelled.', 'cancelled');
      throw error instanceof UpdateError ? error : new UpdateError(error.message || 'The update could not be downloaded.', 'download');
    } finally {
      this.controller = null;
    }
  }

  async plistValue(file, key) {
    try {
      const { stdout } = await this.runCommand('/usr/libexec/PlistBuddy', ['-c', 'Print :' + key, file], { timeout: 15000, maxBuffer: 1024 * 1024 });
      return String(stdout || '').trim();
    } catch {
      return '';
    }
  }

  async install(version = this.downloaded?.version) {
    if (this.installing || this.controller) throw new UpdateError('An update is already in progress.', 'busy');
    const blocker = this.installBlocker();
    if (blocker) throw new UpdateError(blocker, 'not-installable');
    const artifact = this.downloaded;
    if (!artifact || artifact.version !== version) throw new UpdateError('Download the selected version before installing it.', 'no-download');
    this.installing = true;
    this.progress({ phase: 'mount', message: 'Preparing the update…' });
    try {
      if (await fileSha256(artifact.dmgPath) !== artifact.expected) {
        throw new UpdateError('The installer checksum changed. Download it again.', 'checksum');
      }
      if (this.platform !== 'win32') return await this.installMac(artifact);
      const child = this.spawnDetached(artifact.dmgPath, ['/SP-', '/SILENT', '/NORESTART', '/CANVASUPDATE=1', '/DIR=' + path.dirname(this.appBundle)]);
      await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
      setTimeout(() => this.quit(), 250).unref?.();
      return { installing: true };
    } catch (error) {
      this.downloaded = null;
      await fs.promises.rm(artifact.directory, { recursive: true, force: true }).catch(() => {});
      this.installing = false;
      throw error instanceof UpdateError ? error : new UpdateError(error.message || 'The update could not be installed.', 'install');
    }
  }

  async installMac(artifact) {
    let mount = null;
    let staged = null;
    let old = null;
    let helper = null;
    try {
      const attached = await this.runCommand('/usr/bin/hdiutil', ['attach', '-nobrowse', '-noautoopen', '-readonly', '-plist', artifact.dmgPath], { timeout: 120000, maxBuffer: 4 * 1024 * 1024 });
      mount = mountPointFromPlist(attached.stdout);
      if (!mount || !fs.existsSync(mount)) throw new UpdateError('The downloaded disk image could not be opened.', 'mount');
      const candidates = fs.readdirSync(mount, { withFileTypes: true })
        .filter(entry => entry.isDirectory() && entry.name.endsWith('.app'))
        .map(entry => path.join(mount, entry.name));
      const mountedApp = candidates.find(candidate => path.basename(candidate) === 'Canvas Pro.app') || candidates[0];
      if (!mountedApp) throw new UpdateError('The downloaded disk image does not contain Canvas Pro.', 'bad-bundle');
      const mountedPlist = path.join(mountedApp, 'Contents/Info.plist');
      if (!fs.existsSync(mountedPlist)) throw new UpdateError('The downloaded app is incomplete.', 'bad-bundle');
      const mountedVersion = await this.plistValue(mountedPlist, 'CFBundleShortVersionString');
      if (compareVersions(mountedVersion, artifact.version) !== 0) {
        throw new UpdateError('The downloaded app is version ' + (mountedVersion || 'unknown') + ', not ' + artifact.version + '. Nothing was installed.', 'bad-version');
      }
      const currentPlist = path.join(this.appBundle, 'Contents/Info.plist');
      const currentIdentifier = await this.plistValue(currentPlist, 'CFBundleIdentifier');
      const mountedIdentifier = await this.plistValue(mountedPlist, 'CFBundleIdentifier');
      if (currentIdentifier && mountedIdentifier && currentIdentifier !== mountedIdentifier) {
        throw new UpdateError('The downloaded app is not Canvas Pro. Nothing was installed.', 'bad-bundle');
      }
      try {
        await this.runCommand('/usr/bin/codesign', ['--verify', '--deep', '--strict', mountedApp], { timeout: 120000, maxBuffer: 4 * 1024 * 1024 });
      } catch {
        throw new UpdateError('The downloaded app failed its security check. Nothing was installed.', 'signature');
      }
      if (EXPECTED_TEAM_ID) {
        let details = '';
        try {
          details = (await this.runCommand('/usr/bin/codesign', ['-dv', '--verbose=4', mountedApp], { timeout: 60000, maxBuffer: 4 * 1024 * 1024 })).stdout || '';
        } catch {}
        if (!String(details).includes('TeamIdentifier=' + EXPECTED_TEAM_ID)) {
          throw new UpdateError('The downloaded app is not signed by the expected developer. Nothing was installed.', 'signature');
        }
        try {
          await this.runCommand('/usr/bin/spctl', ['-a', '--type', 'execute', '-vvv', mountedApp], { timeout: 60000, maxBuffer: 4 * 1024 * 1024 });
        } catch {
          throw new UpdateError('The downloaded app is not notarized. Nothing was installed.', 'signature');
        }
      }
      const parent = path.dirname(this.appBundle);
      staged = path.join(parent, '.Canvas Pro Update-' + process.pid + '-' + this.now() + '.app');
      old = this.appBundle + '.previous-update';
      await fs.promises.rm(staged, { recursive: true, force: true }).catch(() => {});
      await fs.promises.rm(old, { recursive: true, force: true }).catch(() => {});
      this.progress({ phase: 'install', message: 'Installing Canvas Pro ' + artifact.version + '…' });
      await this.runCommand('/usr/bin/ditto', [mountedApp, staged], { timeout: 180000, maxBuffer: 4 * 1024 * 1024 });
      await this.runCommand('/usr/bin/hdiutil', ['detach', mount, '-force'], { timeout: 60000, maxBuffer: 1024 * 1024 }).catch(() => {});
      mount = null;
      const log = path.join(artifact.directory, 'install.log');
      const script = path.join(artifact.directory, 'install.sh');
      await fs.promises.writeFile(script, SWAP_SCRIPT, { mode: 0o700 });
      helper = this.spawnDetached('/bin/bash', [script, String(process.pid), this.appBundle, staged, old, log, this.openCommand]);
      await waitForFile(log + '.started');
      await fs.promises.rm(artifact.dmgPath, { force: true }).catch(() => {});
      await fs.promises.rm(artifact.sumsPath, { force: true }).catch(() => {});
      setTimeout(() => this.quit(), 250).unref?.();
      return { installing: true, version: artifact.version, bundle: this.appBundle };
    } catch (error) {
      helper?.kill?.();
      if (mount) await this.runCommand('/usr/bin/hdiutil', ['detach', mount, '-force'], { timeout: 60000, maxBuffer: 1024 * 1024 }).catch(() => {});
      if (staged) await fs.promises.rm(staged, { recursive: true, force: true }).catch(() => {});
      throw error;
    }
  }
}

module.exports = {
  Updater,
  UpdateError,
  compareVersions,
  parseChecksums,
  releaseAssets,
  mountPointFromPlist,
  RELEASE_API,
  verifyUpdateSignature,
  EXPECTED_TEAM_ID
};

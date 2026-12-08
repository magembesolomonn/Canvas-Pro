const path = require('node:path');
const fs = require('node:fs/promises');
const assert = require('node:assert/strict');
const root = process.env.RUNNER_TEMP;
const app = path.join(root, 'Canvas Pro smoke installation', 'resources', 'app', 'electron');
const { mediaExecutor } = require(path.join(app, 'windows-media.cjs'));
const { YtDlp } = require(path.join(app, 'yt-dlp.cjs'));

async function main() {
  const tools = new YtDlp({ root, fetcher: fetch });
  const prefix = path.join(root, 'test-tone');
  const fixture = path.resolve('tests/fixtures/test-tone.wav');
  await mediaExecutor(tools)(null, [fixture, prefix], { timeout: 120000 });
  const info = JSON.parse(await fs.readFile(prefix+'.json', 'utf8'));
  assert.ok(info.duration > 0);
  assert.equal(info.peaks.length, 512);
  assert.ok(info.peaks.some(value => value > 0));
}
main().catch(error => {console.error(error);process.exitCode=1;});

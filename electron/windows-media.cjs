const fs = require('node:fs/promises');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');
const run = promisify(execFile);
const inputOptions = ['-nostdin', '-hide_banner', '-protocol_whitelist', 'file,pipe'];

async function waveform(binary, file, duration, signal) {
  const args = [...inputOptions, '-loglevel', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '8000', '-f', 'u8', 'pipe:1'];
  const child = spawn(binary, args, { signal, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const peaks = new Array(512).fill(0);
  const samplesPerBin = Math.max(1, duration * 8000 / peaks.length);
  let position = 0;
  child.stdout.on('data', chunk => {
    for (const sample of chunk) {
      const index = Math.min(511, Math.floor(position++ / samplesPerBin));
      peaks[index] = Math.max(peaks[index], Math.abs(sample - 128));
    }
  });
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve() : reject(Error('Audio decoding failed.')));
  });
  const max = Math.max(1, ...peaks);
  return peaks.map(value => Math.sqrt(value / max));
}

async function analyze(tools, file, prefix, signal) {
  const binary = await tools.ensureFFmpeg(signal);
  const options = { signal, windowsHide: true, maxBuffer: 1024 * 1024 };
  let metadata;
  try {
    await run(binary, [...inputOptions, '-i', file], options);
  } catch (error) {
    signal.throwIfAborted();
    metadata = String(error.stderr || '');
  }
  const time = /Duration:\s*(\d+):(\d+):([\d.]+)/.exec(metadata);
  if (!time) throw Error('Media duration unavailable.');
  const duration = Number(time[1])*3600 + Number(time[2])*60 + Number(time[3]);
  const info = { duration, peaks: [], artwork: false, poster: false };
  for (const match of metadata.matchAll(/^\s*(title|artist|album)\s*:\s*(.+)$/gim)) info[match[1].toLowerCase()] ??= match[2].trim();
  const video = metadata.split(/\r?\n/).find(line => /Stream #.*Video:/.test(line));
  const cover = video?.includes('attached pic');
  if (video) {
    const dimensions = /\b(\d{2,5})x(\d{2,5})\b/.exec(video);
    if (dimensions && !cover) Object.assign(info, { width: +dimensions[1], height: +dimensions[2] });
    const kind = cover ? 'art' : 'poster';
    const seek = cover ? [] : ['-ss', String(Math.min(1, duration/10))];
    await run(binary, [...inputOptions, ...seek, '-i', file, '-map','0:v:0', '-frames:v','1','-vf','scale=640:640:force_original_aspect_ratio=decrease','-y',prefix+'.'+kind+'.jpg'], options);
    info[cover ? 'artwork' : 'poster'] = true;
  }
  if (!video || cover) info.peaks = await waveform(binary, file, duration, signal);
  signal.throwIfAborted();
  await fs.writeFile(prefix+'.json.tmp', JSON.stringify(info));
  await fs.rename(prefix+'.json.tmp', prefix+'.json');
}

function mediaExecutor(tools) {
  return (_unused, [file, prefix], options) => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(options.timeout)]);
    const promise = analyze(tools, file, prefix, signal);
    promise.child = { kill: () => controller.abort() };
    return promise;
  };
}

module.exports = { mediaExecutor };

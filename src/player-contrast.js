'use strict';

function trackPlayerContrast(video, regions, visible = () => true) {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = Math.max(8, regions.length);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return () => {};

  const states = regions.map(element => ({ element, current: null, pending: null }));
  const events = new AbortController();
  let timer, unavailable = false;

  function setPalette(state, palette, immediate) {
    if (state.current !== palette && (immediate || state.current === null || state.pending === palette)) {
      state.element.classList.toggle('dark-player-ink', palette === 'dark');
      state.element.classList.toggle('mixed-player-ink', palette === 'mixed');
      state.current = palette;
    }
    state.pending = palette;
  }

  function sample(immediate = false) {
    if (document.hidden || !visible()) return;
    const fullscreen = document.fullscreenElement?.contains(video);
    const fallback = !fullscreen && document.body.classList.contains('light-mode') ? 'dark' : 'light';
    if (unavailable || video.readyState < 2) {
      for (const state of states) setPalette(state, fallback, immediate);
      return;
    }
    const box = video.getBoundingClientRect();
    const scale = Math.min(box.width / video.videoWidth, box.height / video.videoHeight);
    if (!(scale > 0)) return;
    const width = video.videoWidth * scale, height = video.videoHeight * scale;
    const left = box.left + (box.width - width) / 2;
    const top = box.top + (box.height - height) / 2;

    const samples = [];
    for (const state of states) {
      const bounds = state.element.getBoundingClientRect();
      const x = Math.max(bounds.left, left), y = Math.max(bounds.top, top);
      const w = Math.min(bounds.right, left + width) - x;
      const h = Math.min(bounds.bottom, top + height) - y;
      if (!bounds.width || !bounds.height) continue;
      const coverage = fullscreen ? Math.max(0, w) * Math.max(0, h) / (bounds.width * bounds.height) : 1;
      samples.push({ state, x, y, w, h, coverage });
    }
    try {
      const drawn = samples.filter(({ w, h }) => w > 0 && h > 0);
      const rows = Math.floor(canvas.height / Math.max(1, drawn.length));
      for (const [index, { x, y, w, h }] of drawn.entries()) {
        context.drawImage(video, (x-left)/scale, (y-top)/scale, w/scale, h/scale,
          0, index * rows, canvas.width, rows);
      }
      const pixels = drawn.length ? context.getImageData(0, 0, canvas.width, rows * drawn.length).data : null;
      const stride = canvas.width * rows * 4;
      for (const entry of samples) {
        const { state, coverage } = entry;
        const index = drawn.indexOf(entry);
        let palette = fallback;
        if (index >= 0) {
          let brightness = 0, bright = 0, dark = 0;
          for (let i = index * stride; i < (index + 1) * stride; i += 4) {
            const value = .2126 * pixels[i] + .7152 * pixels[i+1] + .0722 * pixels[i+2];
            brightness += value;
            if (value > 210) bright++;
            if (value < 60) dark++;
          }
          const count = stride / 4;
          const threshold = immediate ? 140 : state.current === 'dark' ? 120 : state.current === 'light' ? 160 : 140;
          const brightShare = coverage * bright / count;
          const darkShare = 1 - coverage + coverage * dark / count;
          palette = brightShare > .2 && darkShare > .2 ? 'mixed' : brightness / count * coverage >= threshold ? 'dark' : 'light';
        }
        setPalette(state, palette, immediate);
      }
    } catch {
      unavailable = true;
      clearInterval(timer);
      for (const state of states) setPalette(state, fallback, immediate);
    }
  }

  function update() {
    clearInterval(timer);
    sample(true);
    if (!unavailable && !video.paused && !video.ended && !document.hidden) {
      timer = setInterval(sample, 250);
    }
  }
  const options = { signal: events.signal };
  for (const name of ['loadeddata', 'seeked', 'play', 'pause', 'ended', 'resize']) {
    video.addEventListener(name, update, options);
  }
  document.addEventListener('visibilitychange', update, options);
  document.addEventListener('fullscreenchange', update, options);
  window.addEventListener('resize', update, options);
  const player = video.parentElement;
  player.addEventListener('pointerenter', update, options);
  player.addEventListener('focusin', update, options);
  const observer = new ResizeObserver(update);
  observer.observe(video);
  return () => {
    clearInterval(timer);
    events.abort();
    observer.disconnect();
  };
}

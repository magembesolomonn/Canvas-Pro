function sharedWork() {
  const pending = new Map();
  return async (key, work, signal) => {
    signal?.throwIfAborted();
    let job = pending.get(key);
    if (!job) {
      const controller = new AbortController();
      job = { controller, readers: 0 };
      job.result = Promise.resolve().then(() => work(controller.signal)).finally(() => {
        if (pending.get(key) === job) pending.delete(key);
      });
      pending.set(key, job);
    }
    job.readers++;
    let cancel;
    try {
      if (!signal) return await job.result;
      const cancelled = new Promise((_, reject) => {
        cancel = () => reject(signal.reason);
        signal.addEventListener('abort', cancel, { once: true });
      });
      return await Promise.race([job.result, cancelled]);
    } finally {
      if (cancel) signal.removeEventListener('abort', cancel);
      if (--job.readers === 0 && pending.get(key) === job) {
        pending.delete(key);
        job.controller.abort();
      }
    }
  };
}

module.exports = { sharedWork };

function matchesCollectionMode(item, mode) {
  if (mode === 'images') return item.kind === 'image';
  return item.kind !== 'image' || /\.gif(?:[?#]|$)/i.test(item.mediaUrl);
}

function appendCollectedMedia(record, items) {
  const seen = new Set(record.items.map(item => item.mediaUrl || item.dataUrl));
  const previousLength = record.items.length;
  for (const item of items) {
    const url = item.mediaUrl || item.dataUrl;
    if (!url || seen.has(url) || !matchesCollectionMode(item, record.mode)) continue;
    seen.add(url);
    record.items.push({ ...record.base, ...item });
  }
  return record.items.length > previousLength;
}

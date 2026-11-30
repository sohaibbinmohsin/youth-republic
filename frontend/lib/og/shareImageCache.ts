const MAX_CACHED = 32;
const imageCache = new Map<string, Uint8Array>();

export function clearShareImageCache(): void {
  imageCache.clear();
}

export function readShareImageCache(key: string): Uint8Array | undefined {
  const cached = imageCache.get(key);
  if (!cached) return undefined;
  imageCache.delete(key);
  imageCache.set(key, cached);
  return cached;
}

export function rememberShareImage(key: string, bytes: Uint8Array): void {
  imageCache.delete(key);
  imageCache.set(key, bytes);
  while (imageCache.size > MAX_CACHED) {
    const oldest = imageCache.keys().next().value;
    if (oldest === undefined) break;
    imageCache.delete(oldest);
  }
}

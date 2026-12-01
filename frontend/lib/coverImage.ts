/**
 * Quoted CSS `url()` for a drive cover painted over the home-page poster.
 * A failed load leaves the layer transparent, so the poster shows through
 * and the browser never draws a broken-image icon.
 */
export function coverBackgroundImage(src: string | null | undefined): string | null {
  const url = src?.trim();
  if (!url) return null;
  return `url(${JSON.stringify(url)})`;
}

/** An <img> that finished before React attached load/error listeners. */
export function readCoverImageStatus(node: HTMLImageElement): "pending" | "loaded" | "failed" {
  if (!node.complete) return "pending";
  return node.naturalWidth > 0 ? "loaded" : "failed";
}

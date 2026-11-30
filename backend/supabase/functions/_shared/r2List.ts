export interface R2ListPage {
  keys: string[];
  nextToken: string | null;
}

function decodeXml(value: string): string {
  return value
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", "\"")
    .replaceAll("&apos;", "'");
}

// ListObjectsV2 body. Keys are decoded; a continuation token is returned only
// when the page says it is truncated.
export function parseR2ListBody(xml: string): R2ListPage {
  const keys = [...xml.matchAll(/<Key>([^<]*)<\/Key>/g)].map((match) => decodeXml(match[1]));
  const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
  const next = xml.match(/<NextContinuationToken>([^<]*)<\/NextContinuationToken>/);
  return {
    keys,
    nextToken: truncated && next ? decodeXml(next[1]) : null,
  };
}

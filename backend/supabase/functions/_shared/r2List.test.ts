import { assertEquals } from "jsr:@std/assert";
import { parseR2ListBody } from "./r2List.ts";

Deno.test("parseR2ListBody reads keys and ignores a token on a complete page", () => {
  const xml = `<?xml version="1.0"?>
<ListBucketResult>
  <IsTruncated>false</IsTruncated>
  <Key>volunteer/v1/a.pdf</Key>
  <Key>volunteer/v1/b &amp; c.png</Key>
  <NextContinuationToken>ignored</NextContinuationToken>
</ListBucketResult>`;
  assertEquals(parseR2ListBody(xml), {
    keys: ["volunteer/v1/a.pdf", "volunteer/v1/b & c.png"],
    nextToken: null,
  });
});

Deno.test("parseR2ListBody returns the continuation token only when truncated", () => {
  const xml = `<ListBucketResult><IsTruncated>true</IsTruncated><Key>volunteer/v1/a.jpg</Key><NextContinuationToken>page&amp;2</NextContinuationToken></ListBucketResult>`;
  assertEquals(parseR2ListBody(xml), {
    keys: ["volunteer/v1/a.jpg"],
    nextToken: "page&2",
  });
});

// backend/supabase/functions/_shared/r2.ts
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.18";
import { parseR2ListBody } from "./r2List.ts";

export interface R2Client {
  putSignedUrl(key: string, expiresInSeconds?: number): Promise<string>;
  getSignedUrl(key: string, expiresInSeconds?: number): Promise<string>;
  headObject(key: string): Promise<{ size: number } | null>;
  // Resolves when the object is gone. 200, 204, and 404 are success so a
  // repeated delete is safe.
  deleteObject(key: string): Promise<void>;
  listKeys(prefix: string): Promise<string[]>;
}

export function buildR2Client(customBucketUrl?: string): R2Client {
  const accessKeyId = Deno.env.get("R2_ACCESS_KEY_ID") || "";
  const secretAccessKey = Deno.env.get("R2_SECRET_ACCESS_KEY") || "";
  const bucketUrl = (customBucketUrl || Deno.env.get("R2_BUCKET_URL") || "").replace(/\/$/, "");

  const client = new AwsClient({
    accessKeyId,
    secretAccessKey,
  });

  return {
    async putSignedUrl(key: string, expiresInSeconds = 900) {
      const cleanKey = key.replace(/^\//, "");
      const url = new URL(`${bucketUrl}/${cleanKey}`);
      url.searchParams.set("X-Amz-Expires", String(expiresInSeconds));
      const signed = await client.sign(new Request(url, { method: "PUT" }), { aws: { signQuery: true } });
      return signed.url;
    },
    async getSignedUrl(key: string, expiresInSeconds = 300) {
      const cleanKey = key.replace(/^\//, "");
      const url = new URL(`${bucketUrl}/${cleanKey}`);
      url.searchParams.set("X-Amz-Expires", String(expiresInSeconds));
      const signed = await client.sign(new Request(url, { method: "GET" }), { aws: { signQuery: true } });
      return signed.url;
    },
    async headObject(key: string) {
      const cleanKey = key.replace(/^\//, "");
      const url = new URL(`${bucketUrl}/${cleanKey}`);
      const signed = await client.sign(new Request(url, { method: "HEAD" }));
      const res = await fetch(signed);
      if (!res.ok) return null;
      const length = res.headers.get("content-length");
      return { size: length ? parseInt(length, 10) : 0 };
    },
    async deleteObject(key: string) {
      const cleanKey = key.replace(/^\//, "");
      const url = new URL(`${bucketUrl}/${cleanKey}`);
      const signed = await client.sign(new Request(url, { method: "DELETE" }));
      const res = await fetch(signed);
      if (res.status === 200 || res.status === 204 || res.status === 404) {
        await res.body?.cancel();
        return;
      }
      await res.body?.cancel();
      throw new Error(`r2_delete_failed:${res.status}`);
    },
    async listKeys(prefix: string) {
      const keys: string[] = [];
      let token: string | null = null;
      for (let page = 0; page < 20; page++) {
        const url = new URL(bucketUrl);
        url.searchParams.set("list-type", "2");
        url.searchParams.set("prefix", prefix);
        if (token) url.searchParams.set("continuation-token", token);
        const signed = await client.sign(new Request(url, { method: "GET" }));
        const res = await fetch(signed);
        if (!res.ok) {
          await res.body?.cancel();
          throw new Error(`r2_list_failed:${res.status}`);
        }
        const parsed = parseR2ListBody(await res.text());
        keys.push(...parsed.keys);
        if (!parsed.nextToken) break;
        token = parsed.nextToken;
      }
      return keys;
    },
  };
}

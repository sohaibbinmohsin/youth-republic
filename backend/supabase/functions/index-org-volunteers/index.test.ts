import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { corsHeaders } from "../_shared/cors.ts";
import { handler } from "./index.ts";

Deno.test("index-org-volunteers index answers an OPTIONS preflight with corsHeaders", async () => {
  const req = new Request("https://example.com/index-org-volunteers", { method: "OPTIONS" });
  const res = await handler(req);
  assertEquals(res.status, 204);
  for (const [key, value] of Object.entries(corsHeaders)) {
    assertEquals(res.headers.get(key), value);
  }
});

Deno.test("index-org-volunteers index rejects requests without a staff token", async () => {
  const req = new Request("https://example.com/index-org-volunteers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ organizationId: "org-1", volunteerCodes: ["YR-2026-000001"] }),
  });
  const res = await handler(req);
  assertEquals(res.status, 401);
});

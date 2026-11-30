import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Put share tags in the initial <head> for every client, including link
  // preview fetchers that are not on Next's built-in bot list. The drive
  // page already waits on the same read to render, so this does not add a
  // second fetch.
  htmlLimitedBots: /.*/,
  // The share-card route reads these with fs. The tracer misses them when the
  // path is built dynamically, and the function then 500s on every drive.
  outputFileTracingIncludes: {
    "/opportunities/[id]/og/[revision]": [
      "./lib/og/fonts/**/*",
      "./lib/og/last-resort-card.jpg",
      "./public/assets/youth-republic-logo.png",
    ],
  },
  // Pin the workspace root so Turbopack doesn't walk up to the stray
  // package-lock.json in ~/Developer/rizq, outside this repo.
  turbopack: { root: path.resolve(__dirname) },
  allowedDevOrigins: ["browser3001.sohaibbinmohsin.com"],
  experimental: {
    // Keep visited routes in the client Router Cache. Next defaults dynamic
    // routes to 0s, so re-opening an opportunity you'd already viewed (or
    // hitting Back to the noticeboard) refetched and re-rendered from
    // scratch every time. 3 minutes is long enough that browsing feels
    // instant, short enough that a drive's status stays fresh.
    staleTimes: { dynamic: 180, static: 300 },
  },
};

export default nextConfig;

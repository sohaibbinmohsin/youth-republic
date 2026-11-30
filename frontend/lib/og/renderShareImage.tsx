import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { getOrgConfig } from "@/components/DuotoneArt";
import { buildDefaultCoverSvg, defaultCoverTheme } from "./defaultCover";
import {
  CARD_DESCRIPTION_LIMIT,
  CARD_TITLE_LIMIT,
  isFetchableCoverUrl,
  OG_IMAGE_HEIGHT,
  OG_IMAGE_WIDTH,
  shareDescription,
  truncateClean,
  type ShareDrive,
} from "./shareCard";

const MAX_COVER_BYTES = 5 * 1024 * 1024;

export interface RenderedShareImage {
  bytes: Uint8Array;
  usedCover: boolean;
  /** True when the primary renderer failed and this is a substitute card. */
  fallback?: boolean;
}

interface Assets {
  oswald: ArrayBuffer;
  jost: ArrayBuffer;
  logoSrc: string;
  logoWidth: number;
  logoHeight: number;
}

let assetsPromise: Promise<Assets> | null = null;

function toArrayBuffer(buf: Buffer): ArrayBuffer {
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
}

async function readTracedFile(primary: string, nested: string): Promise<Buffer> {
  try {
    return await readFile(primary);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    return readFile(nested);
  }
}

function loadAssets(): Promise<Assets> {
  assetsPromise ??= (async () => {
    // Each path.join argument is a literal so the file tracer includes the
    // file in the serverless bundle. A joined rest parameter is invisible to
    // the tracer, and production then 500s on ENOENT for every drive.
    const [oswald, jost, logo] = await Promise.all([
      readTracedFile(
        path.join(process.cwd(), "lib/og/fonts/Oswald-Bold.ttf"),
        path.join(process.cwd(), "frontend/lib/og/fonts/Oswald-Bold.ttf"),
      ),
      readTracedFile(
        path.join(process.cwd(), "lib/og/fonts/Jost-Medium.ttf"),
        path.join(process.cwd(), "frontend/lib/og/fonts/Jost-Medium.ttf"),
      ),
      readTracedFile(
        path.join(process.cwd(), "public/assets/youth-republic-logo.png"),
        path.join(process.cwd(), "frontend/public/assets/youth-republic-logo.png"),
      ),
    ]);
    const logoHeight = 52;
    const meta = await sharp(logo).metadata();
    const logoWidth = Math.round(((meta.width ?? 326) / (meta.height ?? 118)) * logoHeight);
    return {
      oswald: toArrayBuffer(oswald),
      jost: toArrayBuffer(jost),
      logoSrc: `data:image/png;base64,${logo.toString("base64")}`,
      logoWidth,
      logoHeight,
    };
  })().catch((err: unknown) => {
    assetsPromise = null;
    throw err;
  });
  return assetsPromise;
}

async function readLimited(response: Response): Promise<Buffer> {
  const declared = Number(response.headers.get("content-length") || 0);
  if (Number.isFinite(declared) && declared > MAX_COVER_BYTES) {
    throw new Error("cover_too_large");
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_COVER_BYTES) throw new Error("cover_too_large");
  return bytes;
}

async function coverToPng(bytes: Buffer): Promise<Buffer> {
  return sharp(bytes, { failOn: "error", limitInputPixels: 40_000_000 })
    .rotate()
    .resize(OG_IMAGE_WIDTH, OG_IMAGE_HEIGHT, { fit: "cover", position: "centre" })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

async function loadCoverPng(url: string, fetchImpl: typeof fetch): Promise<Buffer | null> {
  try {
    const response = await fetchImpl(url, {
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const contentType = response.headers.get("content-type") || "";
    if (contentType && !contentType.toLowerCase().startsWith("image/")) return null;
    return await coverToPng(await readLimited(response));
  } catch {
    return null;
  }
}

async function defaultCoverPng(type: string | null): Promise<Buffer> {
  const svg = buildDefaultCoverSvg(type);
  return sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
}

function cardElement(input: {
  backgroundSrc: string;
  logoSrc: string;
  logoWidth: number;
  logoHeight: number;
  title: string;
  description: string;
  monogram: string | null;
  monogramColor: string;
}) {
  return (
    <div
      style={{
        width: OG_IMAGE_WIDTH,
        height: OG_IMAGE_HEIGHT,
        display: "flex",
        position: "relative",
        background: "#1c1915",
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- Satori paints <img>; next/image does not run here. */}
      <img
        src={input.backgroundSrc}
        width={OG_IMAGE_WIDTH}
        height={OG_IMAGE_HEIGHT}
        alt=""
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: OG_IMAGE_WIDTH,
          height: OG_IMAGE_HEIGHT,
        }}
      />
      {input.monogram && (
        <div
          style={{
            position: "absolute",
            top: 118,
            right: 56,
            display: "flex",
            fontFamily: "Oswald",
            fontSize: 128,
            fontWeight: 700,
            color: input.monogramColor,
            opacity: 0.16,
            letterSpacing: "-0.03em",
          }}
        >
          {input.monogram}
        </div>
      )}
      <div
        style={{
          position: "absolute",
          top: 40,
          left: 40,
          width: input.logoWidth + 28,
          height: input.logoHeight + 20,
          display: "flex",
          background: "rgba(20,16,12,0.32)",
          borderRadius: 18,
        }}
      />
      <div
        style={{
          position: "absolute",
          top: 32,
          left: 32,
          display: "flex",
          background: "#ffffff",
          borderRadius: 16,
          padding: "10px 14px",
          boxShadow: "0px 10px 24px rgba(0,0,0,0.28)",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={input.logoSrc} width={input.logoWidth} height={input.logoHeight} alt="" />
      </div>
      <div
        style={{
          position: "absolute",
          left: 0,
          bottom: 0,
          width: OG_IMAGE_WIDTH,
          height: 286,
          display: "flex",
          flexDirection: "column",
          justifyContent: "flex-end",
          padding: "0 48px 36px",
          background:
            "linear-gradient(to top, rgba(18,16,14,0.94) 0%, rgba(18,16,14,0.82) 46%, rgba(18,16,14,0) 100%)",
        }}
      >
        <div
          style={{
            display: "flex",
            width: 1104,
            maxHeight: 118,
            overflow: "hidden",
            fontFamily: "Oswald",
            fontSize: 52,
            fontWeight: 700,
            lineHeight: 1.05,
            color: "#ffffff",
            letterSpacing: "0.01em",
          }}
        >
          {input.title}
        </div>
        <div
          style={{
            display: "flex",
            width: 1104,
            maxHeight: 78,
            overflow: "hidden",
            marginTop: 12,
            fontFamily: "Jost",
            fontSize: 26,
            fontWeight: 500,
            lineHeight: 1.35,
            color: "rgba(255,255,255,0.92)",
          }}
        >
          {input.description}
        </div>
      </div>
    </div>
  );
}

export async function renderShareImage(
  drive: ShareDrive,
  options?: { fetch?: typeof fetch },
): Promise<RenderedShareImage> {
  const fetchImpl = options?.fetch ?? fetch;
  const assets = await loadAssets();
  const expectsCover = isFetchableCoverUrl(drive.coverImageUrl);
  const coverPng = expectsCover && drive.coverImageUrl
    ? await loadCoverPng(drive.coverImageUrl, fetchImpl)
    : null;
  const usedCover = coverPng !== null;
  const background = coverPng ?? (await defaultCoverPng(drive.type));
  const theme = defaultCoverTheme(drive.type);
  const monogram = usedCover ? null : getOrgConfig(drive.orgName).monogram;

  const response = new ImageResponse(
    cardElement({
      backgroundSrc: `data:image/png;base64,${background.toString("base64")}`,
      logoSrc: assets.logoSrc,
      logoWidth: assets.logoWidth,
      logoHeight: assets.logoHeight,
      title: truncateClean(drive.name, CARD_TITLE_LIMIT),
      description: shareDescription(drive, CARD_DESCRIPTION_LIMIT),
      monogram,
      monogramColor: theme.stroke,
    }),
    {
      width: OG_IMAGE_WIDTH,
      height: OG_IMAGE_HEIGHT,
      fonts: [
        { name: "Oswald", data: assets.oswald, weight: 700, style: "normal" },
        { name: "Jost", data: assets.jost, weight: 500, style: "normal" },
      ],
    },
  );

  const png = Buffer.from(await response.arrayBuffer());
  // Photos blow up as lossless PNG. JPEG stays sharp on the card and small
  // enough for link-preview crawlers.
  const jpeg = await sharp(png).jpeg({ quality: 84, mozjpeg: true }).toBuffer();
  return { bytes: new Uint8Array(jpeg), usedCover };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Card used when the Satori renderer throws. It still shows the default
 * cover, the wordmark, and the drive title, and it does not fetch a cover.
 */
export async function renderFallbackShareImage(drive: ShareDrive): Promise<RenderedShareImage> {
  const background = await defaultCoverPng(drive.type);
  const title = escapeXml(truncateClean(drive.name, 48));
  const description = escapeXml(shareDescription(drive, 110));
  const overlay = Buffer.from(
    `<svg width="${OG_IMAGE_WIDTH}" height="${OG_IMAGE_HEIGHT}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="fade" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stop-color="rgb(18,16,14)" stop-opacity="0.94"/>
          <stop offset="54%" stop-color="rgb(18,16,14)" stop-opacity="0.82"/>
          <stop offset="100%" stop-color="rgb(18,16,14)" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <rect x="0" y="344" width="${OG_IMAGE_WIDTH}" height="286" fill="url(#fade)"/>
      <rect x="40" y="40" width="176" height="72" rx="18" fill="rgba(20,16,12,0.32)"/>
      <rect x="32" y="32" width="176" height="72" rx="16" fill="#ffffff"/>
      <text x="48" y="508" fill="#ffffff" font-size="42" font-family="sans-serif" font-weight="700">${title}</text>
      <text x="48" y="562" fill="#ffffff" font-size="24" font-family="sans-serif">${description}</text>
    </svg>`,
  );
  const layers: { input: Buffer; left?: number; top?: number }[] = [{ input: overlay }];
  try {
    const logo = await readTracedFile(
      path.join(process.cwd(), "public/assets/youth-republic-logo.png"),
      path.join(process.cwd(), "frontend/public/assets/youth-republic-logo.png"),
    );
    const resized = await sharp(logo).resize({ height: 52 }).png().toBuffer();
    layers.push({ input: resized, left: 46, top: 42 });
  } catch (err) {
    console.error("share image fallback logo missing", err);
  }
  const jpeg = await sharp(background).composite(layers).jpeg({ quality: 84, mozjpeg: true }).toBuffer();
  return { bytes: new Uint8Array(jpeg), usedCover: false, fallback: true };
}

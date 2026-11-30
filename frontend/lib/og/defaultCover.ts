/**
 * Same palette as `.duotone-poster` in app/globals.css. The default poster
 * (unknown type) uses the community colors and a plain rule, matching
 * `.duotone-poster.default`.
 */
export interface DefaultCoverTheme {
  id: "community" | "environment" | "health" | "education" | "default";
  stroke: string;
  stops: [string, string, string];
  glow: string;
  glowOpacity: number;
}

const COMMUNITY_COLORS = {
  stroke: "#C2410C",
  stops: ["#FFF9F0", "#FEEBD4", "#FED7AA"] as [string, string, string],
  glow: "#F39104",
  glowOpacity: 0.28,
};

export const DEFAULT_COVER_THEMES: Record<DefaultCoverTheme["id"], DefaultCoverTheme> = {
  community: { id: "community", ...COMMUNITY_COLORS },
  environment: {
    id: "environment",
    stroke: "#14532D",
    stops: ["#F0FDF4", "#DCFCE7", "#BBF7D0"],
    glow: "#22C55E",
    glowOpacity: 0.25,
  },
  health: {
    id: "health",
    stroke: "#881337",
    stops: ["#FFF1F2", "#FFE4E6", "#FECDD3"],
    glow: "#EF4444",
    glowOpacity: 0.22,
  },
  education: {
    id: "education",
    stroke: "#1E3A8A",
    stops: ["#F0F9FF", "#E0F2FE", "#BAE6FD"],
    glow: "#3B82F6",
    glowOpacity: 0.25,
  },
  default: { id: "default", ...COMMUNITY_COLORS },
};

export function defaultCoverTheme(type: string | null | undefined): DefaultCoverTheme {
  const key = (type || "").toLowerCase();
  if (key === "community" || key === "environment" || key === "health" || key === "education") {
    return DEFAULT_COVER_THEMES[key];
  }
  return DEFAULT_COVER_THEMES.default;
}

function iconMarkup(theme: DefaultCoverTheme): string {
  const stroke = theme.stroke;
  if (theme.id === "environment") {
    return `<g transform="translate(522, 96) scale(6.5)" fill="none" stroke="${stroke}" stroke-width="0.85" stroke-linecap="round" stroke-linejoin="round">
      <path d="M14 9.536V7a4 4 0 0 1 4-4h1.5a.5.5 0 0 1 .5.5V5a4 4 0 0 1-4 4 4 4 0 0 0-4 4c0 2 1 3 1 5a5 5 0 0 1-1 3"/>
      <path d="M4 9a5 5 0 0 1 8 4 5 5 0 0 1-8-4"/>
    </g>`;
  }
  if (theme.id === "health") {
    return `<path d="M70 188 H400 L470 108 L545 268 L620 148 L690 188 H1130" fill="none" stroke="${stroke}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/>`;
  }
  if (theme.id === "education") {
    return `<g transform="translate(522, 90) scale(6.5)" fill="none" stroke="${stroke}" stroke-width="0.85" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 5v16"/>
      <path d="M20.001 19A2 2 0 0022 17V5a2 2 0 00-1.999-2L16 3.002A5 5 0 0012 5a5 5 0 00-4-2H4a2 2 0 00-2 2v12a2 2 0 001.999 2H8a5 5 0 014 2 5 5 0 014-2z"/>
    </g>`;
  }
  if (theme.id === "community") {
    return `<g transform="translate(522, 100) scale(6.5)" fill="none" stroke="${stroke}" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round">
      <path d="m11 17 2 2a1 1 0 1 0 3-3"/>
      <path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4"/>
      <path d="m21 3 1 11h-2"/>
      <path d="M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3"/>
      <path d="M3 4h8"/>
    </g>`;
  }
  return `<line x1="80" y1="240" x2="1120" y2="240" stroke="${stroke}" stroke-width="6" stroke-linecap="round"/>`;
}

/** Rasterized by sharp into the card background when a drive has no cover. */
export function buildDefaultCoverSvg(type: string | null | undefined): string {
  const theme = defaultCoverTheme(type);
  const [a, b, c] = theme.stops;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${a}"/>
      <stop offset="45%" stop-color="${b}"/>
      <stop offset="100%" stop-color="${c}"/>
    </linearGradient>
    <radialGradient id="glow" cx="85%" cy="15%" r="60%">
      <stop offset="0%" stop-color="${theme.glow}" stop-opacity="${theme.glowOpacity}"/>
      <stop offset="100%" stop-color="${theme.glow}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect width="1200" height="630" fill="url(#glow)"/>
  ${iconMarkup(theme)}
</svg>`;
}

import type { NextConfig } from "next";

const headers = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

export default {
  poweredByHeader: false,
  // Its badge covers the theme button on phones. Errors still open the overlay.
  devIndicators: false,
  typedRoutes: false,
  // The server image takes only the files it needs. `next start` does not work with it, so the browser tests build without.
  output: process.env.STANDALONE ? "standalone" : undefined,
  // Bundling follows every optional package it mentions, also the ones that are not installed.
  serverExternalPackages: ["exceljs"],
  // A page that was open while the version changed loads again instead of asking for files that are gone.
  deploymentId: process.env.VERSION,
  // Caddy does it.
  compress: !process.env.STANDALONE,
  headers: async () => [{ source: "/:path*", headers }],
} satisfies NextConfig;

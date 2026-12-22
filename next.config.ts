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
  headers: async () => [{ source: "/:path*", headers }],
} satisfies NextConfig;

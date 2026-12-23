import type { MetadataRoute } from "next";

/** Lets a phone keep it among its apps. An iPhone gives notifications only to those. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "سيستم عبدالله بخيت",
    short_name: "عبدالله بخيت",
    lang: "ar",
    dir: "rtl",
    start_url: "/board",
    scope: "/",
    display: "standalone",
    background_color: "#eef3fd",
    theme_color: "#eef3fd",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}

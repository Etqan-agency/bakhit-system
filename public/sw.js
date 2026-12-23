/** Shows notifications while the system is closed. It keeps nothing for later: pages always come from the server. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const windows = () => self.clients.matchAll({ type: "window", includeUncontrolled: true });
/** Safari stops a site that receives a message without showing it. The others allow it while the page is being used. */
const mustShow = /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium/.test(navigator.userAgent);

self.addEventListener("push", (event) => {
  const { title, body, href, tag, always } = event.data.json();
  event.waitUntil(
    windows().then((open) => {
      // Whoever is looking at the system sees the bell move.
      if (!always && !mustShow && open.some((w) => w.focused)) return;
      return self.registration.showNotification(title, {
        body,
        tag,
        data: { href, tag },
        icon: "/icon-192.png",
        badge: "/badge.png",
        lang: "ar",
        dir: "rtl",
      });
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { href, tag } = event.notification.data;
  // Going there is seeing it, like in the bell.
  const [kind, id] = tag.split(":");
  const seen = kind === "notice" ? fetch(`/api/notices/${id}/seen`, { method: "POST" }).catch(() => {}) : undefined;
  event.waitUntil(
    Promise.resolve(seen)
      .then(windows)
      .then(async (open) => {
        const [page] = open;
        if (!page) return self.clients.openWindow(href);
        await page.focus().catch(() => {});
        // Not possible for a page this worker does not look after yet
        return page.navigate(href).catch(() => self.clients.openWindow(href));
      }),
  );
});

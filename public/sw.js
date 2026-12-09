// Dokkan AI (دكان AI) Service Worker — Background Web Push + PWA installability
const SW_VERSION = "dokkan-ai-v4";

function buildStableTag(title, body, route) {
  const raw = `${title}|${body}|${route}`;
  let hash = 0;
  for (let i = 0; i < raw.length; i += 1) {
    hash = (hash * 31 + raw.charCodeAt(i)) | 0;
  }
  return `dokkan-bg-${Math.abs(hash)}`;
}

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== SW_VERSION)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(fetch(event.request));
});

// True Background Web Push: fires even when the browser tab / PWA window is completely closed
self.addEventListener("push", (event) => {
  let data = {
    title: "تنبيه جديد — دكان AI",
    body: "لديك تحديث جديد في متجرك.",
    route: "/orders",
    tag: "",
    icon: "/icons/dukkan-icon-192.png",
    badge: "/icons/dukkan-icon-192.png",
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === "object") {
        const deterministicId =
          parsed.tag ||
          (parsed.notification_id ? `dokkan-notif-${parsed.notification_id}` : "") ||
          (parsed.message_id ? `dokkan-msg-${parsed.message_id}` : "");
        data = {
          title: parsed.title || data.title,
          body: parsed.body || data.body,
          route: parsed.route || data.route,
          tag: deterministicId,
          icon: parsed.icon || data.icon,
          badge: parsed.badge || data.badge,
        };
      }
    } catch {
      const text = event.data.text();
      if (text) data.body = text;
    }
  }

  const finalTag = data.tag || buildStableTag(data.title, data.body, data.route);

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: data.icon,
      badge: data.badge,
      dir: "rtl",
      lang: "ar",
      tag: finalTag,
      renotify: false,
      data: { url: data.route },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetPath =
    (event.notification.data && event.notification.data.url) || "/orders";
  let targetUrl = new URL("/orders", self.location.origin).href;
  try {
    const resolved = new URL(targetPath, self.location.origin);
    if (resolved.origin === self.location.origin) {
      targetUrl = resolved.href;
    }
  } catch {
    // Keep default same-origin fallback
  }

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientsList) => {
        for (const client of clientsList) {
          if (client.url.startsWith(self.location.origin) && "focus" in client) {
            return client.focus().then(() => {
              if ("navigate" in client) {
                return client.navigate(targetUrl);
              }
              return undefined;
            });
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});

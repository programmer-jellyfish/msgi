const CACHE = "msgi-one-v1";
const OFFLINE = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(OFFLINE).catch(() => undefined)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    Promise.all([
      caches.keys().then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))
      ),
      self.clients.claim(),
    ]),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const accept = event.request.headers.get("accept") || "";
  if (!accept.includes("text/html")) return;
  event.respondWith(
    fetch(event.request).catch(() =>
      caches.match(OFFLINE).then((cached) => cached || new Response("Offline", {
        status: 503,
        headers: {"Content-Type": "text/html"},
      })),
    ),
  );
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = String(data.title || "MSGI One").slice(0, 100);
  const options = {
    body: String(data.body || "").slice(0, 250),
    icon: "/icon.svg",
    badge: "/icon.svg",
    data: { link: String(data.link || "/").slice(0, 500) },
    tag: String(data.kind || "general").slice(0, 50),
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const raw = event.notification.data?.link || "/";
  let target;
  try {
    const url = new URL(raw, self.location.origin);
    target = url.origin === self.location.origin ? url.href : self.location.origin + "/";
  } catch {
    target = self.location.origin + "/";
  }
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url === target && "focus" in client) return client.focus();
      }
      return clients.openWindow ? clients.openWindow(target) : undefined;
    }),
  );
});

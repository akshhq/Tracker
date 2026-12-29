const scope = self.registration.scope;
const prefix = "tracker:" + scope + ":";
const cacheName = prefix + VERSION;
const shell = new Set(FILES.map((file) => new URL(file, scope).href));
self.addEventListener("install", (event) =>
  event.waitUntil(
    caches.open(cacheName).then((cache) => cache.addAll([...shell])),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith(prefix) && name !== cacheName)
          await caches.delete(name);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (event) => {
  const r = event.request;
  if (r.method !== "GET" || r.headers.has("authorization")) return;
  const path = r.url.split("#", 1)[0];
  const url = path === scope ? scope + "index.html" : path;
  if (!shell.has(url)) return;
  event.respondWith(
    caches.open(cacheName).then(async (c) => (await c.match(url)) || fetch(r)),
  );
});
self.addEventListener("push", (event) => {
  const tag = event.data?.json()?.tag;
  event.waitUntil(
    self.registration.showNotification("Tracker", {
      body: "You have a reminder",
      icon: scope + "icon-192.png",
      tag,
      renotify: false,
      // Ask the OS to keep the reminder visible even when Tracker is hidden.
      requireInteraction: true,
      actions: [{ action: "open", title: "View reminders" }],
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const planner = event.notification.data?.planner === true;
      const url = scope + (planner ? "#Ambitious%20Planner" : "#Notifications");
      for (const client of await self.clients.matchAll({ type: "window" })) {
        if (client.url.startsWith(scope)) {
          client.postMessage(planner ? "open-planner" : "open-reminders");
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    })(),
  );
});

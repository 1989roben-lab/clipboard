const CACHE_NAME = "memory-shell-v54";
const APP_SHELL = [
  "/?app=v54",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith("memory-shell-") && name !== CACHE_NAME)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "ACTIVATE_UPDATE") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // User content is always network-only and is never written to PWA caches.
  if (url.pathname.startsWith("/api/") || url.pathname === "/health") {
    return;
  }

  if (request.mode === "navigate") {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    event.respondWith(
      fetch(request, { signal: controller.signal })
        .then((response) => {
          if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) {
            throw new Error("Invalid Memory document response");
          }
          if (response.ok) {
            const copy = response.clone();
            caches
              .open(CACHE_NAME)
                .then((cache) => cache.put("/?app=v54", copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => (await caches.match("/?app=v54")) || new Response(
          '<!doctype html><meta charset="utf-8"><p>暂时无法连接 Memory，请联网后重新打开。</p>',
          { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
        ))
        .finally(() => clearTimeout(timeout)),
    );
    return;
  }

  if (APP_SHELL.includes(url.pathname)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches
                .open(CACHE_NAME)
                .then((cache) => cache.put(request, copy));
            }
            return response;
          }),
      ),
    );
  }
});

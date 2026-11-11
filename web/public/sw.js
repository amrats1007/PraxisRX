const CACHE = "praxisrx-shell-v8";
const SHELL = [
  "/",
  "/index.html",
  "/manifest.webmanifest",
  "/pwa-install.js",
  "/brand/praxisrx-app-icon-192.png",
  "/brand/praxisrx-app-icon-512.png",
  "/brand/praxisrx-symbol-light.png",
  "/brand/praxisrx-symbol-dark.png",
  "/THIRD-PARTY-NOTICES.txt",
];
async function cacheShell() {
  const cache = await caches.open(CACHE);
  await cache.addAll(SHELL);
  const index = await cache.match("/index.html");
  const html = await index.text();
  const dependencies = new Set();
  // Vite's current index names the hashed entry scripts/styles and any module
  // preloads. Prepare those files before activation can remove the old cache.
  for (const tag of html.match(/<(?:script|link)\b[^>]*>/gi) || []) {
    const attributes = {};
    for (const match of tag.matchAll(
      /\s(src|href|rel)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
    ))
      attributes[match[1].toLowerCase()] = match[2] ?? match[3];
    const rel = (attributes.rel || "").toLowerCase().split(/\s+/);
    const reference = /^<script\b/i.test(tag)
      ? attributes.src
      : rel.includes("stylesheet") || rel.includes("modulepreload")
        ? attributes.href
        : null;
    if (!reference) continue;
    const url = new URL(reference, new URL("/index.html", location.origin));
    if (
      url.origin === location.origin &&
      url.pathname.startsWith("/assets/") &&
      /\.(?:m?js|css)$/i.test(url.pathname)
    )
      dependencies.add(url.href);
  }
  await cache.addAll([...dependencies]);
  const catalogue = await fetch("/shell-assets.json", { cache: "no-store" });
  if (!catalogue.ok) throw new Error("Offline asset catalogue unavailable");
  const files = await catalogue.json();
  if (
    !Array.isArray(files) ||
    files.some(
      (file) =>
        typeof file !== "string" ||
        !/^\/assets\/[^/?#]+\.(?:js|css|woff2|ttf)$/.test(file),
    )
  )
    throw new Error("Invalid offline asset catalogue");
  // Warm deferred pages at installation without a large parallel request burst.
  // An update activates only after every required public asset is present.
  const deferred = files.filter(
    (file) => !dependencies.has(new URL(file, location.origin).href),
  );
  for (let i = 0; i < deferred.length; i += 4)
    await cache.addAll(deferred.slice(i, i + 4));
}
self.addEventListener("install", (event) => event.waitUntil(cacheShell()));
self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("fetch", (event) => {
  const u = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    u.origin !== location.origin ||
    u.pathname.startsWith("/api/")
  )
    return;
  // Installation metadata must reflect the running host, even if an older
  // manifest remains cached. Use one canonical key for versioned links too.
  if (u.pathname === "/manifest.webmanifest") {
    event.respondWith(
      fetch(event.request, { cache: "no-cache" })
        .then(async (response) => {
          if (response.ok) {
            await caches
              .open(CACHE)
              .then((cache) =>
                cache.put("/manifest.webmanifest", response.clone()),
              )
              .catch(() => {});
          }
          return response;
        })
        .catch(() =>
          caches
            .open(CACHE)
            .then((cache) => cache.match("/manifest.webmanifest")),
        ),
    );
    return;
  }
  if (event.request.mode === "navigate")
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put("/index.html", copy));
          }
          return response;
        })
        .catch(() => caches.match("/index.html")),
    );
  else if (u.pathname.startsWith("/assets/") || SHELL.includes(u.pathname))
    event.respondWith(
      caches.match(event.request).then(
        (cached) =>
          cached ||
          fetch(event.request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches
                .open(CACHE)
                .then((cache) => cache.put(event.request, copy));
            }
            return response;
          }),
      ),
    );
});

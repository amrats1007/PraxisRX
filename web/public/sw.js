// The build replaces this marker with the complete public asset catalogue.
// Raw development copies deliberately cannot install an unversioned cache.
const BUILD = /* PRAXISRX_BUILD */ null;
const PREFIX = `praxisrx-shell-${encodeURIComponent(new URL(self.registration.scope).pathname)}-`;
const CACHE = PREFIX + (BUILD?.id || "unbuilt");
const ASSETS = new Map(
  (BUILD?.assets || []).map((asset) => [asset.path, asset]),
);

async function boundedBytes(response, limit) {
  if (!response.ok || response.redirected || response.type === "opaque")
    throw new Error("Public asset unavailable");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Public asset body unavailable");
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) throw new Error("Public asset exceeds declared size");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

async function verifiedAsset(response, asset) {
  const bytes = await boundedBytes(response, asset.bytes);
  const digest = [
    ...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
  ]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  if (bytes.length !== asset.bytes || digest !== asset.sha256)
    throw new Error("Public asset does not match this application build");
  const headers = new Headers(response.headers);
  headers.delete("Content-Encoding");
  headers.delete("Content-Length");
  return new Response(bytes, { headers });
}

async function fetchPublicAsset(asset, previousCache) {
  const immutable = asset.path.startsWith("/assets/");
  if (immutable && previousCache) {
    try {
      const previous = await caches.match(asset.path, {
        cacheName: previousCache,
      });
      if (previous) return await verifiedAsset(previous, asset);
    } catch {
      // Cache eviction or a different asset version requires a fresh copy.
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  const fetchVerified = async (cache) =>
    verifiedAsset(
      await fetch(asset.path, {
        cache,
        redirect: "error",
        signal: controller.signal,
      }),
      asset,
    );
  try {
    return await fetchVerified(immutable ? "force-cache" : "no-store");
  } catch (error) {
    // The browser's HTTP cache may already have the file from this page's
    // startup. If that response cannot be verified, fetch fresh bytes.
    if (!immutable || controller.signal.aborted) throw error;
    return await fetchVerified("reload");
  } finally {
    clearTimeout(timer);
  }
}

function manifestResponse(manifest = BUILD.manifest) {
  return new Response(JSON.stringify(manifest), {
    headers: { "Content-Type": "application/manifest+json" },
  });
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])]),
    );
  return value;
}

function normalizedManifest(manifest) {
  const result = structuredClone(manifest);
  if (Array.isArray(result.related_applications)) {
    for (const app of result.related_applications) {
      if (app.id !== "/" && app.id !== location.origin + "/")
        throw new Error("Unexpected installation identity");
      app.id = "/";
    }
  }
  return JSON.stringify(canonical(result));
}

async function currentManifest() {
  const cache = await caches.open(CACHE);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch("/manifest.webmanifest", {
      cache: "no-cache",
      redirect: "error",
      signal: controller.signal,
    });
    const bytes = await boundedBytes(response, 64 * 1024);
    const manifest = JSON.parse(new TextDecoder().decode(bytes));
    if (normalizedManifest(manifest) !== normalizedManifest(BUILD.manifest))
      throw new Error("Installation metadata belongs to another build");
    const result = manifestResponse(manifest);
    await cache.put("/manifest.webmanifest", result.clone());
    return result;
  } catch {
    return (await cache.match("/manifest.webmanifest")) || manifestResponse();
  } finally {
    clearTimeout(timer);
  }
}

async function installShell() {
  if (!BUILD || !/^[a-f0-9]{64}$/.test(BUILD.id) || !ASSETS.has("/index.html"))
    throw new Error("A generated application build is required");
  const cache = await caches.open(CACHE);
  try {
    const previousCache = (await caches.keys())
      .reverse()
      .find(
        (name) =>
          name !== CACHE &&
          name.startsWith(PREFIX) &&
          /^[a-f0-9]{64}$/.test(name.slice(PREFIX.length)),
      );
    const assets = ASSETS.values();
    let failure;
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        try {
          while (!failure) {
            const { value: asset, done } = assets.next();
            if (done) return;
            await cache.put(
              asset.path,
              await fetchPublicAsset(asset, previousCache),
            );
          }
        } catch (error) {
          failure ??= error;
        }
      }),
    );
    if (failure) throw failure;
    await cache.put("/manifest.webmanifest", manifestResponse());
  } catch (error) {
    await caches.delete(CACHE);
    throw error;
  }
}

self.addEventListener("install", (event) => event.waitUntil(installShell()));
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      // Wait for all old controlled windows, including frozen ones. Never skip
      // waiting, claim an open document or proactively reload it.
      // Only this registration's old generations belong to this cleanup.
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith(PREFIX) && name !== CACHE)
          .map((name) => caches.delete(name)),
      );
      // Legacy names contain no registration ownership marker. Retire them only
      // when no origin client (including an unresponsive window) can need them.
      if (
        (await self.clients.matchAll({ includeUncontrolled: true })).length ===
        0
      )
        await Promise.all(
          names
            .filter((name) => /^praxisrx-shell-v\d+$/.test(name))
            .map((name) => caches.delete(name)),
        );
    })(),
  ),
);

async function pinnedAsset(path) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(path);
  if (cached) return cached;
  try {
    const response = await fetchPublicAsset(ASSETS.get(path));
    await cache.put(path, response.clone());
    return response;
  } catch {
    return new Response(
      "This application version is unavailable. Keep open work and reconnect before closing the application.",
      {
        status: 503,
        headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" },
      },
    );
  }
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    !BUILD ||
    event.request.method !== "GET" ||
    url.origin !== location.origin ||
    url.pathname === "/api" ||
    url.pathname.startsWith("/api/")
  )
    return;
  if (url.pathname === "/manifest.webmanifest") {
    event.respondWith(currentManifest());
  } else if (event.request.mode === "navigate") {
    // Stay with the complete generation; never cache arbitrary navigation HTML.
    event.respondWith(pinnedAsset("/index.html"));
  } else if (ASSETS.has(url.pathname)) {
    // Canonical keys prevent arbitrary asset/query strings from growing storage.
    event.respondWith(pinnedAsset(url.pathname));
  }
});

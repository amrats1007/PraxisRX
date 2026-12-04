import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash, webcrypto } from "node:crypto";
import vm from "node:vm";
import { createServiceWorkerBuild } from "../scripts/service-worker-build.mjs";

const origin = "https://clinic.example";
const publicPaths = [
  "/index.html",
  "/manifest.webmanifest",
  "/pwa-install.js",
  "/startup.js",
  "/brand/praxisrx-app-icon-192.png",
  "/brand/praxisrx-app-icon-512.png",
  "/brand/praxisrx-symbol-light.png",
  "/brand/praxisrx-symbol-dark.png",
  "/THIRD-PARTY-NOTICES.txt",
];
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

function fixtureFiles(version = "one") {
  const files = new Map(
    publicPaths.map((path) => [path, Buffer.from(path + version)]),
  );
  files.set(
    "/index.html",
    Buffer.from(
      `<html>Public shell ${version}<script src="/assets/entry-${version}.js"></script></html>`,
    ),
  );
  files.set(
    "/manifest.webmanifest",
    Buffer.from(
      JSON.stringify({
        name: "PraxisRX",
        id: "/",
        scope: "/",
        start_url: "/",
        related_applications: [],
      }),
    ),
  );
  files.set(
    `/assets/entry-${version}.js`,
    Buffer.from(`export const version=${JSON.stringify(version)}`),
  );
  files.set(
    "/shell-assets.json",
    Buffer.from(JSON.stringify([`/assets/entry-${version}.js`])),
  );
  files.set("/", files.get("/index.html"));
  return files;
}

async function workerFixture({
  files = fixtureFiles(),
  storage = new Map(),
  version = "one",
  sourceOverride,
  scope = origin + "/",
  clients = [],
  httpCache = new Map(),
} = {}) {
  const source =
    sourceOverride ??
    (await readFile(new URL("../public/sw.js", import.meta.url), "utf8"));
  const generated = createServiceWorkerBuild(source, files);
  const build = generated.build;
  const listeners = new Map(),
    requests = [],
    requestModes = [];
  let claimed = 0,
    skipped = 0;
  const key = (request) =>
    new URL(typeof request === "string" ? request : request.url, origin).href;
  const fetch = async (request, options) => {
    const url = key(request);
    requests.push(url);
    const path = new URL(url).pathname;
    requestModes.push([path, options?.cache]);
    const body =
      (options?.cache === "force-cache" && httpCache.get(path)) ||
      files.get(path);
    if (!body) return new Response("not found", { status: 404 });
    return new Response(body, {
      headers: {
        "Content-Type":
          path.endsWith(".html") || path === "/" ? "text/html" : "text/plain",
      },
    });
  };
  const cacheStorage = {
    keys: async () => [...storage.keys()],
    delete: async (name) => storage.delete(name),
    open: async (name) => {
      if (!storage.has(name)) storage.set(name, new Map());
      const entries = storage.get(name);
      return {
        put: async (request, response) =>
          entries.set(key(request), response.clone()),
        match: async (request) => entries.get(key(request))?.clone(),
        keys: async () => [...entries.keys()].map((url) => new Request(url)),
        addAll: async (paths) => {
          for (const path of paths) {
            const response = await fetch(path);
            if (!response.ok) throw Error("asset missing");
            entries.set(key(path), response);
          }
        },
      };
    },
    match: async (request, options) => {
      const owned = options?.cacheName
        ? [storage.get(options.cacheName)]
        : storage.values();
      for (const entries of owned) {
        if (!entries) continue;
        if (entries.has(key(request))) return entries.get(key(request)).clone();
      }
    },
  };
  const self = {
    addEventListener: (name, callback) => listeners.set(name, callback),
    registration: { scope },
    clients: {
      claim: async () => {
        claimed++;
      },
      matchAll: async () => clients,
    },
    skipWaiting: async () => {
      skipped++;
    },
  };
  const context = vm.createContext({
    self,
    location: { origin },
    caches: cacheStorage,
    fetch,
    URL,
    Request,
    Response,
    Headers,
    crypto: webcrypto,
    TextEncoder,
    TextDecoder,
    structuredClone,
    Uint8Array,
    AbortController,
    setTimeout,
    clearTimeout,
    console,
  });
  vm.runInContext(generated.source, context);
  async function lifecycle(type) {
    let work;
    listeners.get(type)?.({
      waitUntil(value) {
        work = value;
      },
    });
    await work;
  }
  async function request(path, mode = "cors", method = "GET") {
    let response;
    const pending = [];
    listeners.get("fetch")?.({
      request: { url: new URL(path, origin).href, mode, method },
      respondWith(value) {
        response = value;
      },
      waitUntil(value) {
        pending.push(value);
      },
    });
    const result = await response;
    await Promise.all(pending);
    await new Promise((resolve) => setImmediate(resolve));
    return result;
  }
  return {
    storage,
    requests,
    requestModes,
    lifecycle,
    request,
    claimed: () => claimed,
    skipped: () => skipped,
    files,
    build,
  };
}

test("patient navigation never replaces the canonical public cached document", async () => {
  const w = await workerFixture();
  await w.lifecycle("install");
  w.files.set("/patient/private", Buffer.from("PRIVATE PATIENT DATA"));
  await w.request("/patient/private", "navigate");
  for (const entries of w.storage.values())
    assert.match(
      await entries.get(origin + "/index.html").text(),
      /Public shell/,
    );
  assert.ok(
    !w.requests.includes(origin + "/patient/private"),
    "controlled navigation fetched an arbitrary document",
  );
});

test("API, unknown assets and cross-origin responses never enter public caches", async () => {
  const w = await workerFixture();
  await w.lifecycle("install");
  w.files.set("/assets/private-export.js", Buffer.from("PRIVATE EXPORT"));
  await w.request("/assets/private-export.js");
  await w.request("/api/v1/patients", "navigate");
  await w.request("https://other.example/assets/test.js");
  for (const entries of w.storage.values())
    assert.ok(
      !entries.has(origin + "/assets/private-export.js"),
      "uncatalogued asset was cached",
    );
});

test("activation preserves unrelated caches and never takes over open pages", async () => {
  const storage = new Map([["unrelated-app-cache", new Map()]]);
  const w = await workerFixture({ storage });
  await w.lifecycle("install");
  await w.lifecycle("activate");
  assert.ok(storage.has("unrelated-app-cache"));
  assert.equal(w.claimed(), 0);
  assert.equal(w.skipped(), 0);
});

test("installing another generation preserves the active shell and changed network index cannot mix it", async () => {
  const storage = new Map();
  const old = await workerFixture({ storage });
  await old.lifecycle("install");
  const next = await workerFixture({
    storage,
    files: fixtureFiles("two"),
    version: "two",
  });
  await next.lifecycle("install");
  assert.equal(storage.size, 2, "different generations reused one cache");
  old.files.set("/index.html", fixtureFiles("two").get("/index.html"));
  const response = await old.request("/", "navigate");
  assert.match(await response.text(), /Public shell one/);
  assert.equal(old.skipped() + next.skipped(), 0);
});

test("mixed deployment rejects installation without deleting the active generation", async () => {
  const storage = new Map();
  const old = await workerFixture({ storage });
  await old.lifecycle("install");
  const activeKeys = [...storage.keys()];
  const next = await workerFixture({ storage, files: fixtureFiles("two") });
  next.files.set(
    "/assets/entry-two.js",
    Buffer.from("different deployment bytes"),
  );
  await assert.rejects(
    () => next.lifecycle("install"),
    /declared size|match this application build/,
  );
  assert.deepEqual([...storage.keys()], activeKeys);
  assert.match(
    await (await old.request("/", "navigate")).text(),
    /Public shell one/,
  );
});

test("an update can prepare a shared immutable chunk entirely from its previous pinned generation", async () => {
  const storage = new Map();
  const old = await workerFixture({ storage });
  await old.lifecycle("install");
  const files = fixtureFiles();
  files.set("/index.html", Buffer.from("<html>Revised document</html>"));
  const next = await workerFixture({ storage, files });
  next.files.delete("/assets/entry-one.js");

  await next.lifecycle("install");
  assert.ok(!next.requests.includes(origin + "/assets/entry-one.js"));
  const cached = await next.request("/assets/entry-one.js");
  assert.equal(await cached.text(), 'export const version="one"');
});

test("the first install can reuse HTTP cache bytes and refreshes a stale chunk before storing it", async () => {
  const path = "/assets/entry-one.js";
  const files = fixtureFiles();
  const bytes = files.get(path);
  const cached = await workerFixture({
    files,
    httpCache: new Map([[path, bytes]]),
  });
  cached.files.delete(path);
  await cached.lifecycle("install");
  assert.equal(await (await cached.request(path)).text(), bytes.toString());

  const stale = await workerFixture({
    httpCache: new Map([[path, Buffer.alloc(bytes.length, 88)]]),
  });
  await stale.lifecycle("install");
  assert.deepEqual(
    stale.requestModes.filter(([candidate]) => candidate === path),
    [
      [path, "force-cache"],
      [path, "reload"],
    ],
  );
  assert.equal(await (await stale.request(path)).text(), bytes.toString());
});

test("missing cached canonical document never adopts a newer network document", async () => {
  const w = await workerFixture();
  await w.lifecycle("install");
  for (const entries of w.storage.values())
    entries.delete(origin + "/index.html");
  w.files.set("/index.html", fixtureFiles("two").get("/index.html"));
  assert.equal((await w.request("/", "navigate")).status, 503);
});

test("activation only cleans this registration's inactive generations", async () => {
  const storage = new Map();
  const old = await workerFixture({ storage });
  await old.lifecycle("install");
  const other = await workerFixture({ storage, scope: origin + "/other/" });
  await other.lifecycle("install");
  const otherCache = [...storage.keys()].find((name) =>
    name.includes("%2Fother%2F"),
  );
  const next = await workerFixture({ storage, files: fixtureFiles("two") });
  await next.lifecycle("install");
  await next.lifecycle("activate");
  assert.equal(storage.size, 2);
  assert.ok(storage.has(otherCache));
  assert.match(
    await (await next.request("/", "navigate")).text(),
    /Public shell two/,
  );
});

test("legacy caches retire only when no origin clients remain", async () => {
  const storage = new Map([["praxisrx-shell-v9", new Map()]]);
  const occupied = await workerFixture({
    storage,
    clients: [{ id: "unresponsive-window" }],
  });
  await occupied.lifecycle("install");
  await occupied.lifecycle("activate");
  assert.ok(
    storage.has("praxisrx-shell-v9"),
    "an open legacy window lost its cache",
  );
  const empty = await workerFixture({ storage });
  await empty.lifecycle("activate");
  assert.ok(
    !storage.has("praxisrx-shell-v9"),
    "retired legacy cache remains after all origin clients closed",
  );
});

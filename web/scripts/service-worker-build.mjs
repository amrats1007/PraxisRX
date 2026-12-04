import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { constants, gzipSync } from "node:zlib";

export const PUBLIC_SHELL = [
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
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const marker = "/* PRAXISRX_BUILD */ null";
const bundleAsset = /^\/assets\/[A-Za-z0-9_.-]+\.(?:js|css|woff2|ttf)$/;
const compressible = /\.(?:html|js|css|json|txt)$/;

export function createServiceWorkerBuild(source, files) {
  if (source.split(marker).length !== 2)
    throw new Error("Missing unique worker build marker");
  const catalogue = JSON.parse(
    Buffer.from(files.get("/shell-assets.json") || "").toString(),
  );
  if (
    !Array.isArray(catalogue) ||
    catalogue.length > 2048 ||
    catalogue.some(
      (file) => typeof file !== "string" || !bundleAsset.test(file),
    ) ||
    new Set(catalogue).size !== catalogue.length
  )
    throw new Error("Invalid public offline catalogue");
  const paths = [
    ...new Set([...PUBLIC_SHELL, "/shell-assets.json", ...catalogue]),
  ].sort();
  const descriptors = paths.map((path) => {
    const bytes = files.get(path);
    if (!bytes) throw new Error(`Missing public shell file: ${path}`);
    if (bytes.length > 32 * 1024 * 1024)
      throw new Error("Public shell file too large");
    return { path, bytes: bytes.length, sha256: hash(bytes) };
  });
  if (
    descriptors.reduce((size, asset) => size + asset.bytes, 0) >
    256 * 1024 * 1024
  )
    throw new Error("Public shell exceeds offline storage budget");
  const manifest = JSON.parse(
    Buffer.from(files.get("/manifest.webmanifest")).toString(),
  );
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest))
    throw new Error("Invalid public manifest");
  const initialAssets = new Set(["/index.html", "/pwa-install.js"]);
  for (const [, path] of Buffer.from(files.get("/index.html"))
    .toString()
    .matchAll(/\b(?:src|href)=["'](\/assets\/[^"']+)["']/g))
    initialAssets.add(path);
  // Start with the canonical document and its entry assets, then give larger
  // files a head start so they do not stall completion at the end of the queue.
  descriptors.sort(
    (a, b) =>
      Number(initialAssets.has(b.path)) - Number(initialAssets.has(a.path)) ||
      b.bytes - a.bytes,
  );
  const id = hash(
    JSON.stringify({ schema: 1, source: hash(source), assets: descriptors }),
  );
  const build = {
    id,
    assets: descriptors.filter(
      (asset) => asset.path !== "/manifest.webmanifest",
    ),
    manifest,
  };
  return { source: source.replace(marker, () => JSON.stringify(build)), build };
}

export async function writeServiceWorkerBuild(directory) {
  const source = await readFile(resolve(directory, "sw.js"), "utf8");
  const catalogue = await readFile(resolve(directory, "shell-assets.json"));
  const files = new Map([["/shell-assets.json", catalogue]]);
  for (const path of [...PUBLIC_SHELL, ...JSON.parse(catalogue.toString())]) {
    if (!PUBLIC_SHELL.includes(path) && !bundleAsset.test(path))
      throw new Error("Invalid public offline path");
    files.set(path, await readFile(resolve(directory, path.slice(1))));
  }
  const result = createServiceWorkerBuild(source, files);
  const worker = Buffer.from(result.source);
  await writeFile(resolve(directory, "sw.js"), worker);
  files.set("/sw.js", worker);
  await Promise.all(
    [...files]
      .filter(([path]) => compressible.test(path))
      .map(async ([path, bytes]) => {
        const gzip = gzipSync(bytes, { level: constants.Z_BEST_COMPRESSION });
        if (gzip.length < bytes.length)
          await writeFile(resolve(directory, path.slice(1) + ".gz"), gzip);
      }),
  );
  return result.build;
}

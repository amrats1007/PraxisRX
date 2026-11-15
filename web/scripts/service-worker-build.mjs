import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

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
      (file) =>
        typeof file !== "string" ||
        !/^\/assets\/[^/?#]+\.(?:js|css|woff2|ttf)$/.test(file),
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
    if (
      !PUBLIC_SHELL.includes(path) &&
      !/^\/assets\/[^/?#]+\.(?:js|css|woff2|ttf)$/.test(path)
    )
      throw new Error("Invalid public offline path");
    files.set(path, await readFile(resolve(directory, path.slice(1))));
  }
  const result = createServiceWorkerBuild(source, files);
  await writeFile(resolve(directory, "sw.js"), result.source);
  return result.build;
}

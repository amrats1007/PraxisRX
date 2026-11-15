import { readFile, readdir, writeFile } from "node:fs/promises";
import { resolve, relative } from "node:path";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

export function initialFiles(manifest) {
  const files = new Set(),
    visited = new Set();
  function visit(key) {
    if (visited.has(key)) return;
    visited.add(key);
    const chunk = manifest[key];
    if (!chunk) throw new Error(`Missing manifest dependency: ${key}`);
    files.add(chunk.file);
    for (const file of chunk.css || []) files.add(file);
    for (const dependency of chunk.imports || []) visit(dependency);
  }
  for (const [key, chunk] of Object.entries(manifest))
    if (chunk.isEntry) visit(key);
  if (!visited.size) throw new Error("Build manifest has no entry");
  return files;
}

export async function inspectBuild(directory) {
  const manifest = JSON.parse(
    await readFile(resolve(directory, ".vite/manifest.json"), "utf8"),
  );
  const initial = initialFiles(manifest);
  const documentFontFiles = new Set(
    Object.entries(manifest)
      .filter(
        ([source]) =>
          source.startsWith("src/assets/document-fonts/") &&
          source.endsWith(".woff2"),
      )
      .map(([, chunk]) => chunk.file),
  );
  const assets = [];
  for (const name of await readdir(resolve(directory, "assets"))) {
    if (!/\.(?:js|css|woff2?|ttf)$/.test(name)) continue;
    const file = `assets/${name}`;
    const body = await readFile(resolve(directory, file));
    assets.push({
      file,
      bytes: body.length,
      gzipBytes: gzipSync(body).length,
      initial: initial.has(file),
    });
  }
  const sum = (list, key) =>
    list.reduce((total, asset) => total + asset[key], 0);
  const js = assets.filter((a) => a.file.endsWith(".js"));
  const css = assets.filter((a) => a.file.endsWith(".css"));
  const fonts = assets.filter((a) => /\.(?:woff2?|ttf)$/.test(a.file));
  const documentFonts = fonts.filter((a) => documentFontFiles.has(a.file));
  const interfaceFonts = fonts.filter((a) => !documentFontFiles.has(a.file));
  const catalogue = JSON.parse(
    await readFile(resolve(directory, "shell-assets.json"), "utf8").catch(
      () => "[]",
    ),
  );
  const catalogueFiles = new Set(Array.isArray(catalogue) ? catalogue : []);
  const publicFiles = new Set(assets.map((asset) => "/" + asset.file));
  const catalogueProblems = [
    ...[...publicFiles]
      .filter((file) => !catalogueFiles.has(file))
      .map((file) => `Not cached offline: ${file}`),
    ...[...catalogueFiles]
      .filter((file) => !publicFiles.has(file))
      .map((file) => `Offline catalogue references absent asset: ${file}`),
  ];
  return {
    build: relative(process.cwd(), directory),
    metrics: {
      initialJavaScriptGzipBytes: sum(
        js.filter((a) => a.initial),
        "gzipBytes",
      ),
      initialCssGzipBytes: sum(
        css.filter((a) => a.initial),
        "gzipBytes",
      ),
      largestJavaScriptGzipBytes: Math.max(0, ...js.map((a) => a.gzipBytes)),
      allJavaScriptGzipBytes: sum(js, "gzipBytes"),
      fontBytes: sum(fonts, "bytes"),
      fontFiles: fonts.length,
      interfaceFontBytes: sum(interfaceFonts, "bytes"),
      interfaceFontFiles: interfaceFonts.length,
      documentFontBytes: sum(documentFonts, "bytes"),
      documentFontFiles: documentFonts.length,
    },
    assets,
    catalogueProblems,
  };
}

export function violations(report, budgets) {
  const failures = [...(report.catalogueProblems || [])];
  for (const [metric, budget] of Object.entries(budgets)) {
    const actual = report.metrics[metric];
    if (!Number.isFinite(actual) || actual > budget)
      failures.push(`${metric}: ${actual} > ${budget}`);
  }
  if (report.assets.some((a) => /\.(?:woff|ttf)$/.test(a.file)))
    failures.push("Only WOFF2 font assets may be shipped");
  return failures;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const directory = resolve(process.argv[2] || "dist");
  const report = await inspectBuild(directory);
  const budgets = JSON.parse(
    await readFile(
      new URL("../performance-budgets.json", import.meta.url),
      "utf8",
    ),
  );
  const failures = violations(report, budgets);
  console.log(
    JSON.stringify({ metrics: report.metrics, budgets, failures }, null, 2),
  );
  await writeFile(
    resolve(directory, "performance-report.json"),
    JSON.stringify({ ...report, budgets, failures }, null, 2) + "\n",
  );
  if (failures.length && !process.argv.includes("--observe"))
    process.exitCode = 1;
}

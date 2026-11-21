import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

// All stylesheets load at startup, in one fixed order, in development and in
// the production build. Equal-specificity rules in different files resolve by
// stylesheet order; with page-by-page loading that order depended on which
// pages the browser opened first and differed between Vite (one <style> per
// module) and the production chunks, so screens could look different after
// installation.
//
// The order follows ES module evaluation from src/main.tsx (static imports in
// source order, depth first), then dynamically imported pages in discovery
// order: the order development mode already used for the startup stylesheets.

const staticImport =
  /^\s*(?:import|export)\s+(?!type\s)(?:[\w$*{}\s,]+?\s+from\s+)?["'](\.{1,2}\/[^"']+)["']/gm;
const dynamicImport = /\bimport\(\s*["'](\.{1,2}\/[^"']+)["']\s*\)/g;
const extensions = [
  "",
  ".tsx",
  ".ts",
  ".mjs",
  ".js",
  "/index.tsx",
  "/index.ts",
];

/** The import specifiers that can change the order, for cheap change checks. */
export function importSignature(source) {
  return [
    ...[...source.matchAll(staticImport)].map((match) => match[1]),
    "|",
    ...[...source.matchAll(dynamicImport)].map((match) => match[1]),
  ].join("\n");
}

function resolveImport(from, specifier) {
  const base = resolve(dirname(from), specifier);
  for (const extension of extensions) {
    const candidate = base + extension;
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/** Stylesheet paths relative to src/, in cascade order. */
export function stylesheetOrder(srcDirectory) {
  const src = resolve(srcDirectory);
  const visited = new Set();
  const queue = [];
  const stylesheets = [];
  const visit = (file) => {
    if (!file || visited.has(file) || !file.startsWith(src)) return;
    visited.add(file);
    if (file.endsWith(".css")) {
      stylesheets.push(file);
      return;
    }
    if (!/\.(?:tsx?|mjs|js)$/.test(file)) return;
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(staticImport))
      visit(resolveImport(file, match[1]));
    for (const match of source.matchAll(dynamicImport))
      queue.push(resolveImport(file, match[1]));
  };
  visit(join(src, "main.tsx"));
  while (queue.length) visit(queue.shift());
  // Stylesheets outside this graph still get a declared, stable position.
  const remaining = readdirSync(src)
    .filter((name) => name.endsWith(".css"))
    .map((name) => join(src, name))
    .filter((file) => !visited.has(file))
    .sort();
  return [...stylesheets, ...remaining].map((file) =>
    file.slice(src.length + 1).replaceAll("\\", "/"),
  );
}

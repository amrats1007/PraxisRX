import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

// Keep the established cascade: static imports from main.tsx in depth-first
// source order, then dynamically imported pages in discovery order.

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

function stylesheetGraph(srcDirectory) {
  const src = resolve(srcDirectory);
  const insideSource = (file) => !relative(src, file).startsWith("..");
  const path = (file) => relative(src, file).replaceAll("\\", "/");
  const queue = new Set();
  const modules = new Map();
  const order = new Set();

  function imports(file) {
    if (!modules.has(file)) {
      const source = readFileSync(file, "utf8");
      const dependencies = (pattern) =>
        [...source.matchAll(pattern)]
          .map((match) => resolveImport(file, match[1]))
          .filter((dependency) => dependency && insideSource(dependency));
      modules.set(file, {
        static: dependencies(staticImport),
        dynamic: dependencies(dynamicImport),
      });
    }
    return modules.get(file);
  }

  function collect(entry) {
    const visited = new Set();
    const stylesheets = new Set();
    function visit(file) {
      if (visited.has(file)) return;
      visited.add(file);
      if (file.endsWith(".css")) {
        const stylesheet = path(file);
        stylesheets.add(stylesheet);
        order.add(stylesheet);
      } else if (/\.(?:tsx?|mjs|js)$/.test(file)) {
        const dependencies = imports(file);
        dependencies.static.forEach(visit);
        dependencies.dynamic.forEach((dependency) => queue.add(dependency));
      }
    }
    visit(entry);
    return stylesheets;
  }

  const initial = collect(join(src, "main.tsx"));
  const pages = new Map();
  const entries = new Map();
  for (const entry of queue) {
    // Pages are keyed by module name; feature folders are not part of the key.
    const name = path(entry).replace(/^.*\//, "").replace(/\.[^.]+$/, "");
    if (entries.has(name)) throw new Error(`two lazily loaded pages are named ${name}`);
    entries.set(name, path(entry));
    const files = [...collect(entry)].filter((file) => !initial.has(file));
    if (files.length) pages.set(name, files);
  }
  return { order, initial, pages, entries };
}

/** Lazily loaded page modules by name, as paths relative to src/. */
export function pageModules(srcDirectory) {
  return Object.fromEntries(stylesheetGraph(srcDirectory).entries);
}

/** Stylesheet paths relative to src/, in cascade order. */
export function stylesheetOrder(srcDirectory) {
  const { order } = stylesheetGraph(srcDirectory);
  const remaining = readdirSync(srcDirectory, { recursive: true })
    .map((name) => name.replaceAll("\\", "/"))
    .filter((name) => name.endsWith(".css") && !order.has(name))
    .sort();
  return [...order, ...remaining];
}

export function stylesheetPlan(srcDirectory) {
  const { order, initial, pages } = stylesheetGraph(srcDirectory);
  const owners = new Map();
  const lightweightPages = new Set();
  for (const [page, files] of pages) {
    if (files.length <= 3) lightweightPages.add(page);
    for (const file of files) {
      if (!owners.has(file)) owners.set(file, new Set());
      owners.get(file).add(page);
    }
  }

  // Combine adjacent styles for overlapping pages to limit requests. Keep
  // pages with only a few stylesheets from inheriting a larger page's CSS.
  const groups = [];
  for (const file of order) {
    if (initial.has(file)) continue;
    const filePages = owners.get(file);
    const bytes = statSync(join(srcDirectory, file)).size;
    const previous = groups.at(-1);
    const overlaps = previous && [...filePages].some((page) => previous.pages.has(page));
    const sharedPages = previous && new Set([...previous.pages, ...filePages]);
    const samePages = previous && sharedPages.size === previous.pages.size && sharedPages.size === filePages.size;
    const keepsLightweightPages = sharedPages && [...sharedPages].every((page) =>
      !lightweightPages.has(page) || previous.pages.has(page) === filePages.has(page),
    );
    if (samePages || (overlaps && keepsLightweightPages && previous.bytes + bytes <= 36 * 1024)) {
      previous.files.push(file);
      previous.pages = sharedPages;
      previous.bytes += bytes;
    } else {
      groups.push({ files: [file], pages: filePages, bytes });
    }
  }

  const pageGroups = Object.fromEntries([...pages.keys()].map((page) => [page, []]));
  groups.forEach(({ pages }, index) => {
    for (const page of pages) pageGroups[page].push(index);
  });
  return {
    initial: [...initial],
    deferred: groups.map(({ files }) => files),
    pages: pageGroups,
  };
}

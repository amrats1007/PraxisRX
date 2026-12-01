import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { writeServiceWorkerBuild } from "./scripts/service-worker-build.mjs";
import {
  importSignature,
  stylesheetOrder,
} from "./scripts/stylesheet-order.mjs";

const sourceDirectory = fileURLToPath(new URL("./src/", import.meta.url));
const stylesheetModule = "virtual:praxisrx-stylesheets";
const resolvedStylesheetModule = "\0" + stylesheetModule;
const stylesheetImports = () =>
  stylesheetOrder(sourceDirectory)
    .map((file) => `import ${JSON.stringify("/src/" + file)};`)
    .join("\n");

// One startup stylesheet set in one order (scripts/stylesheet-order.mjs), in
// development and in the build, so the cascade never depends on load history.
const stylesheetOrderPlugin: Plugin = {
  name: "praxisrx-stylesheet-order",
  resolveId(id) {
    if (id === stylesheetModule) return resolvedStylesheetModule;
  },
  load(id) {
    if (id === resolvedStylesheetModule) return stylesheetImports();
  },
  configureServer(server) {
    let current = stylesheetImports();
    // Recomputing reads every source file, so only do it when a file appears or
    // disappears, or when a module's import lines change (not on ordinary edits).
    const signatures = new Map<string, string>();
    const signature = (file: string) => {
      try {
        return importSignature(readFileSync(file, "utf8"));
      } catch {
        return "";
      }
    };
    const refresh = (event: string, file: string) => {
      if (!/[\\/]src[\\/][^\\/]+\.(?:css|tsx?)$/.test(file)) return;
      if (event === "change") {
        if (file.endsWith(".css")) return;
        const previous = signatures.get(file);
        const next = signature(file);
        signatures.set(file, next);
        if (previous === next || previous === undefined) return;
      }
      const next = stylesheetImports();
      if (next === current) return;
      current = next;
      const module = server.moduleGraph.getModuleById(resolvedStylesheetModule);
      if (module) server.moduleGraph.invalidateModule(module);
      server.ws.send({ type: "full-reload" });
    };
    for (const file of readdirSync(sourceDirectory))
      if (/\.tsx?$/.test(file))
        signatures.set(
          resolve(sourceDirectory, file),
          signature(resolve(sourceDirectory, file)),
        );
    for (const event of ["add", "unlink", "change"])
      server.watcher.on(event, (file: string) => refresh(event, resolve(file)));
  },
};

// The installed server sends these headers (internal/app/security-headers.json).
// Development applies the same policy so violations appear before installation.
const security = JSON.parse(
  readFileSync(
    new URL("../internal/app/security-headers.json", import.meta.url),
    "utf8",
  ),
) as { contentSecurityPolicy: string; headers: Record<string, string> };
const developmentHeaders = {
  ...security.headers,
  // A <meta> policy cannot carry frame-ancestors; send that part as a header.
  "Content-Security-Policy": "frame-ancestors 'none'",
};

function developmentPolicyMeta(html: string) {
  const hashes = [
    ...html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g),
  ]
    .filter((match) => match[1].trim())
    .map(
      (match) =>
        ` 'sha256-${createHash("sha256").update(match[1].replace(/\r\n?/g, "\n")).digest("base64")}'`,
    )
    .join("");
  const policy = security.contentSecurityPolicy
    .replace("{scriptHashes}", hashes)
    .split(";")
    .map((directive) => directive.trim())
    .filter((directive) => !directive.startsWith("frame-ancestors"))
    .join("; ");
  return `<meta http-equiv="Content-Security-Policy" content="${policy}" />`;
}

function pwaManifest(
  request: IncomingMessage,
  response: ServerResponse,
  next: () => void,
) {
  if (
    !["GET", "HEAD"].includes(request.method || "") ||
    request.url?.split("?")[0] !== "/manifest.webmanifest"
  )
    return next();
  const manifest = JSON.parse(
    readFileSync(
      new URL("./public/manifest.webmanifest", import.meta.url),
      "utf8",
    ),
  );
  const scheme = (request.socket as { encrypted?: boolean }).encrypted
    ? "https"
    : "http";
  manifest.related_applications = [
    {
      platform: "webapp",
      url: "/manifest.webmanifest",
      id: new URL("/", `${scheme}://${request.headers.host}`).href,
    },
  ];
  const body = JSON.stringify(manifest);
  response.setHeader("Content-Type", "application/manifest+json");
  response.setHeader("Cache-Control", "no-cache");
  response.setHeader("Content-Length", Buffer.byteLength(body));
  response.end(request.method === "HEAD" ? undefined : body);
}

// Chrome restores a duplicated tab (and Back/Forward after a discard) from its
// HTTP cache without revalidating "no-cache" responses. Cached source modules
// from an earlier edit session still import siblings by old "?t=" URLs, so the
// tab ran two copies of ui.tsx (two AppContexts) and pages read a null
// context. Development modules are never stored; hashed deps keep their cache.
const developmentNoStore: Plugin = {
  name: "praxisrx-development-no-store",
  configureServer(server) {
    server.middlewares.use((_request, response, next) => {
      const setHeader = response.setHeader.bind(response);
      response.setHeader = (name, value) =>
        setHeader(
          name,
          name.toLowerCase() === "cache-control" && value === "no-cache"
            ? "no-store"
            : value,
        );
      next();
    });
  },
};

export default defineConfig({
  plugins: [
    developmentNoStore,
    stylesheetOrderPlugin,
    react(),
    {
      name: "praxisrx-first-paint",
      transformIndexHtml: {
        order: "post",
        handler(html, context) {
          const symbols = ["light", "dark"]
            .map((theme) => {
              const bytes = readFileSync(
                new URL(
                  `./src/assets/praxisrx-symbol-${theme}.png`,
                  import.meta.url,
                ),
              );
              return `<img class="startup-symbol-${theme}" src="data:image/png;base64,${bytes.toString("base64")}" alt="" width="48" height="48" decoding="sync">`;
            })
            .join("");
          const bootstrap = readFileSync(
            new URL("./public/startup.js", import.meta.url),
            "utf8",
          ).replace(/\r\n?/g, "\n");
          html = html
            .replace("<!-- startup-symbols -->", symbols)
            .replace(
              "<!-- startup-bootstrap -->",
              () => `<script data-startup-bootstrap>${bootstrap}</script>`,
            );
          if (!context.bundle)
            return html.replace(
              /(<meta charset="UTF-8" \/>)/,
              (charset) => `${charset}\n    ${developmentPolicyMeta(html)}`,
            );
          // Let the document's loading screen paint while the full CSS arrives.
          // startup.js fetches code in parallel and executes its canonical URL
          // once CSS is ready, preserving one shared application/context graph.
          return html
            .replace(/<link\b[^>]*\brel="modulepreload"[^>]*>/g, (tag) =>
              tag.replace('rel="modulepreload"', "data-startup-code"),
            )
            .replace(/<link\b[^>]*\brel="stylesheet"[^>]*>/g, (tag) =>
              tag.replace(
                />$/,
                ' media="print" data-startup-styles fetchpriority="high">',
              ),
            )
            .replace(
              /<script\b[^>]*\btype="module"[^>]*\bsrc="[^"]+"[^>]*>\s*<\/script>/g,
              (tag) =>
                tag.replace(
                  'type="module"',
                  'type="application/x-praxisrx-entry" data-startup-entry',
                ),
            );
        },
      },
    },
    {
      name: "praxisrx-offline-chunks",
      enforce: "post",
      async writeBundle(options) {
        await writeServiceWorkerBuild(options.dir || "dist");
      },
      generateBundle: {
        order: "post",
        handler(_options, bundle) {
          // Installation caches the complete version, including deferred pages.
          // This catalogue contains immutable public assets only, never API data.
          const files = Object.keys(bundle)
            .filter((file) => /^assets\/.*\.(?:js|css|woff2|ttf)$/.test(file))
            .sort();
          this.emitFile({
            type: "asset",
            fileName: "shell-assets.json",
            source: JSON.stringify(files.map((file) => "/" + file)),
          });
        },
      },
    },
    {
      name: "praxisrx-pwa-manifest",
      configureServer(server) {
        server.middlewares.use(pwaManifest);
      },
      configurePreviewServer(server) {
        server.middlewares.use(pwaManifest);
      },
    },
  ],
  server: {
    headers: developmentHeaders,
    proxy: { "/api": { target: "http://127.0.0.1:8080", ws: true } },
    // Scratch copies and Playwright traces under .local can be locked and crash the watcher.
    watch: { ignored: ["**/.local/**", "**/test-results/**", "**/playwright-report/**"] },
  },
  preview: { headers: developmentHeaders },
  build: {
    assetsDir: "assets",
    manifest: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            /\/node_modules\/(?:react|react-dom|scheduler)\//.test(
              id.replaceAll("\\", "/"),
            )
          )
            return "react-vendor";
        },
      },
    },
  },
});

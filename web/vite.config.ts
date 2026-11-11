import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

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

export default defineConfig({
  plugins: [
    react(),
    {
      name: "praxisrx-offline-chunks",
      enforce: "post",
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
  server: { proxy: { "/api": { target: "http://127.0.0.1:8080", ws: true } } },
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

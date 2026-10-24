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
  build: { assetsDir: "assets" },
});

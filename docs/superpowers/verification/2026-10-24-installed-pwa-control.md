# Installed PWA control — 2026-10-24

The header installation control now checks `navigator.getInstalledRelatedApps()` for this origin's PraxisRX PWA, in addition to the existing standalone and `appinstalled` signals. It refreshes on page load, focus, pageshow and return to a visible tab. A detected installation disables the existing icon and uses the existing “التطبيق مثبت” / “App installed” labels.

The manifest declares its own web application. Both the Go host and Vite development/preview server resolve the related application ID to the serving origin, preserving the existing `/` app identity, scope, start URL and icons. Production reverse proxy requests use the configured HTTPS deployment convention. The manifest link and shell cache advance to v7 without changing product version 1.0.0.

Early capture of `beforeinstallprompt`, synchronous consumption from the trusted click, and fallback installation help remain intact. Detection does not store a permanent installed flag in local storage. Unsupported or rejected checks retain the normal installation control; unrelated apps do not disable it.

## Verification

- `npm run build`: passed, 1831 modules. Entry `index-BdhJd7Qn.js`, stylesheet `index-yb6MJWaO.css`.
- Chromium and WebKit: **30 tests passed** across `pwa-installed-detection.spec.ts`, installation workflow checks from `app-install.spec.ts`, and `pwa-branding.spec.ts`. The unrelated legacy narrow-header tests were excluded.
- Coverage includes ordinary-tab detection in Arabic/English, reload, installation/removal refresh, preservation of the current form draft, rejected/unsupported detection, unrelated applications, pending detection racing with `appinstalled`, early install prompts, dismissal/re-offer, manifest identity and icon dimensions, and v6-to-v7 offline cache migration.
- `go test ./internal/app -run '^TestPWAManifestUsesCurrentOriginForInstalledAppDetection$' -count=1`: passed. Covers development HTTP, production TLS and reverse-proxy HTTPS identities, GET and HEAD, and cache revalidation.
- Prettier checks and scoped `git diff --check`: passed.
- The existing development URL `http://localhost:5173/manifest.webmanifest?v=7` returned HTTP 200 with self ID `http://localhost:5173/`.

Initial browser runs could not connect to local HTTP servers from the Windows sandbox. The final successful run used an isolated accessible Vite server on port 5187; the sandbox failures were not product failures. Browser API results were simulated for deterministic installation-state coverage. No real OS installation or installer deployment was performed.

Reference: [Chrome installed-related-apps documentation](https://developer.chrome.com/docs/capabilities/get-installed-related-apps).

# Height posture in linked measurement details

Date: 2026-10-25

The fixed Length / height details dialog now lists the built-in Height posture under Linked fields. Its Standing / Recumbent choices and default remain unchanged. Height no longer shows the contradictory no-linked-fields message. Other measurement definitions retain the empty state when appropriate, and additional configured linked fields still render normally.

Only the presentation in `web/src/vitals-settings.tsx` changed. The existing measurement data model, storage, input behavior, and read-only administration details are unchanged.

Verification:

- Prettier check and scoped `git diff --check` passed.
- `npm run build` passed; assets: `index-CssZXMHS.js`, `index-BBdnHPOB.css`.
- The five existing fixed-measurement-card cases passed against the final production build in Chromium (1.3 minutes): Arabic/English, desktop/mobile, light/dark, including the 320px Arabic viewport. They cover posture text, options, read-only details, Escape/focus restoration, compact cards, no horizontal overflow, and no writes.

Local activation:

- `go build -trimpath -o .local/height-posture-linked-field-20261025/clinic-server.exe ./cmd/clinic-server` passed. The module-stat-cache access warning did not prevent a successful build.
- Isolated preflight and post-restart retention checks verified all 82 protected tables with no migration or data delta: two accounts, seven patients, seven visits, settings, and sessions retained; integrity OK and zero foreign-key errors. The runtime key was retained.
- The candidate is active locally, PID 24612. The embedded dashboard and Vite module return HTTP 200; embedded JS/CSS hashes match the final build. Unauthenticated staff-health access returns HTTP 401.
- Consistent pre-restart snapshot: `.local/height-posture-linked-field-20261025/pre-restart-20261025200303.db`.
- Evidence: `.local/height-posture-linked-field-20261025/runtime-retention.json`, `runtime-verification.json`, and `browser-final/`.

These checks cover the local development service. Installers were not rebuilt.

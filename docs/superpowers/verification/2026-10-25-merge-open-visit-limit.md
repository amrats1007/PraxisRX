# Patient merge: alert spacing and open-visit limit

The comparison alert now has a 12px gap below the table. Its Arabic and English text explains that the two patient families may have at most one open visit in total. Other preview conflicts retain a general message.

The preview and transactional commit check now use the visit lifecycle independently of queue/clinical status. Previously they counted only waiting and in-room visits, missing visits that remained open after consultation or cancellation. Two open visits prevent merging, including one on each patient. Closed historical visits do not count. Existing patient-family scope, original ownership, review tokens and transactional checks remain intact.

## Verification

- Regression tests first reproduced the missing lifecycle stages; the final `go test ./internal/operations -run 'TestMerge' -count=1 -timeout=120s` passed in 9.049 seconds.
- New cases cover one open visit on either patient in every stage, two open visits in mixed stages, closed history, preservation of original visits and rejection when a second open visit appears after review.
- `go vet ./internal/operations` passed.
- TypeScript and Vite production build passed (1,843 modules).
- Nine Chromium checks passed in 40.1 seconds, including successful merges with a single open visit on either file, stale-review protection, Arabic confirmation, and alert text/12px spacing at 1440px and 390px in Arabic and English. Desktop and mobile Arabic screenshots were visually inspected.
- Scoped `git diff --check` passed; independent code review found no actionable issues.

## Local development

The final runtime is `.local/merge-open-lifecycle-20261025/clinic-server.exe`. Activation used an isolated preflight and consistent snapshot at `.local/merge-open-lifecycle-20261025/pre-restart-20261025120251.db`. Both retention checks preserved 81 protected tables, two accounts, seven patients, seven visits, settings and the runtime key, with integrity `ok` and no foreign-key errors. No actual patient merge was performed on development data.

The frontend assets are `index-COHjr9tC.js` and `index-BbqEjIct.css`. UI screenshots are retained in `.local/merge-open-visit-20261025/merge-conflict-ar-desktop.png` and `merge-conflict-ar-mobile.png`. Runtime HTTP and asset matching evidence is in `.local/merge-open-lifecycle-20261025/runtime-verification.json`.

Installers were not rebuilt.

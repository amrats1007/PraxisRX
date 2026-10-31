# Independent workspace/application permission verification

The user rejected synchronization of repeated permission rows and explicitly requested independence even for the same application in Doctor and Reception workspaces. Shared role membership remains; each operational application now has its own resource-level matrix. Initial values derive from the existing saved role, and explicit zeros remain denied.

## Backend evidence

- The initial role-seeding regression failed against the old model because the independent scope maps were absent, then passed after adding the model/storage contract.
- New core tests cover deep-copy/merge isolation, independent Doctor clinical/Doctor file/Reception file grants, unknown scopes and invalid resources/levels, explicit zeros, same-scope command revocation/replay, and guardian contact/account separation.
- Auth regressions cover real patient reads and writes through HTTP, missing/invalid contexts, idempotency, transaction revocation races, scope-specific delegation and account previews, metadata close/open controls, dashboard read-only behavior and global notifications, and guardian account administration boundaries. Final full auth run passed in 135.052s.
- The broad `go test ./... -count=1 -timeout=300s` run passed every package except the new Reception dependency regression while its RED reproduction was active. Review identified that Reception result capture/correction requires its own clinical permission row. After adding that row and preserving explicit zero, the complete core suite passed in 11.732s. The other packages in the broad run passed, including app, clinic, documents, operations, setup and storage.
- Targeted whitespace checks passed.

## Frontend evidence

- Production stage build passed. Focused Chromium checks passed 11/11, and focused WebKit checks passed 5/5, including Arabic/English independent edits surviving filtered save/reload, scope-specific actor/transport/cache behavior, role previews and delegation limits.
- Arabic and English screenshots were inspected. They show different saved permission values for clinical, Doctor patient-file and Reception patient-file.
- After the review fixes, the final focused Chromium batch passed 16/16 and the final WebKit batch passed 8/8. The final private production build passed. These include chat-only administrator navigation and selecting a staff colleague through the global staff-directory authority.
- The wider Chromium batch passed 52/55 initially. A native disabled-option assertion was corrected and passed targeted reruns. The two remaining baseline navigation assertions are `inventory-only administrator opens the inventory tool` (Products is absent from the baseline administration catalog) and `legacy full-capability doctor keeps clinical workspace and administrative switch` (the baseline classifies wildcard legacy actors as administrators).

## Independent review

- Go review found the Reception clinical dependency above; fixed with a failing regression and successful full-core verification.
- Frontend review found two Chat edge cases: chat-only administrator workspace reachability and a staff-directory lookup sending an operational context to an account-administration endpoint. Both were reproduced with failing regressions and fixed before the final Chromium/WebKit passes.

## Integration

- All 17 frontend changes were prevalidated against their baseline hashes, copied to the root frontend, and verified against the tested stage hashes. Manifest SHA256: `77deaab53e8c52e680af0fb77e5aa5e1c19facd0105e796899008d15bb561c37`. Patch SHA256: `70a35c149950b556370be1963de099bc2d7072529c6dda67d30dce93abe26e4e`.
- The integrated root `npm run build` passed, with the existing large-bundle advisory. `go build -trimpath -o .local/independent-workspace-permissions-20261031/clinic-server.exe ./cmd/clinic-server` passed. Final targeted `git diff --check` and `gofmt -l` checks passed.
- Tests have used synthetic data only; no live role settings or patient records have been changed.

## Development runtime

- Before replacement, the listener, executable and complete argument list were verified against the existing loopback development server. The previous executable remains available for rollback.
- The new binary started at `2026-10-31T14:57:54Z`, PID `33628`, on `127.0.0.1:8080`, retaining the existing development data/backup directories. Binary SHA256: `84e2ce78dc5178020aa6440306069be5cf86c547c14de52e691ca8822d0ffe21`.
- `/api/v1/health` returned `available` after startup and again in a separate verification request. The served index references `/assets/index-CX9eg5b4.js`; its downloaded SHA256 matches the root production build exactly.
- `.local/dev/active-development.json` now points to the verified runtime. Saved role settings were not edited or independently configured during activation; their existing values seed each scope until a role is saved through the permission editor.

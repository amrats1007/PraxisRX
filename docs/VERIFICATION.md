# Current 1.0.0 and historical verification

Performance work and its measured acceptance limits are recorded separately in [Clinic performance verification, 2026-10-24](superpowers/verification/2026-10-24-clinic-performance.md). That source-level audit does not rebuild or certify the installers listed below.

Latest verification date: 2026-10-14, Africa/Cairo. The installer supports authenticated offline host updates from a newer setup file. All real product, server, client and package versions remain **1.0.0** until the owner explicitly requests a new release. The canonical output is `bin/installers`. Windows 10/11, x86/x64, optional BitLocker and flexible data/backup storage remain the installer policy. The following section is current; earlier corrections are retained below as historical evidence. Local software/build verification is separate from installation on another PC and physical clinic-host acceptance.

## Current main integration and rebuilt installers, 2026-10-14

`main` contains the complete reception/assistant history and the current clinic setup, contacts, public portal, policy, branding and PWA refinements. Commit `875d64f0` preserves the eight final reviewed changes: authorized saved readiness filters/columns, transactional reopening of valid follow-up coordination when an attended visit is cancelled, and the associated regression/fixture corrections. All product/server/client versions remain **1.0.0**, with schema/update protocol **1**.

The production TypeScript/Vite build passed. Native verification uses pinned Go 1.27.1, `GOTOOLCHAIN=local`, `CGO_ENABLED=0`, and serial package execution. All Windows/amd64 cases passed across the retained complete runs and focused reruns; the complete setup run executed in 538.729s, with its eight owner-ACL cases subsequently passing together in 8.747s under the correct temporary-directory environment. The complete Windows/386 suite passed with a 900s aggregate package budget; its setup package passed in 435.647s. Full `go vet ./...` passed for both architectures.

Go 1.27 uses `GOTMPDIR` for `testing.TempDir`. Workspace temporary directories inherited Modify permission without `WRITE_OWNER`, causing the unchanged native restore fixtures to fail during owner restoration. Setting `GOTMPDIR`, `TEMP` and `TMP` to a fresh normal user temporary directory with its existing FullControl permissions resolved the failures. No production/test security guards or existing ACLs were changed. Initial concurrent runs also exceeded the setup package's 300s aggregate budget; the retained resume uses 900s and reuses only passing cases whose inputs were unchanged. The canonical builder source remains unchanged; all packaging, release-descriptor, manifest and payload checks remain active.

Browser verification covers **587 distinct cases**: Chromium 407, Firefox 90 and WebKit 90. Chromium's 404-case run passed 402 cases; its two Windows CRLF fixture comparisons were corrected, and the complete six-case policy file passed on repetition. Firefox/WebKit each passed the 87-case affected scope. All three engines then passed three actual API journeys against the exact x64 server embedded in the current installer, using separate fresh development databases at the permitted loopback origin, with no API mocks. The 48 responsive screenshots and per-engine manifests pin the installer/server/frontend hashes. This is not a full 1,221-case three-engine run.

Source fingerprint checks confirmed that all 660 other recorded source/build inputs remained unchanged; only the two browser fixture files changed. The x64 package was compiled with the final reviewed source staged, and commit `875d64f0` then preserved those exact changes. File-only `deployment/verify-installers.py` passed after both canonical outputs were published, confirming PE architectures, GUI/UAC/DPI manifests, exact allowed ZIP payloads, pinned Go timezone data, version/protocol metadata, checksum sidecars, both client tools, and current embedded frontend/PWA/default-policy bytes. It reports `frontendMatchesCurrentBuild: true`, `defaultPoliciesMatchSource: true`, and `executablesLaunched: false`.

| Current host installer | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 40,285,184 | `eb5109aa08d5dff25197030c862b918dd79a2a32c93e5f492b3811bc423ab1d8` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 39,206,912 | `90df7edee8132f24dbde7ef809a640f3610efc8e936308bc3344bd3b59baa754` |

Evidence, including complete attempt logs, resume provenance, source fingerprints, browser reports/manifests/screenshots and final artifact verification, is retained under `.local/installer-main-integration-20261014/`. These rebuilt same-version packages are **fresh-install-only**; the supported update path still refuses different server bytes at the same version. No clinic host was installed or changed. Clinic-device installation, data-retention, LAN trust and physical printing acceptance remain separate operator checks.

## Earlier reception and assistant workspace verification, 2026-10-14

The approved reception workspace, independent queue/booking permissions, registration/preparation/payment flows, guardian request review, signed follow-up booking, patient file, merge and family messages are implemented on the isolated branch. Concurrent portal/setup/contact/native-copy changes from the other chat are preserved. The doctor workspace retains its existing design. Product 1.0.0 and schema 1 remain fixed.

Full Go tests (`go test ./... -count=1 -timeout=300s`), vet, TypeScript/Vite and current contract tests pass. The three-engine UI run passed 635/636, and its sole Firefox viewport initialization timeout passed unchanged on focused repetition; all 636 cases were executed. Actual three-engine journeys use fresh development databases and the exact x64 server from the verified preview installer, with no API mocks; final engine results are recorded under `.superpowers/sdd/2026-10-13-reception-04-patient-services/task-4-packaged-*-*.txt`. Current real tests separately prove request approval, original arrival/charge/payment IDs, room/finalization separation, signed follow-up atomic booking, exact uploaded PNG authorization, correction, merge, messaging, session/grant loss, transfer verification, manual queue order and policy revocation. Source/head, binary and embedded asset hashes are stored with each engine manifest.

At the owner's request, interim fresh-install 1.0.0 x64/x86 packages are available while final independent review continues. Both architectures passed native tests/vet and `deployment/verify-installers.py`; four verifier tests enforce the exact pinned Go timezone archive and reject arbitrary extra archives. The packaged frontend/default policies match current source. The preview package report, engine evidence, independent review and source-delivery seal are separate from clinic-device installation acceptance. No same-version replacement guard was bypassed.

See [Arabic operational guide](RECEPTION-WORKSPACE-AR.md) and [all decisions and evidence](RECEPTION-IMPLEMENTATION-REPORT-AR.md). Local civil-day/DST tests do not claim real overnight observation. Final source delivery stops on concurrent raw-byte/file/parent-identity changes and retains CREATE_NEW evidence; it is not atomic across paths. Independent review and source delivery are pending in this snapshot.

Final review follow-up: three P2s are addressed (late arrival reason, signing-only exact report attachment, queue payment/preparation badges and protected customization). The 228-case affected-suite run passed on all three engines. Additional protected filter/column regressions and rebuilt preview/package acceptance are recorded in Task16 evidence. Native delivery uses only effective-disabled LFS command configuration, refuses all other helpers and source transforms, and preserves global/user Git configuration. The first preview remains immutable; final source delivery still awaits the reviewed exact manifest.

## Current 1.0.0 public shell, Arabic periods and Chrome installation

Arabic clinic times now have two-digit 12-hour hours and an isolated RTL endpoint: the Arabic `ص`/`م` marker sits physically to the left of the readable numeric time. The enclosing interval retains chronological left-to-right order. English AM/PM, legacy input parsing, closed days, stored schedule values and timezone behavior are preserved. Footer release text is exactly `v1.0.0` below the logo/name and slogan. Public header, main content and footer use a shared 1120px content width with responsive gutters.

Independent geometry checks passed 24 Arabic/English landing/setup/login states at 1920/1366/390/320px. Header, landing, footer overview and copyright edges differ by less than 0.001px; there is no horizontal overflow. Six separate hours captures verify marker-to-digit positions on desktop and mobile. Representative screenshots were opened and inspected. Evidence is under `.local/public-shell-corrections-20261013/`.

The sole 1254px PWA icon was rejected by actual Google Chrome 154.0.8037.99 with `manifest-missing-suitable-icon`; its desktop maximum is 1024px. The manifest now uses real 192px/512px PNG copies of the same selected symbol. A synchronous external `/pwa-install.js` loaded before the manifest captures `beforeinstallprompt` before React mounts, complies with `script-src 'self'`, and holds the single-use event until a direct user click invokes `prompt()`. The visible product/version remains `PraxisRX`/1.0.0; manifest/cache v5 is an asset-cache revision.

All 24 install-control regressions passed in Chromium, Firefox and WebKit, including early events, trusted user activation, dismissal/new prompts, rejection, installed state and actual PNG dimensions. Production files served locally to a normal persistent Google Chrome profile have no installability errors and naturally emit a trusted `BeforeInstallPromptEvent`. A trusted click called Chrome's original `prompt()` with active user activation, consumed the stored event, and displayed no fallback instructions. The headless native choice remained pending after 15 seconds; no installation confirmation was supplied, and a visible native popup or completed clinic-device installation was not observed. `https://PraxisRX:8443` remains unreachable from this test environment with `ERR_NAME_NOT_RESOLVED`.

The service worker now prepares the current index's same-origin hashed JS/CSS dependencies before v5 activation deletes v4. A real HTTP regression reproduced the previous blank offline shell after migration, then passed with the correction. All six metadata/migration checks pass across the three engines: stopping the fixture server with `Cache-Control: no-store` verifies offline HTML, JS/CSS, manifest freshness and API exclusion without relying on HTTP cache. This also corrects the WebKit fixture limitation: routed API responses and `context.setOffline` emulation previously failed inside worker fetches, whereas actual server shutdown passes without skips. All 108 relevant cases are verified: 78 public UI checks, 24 install-control checks and six worker checks. Final production Google Chrome confirms both current hashed bundles are present in `praxisrx-shell-v5` and installation remains eligible.

Production TypeScript/Vite compilation and all canonical host/client packaging steps passed. The local `repackage-verified.ps1` reuses the completed amd64/386 native tests/vet from the preceding brand-order build, checks 411 native inputs have not changed since those checks, and authenticates the preserved verified artifacts before rebuilding the frontend and every package. `deployment/verify-installers.py` passed PE, manifest, ZIP allowlist, version/schema/protocol and SHA256 checks; freshness now also compares bootstrap, manifest, worker and both derived installation icons against current source/build bytes inside each packaged server. Product/package versions stay 1.0.0; final metadata is dated `2026-10-13T09:52:38.5636067Z`.

| Current host artifact | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 39,244,288 | `0cf78d7905c337a558918af7c3000f8f1f4472950413313d953353f3aae4e7bd` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 38,173,696 | `8ee3d7eb8a6fb9bbf8cdb125ccb3ea32455f3961706eb3da205ae2642f43ba33` |

Previous packages are retained under `.local/public-shell-corrections-20261013/prior-installers/installers`. These rebuilt same-version packages are for fresh installation; the authenticated update path still refuses different server bytes with the same version. No existing clinic installation, data or keys were changed. Physical clinic-host and completed Chrome-install acceptance remain separate from these local checks.

## Previous 1.0.0 system logo/name/version order in both languages

System identity groups now use the same physical left-to-right order in Arabic and English: logo, `PraxisRX`, then the product release version where displayed. Native setup keeps the group at the existing language-dependent header edge, measures the entire group before placing it, and aligns the slogan with the name. The shared renderer covers all main wizard states. Web public/setup/login headers and authenticated sidebars use an isolated left-to-right identity group; the footer uses the same compact logo/name group with its existing release label on the right and slogan below. Configured clinic branding remains separate.

The existing native pixel test was observed failing only its eight Arabic DPI/theme cases before the change; all English cases passed. The corrected renderer passed the focused test in 6.246s. Full Windows amd64/386 tests and vet completed in the canonical build (installer suites: 68.646s and 35.871s). Production TypeScript/Vite compilation passed. The x86 Windows resource commit initially failed at `EndUpdateResourceW`; repeating the exact manifest step succeeded, then the remaining canonical checksum/aggregate metadata steps completed through the local `finish-package-metadata.ps1`. The original failed-step log is preserved alongside the recovery record; no builder/runtime retry behavior was changed.

The combined browser run passed 92 of 93 checks across Chromium, Firefox and WebKit. Its WebKit synthetic install-prompt fixture sent the event before the app was ready, opening the fallback instructions. The two synthetic prompt tests now wait for the setup form before sending the event; all 15 app-install checks passed afterward, covering the one previously failed case. Thus all 93 relevant cases are verified. Seven Arabic/English desktop/mobile setup/login/sidebar/footer capture scenarios passed logo order, release placement, active image theme and overflow checks. Representative screenshots were opened and inspected.

Fourteen offscreen screenshots were generated from the delivered installers, covering both languages/themes, initial/completed/release-error owner states and 72/96/144 DPI. All four matching x64/x86 initial pairs are byte-identical. Arabic/light, English/dark, completed Arabic and compact Arabic views were opened and inspected: logo is left, version is right, and the slogan aligns below the name. File-only `deployment/verify-installers.py` passed, including `frontendMatchesCurrentBuild: true`; preview reports bind their captures to the delivered executable hashes. Evidence is under `.local/system-brand-order-20261013/`. All product/package versions remain 1.0.0; final metadata is dated `2026-10-13T08:32:57.4464015Z`.

| Host artifact verified at that revision | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 39,146,496 | `978b27bb57f99866d324c07573705d21a820797dfcd3cb4dbcaedd1d1e42d581` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 38,083,584 | `c0942afa9ee43802f39616e98c11b2e9b2efa959e8e9eacfa3dd26201df5f008` |

Previous packages are retained under `.local/system-brand-order-20261013/prior-installers/installers`. These rebuilt same-version packages are for fresh installation; the supported update path still refuses different server bytes with the same version. No existing clinic host was installed or changed; affected-device acceptance remains unverified.

## Previous 1.0.0 benefit icons beside the title and description

The three homepage guardian-benefit cards now place each icon beside both the title and description: on the right in Arabic and on the left in English. The existing mobile grid is now the base layout, with a fixed 44px icon column and a flexible text column; logical direction determines the side. The CSS-only change keeps text spacing consistent when adjacent cards have different content heights.

All 60 existing homepage/presentation checks passed across Chromium, Firefox and WebKit. Independent geometry checks covered all 24 cards in Arabic/English at 1366px, 960px, 390px and 320px: icons sit on the requested side of both text elements, with a 15px gap and no card or viewport overflow. Before-change captures show the stacked desktop layout; final screenshots were inspected in both languages, including narrow/mobile layouts. Evidence is under `.local/benefit-icon-row-20261013/`.

Production TypeScript/Vite compilation and canonical host/client packaging steps passed for both architectures. The unchanged native implementation reuses the completed full amd64/386 tests and vet recorded in `.local/clinic-hours-12h-20261013/build-installers.log`; no newer native inputs were found. The local `repackage-verified.ps1` records this reuse without changing the canonical builder. File-only `deployment/verify-installers.py` passed, including `frontendMatchesCurrentBuild: true`. All versions remain 1.0.0; final metadata is dated `2026-10-13T07:59:48.3570360Z`.

| Current host artifact | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 39,147,008 | `6506a874e47014672c5c8f4a3570c4d97c8840405bd9cebf647c434e091656c4` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 38,083,584 | `9d0e9bd84e526c19c175bc2ef9950071fb8510c7f1e8cf480bdcf20944f04fd4` |

Previous packages are retained under `.local/benefit-icon-row-20261013/prior-installers/installers`. These rebuilt same-version packages are for fresh installation; the supported update path still refuses different server bytes with the same version. No existing clinic host was installed or changed; affected-device acceptance remains unverified.

## Previous 1.0.0 clinic hours in the 12-hour format

The homepage clinic-hours card now formats each local opening/closing time in the 12-hour system: `16:17 – 22:17` becomes `4:17 م – 10:17 م` in Arabic and `4:17 PM – 10:17 PM` in English. Midnight/noon use 12 with the correct period. Each endpoint is independently isolated inside the left-to-right range so Arabic period markers stay with their own numbers. Weekly-hours precedence, legacy schedules and closed days remain; schedule storage and editing retain their existing local-time values. One-digit legacy hours such as `9:00`, accepted by backend parsing, also receive the period marker.

The combined homepage/presentation suite passed all 60 checks across Chromium, Firefox and WebKit, including actual glyph-position assertions for `9:00`, `ص`, the separator, `1:00` and `م`. A legacy compatibility test was observed failing before the parser correction; all 21 presentation checks passed again after that correction. Arabic/English desktop and Arabic 390px/320px captures confirmed correct marker order and no horizontal overflow. Evidence is under `.local/clinic-hours-12h-20261013/`; the earlier incorrect marker geometry is retained alongside final captures.

The full canonical `deployment/build-installers.ps1` passed Windows amd64/386 tests and vet (installer suites: 31.838s and 65.585s). After the final frontend-only parsing correction, production TypeScript/Vite compilation and the unchanged canonical packaging steps ran again for both architectures, reusing the completed native checks. The local `repackage-verified.ps1` records that bounded reuse; it does not modify the canonical builder. File-only `deployment/verify-installers.py` passed, including `frontendMatchesCurrentBuild: true`. All versions remain 1.0.0; final metadata is dated `2026-10-13T07:51:39.2079573Z`.

| Current host artifact | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 39,147,008 | `ff792aa53ff1d7eb4d988e756aa710da9c3c4389ce639e5769095a3c8c6afe3a` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 38,083,584 | `73247086b03db0645ddb8d81cff71c4b73ec0d0d6748837b863441ec8a8b48c8` |

The previous map-layout packages are retained under `.local/clinic-hours-12h-20261013/prior-installers/installers`. These rebuilt same-version packages are for fresh installation; the supported update path still refuses different server bytes with the same version. No existing clinic host was installed or changed; affected-device acceptance remains unverified.

## Previous 1.0.0 homepage map action beside the address

The homepage clinic-location action now sits opposite the address in the same row, above the phone list. Arabic/English reading direction determines the opposing edge; narrow layouts wrap the action after the address before the separator and phones. The shared contact component enables this layout only on the homepage, retaining its HTTPS validation and external-link attributes.

All 54 existing homepage/presentation browser checks passed across Chromium, Firefox and WebKit. Desktop Arabic/English and 390px Arabic captures were opened and inspected; geometry confirmed 44px vertical overlap between the desktop address/button and no mobile overflow. Evidence is under `.local/clinic-map-row-20261013/`.

Canonical `deployment/build-installers.ps1` passed production frontend compilation, full Windows amd64/386 native tests and vet, and bundled host/client generation. Installer package suites passed in 34.796s and 37.052s. File-only `deployment/verify-installers.py` passed, including `frontendMatchesCurrentBuild: true`. All versions remain 1.0.0; metadata is dated `2026-10-13T07:31:13.4456951Z`.

| Current host artifact | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 39,147,008 | `1bfb42c876d07eca81aa1f50b8bf16737eba98d6e6c0915bdae8fb692e1d0c96` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 38,083,584 | `502cbe4cecd72c9fb1fc75d4521932d7a7281dee6f39c592ea3b337e56e952f4` |

Prior installers are retained under `.local/clinic-map-row-20261013/prior-installers/installers`. These rebuilt same-version packages are for fresh installation; the supported update path still refuses different server bytes with the same version. No existing clinic host was installed or changed; affected-device acceptance remains unverified.

## Previous 1.0.0 clinic slogan and homepage identity

The homepage now presents the welcome on its own line, the configured clinic slogan below it, then the uploaded logo beside the clinic name with specialty/qualifications below the name. The previous public physician line is replaced by the slogan. Both description blocks fit on two lines at the tested desktop width and wrap normally on mobile. Initial clinic setup and clinic settings expose optional Arabic/English slogans; older clinic settings without slogans remain valid. Each field is limited to 200 Unicode code points in backend validation. Physician account/identity fields remain separate, with no database or API version migration.

Tests were observed failing for the missing slogan controls, unknown setup fields and missing length validation before implementation. Config/auth/app tests cover setup, settings persistence, public reads, editing/clearing, independent languages, retained physician identity and rejected overlong values without writes. Browser checks passed 54 homepage/presentation tests and 75 setup/settings tests across Chromium, Firefox and WebKit; 12 final layout/mobile/capture checks also passed. Two existing duration tests had incorrectly required an absent `value` attribute; they now accept absent or empty controlled-input values while still rejecting a populated preset. Arabic/English desktop hero and Arabic mobile screenshots were opened and inspected.

Canonical `deployment/build-installers.ps1` passed production frontend compilation, full Windows amd64/386 native tests and vet, and generated all bundled host/client artifacts. Installer package suites passed in 32.202s and 33.287s respectively. `deployment/verify-installers.py` passed current embedded frontend, PE/manifests, ZIP membership, metadata/version and SHA256 checks, reporting `frontendMatchesCurrentBuild: true`. All product/package versions remain 1.0.0; metadata is dated `2026-10-13T07:15:07.6154531Z`. Evidence is under `.local/clinic-slogan-20261013/`.

| Host artifacts for the 2026-10-13 slogan correction | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 39,147,008 | `b63f1352e2db546e6afe924bb3f5d7ef199353695d49d349159cf84d18a3f091` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 38,083,584 | `690668bc067d44e7db91e9846d3e8f7233b1026655252ec7c060682c3a4de23a` |

Previous installers are retained under `.local/clinic-slogan-20261013/prior-installers/installers`. These rebuilt 1.0.0 packages are for fresh installation; the supported update path still refuses different server bytes with the same version. This work built local artifacts and used synthetic data for verification without installing or changing an existing clinic host. Existing-device acceptance remains unverified.

## Previous 1.0.0 English product name in both display languages

The system name is now exactly `PraxisRX` in Arabic and English: web headers/sidebar, footer attribution, unnamed-clinic fallbacks, and native setup/update/uninstall/completion/error text. Both wordmarks draw adjacent Latin `Praxis` and `RX` spans in left-to-right order. Native Arabic titles retain their bundled Arabic face; the product name uses bundled Inter in both languages. Configured clinic names and historical installer authority identifiers retain their existing behavior.

The canonical `deployment/build-installers.ps1` completed successfully: production frontend build, full native tests and vet on Windows amd64 and 386, then bundled server/client/host artifacts. Installer package suites passed in 43.489s and 33.402s respectively. A previous full run correctly caught an obsolete test requiring an Arabic product-name font; its existing assertion now verifies the Latin wordmark in both locales and the retained Arabic title font. All product/package versions remain 1.0.0; package metadata is dated `2026-10-13T06:48:34.2981978Z`.

Focused browser verification passed 22 Chromium checks, all 22 Firefox checks after retrying one transient install-button interaction, and 21 WebKit UI checks. WebKit also passed canonical online PWA metadata checks, but its unchanged offline manifest fetch failed under Windows offline emulation and remains unverified. Separate Arabic/English checks confirmed the correct fallback name on the landing page and both portal login pages. Setup/footer screenshots were inspected in both languages.

`deployment/verify-installers.py` passed the exact current frontend, PE/manifests, embedded ZIP membership, version/metadata and SHA256 checks for both host/client architectures, reporting `frontendMatchesCurrentBuild: true`. Eight offscreen previews from the delivered host installers covered both languages/themes; all four matching x86/x64 pairs were byte-identical. Arabic/light and English/dark delivered screenshots were opened and inspected. Source and compiled-frontend scans found no Arabic product-name transliterations. Evidence is retained under `.local/english-system-name-20261013/`.

| Host artifacts for the 2026-10-13 English-name correction | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 39,147,520 | `e5d04f2cae771267f560c82db6904ca6a025309db744835c4c7d51a356c3fd7c` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 38,083,072 | `7a2fc1045613444becba3745d08544d9e02543b5de4fa9868f1408997f457553` |

Previous installers are retained under `.local/english-system-name-20261013/prior-installers/installers`. These rebuilt 1.0.0 packages are for fresh installation; different server bytes with the same version still do not qualify for the supported update path. This work built and previewed local artifacts without installing or modifying a clinic host. Existing-device acceptance remains unverified.

## Previous 1.0.0 portal workspace packaging

The user installed on another computer in local-only mode and did not see the portal changes. The canonical installers still carried the 2026-10-11 build; the updated frontend was built on 2026-10-12 but had not been packaged into the host installers. File-only inspection of the previous x64 server found neither the current frontend entry nor the administrative switch and workspace-role markers. Local-only mode changes the listener, not the embedded frontend.

The user explicitly chose to retain 1.0.0. `deployment/build-installers.ps1` completed successfully on the current source: production frontend build, full native tests and vet for both Windows amd64 and 386, then server/client payload and host installer generation. Setup package tests passed in 141.473s and 160.688s respectively. Package metadata is dated `2026-10-12T12:55:20.1728097Z`; all versions, schema and update protocol remain unchanged.

`deployment/verify-installers.py` now additionally checks that the exact current frontend index and its referenced compiled JS/CSS bytes occur inside each packaged server. The retained previous x64 server failed this freshness check; both new host installers pass it along with the existing PE, manifests, ZIP membership, metadata and SHA256 checks. The validator reports `frontendMatchesCurrentBuild: true` and launches no executables. This checks the current frontend entry and referenced bundles; it is not a separate completeness audit of every public asset.

| Host artifacts for the 2026-10-12 portal packaging | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 39,148,544 | `882341378fd167e5675d4fd240173d73ece845edc00663a62bc107faabb03a70` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 38,083,584 | `6e214bf201e08e4046c80fe38ca068357739ff49c5a86a7c35516bbe608a58ed` |

Previous matching installers and server/client metadata are retained under `.local/portal-workspaces/prior-installers-20261012/installers`. These rebuilt 1.0.0 packages are for fresh installation. The supported update path still refuses different server bytes with the same version; no same-version replacement policy, host uninstall, data reset, service/network change or target-machine installation was performed. The user's other-computer installer identity/data-retention details and affected-host acceptance remain unverified.

## Previous 1.0.0 retry after reopening a partially removed host

The user reported a new full-uninstall retry failure on this development computer: `uninstall retry found a replaced or new object`, with network restoration and both installed roots remaining. An elevated, read-only native inventory captured at `2026-10-11T19:22:10.8149391Z` found all 43 saved objects and all 12 root/control witnesses unchanged. Only `data/clinic.db-wal` and `data/clinic.db-shm` were new; both were created at `2026-10-11T18:43:39.5172423Z`. The protected receipt records completed clinic service deletion, pending network restoration and no file-deletion intent. Its SHA256 was `0a1eb63b595ba96b7a88d7578d9eb062a21e842889fc41a8c0f3072ace15f02a`. The helper read only the receipt and native file metadata, without opening clinical records or changing installed objects.

The installer update/schema inspection opened SQLite with `mode=ro`. A disposable WAL-mode fixture reproduced that inspection creating both sidecars without changing the main database bytes. [SQLite documents that read-only WAL connections can create these files](https://www.sqlite.org/wal.html#read_only_databases). Native update inspection now refuses an existing or unreadable uninstall namespace under the setup mutex before opening SQLite, while normal inspection still reads committed WAL data.

Full-removal retry recovery can append only newly pinned, formerly absent `clinic.db-wal` and `clinic.db-shm` identities. It requires recorded, plan-bound clinic service removal, no file-deletion progress, the unchanged original database/data directory/root witnesses, all original entries and control hashes, exact names and ordinary native file custody. Existing sidecar replacements, reintroduced objects, unrelated additions and changed original evidence remain rejected. The appended identities are verified and durably saved before further removal intent; interrupted receipt publication accepts only this bounded extension of the exact original inventory.

Inventory refusals now carry the affected path and distinguish new, replaced, reintroduced, missing and duplicate objects. Arabic/English reports retain the original diagnostic cause, including when bounded recovery is refused. The pending network item is translated in Arabic.

Focused verification passed with an ordinary Windows user token and normal user TEMP: actual SQLite read-only reopen/native-pin recovery, 15 native refusal cases including a real hardlink, 25 rejected receipt extensions, unchanged subsequent retry, and typed diagnostic preservation (`4.724s`). Two private ACL integration tests and symlink creation skipped because their required privileges were unavailable. The update suite passed in `12.135s`, including prevention of sidecar creation and visibility of committed WAL; UI uninstall tests passed in `8.906s`, and the durable augmented-inventory publication regression passed in `6.368s`. Independent production review found one diagnostic-preservation issue, which was corrected and re-reviewed with no remaining findings. Earlier broader sandbox fixture failures were rerun successfully by the canonical build with normal user TEMP, without changing installed ACLs or weakening tests.

Canonical `deployment/build-installers.ps1` and file-only `deployment/verify-installers.py` exited 0. Frontend build, full `go test ./... -count=1 -timeout=300s` and `go vet ./...` passed for Windows amd64 and 386; setup test durations were `178.442s` and `250.337s`. Reviewed production source hashes remained unchanged. Package metadata is dated `2026-10-11T19:57:29.6282759Z`; host, server and client versions remain 1.0.0.

An independent final file-only review at `2026-10-11T19:58:47.4384331Z` repeated installer verification successfully, confirmed all four host/client architectures and GUI/UAC manifests, exact public archive members and payload hashes, and all six reviewed production source hashes. It launched no generated executable and reported no findings.

| Host artifact for the 2026-10-11 correction | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 39,117,312 | `19a41500080ebe91c15ea97999acbe29da74dd25dac0420501bbf740e04a02dd` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 38,052,864 | `fa62055b35840f04f3eabbdd3bc0d2dc27ea560674c6526bffd2af68aca3995b` |

Evidence is retained under ignored `.local/uninstall-retry-investigation`. The native private-fixture RED run reproduced the rejection under administrator authority using disposable workspace files. The final elevated fixture run was canceled at Windows elevation before the test started; it is not recorded as passing. Installation removal and network restoration have not been executed by the agent in this correction; affected-host completion remains pending the user's retry with the corrected installer. The older acceptance report below belongs to the earlier installation and does not establish completion of this new removal.

## Previous 1.0.0 authenticated full-uninstall retry

Affected-host read-only evidence showed the original DHCP and automatic DNS configuration had returned, with a valid renewed lease at `192.168.1.5/24` instead of the original `192.168.1.3/24`. The adapter GUID, profile identity/name, gateway and DNS servers matched; the installer-owned Private category still differed from original Public. The protected uninstall receipt had completed service/trust/shortcut/hosts/firewall removal but not network restoration, so file deletion had not started. These snapshots do not establish internet reachability or the exact cause of the earlier timeout.

Native restoration now reuses an already original semantic IPv4/DNS configuration when the existing required DHCP address-readiness proof is present. It restores only the owned category and verifies a fresh final snapshot. Ownership, fresh Expected state, independent DNS source, manual configuration, compound gateway provenance and interface-index guards remain intact. Normal restoration and its bounded waits are unchanged; no new gateway or internet-readiness requirement was added.

The network journal inspection pin is released with the public inspection pin at the existing inventory custody handoff. Fresh root identities and control hashes are checked before deletion, private authority checks remain enabled, and unrelated effect handles remain usable. Retained receipt cleanup and repeated Close stay idempotent.

Final local verification:

- New native network fixtures reproduced unnecessary IPv4 writes before the change, then passed all four tests and fifteen subcases. The affected native restore suite passed in 34.861s with no skips. It covers renewed leases, automatic and independent manual DNS, already original profiles, fresh final drift, absent lease evidence and refusal of foreign state. All network mutators are shadowed.
- Disposable native file fixtures reproduced the retained journal handle blocking directory deletion, then passed all three handoff/lifetime tests in 2.233s. They assert actual journal/root absence and surviving effect custody; production private permissions were not relaxed.
- Independent task and combined source reviews found no actionable issue. Reviewed source hashes and scoped whitespace checks passed.
- Canonical `deployment/build-installers.ps1` exited 0, including frontend build, complete `go test ./... -count=1 -timeout=300s` and `go vet ./...` on Windows amd64 and 386. Setup package durations were 165.586s and 189.768s. The version remains 1.0.0; metadata is dated `2026-10-11T15:01:26.5568387Z`.
- An initial build used repository scratch directories whose inherited permissions prevented native fixture owner/DACL publication. Diagnostic test overlays exposed `Access is denied` before update staging/freezing. The unchanged failing tests passed in 8.843s after directing GOTMPDIR, TEMP and TMP together to a disposable directory beneath normal user TEMP. No host ACL change or production/test weakening was needed.
- `deployment/verify-installers.py` exited 0 after file-only inspection of all four host/client PE architectures, manifests, sidecars, metadata, exact embedded archives, hashes and frozen protocol/schema/version. It launched no executable.

| Current host artifact | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 39,084,032 | `3f3eaf9e32a3d411f3389d64714f9fe9b25db752e7acf27756de125aa154d251` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 38,014,464 | `5b394d905085417d7554f47605b1889761d126bb3ff58ad20903184b33399964` |

Evidence is retained under ignored `.local/uninstall-network-retry-*`, `.local/restore-retry-*` and the read-only diagnostic helper/fixture. The validation token was not Administrator. Agent-run checks used synthetic fixtures and file-only inspection; the agent did not execute a real installer/uninstall, clinic service, trust, firewall, network setter or installed-data deletion.

Affected-host acceptance reported by the user on 2026-10-11: the rebuilt installer displayed completed removal, and the copied final report listed network restoration, installed files/data and both `C:\Program Files\PraxisRX` and `C:\ProgramData\PraxisRX` roots as completed, with no remaining/manual items. External/cloud backup archives and personal browser files were retained as specified. This confirms the user-reported full-uninstall retry result. Independent post-removal filesystem inspection, internet reachability and reboot persistence were not measured.

## Previous 1.0.0 offline installer updates

A completed installer-owned host can update when the supplied target has a higher numeric release, the same architecture, protocol 1 and supported schema 1. The installer authenticates the retained journal/config/server, recovery binding and service authority before effects. Same version/same server bytes opens the matching installation; equal version with different server bytes and older, incompatible or incomplete sources are refused. No internet discovery, download or automatic version bump was added. Higher versions in fixtures and previews are fictional test data.

The transaction stages and validates the actual target descriptor, checks capacity per selected volume, disables/stops services, exports and authenticates an encrypted checkpoint, then publishes the target and checks authenticated loopback readiness before release. Existing accounts, clinical data, paths, original key/TLS/recovery material and recovery phrase remain bound to the clinic. Its existing public client connection ZIP remains byte-identical. Browser assets update with the host; updating separate Windows client tools is a later explicit scope.

Durable intent/completion receipts and the private server maintenance barrier coordinate interruption and retry. Missing/conflicting active controls remain blocked, including after they disappear from a previously observed pending transaction. Failed target database/WAL writes restore from the checkpoint. Exact original object identities, authenticated hashes and complete inventory are checked through restore publication; replacement, extra/missing children and copied-key rewrites are refused. Both services are disabled again before rollback stops so queued recovery cannot run during restoration, including a partially completed initial freeze. Original start policies/running states return after the durable boundary. Retry after durable success or rollback only completes bookkeeping and cannot replay an old checkpoint over subsequent clinic writes.

One conservative recovery limit is deliberate: if metadata preparation fails before its complete file evidence is durable, the exact authenticated stage is retained and the transaction remains pending for inspection. It is not automatically adopted or deleted. Archive and receipt evidence are retained; pending UI cannot authorize Open. Ordinary setup, permission repair and uninstall are blocked during a pending update. Terminal immutable history supplies exact ownership for subsequent uninstall without claiming unknown files.

Final verification:

- The canonical `deployment/build-installers.ps1` completed with exit 0 on final formatted source, rebuilding all four host/client executables. `npm run build`, full `go test ./... -count=1 -timeout=300s` and `go vet ./...` passed for Windows amd64 and 386 with pinned Go 1.27.1. Setup package durations were 137.833/178.290s; host UI 55.818/57.311s; platform 41.905/68.477s; application 22.898/41.601s, respectively amd64/386. Metadata is dated `2026-10-11T12:33:06.9272460Z`.
- Independent source reviewers closed all scoped findings. Real synthetic vault/SQLite/export/local-restore transactions cover running/stopped success, separate/canonical legacy state rollback, optional guard ordering, target writes and post-boundary retry. Eight reviewer regressions passed in 4.842s and the broad update suite in 13.616s; the native owner's verbose frozen run executed all native fixtures with zero skips. These use injected SCM/process/readiness boundaries and synthetic owned directories.
- `deployment/verify-installers.py` passed file-only inspection of all four PE architectures and GUI/UAC/compatibility/DPI manifests, sidecars, hashes, metadata, exact embedded ZIP members, original notices, version 1.0.0 and protocol/schema 1. It launched no executable. Its independent malformed PE/ZIP/JSON, frozen-version, exact integer and disabled-assertion regressions passed.
- Changed Go source formatting and staged patch whitespace passed. Final executable and validator sources matched the recorded frozen SHA256 inventory. Thirty hidden native GDI captures cover confirmation/pending/rollback, Arabic/English, light/dark and every narrow-width scroll page. Root checked representative final Arabic and English captures, including the compact English caption and explicit LTR backup path; these are source-dialog fixtures, not target-machine acceptance.

| Offline update build artifact | Bytes | SHA256 |
| --- | ---: | --- |
| `bin\installers\PraxisRX-Setup-x64.exe` | 39,083,008 | `7c31b74b8cad776f0350251b580784ff6c91b6dd0d3d064047b24e6b2e2964cc` |
| `bin\installers\PraxisRX-Setup-x86.exe` | 38,012,928 | `250695b8b147666d70cf62113c65b78e13c94974da1b9ff018a4405597a186d9` |
| `bin\installers\client-tools\PraxisRX-Client-Setup-windows-x64.exe` | 10,767,872 | `32fcf65409639d3baea6c97f98aa8e449417446c331fce984d85b0afce036d20` |
| `bin\installers\client-tools\PraxisRX-Client-Setup-windows-x86.exe` | 10,325,504 | `1ef860ece66527c91ae2d034f972a7403c30b8345d2412869f5de031bdcaa57e` |

Both hosts embed the identical public generic client ZIP (9,299,854 bytes, SHA256 `bd378c23e459d78b1b367da513885bbf662c6c82f5a463ba7627f7b3b9453ead`). The existing installed clinic-specific public connection package is retained during host update; fresh installation still creates it normally.

Evidence is retained under ignored `.local/offline-installer-update` in the delivery checkout: final build/inspection/source hashes, independent reports and native dialog captures. The validation token was not Administrator. Actual elevated installation, private authority/DPAPI/service integration, unsupported-filesystem behavior and physical clinic-host/other-PC acceptance remain separate pending checks in [update acceptance](UPDATE-ACCEPTANCE.md) and [installation acceptance](INSTALLATION-ACCEPTANCE.md). No real installer/update/uninstall, clinic service, trust, firewall or network operation was executed for this work.


## Previous 1.0.0 temporary network identification correction

The reported `MI RESULT 7,Set-NetConnectionProfile` occurred after IPv4 changes triggered network identification. Read-only diagnosis of the same PC at `2026-10-10T18:39:52Z` found the protected network receipt in `restoring`, the exact requested manual IPv4/gateway/DNS still present, and Public category. Its original adapter GUID, CIM profile ID and profile-name hash had already returned. Copy, TLS and recovery initialization stages were retained; service installation and completion were false. The diagnosis collected no private keys, recovery phrase, bootstrap token or clinic database and ran no network setter.

The selected Public-to-Private opt-in now completes before DHCP/IP/DNS/route writes. The original lease proof is checked before that first effect and again before DHCP disable. Only a typed CIM exception with the exact command identifier `MI RESULT 7,Set-NetConnectionProfile` is retried, within one twelve-second deadline and fresh guards for original identity, name, category, configuration and lease proof. Other errors propagate. Category writes use the freshly selected original profile object. An interface-index change within the waiting operation is refused; legitimate reindexing before invocation remains supported.

After IPv4 changes, the script waits for the exact original profile and full requested configuration. Original Public may be observed while polling, but successful application requires the actual requested Private category. Restoration first restores owned IPv4/DHCP/DNS, then waits for the original profile even on a static adapter without lease evidence. Public undo uses the fresh settled category, covering a cached Private profile reactivated by DHCP. Deadlines are checked after reads and before category writes. A foreign identity, Domain transition or incompatible configuration is retained and cannot authorize a category change.

The Go controller may wait only when the profile name is the sole failing ownership field. Name substitution is used in a scratch comparison to decide whether read-only waiting is safe; mutation still requires the unchanged strict ownership check on the real fresh snapshot. Original evidence is immutable. Uninstall preflight remains strict, and saved receipts are not rewritten or migrated.

Focused regression evidence:

- Five Go wait tests reproduced the missing name-settling behavior (RED, 2.941s), then passed on final source (GREEN, 3.434s). They cover fresh real Expected evidence, immutable Before, the normal fast path, caller deadline/cancellation and immediate refusal of independent adapter/profile/category/address/DNS/route conflicts. The canonical static check required direct `defer cancel()` custody for the bounded context; the refined source passed focused tests and full amd64 vet before the final canonical build.
- The isolated native ordering fixture reproduced the same typed CIM exception and exact reported command identifier (RED, 5.238s). All native network regressions then passed (118.457s), including Private-before-IPv4, exact-error retry, nonretryable errors, temporary Public returning to actual Private, fresh cached-category restoration, true original static restoration, foreign-profile refusal and slow-read deadlines. Every network mutator is shadowed inside the child process.
- The final pre-Private lease-proof safeguard and strengthened index regression passed focused reruns (6.202s and 7.538s). The index fixture changes every synthetic address/route interface index and proves configuration still matches, so refusal specifically protects the invocation-local index boundary; entry reindexing still passes.
- Independent source review approved the final implementation with no remaining findings. Oversized composed lease/profile test fixtures use a test-only file transport; smaller fixtures still exercise the unchanged production command transport. Assertion coverage and production `nativeNetworkRun` are retained.

Final canonical delivery verification:

- `deployment/build-installers.ps1` completed with exit 0, rebuilding all four host/client executables. Frontend build, full `go test ./... -count=1 -timeout=180s` and `go vet ./...` passed for Windows amd64 and 386. Full setup tests took 129.040s/178.430s; host UI tests took 38.296s/50.283s. Metadata is dated `2026-10-10T19:20:46.7974226Z`.
- Independent file-only inspection passed at `2026-10-10T19:22:00.832371+00:00`: all four PE architectures and GUI/UAC/compatibility/DPI manifests, hashes, sidecars, metadata and embedded archives agree. Both exact server hashes are unchanged from the retained attempt's release, preserving the staged-resume release boundary. The inspector launched no executable.
- Both hosts embed the identical refreshed generic client ZIP (9,300,026 bytes, SHA256 `7ae5ed44734429a0834af7f5ec6bb144412d4e4a8650d8aad0449a93d97d230a`). This build payload contains client executables and build hashes; clinic-specific public trust/connection material is still added by successful host setup.
- All nine frozen production sources match. Eight delivered-EXE previews cover Arabic/English, light/dark and both architectures at 120 DPI; every PNG matches the prior verified form design, and all four architecture pairs are byte-identical. Preview mode uses fictional adapters and does not read or change actual networking. Scoped formatting and whitespace checks passed.

| Current artifact | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 38,308,352 | `e815f6fa4221062d843e00931899299ade5f6a48f6d3412a4ecf9ead21cee2fa` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 37,287,936 | `5ea856fde9c7367282a92441f9c625f952c56cfbe36206685410ef6fc93ab7e5` |
| `bin/installers/client-tools/PraxisRX-Client-Setup-windows-x64.exe` | 10,767,872 | `be958cb915a537562031fefe1b2673c6c57827d3aa69edaebe2e5bcd64a7a4c3` |
| `bin/installers/client-tools/PraxisRX-Client-Setup-windows-x86.exe` | 10,324,992 | `69e65d7210422c1e6dc0d740f95cb8c42e4d411b69295686c148765cb648c19f` |

Evidence is under ignored `.local/network-identifying-fix`: sanitized same-PC diagnosis, regression logs, source review and delivery inspection. Actual installation, reboot persistence and controlled rollback remain target-PC acceptance work in `docs/CLINIC-CLIENT-ACCEPTANCE.md`. This correction does not perform a live network restore or replace the saved recovery material.

## Earlier 1.0.0 DHCP gateway source correction

The reported `requested original manual gateway has inconsistent active/persistent state` was reproduced by read-only local adapter evidence: DHCP is enabled in both sources; the active DHCP-origin address and registry lease agree; the active default route is NetMgmt/0, with no persistent or configured manual gateway. Native route Origin also reports Manual, so an Origin-only change would not correct this state. Windows documents that [NetMgmt includes DHCP network-management routes](https://learn.microsoft.com/en-us/windows/win32/api/netioapi/ns-netioapi-mib_ipforward_row2).

Optional protected lease evidence now distinguishes this narrow candidate without changing the raw route protocol. Qualification requires one matching active DHCP address, an inspected empty configured gateway list, a matching in-subnet leased gateway, a unique active NetMgmt/0 tuple and no persistent same-hop route. Missing or contradictory evidence preserves the previous asymmetric-manual-route rejection. Original manual pairs remain intact even when their per-store metrics differ.

Before disabling DHCP, the production script checks that the protected lease provenance has not changed. Scoped DHCP set/restore use the documented default paired-store operation. Before creating addresses or routes, a bounded wait checks both stores for the candidate next hops. Original candidates must disappear naturally; changed/new tuples are retained and cause a refusal. A legitimate retry may retain only an exact unique owned NetMgmt/256 route already present in the same pre-disable store. Restoration permits unique subsets of unchanged active candidate survivors, retains unrelated manual routes, removes only the owned installer tuple, and verifies a fresh matching DHCP address after re-enabling DHCP. The reacquired address/gateway may change, and an empty new gateway is allowed.

The fresh-failure resume banner is explained by verified installer control flow: the initial protected journal is saved before network preparation, and this gateway rejection occurs before the network receipt or later installation stages are saved. Re-reading that journal can therefore show an existing setup from the failed attempt itself. No journal deletion or actual install/uninstall was used for this correction.

Focused regression evidence on frozen production source:

- Go tests reproduced the original rejection, duplicate matching address ambiguity, partial candidate-survivor rollback rejection and uninspected null/absent manual-gateway source. Final lease regressions passed in 3.200s. They cover protected JSON evidence, unchanged manual pairs, desired paired ownership, changed lease reacquisition, exact survivor subsets and rejection of foreign/duplicated/persisted candidate tuples.
- Isolated native PowerShell fixtures reproduced capture/persistence/restore failures (14.389s), premature restore completion (4.557s), post-disable route adoption and partial-survivor refusal (11.484s), and duplicate owned-route adoption (4.585s). Final native lease regressions passed on amd64 in 35.767s. Every OS mutator is shadowed; independent active/persistent DHCP state, lease removal, same-store retry, pending fresh lease, empty/new gateway and safe refusal are exercised through the production script.
- Independent source/test review approved the bounded implementation with no remaining actionable finding. Formatting and scoped whitespace checks passed. Native fixture success and read-only capture are separate from physical installation acceptance.
- Fresh read-only `NativeNetworkController.Capture` followed by pure `ValidateNetworkSnapshot` succeeded against the same actual selected adapter on amd64 (`2026-10-10T17:35:57.0027619Z`) and 386 (`2026-10-10T17:36:10.4928419Z`). Both captured the original active NetMgmt/0, empty persistent route store and agreeing DHCP lease sources. The helpers call neither Apply nor Restore; this confirms the reported pre-mutation validation is corrected locally, without claiming a completed physical network transition.
- The canonical `deployment/build-installers.ps1` completed successfully, rebuilding all four host/client executables. Frontend build, complete `go test ./... -count=1 -timeout=180s` and `go vet ./...` passed for Windows amd64 and 386. Full setup tests took 83.879s/108.392s; full host UI tests took 39.713s/42.198s. Aggregate metadata is dated `2026-10-10T17:46:06.1117972Z`.
- Independent file-only artifact inspection passed at `2026-10-10T17:46:42.319196+00:00`: all four PE architectures and GUI/UAC/compatibility/DPI manifests, hashes/sidecars and metadata agree. Each host embeds the correct per-architecture server archive and the identical new generic client ZIP. All nine frozen production source hashes match. The inspector did not launch the executables.
- Eight isolated delivered-EXE previews cover Arabic/English, light/dark and both architectures at 120 DPI. Every PNG matches the previously verified network-form design; x64/x86 counterparts are byte-identical. Preview data is fictional and does not read or change actual networking.

| Current artifact | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 38,299,648 | `93dddb106b95bb82660c4c30742312eb09053755731f16c7449e414c2ad09d85` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 37,280,256 | `f069e1d4e46b05cb80337a27414b5b27bc2eeb6be4a32af6b7d117fcd0f26736` |
| `bin/installers/client-tools/PraxisRX-Client-Setup-windows-x64.exe` | 10,760,704 | `4a342f376730a3b419b62cfc904cd39c8baa91d312165440d02f0bb60504dd83` |
| `bin/installers/client-tools/PraxisRX-Client-Setup-windows-x86.exe` | 10,319,360 | `4c1a84e0312424301b505dcfcfe475b70dfa4e583b41af351f53446c1c334581` |

The generic embedded client ZIP is 9,297,294 bytes, SHA256 `12df7731ea96b201f93cb4c79196a5083be612baa379f5ab2ee0ba76a7de1140`. This build payload contains the two executables and build hashes. Clinic-specific public trust/connection material is added when the host installation creates its transferable clinic client package; raw client executables are not that complete package.

Evidence is under ignored `.local/gateway-origin-fix` (Go RED/GREEN logs, canonical build log, frozen source hashes, delivered previews and artifact checks) and `.local/gateway-retained-investigation` (native RED/GREEN logs, native origin evidence, read-only production capture/validation and independent source review). Physical installation, persistence after reboot and rollback on an affected or separate target PC remain acceptance work in `docs/CLINIC-CLIENT-ACCEPTANCE.md`.

### Same-PC early-attempt permission recovery

After the refreshed installer was retried, startup refused an additional personal FullControl grant on the native ProgramData namespace. Elevated read-only diagnosis confirmed one explicit personal ACE on `C:\ProgramData\PraxisRX` and its inherited copies on the empty `data`, `backups` and `recovery` directories. Configuration, journal, state and application descriptors remained private; the sole file was the initial setup journal, with all five stage flags false, no network receipt and no clinic/guard services. Its retained server hash matched the current x64 server. The existing complete-installation permission-repair gate was left unchanged.

After independent source review and a successful read-only proposal, the user explicitly approved revoking only those four grants on the same computer. A one-off guarded helper reused the existing full pinned inventory/revocation engine, held the setup mutex, required the exact native SID/paths/descriptors, bounded empty inventory and unchanged journal digest, and then verified the exact resulting descriptors plus ordinary `ExistingPlan`/permission readback. Apply completed with `verified=true`. The journal stayed byte-identical: SHA256 `c1872a21326d0bae6168afeaf09c38453d6795bc74cdcd40d7c0e6372be2d324`. No files were deleted or rewritten, no saved plan was executed, and no service, certificate or network operation ran. Existing installer artifacts remain unchanged; this repairs startup permissions, not a completed physical clinic installation.

Evidence is in ignored `.local/startup-acl-investigation`: sanitized installed diagnostics, independent authority review, helper source/build, read-only `repair-inspect.json` and successful `repair-applied.json`. PowerShell's ACL serializer reordered the root ACEs; the helper's exact descriptor constants were grounded in the native `GetSecurityInfo` order before approval, with comparisons and all guards retained. [Microsoft documents](https://learn.microsoft.com/en-us/troubleshoot/windows-server/windows-security/dont-have-permission-access-folder) that Explorer's Continue action can add an individual account grant; the actual origin of this PC's grant was not established.

## Earlier 1.0.0 adapter selector redraw correction

Switching adapters could paint a rectangular dropdown-item highlight over the rounded closed selector and use the wrong caption/arrow padding. The owner-draw callback treated the collapsed selection field like a list row. It now distinguishes `ODS_COMBOBOXEDIT` and uses the same closed-control renderer as normal painting, preserving the supplied DC clip and restoring its state. Genuine dropdown rows keep their selection highlight. Adapter selection, validation and networking effects are unchanged. The selection-field distinction is documented by [Microsoft's DRAWITEMSTRUCT reference](https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-drawitemstruct).

Fresh verification on frozen source and delivered artifacts:

- The regression reproduced the rectangle in all eight Arabic/English, light/dark and 96/144-DPI variants before the fix (7.513s). It uses native selection-field coordinates, erases the region, clips the DC and sends the actual parent owner-draw message. Ordinary, selected and focused collapsed-state pixels now match the clean renderer exactly (5.678s); a no-op handler cannot pass. Dropdown highlight and native arrow-key switching also pass, including generated change notifications, current/editable IPv4 and Public/Private consent state.
- Complete `go test ./cmd/clinic-setup -count=1 -timeout=180s` and `go vet ./cmd/clinic-setup` passed on Windows amd64 (23.535s) and 386 (21.127s). Independent source/test review has no actionable issue. Formatting and scoped whitespace checks passed.
- Both host installers were rebuilt. Independent file-only inspection passed all four PE architectures, GUI/UAC/compatibility/DPI manifests, hashes, sidecars, metadata preservation and embedded ZIP integrity. Server/client executables and payload metadata remain identical to the verified baseline; the client ZIP remains 9,286,579 bytes with SHA256 `a8f26bced8c39446227284e4296e615a0d65c02aecf2e19bbf49b7d6dc287fc0`. Build metadata is dated `2026-10-10T16:29:39.5587840Z`; artifact inspection completed at `2026-10-10T16:30:21.309492Z`. All six frozen production source hashes match.
- Eight delivered-EXE isolated native previews cover Arabic/English and light/dark at 120 DPI. x64/x86 counterparts match byte-for-byte and match the preceding form-design previews. These static captures confirm the layout is retained; the owner-draw and keyboard regressions above separately cover the reported switching behavior. Tests/previews use owned synthetic windows and fictional adapters, without changing real networking, certificates, hosts, firewall, services or clinic records. Confirmation on the affected PC remains separate.

| Current host installer | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 38,273,024 | `f7e40e61f7b37cf46ff379ffeb9f905ccb11fc935f021b863af69b5ddc15e264` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 37,254,144 | `02af00e1ba3a20072eaec3842be6a2e7fb784b1cadf15dccce0b9b8dacf198d6` |

Evidence is under ignored `.local/network-combo-fix`: `red-drawitem.log`, `green-drawitem.log`, `source-review.md`, `build.log`, delivered PNGs, `native-preview-comparison.json`, `delivered-artifact-validation.json`, `delivered-artifact-review.md` and `frozen-source-validation.json`. Previous form-design evidence remains under `.local/network-design`.

## Earlier 1.0.0 native clinic network form

The native Windows form separates the short adapter selector from the full NIC description and current network status. Address and subnet mask share a row with RTL reading order, while all numeric editors use the bundled Latin font and LTR editing. Rounded fields, a distinct trust option, complete switch/DHCP guidance and a separated footer follow the installer's light/dark theme. Current IPv4 uses its own LTR display control beside the localized status, avoiding mixed-direction control glyphs. Adapter refill, input validation, explicit Public-to-Private consent, Private/Domain handling and cancel behavior are preserved.

Wrapping text is measured with the actual native font and rendered with matching multiline styles. Layout reserves the longest adapter description/status/trust caption and fits a separate owned theme to the available work area. The previous minimum 72 DPI remains; ordinary small-display fixtures fit, while insufficient space produces an actionable error. Generic error/completion dialogs retain their previous presentation.

Fresh verification on frozen production source:

- Native regressions reproduced numeric-font inconsistency, insufficient guidance height and clipped long adapter captions. Focused tests passed in 5.288s after correction, including actual multiline glyph rendering, native adapter/checkbox keyboard and click behavior, Domain preservation, theme/subclass lifetime and normal/small/high-DPI bounds. The Arabic 800x560 work-area fixture renders a complete 420x535-pixel form at 72 DPI.
- Complete `go test ./cmd/clinic-setup -count=1 -timeout=180s` and `go vet ./cmd/clinic-setup` passed on Windows amd64 (28.715s) and 386 (31.358s). Formatting and scoped whitespace checks passed. Independent source/visual review has no outstanding finding.
- Both host installers were rebuilt with the verified per-architecture server and identical client payloads. Server/client executables and release/client metadata remain byte-identical to the prior correction. Independent inspection passed all four PE architectures, GUI subsystems, UAC/compatibility/DPI manifests, hashes, sidecars and independent ZIP payloads. The embedded client ZIP remains 9,286,579 bytes with SHA256 `a8f26bced8c39446227284e4296e615a0d65c02aecf2e19bbf49b7d6dc287fc0`. Metadata is dated `2026-10-10T16:11:39.8811361Z`; artifact inspection completed at `2026-10-10T16:12:07.558447Z`, and all six frozen production source hashes still match.
- Eight isolated native captures from the delivered installers cover Arabic/English and light/dark at 120 DPI. x64/x86 counterparts match byte-for-byte and match the independently reviewed source previews. All controls, guidance and footer remain visible. Captures use fictional adapters and documentation-range addresses through `--preview network`; they do not run installation or read/change actual network settings. Physical installation and assistive-technology acceptance remain separate.

| Current host installer | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 38,272,512 | `1b4cc29b1fd79c9881d99adcd662f38d233b193350266e96750bd4fd4c8acfa2` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 37,253,632 | `2c13f13f0de7dbbd9eb27ad40020ef4bad76ccff33a6e7deac7051ea9964a5e9` |

Evidence is under ignored `.local/network-design`: delivered native PNGs, `ar-small-fit.png`, `delivered-architecture-preview-comparison.json`, `delivered-artifact-validation.json`, `delivered-artifact-review.md` and `frozen-source-validation.json`. Build and independent native review are recorded in `.local/network-design-build.log` and `.local/network-design-review.md`. Existing installation, networking and client-removal behavior remains covered by the earlier verification below.

## Earlier 1.0.0 empty IPv4-store discovery correction

The reported LAN selection failed with `CmdletizationQuery_NotFound_AddressFamily,Get-NetIPAddress`. Windows can report this `ObjectNotFound` category when a filtered store has no IPv4 objects, including a DHCP adapter's empty PersistentStore. Address and route readers now translate only that category together with the exact cmdlet identifier to an empty collection. Other errors still propagate. All eleven query sites use the corrected readers, preserving selected-interface filtering through discovery, capture, application, verification and restoration. Missing requested addresses still fail verification.

The wizard previously treated discovery failure as dialog cancellation and checked Local automatically. It now reports the failure while preserving LAN selection. Starting without accepted network settings repeats selection and returns on error/cancellation before installation work. Deliberate dialog cancellation keeps its previous behavior.

Fresh evidence:

- New native-script tests failed before the fix with the reported address/route identifiers (13.374s), then all native-script tests passed (35.469s), covering empty active/persistent stores, apply/verify/restore and non-benign error propagation. The native-radio regression separately reproduced automatic Local selection. Focused UI tests passed (3.565s); complete UI tests/vet passed on amd64 (29.320s) and 386 (30.981s).
- Actual production-script discovery on the development host failed the exact Get-NetIPAddress identifier before correction and returned two adapters afterward. This was read-only; only counts/error identifiers were recorded. No real network, trust, hosts, service or firewall settings were changed. Retry on the user's affected PC remains separate.
- Canonical `deployment/build-installers.ps1` exited 0. The frontend build (39.03s), full `go test ./... -count=1 -timeout=180s` and `go vet ./...` passed on both Windows architectures. Full setup suites passed in 76.841s/118.404s and host UI suites in 49.063s/46.134s. Both host and client architectures were rebuilt with the correction. Independent source review has no actionable finding. Formatting passed with checkout line endings normalized in an ignored copy; whitespace checks passed.
- Independent artifact inspection passed all four PE architectures, GUI subsystems, UAC/compatibility/DPI manifests, sidecars and metadata. Each host embeds its appropriate server archive and the identical new client archive (9,286,579 bytes; SHA256 `a8f26bced8c39446227284e4296e615a0d65c02aecf2e19bbf49b7d6dc287fc0`). Build metadata is dated `2026-10-10T15:23:38.5590234Z`; inspection completed at `2026-10-10T15:24:48.004157Z`. No delivered installer/client executable was launched.

| Artifact at this earlier correction | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 38,236,672 | `fde57e807c77e32f47aa3dd2b2caeebcfb6f7875b69b4d3f199da88c76fcb95f` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 37,221,376 | `7245dd2d6d17af2a82c2ea049bf88b0867c41e868a1cf20737fc5f1e178a023f` |
| `bin/installers/client-tools/PraxisRX-Client-Setup-windows-x64.exe` | 10,745,344 | `02eef776496aa55daeaf3ecd459586f8efbabfda2adc8be3fa951ef0e10d3284` |
| `bin/installers/client-tools/PraxisRX-Client-Setup-windows-x86.exe` | 10,304,000 | `862c15bac8dd557a84370fcb44b0fc708bd24990024cf6201a1f24fbcc00a61a` |

Evidence is under ignored `.superpowers/sdd/2026-10-09-clinic-network-clients`: `empty-store-red.log`, `empty-store-green.log`, `native-discovery-before-after.json`, `empty-store-fix-review.md`, `empty-store-build.log` and `empty-store-artifact-validation.json`. Administrator-token mutation fixtures and physical installation/removal acceptance retain their earlier limitations; [the checklist](CLINIC-CLIENT-ACCEPTANCE.md) now includes this empty-store case.

## Earlier 1.0.0 canonical name and framed symbol

First-party source, default clinic origins, installer messages, public download names and documentation use PraxisRX. The GitHub repository is `amrats1007/PraxisRX-Pediatrics`, with the local origin updated. The physical project folder rename remains pending because Windows reports it in use while the project is open in Codex.

Existing migration marker 1 retains exact authenticated runtime, shortcut and recovery authority; new local migrations use marker 2 and the canonical origin. DNS case equivalence is limited to the branded ASCII hostname with the exact HTTPS scheme/8443 port. Managed hosts mappings retain exact address, whitespace and ownership markers. Prior uninstall retry evidence and Intent/Done keys remain unchanged; only public labels and displayed origins are canonicalized. New public client kits use the canonical origin, while existing client receipts retain their exact-kit repair contract.

The canonical `deployment/build-installers.ps1` completed with fresh frontend build, full `go test ./... -count=1 -timeout=180s` and `go vet ./...` on amd64 and 386. Independent delivered-artifact inspection passed for both host installers and both client executables: hashes, PE architectures, GUI/UAC/DPI manifests and exact independent server/client ZIP payloads agree with `installers.json`.

Native symbol rendering passed 16 DPI/language/theme combinations, including unchanged PNG colors/alpha, rounded frame sides, text spacing and stable GDI ownership. Real final x64 executable previews were inspected in English/light, English/dark and Arabic/light. Chromium and Firefox offline theme-switch tests passed; Windows WebKit skips this existing test because its offline emulation blocks valid cached PNGs. Evidence is under `.local/branding-20261010/`. No clinic installation or physical host acceptance was performed.

| Final host installer | SHA256 |
| --- | --- |
| `PraxisRX-Setup-x64.exe` | `CC44C5B73415D6AF7825BFA023E51A5739D12305FB1BA5D8724F89939C7B8CDC` |
| `PraxisRX-Setup-x86.exe` | `37586F8FF26F19C1A047F8B0D8A5AB7453756593407AADE58EF0A5B60B920AEA` |

## Earlier 1.0.0 clinic networking and client setup

New LAN installation shows the chosen adapter and editable current IPv4, mask, gateway and DNS. The installer captures the original address/DHCP/DNS/profile settings before changes, verifies active and persistent state, and conditionally restores its changes after a failed attempt. A trusted clinic network can explicitly opt into Private; Domain and unrelated profiles are preserved. The firewall rule is restricted to the clinic executable, TCP 8443, selected local IPv4 and subnet. Windows protection remains enabled. Switch-only addressing supports an empty gateway/DNS; DHCP reservations/exclusions remain external network administration.

Successful LAN installation generates `ClientSetup/PraxisRX-Client-Package.zip` beneath the actual installed program directory and shows its selectable path in completion and reopened Installation information. The transferable ZIP contains the public CA, connection manifest, Arabic instructions and both client executables. It contains no private keys, recovery material or clinical data. The client tool installs/repairs managed local CA trust, hosts mapping, shortcuts and its Apps registration, offers static client addressing when needed, verifies HTTPS, and supports offline removal of its own components. Existing/changed artifacts are retained; explicit reviewed adoption is separate. Installed-tool removal uses an authenticated staged helper and reports pending reboot cleanup when applicable.

Fresh verification on the delivered source and artifacts:

- Canonical `deployment/build-installers.ps1` exited 0. `npm run build`, complete `go test ./... -count=1 -timeout=180s` and `go vet ./...` passed for Windows amd64 and 386, followed by both client/server/host builds with Go 1.27.1. Full host UI suites passed in 48.925s/59.786s; setup suites passed in 59.296s/97.387s. Frontend build passed in 14.81s. Build metadata is dated `2026-10-09T20:57:13.6393745Z` (23:57 Cairo); independent artifact validation completed at `2026-10-09T21:01:49.283484Z` (2026-10-10 00:01 Cairo).
- Regression evidence covers saved intent before mutation, independent original DHCP/DNS sources, requested/changed state restoration, partial network persistence, invalid keyboard submission, final-completion save failure and retry, small-screen/high-DPI native bounds, legacy current certified IPv4/prefix selection, exact kit authority/inventory, canonical public PEM, client provenance/adoption, offline removal, interrupted two-slot receipt publication, independent retirement recovery and same-path helper staging. Tests use injected effects, synthetic files/windows and local fixtures. Administrator-token protected receipt/staged-helper fixtures explicitly skipped on this executor; sandbox access is not an elevated Windows token.
- Independent source reviews approved the shared network/host integration, client lifecycle fixes and public kit. All actionable findings were fixed with regressions and reviewed again. The final artifact inspector passed all four PE machines, GUI subsystems, version/compatibility/DPI manifests, client `requireAdministrator` and host `asInvoker` levels, SHA256 sidecars and release/client metadata.
- Each host contains exactly two independent embedded ZIPs: its architecture-specific server/release/notices archive and the identical 9,284,802-byte client executable/hash archive. The latter SHA256 is `6b2cd04e70885da67eafbbffd7286c045aca5e4371d332be55a85c7eac73f1f7`; it has exactly two EXEs and `client-executables.json`, with no clinic CA, connection manifest or secret data. The actual clinic-specific public kit is created during host installation. Formatting and whitespace checks pass.

| Delivered artifact | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 38,228,992 | `06A7E239E76C8008B45DBD624137C6C3780CE00EF0768B0211EC55A86421E726` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 37,212,672 | `5A46CE4D4E72CE69100E141F3D7F0408989093DD48FB983ED780ECAA37466146` |
| `bin/installers/client-tools/PraxisRX-Client-Setup-windows-x64.exe` | 10,743,808 | `b68bfdff8abd81f811d1f3f92c51ed4f89a211a3d9c8040ff3a930a2ac3287cb` |
| `bin/installers/client-tools/PraxisRX-Client-Setup-windows-x86.exe` | 10,302,464 | `43e6e2980b25c75985b9000f4aae372bb58d436c5e4f056a0e744032d5197b9f` |

The raw client EXEs above are build artifacts; deployment uses the complete ZIP generated by the installed LAN host. No real adapter, trust store, hosts file, firewall rule, installed service, Apps entry or reboot queue was changed, and the delivered installers/client tools were not launched. Actual Windows 10/11 x86/x64 UAC, host/client installation, reboot, switch/router connectivity and removal acceptance remain pending on disposable or clinic machines. Use [the Arabic installation guide](INSTALLATION-AR.md) and [the network/client acceptance checklist](CLINIC-CLIENT-ACCEPTANCE.md). Evidence is under ignored `.superpowers/sdd/2026-10-09-clinic-network-clients`: `canonical-build.log`, task reports/reviews, `delivered-artifact-review.md` and `delivered-artifact-validation.json`.

## Earlier 1.0.0 retained service identity

After the reported service-deletion failure, startup refused the retained installation with `permission repair refuses an unrelated non-FullControl grant`. Elevated read-only ACL metadata from the same affected computer confirms that the app, ProgramData namespace and configuration roots remain protected and administrator-owned, with only SYSTEM/Administrators FullControl, OWNER RIGHTS ReadControl and the original PraxisRX service read/execute grant. The personal setup SID occurs only as the primary group, not an additional access ACE. Both service registrations are absent. Name translation of `NT SERVICE\PraxisRX` fails, while native `sc.exe showsid PraxisRX` still returns the retained SID `S-1-5-80-4120785311-737203305-2518940607-3483738945-3838872138`.

The shared `clinicServiceSID` helper previously depended on service-account name lookup; callers then rejected that legitimate retained grant against an empty expected identity. The helper now parses and validates the exact fixed PraxisRX SID using Windows `StringToSid`, independently of service registration. Production invokes no shell command or undocumented API. The SID is the same trustee previously granted by installation; owner, principal, access-mask, inheritance and private-state policies are unchanged. This fix does not repair or rewrite any ACL.

Fresh verification on frozen production source:

- Meaningful RED reproduced private/journal rejection, the exact non-FullControl repair diagnostic and disagreement with native `sc.exe showsid` while name lookup is unavailable. New captured-descriptor tests passed on amd64 (2.848s) and 386 (2.560s); both native oracle comparisons match. The clean service grant requires no repair, while a foreign service SID and added WRITE_DAC remain rejected. Related existing strict authority tests also pass on both architectures.
- A bounded elevated read-only diagnostic on the actual affected x64 computer calls the same `ExistingPlan`, `VerifyExistingSetupPermissions` and `ExistingHostComplete` startup APIs. All succeed, confirming a completed retained installation without permission repair. Before/after ACL digests match for the five sampled app, namespace, config, journal and runtime paths. It reads only setup/configuration metadata and ACLs, writes its report inside the workspace, and neither controls services nor reads clinical records or secret files. This is actual-host startup verification, not an executed uninstall.
- Complete `internal/platform` tests and vet passed on Windows/amd64 (26.671s) and Windows/386 (52.041s). Complete `internal/setup` tests and vet passed on amd64 (64.001s) and 386 (124.262s). Tests use owned synthetic files and injected effects. Existing privileged administrator-owner mutation fixtures are outside this unelevated test runner; actual-host startup authority was separately verified read-only as described above.
- Complete `cmd/clinic-setup` tests and vet plus final GUI builds passed on amd64 (32.302s) and 386 (33.414s). The first amd64 run hit its 60-second suite deadline during concurrent package checks; the final complete runs were sequential with a 180-second bound and no production change. Existing choice-card, keyboard/cancel, full/retry consent, worker, layout, synthetic preview and scroll regressions pass.
- Independent frozen-source review found no open issue. Both delivered executables passed exact PE architecture, GUI subsystem, XML manifest, exactly three embedded payload members, version, server bytes/digest, release metadata bytes, notices and checksum-sidecar/installer-metadata validation. Formatting and whitespace checks pass. No layout change was made in this correction.

| Current installer | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 28,751,872 | `9F52FC2FF6D0A1CA27A3DCC42DDC0AE4D8F70C5074E233112774FC17F31B336A` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 27,740,672 | `DDFB10DC2FB6C63D09CBE699B8800B6598ADAA6EC4A203A1C0162660827FEFB7` |

This is an installer maintenance build. The updated shared platform helper is compiled into each setup executable; the previously verified per-architecture server EXE, release metadata and notices are deliberately retained byte-for-byte. The installed host files are untouched. Matching-release resume and authenticated uninstall retry retain their existing checks. Evidence is under ignored `.local/uninstall-feature-review`: `host-startup-acl.json`, `host-startup-authority.json`, `task-2-retained-service-sid-fix.md`, `review-startup-authority.md`, `retained-sid-*`.

Actual privileged full removal, service re-registration, trust/network effects and receipt publication remain separate acceptance operations; none were performed on the reported host. The updated [disposable-host checklist](UNINSTALL-ACCEPTANCE.md) covers reopening startup after service removal and retrying full removal while retained service ACLs remain. The server payload SHA256 values remain amd64 `BC53313B25F9DBE33BA6A52338DD34BF8CF7FD1D4DDA3F7F2D5284F63BB4B5E5` and 386 `1E153EBEB8831F19E0BBFE5585969A2EC750EF91BECCB5D8CC8BEA3483E933B5`.

## Earlier 1.0.0 service deletion settlement

The user reported a full-removal result with no completed items and `service:PraxisRX: uninstall deleted service name was replaced`. The pre-fix implementation called OpenService immediately after accepting DeleteService and closing its retained handle, treating any successful reopen as a replacement without first observing absence. [Microsoft documents deferred removal until service references close and the service stops](https://learn.microsoft.com/en-us/windows/win32/api/winsvc/nf-winsvc-deleteservice). The user confirmed the same development computer was affected. Read-only native queries, repeated after the final build, returned 1060 (absent) for PraxisRX and PraxisRXStorageGuard; the system is 64-bit. This corroborates delayed completion, without establishing its duration or the owner of any outstanding reference. No real service was stopped or deleted by this verification.

After its single Delete through the authenticated retained handle and that handle's successful close, the engine now observes for at most 40 seconds at 100 ms intervals. It closes every successful probe immediately and succeeds only on 1060. An openable registration or 1072 remains pending; cancellation/deadline preserves a typed pending error and its context cause, and unknown query/close errors fail. Reopened probes are never mutated. Later strict checks still reject a name reappearing after verified absence. Controller ordering, authenticated retry receipts and pinned file custody are unchanged: durable deletion Intent precedes the request, Done/Completed follow verified completion, and artifacts/files remain blocked on a pending service.

Partial results explain pending deletion in Arabic and English, preserve the exact original diagnostic suffix, and advise closing an open Services console before retrying, then restarting Windows if waiting persists. Guidance explicitly refers to file deletion in this attempt; unknown or untyped lookalike errors remain verbatim. The previous no-completed result does not establish that service stop/deletion submission never happened. An authenticated receipt with the recorded deletion Intent can resume the now-absent original service through the existing retry path.

Fresh verification on frozen production source:

- Complete `internal/setup` tests and vet passed on Windows/amd64 (46.297s) and Windows/386 (130.905s). Meaningful RED/GREEN cases cover transient visibility followed by absence, persistent registration, cancellation/deadline, 1060/1072/access denial, closing every probe, close failure and a full controller that retains records/trust and retry Intent without Done or restart when settlement fails. Four administrator-owner native receipt fixtures still skip on this unelevated runner.
- Complete `cmd/clinic-setup` tests and vet plus final GUI builds passed on amd64 (33.892s) and 386 (42.747s). Wrapped pending-error tests cover both languages, partial status, original evidence and retained/remaining paths; untyped lookalikes receive no invented guidance. Existing card, keyboard/cancel, full/receipt consent, worker, layout and scroll regressions remain green.
- Independent engine and UI source review has no confirmed open findings. Formatting and whitespace checks pass. Tests used injected SCM effects, owned files/windows and local fixtures only. The native service queries were read-only; no clinic record, certificate, firewall/hosts entry or installed service was changed by this work.
- Both delivered executables passed exact PE architecture, GUI subsystem, XML manifest, three-file payload, version, unchanged verified server bytes/digests, notices and checksum-sidecar validation. No layout change was made in this correction. Evidence is under ignored `.local/uninstall-feature-review`: `review-service-delete.md`, `service-delete-setup-*` and `service-delete-final-build.log`.

| Current installer | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 28,751,872 | `B225A7C0E8CB1106DE15F41B8C66ACA22BA8367DD166645B4586FF357DCED752` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 27,740,672 | `4FCFE8B57BF7F4B7A3B7749B3D1F55DFCE7C35A8FBAE3A87FADB4C495A3B5512` |

The retained server payloads and product version 1.0.0 are unchanged. Full removal with the corrected installer on the reported host has not been executed here; actual privileged SCM/trust/network effects and receipt publication remain separate acceptance checks.

## Earlier 1.0.0 removal mode design

The mode screen replaces long plain radio lines and large empty gaps with two rounded selectable cards. Each card has a bold title and wrapped explanation; the default retention card has a teal border, tinted fill and checked marker. Copy explicitly preserves clinic data, files, certificates, keys and backups, while full removal explains its separate confirmation. Compact host context identifies local-only or LAN operation, and the footer offers Review removal details and Cancel.

The controls remain native auto-radio buttons with accessible title/description captions, exclusive selection and native keyboard handling. Clicking a card only selects the mode. Cancel remains the initial focus; Enter outside the explicit Review button and Escape cancel. Full removal still requires the subsequent actual-path confirmation. Actual bundled-font measurements determine card heights, and mode-only dialog sizing overrides preserve other dialogs' defaults. After work-area clamping, a layout that no longer fits is closed/refused before creating the custom controls or authorizing effects.

Fresh verification on the frozen source:

- Complete `go test ./cmd/clinic-setup -count=1 -timeout=60s`, package vet and final GUI builds passed on Windows/amd64 (27.716s) and Windows/386 (17.230s). Native regressions cover selection pixels, exclusive checked state, accessible captions, Tab/arrow navigation, no advance on card selection, default cancellation and actual shared-theme work-area rejection. A final explicit subclass-registry cleanup assertion additionally passed on amd64 (5.830s) and 386 (2.082s), with no subsequent production change. Existing narrow/DPI, full/retry consent, worker ownership, dialog and scrolling regressions remain green.
- Independent source/visual review has no confirmed open finding. The shared-theme geometry-after-clamp issue was reproduced, corrected and re-reviewed. All four dialog-only renders cover Arabic light and English dark with each selection. Eight additional captures from the delivered executables cover both languages and both palettes at 96/144/192 DPI; x64/x86 counterparts match byte-for-byte and were visually inspected.
- Both executables passed exact PE architecture, GUI subsystem, XML manifest, three-file payload, version, retained server bytes/digests, notices and checksum-sidecar validation. Formatting and whitespace checks pass. Evidence is under ignored `.local/uninstall-feature-review`: `review-mode-design.md`, `mode-design-final-build.log`, `cards-v2` and `mode-design-delivered`.

| Current installer | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 28,747,264 | `92B5343E5A28A10DC64EDE9D1C71FF7B329A91587476FB3C6440DAC5F578F9E1` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 27,736,576 | `E251E0255C8C681F6D47D613EC939E7E1FE080D97631664D60AB149074B6FA46` |

Server payloads remain byte-identical to the host-only revision below, and version remains 1.0.0. The uninstall engine/platform source was unchanged by this visual revision; their previous affected-package evidence remains applicable. Verification used owned native windows/files and synthetic proposals only. No real installation, service, trust/network setting or clinic record was modified. Physical target-host and assistive-technology acceptance remain separate.

## Earlier 1.0.0 host-only uninstall

Uninstall is restricted to authenticated host installations or their private retry receipts. Both local-only and LAN host modes retain services-only and separately confirmed full removal. A computer without host authority receives a host-required result without any cleanup proposal or effects. Client origin/CA options, browser/PWA cleanup, personal certificate/shortcut scope and client preview/input screens are removed. Network computers keep their own components; removing host services stops their access until matching-release resume restores the services.

The native action requires completion evidence separate from a resumable journal. A failed first installation with a partial journal keeps Uninstall hidden and disabled. Startup and failed/retry paths refresh read-only completion evidence; successful installation enables the action. Standalone authenticated full-removal and empty-receipt retries retain their distinct explicit consent.

Fresh verification on the final frozen source:

- Complete `internal/setup` tests and vet passed on Windows/amd64 (32.658s) and Windows/386 (101.084s). New behavioral tests cover both modes without host authority, preserved discovery errors, finished installation stages, vanished/unreadable authority, changed effective plans and completed local-alias migration. Existing retention, authentication, durable retry, file custody, service-transition and re-registration regressions remain green. Four administrator-owner private-receipt fixtures skip on this unelevated runner; their native privileged publication behavior remains a target-host check.
- Complete `cmd/clinic-setup` tests and vet plus final GUI builds passed on amd64 (43.607s) and 386 (19.288s). Coverage includes rejected client flags before UAC, non-host proposals refused before consent, default cancel, separate full/retry consent, completed-host eligibility after failed partial installation, localized host-required errors, worker ownership, destroyed synthetic windows, DPI/layout and the earlier scrolling correction.
- Native pinned-file platform source is unchanged by this scope correction. Its previously completed tests/vet remain applicable: amd64 19.622s and 386 29.658s. Two positive administrator-owner fixtures require elevated target execution; descriptor-policy and actual owned-file deletion/refusal cases ran on both architectures.
- Independent final source review has no confirmed open finding. It identified the failed-first-install button eligibility mismatch, which was reproduced, corrected with separate authenticated completion evidence, tested and re-reviewed. Formatting and whitespace checks pass. Tests used injected effects and owned fixture files/windows; no actual clinic services, certificates, network settings or records were removed.
- Both delivered executables passed exact PE architecture, GUI subsystem, XML manifest, three-file payload, source/server version, retained server bytes/digests, notices and checksum-sidecar validation. Four isolated captures from the final executables cover Arabic light mode selection and English dark full-host confirmation at 144 DPI. x64/x86 counterparts match byte-for-byte and were visually inspected. Evidence is under ignored `.local/uninstall-feature-review`, including `review-host-only.md`, final setup/build logs and `host-only-delivered-preview`.

| Current installer | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 28,729,856 | `2CEA789F5831B5F5B4163EC85BD3BA24EFF88115881D9A7BDAA5B32B9D49C9A5` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 27,721,216 | `93DA897A6B38E97B32AEA3DFF90F2581026CF5416356348D2B755AF047E6D0B8` |

The retained server payloads remain byte-identical: amd64 `BC53313B25F9DBE33BA6A52338DD34BF8CF7FD1D4DDA3F7F2D5284F63BB4B5E5`, 386 `1E153EBEB8831F19E0BBFE5585969A2EC750EF91BECCB5D8CC8BEA3483E933B5`. Product version remains 1.0.0. Actual elevated SCM/trust/network removal, privileged receipt publication, physical non-NTFS storage and clinic-host acceptance have not been performed here. Use [the disposable host acceptance checklist](UNINSTALL-ACCEPTANCE.md) and [Arabic instructions](INSTALLATION-AR.md). The earlier host/client entry below is historical; its client capability and installer hashes are superseded by this host-only revision.

## Earlier 1.0.0 host and client uninstall

The native setup now exposes Uninstall before/after installation and an independent `--uninstall` entry. Run it separately on each computer. Services-only is the default and preserves every non-service asset, including data, backups, keys, recovery, certificates/trust and connection artifacts. Full removal requires a separate confirmation of the inspected local paths and removes only authenticated installation objects. Missing services can be re-registered by the existing matching-release resume path without reinitializing clinical records.

The host engine binds private journal/runtime/release/PE bytes to retained SCM and file objects, disables starts, stops the clinic before its guard and holds the existing instance lock. Pinned file deletion rejects substitution, junctions/hardlinks, unknown files and changed children. Inherited private folders are authenticated through a retained protected ancestor; data/backup roots have no new NTFS or BitLocker requirement. A separate private receipt records immutable identities and durable per-effect intent/completion. Recoverable crash stages preserve the same installation binding. A terminal empty receipt without original authority offers only explicitly confirmed empty-directory cleanup and reports the original installation's completion as unverified.

Clients must identify the exact HTTPS origin and public CA. Their original desktop SID determines personal shortcuts and certificate trust even after alternate-admin UAC. Matching Edge/Chrome PWA registrations use the browser's own uninstall prompt under a non-elevated user; disappearance of the exact registration is required before completing that effect. Browser site data, other profiles, manual hosts entries, modified shortcuts and unbound cloudflared remain explicitly pending/manual. The selected public CA source file is retained. Missing journal/receipt alone does not identify a client: both known clinic services must be absent, and client Apply rechecks this before effects.

Fresh verification on the frozen implementation:

- Complete `internal/platform` tests/vet: amd64 19.622s, 386 29.658s. Native fixtures actually delete owned children first and exercise replacement, reparse/hardlink, live-image/locked/read-only refusal, retained ancestry, new children and inherited ACL policy. Two positive administrator-owner fixtures skip on this unelevated runner; descriptor-policy acceptance/refusal cases run on both architectures.
- Complete `internal/setup` tests/vet: amd64 38.836s, 386 72.208s. Controller/authentication tests cover retention, irreversible boundaries, retry identity, producer scope, stop-transition recovery, instance-lock replacement refusal, service reappearance and client isolation. The pure real-shaped receipt decoder additionally passed on amd64 (2.460s) and 386 (6.106s). Four native private-receipt publication/recovery fixtures skip because administrator ownership is unavailable; pure schema/monotonic tests do not establish privileged native publication behavior.
- Complete `cmd/clinic-setup` tests/vet and final GUI builds: amd64 29.267s, 386 27.465s. Native fixtures cover default cancel, separate full/retry/receipt consent, UAC arguments, copied worker-owned scope/results, responsive progress after real synthetic window/owner destruction, small work areas at high DPI, language/theme/layout and the prior scroll regressions.
- Independent source reviews resolved the confirmed engine/UI findings and found no remaining confirmed issue in the final reviewed source. The final classification gate was also reviewed. Checks used injected effects and owned fixture files/windows; they did not remove real services, trust, firewall/hosts entries, browser registrations or clinic data. Sandbox restrictions denied existing loopback tests and owned-handle canonical-path inspection; identical complete checks passed outside that sandbox without weakening permissions.
- Both delivered executables passed exact PE architecture, GUI subsystem, XML manifest, three-file payload, version, retained server bytes/digests, notices and checksum-sidecar checks. Four isolated captures from the delivered executables cover Arabic light mode selection and English dark client confirmation; x86/x64 counterparts match byte-for-byte and were visually inspected. Six additional synthetic UI states cover full, client inputs, progress and partial results. Evidence/review reports are under ignored `.local/uninstall-feature-review`.

| Current installer | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 28,802,560 | `C227610677A7A3C1C50F5CA094DBECBE120EED0E4D2A4BC5C68888FA2D6BA105` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 27,786,752 | `F1B17ABEB804F4E7E9F517AE3C9ADF8176CB9A00D8230D7AC77E71452A651B20` |

The previously verified server payloads remain byte-identical: amd64 `BC53313B25F9DBE33BA6A52338DD34BF8CF7FD1D4DDA3F7F2D5284F63BB4B5E5`, 386 `1E153EBEB8831F19E0BBFE5585969A2EC750EF91BECCB5D8CC8BEA3483E933B5`. Version remains 1.0.0. Actual elevated uninstall, SCM/trust/network side effects, original-user browser/PWA behavior, physical non-NTFS storage and clinic-host acceptance have not been performed here. Use [the disposable uninstall acceptance checklist](UNINSTALL-ACCEPTANCE.md) and [Arabic instructions](INSTALLATION-AR.md) before a real deployment decision.

## Earlier 1.0.0 native scrolling and text repaint correction

The supplied recording shows overlapping text and a changing scrollbar in the repair confirmation dialog; clicking its selectable text restores the display. The shared color handler set a transparent text background for native EDIT controls, including readonly controls using WM_CTLCOLORSTATIC. Those controls now paint opaque text cells so incremental redraw clears the previous glyphs, while static labels and buttons retain their transparent backgrounds. See [Windows background modes](https://learn.microsoft.com/en-us/windows/win32/api/wingdi/nf-wingdi-setbkmode).

The scrollbar's native mouse tracker could draw system pixels outside the themed WM_PAINT path until release. Its subclass now owns pointer capture, native-geometry hit testing, dragging and arrow/page repeat. The native HWND, range, geometry and keyboard handlers remain. Cancellation, disable, destruction and status collapse release capture and stop repeat. Drag displacement starts from the exact original line, avoiding jumps caused by converting rounded thumb pixels back to a line position. Full MSAA pressed-state and scrolling-event parity was not assessed.

Fresh verification:

- The native EDIT regression reuses its first paint surface, scrolls to a blank final page and compares the repaint with clean native output. Restoring transparency via a Go overlay fails with 12,320 retained glyph pixels in Arabic and 20,600 in English, in both palettes; the correction passes all four cases. The test also requires actual foreground glyphs before scrolling.
- Native pointer regressions failed before their fixes for the modal tracker, both status-collapse paths and stationary thumb gestures (line 40,000 changed to 40,383). Final cases cover repeat/pause, page stopping, cancellation, capture changes, disable/destroy, collapse, bounds, stationary input and 70,000-line positions on amd64 and 386.
- Complete fresh `go test ./cmd/clinic-setup -count=1 -timeout=60s` passed on amd64 (25.475s) and 386 (23.911s), followed by package vet and both GUI-only builds. The sandbox denied an optional Go module stat-cache write outside the workspace during each build; both builds exited successfully and the delivered files passed independent validation.
- Both installers passed exact PE architecture, GUI subsystem, XML manifest, three-file payload, retained server bytes/version/digest, notices and checksum-sidecar validation. Four captures from the delivered executables cover Arabic light and English dark long dialogs; corresponding x86/x64 PNGs match byte-for-byte and were visually inspected. Independent review found no remaining actionable issue in the final change. Evidence is under ignored `.local/scroll-repaint-review`.

| Current installer | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 28,367,360 | `7E4BBD098E9F9E795CE7ECE9D164B035AA0F729360C24EA15EFD6E590A9EF520` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 27,392,000 | `7E7F4E47878F83340552680AA44C57723D509147D970F2CADAA68C9351EE8449` |

The retained server digests remain amd64 `BC53313B25F9DBE33BA6A52338DD34BF8CF7FD1D4DDA3F7F2D5284F63BB4B5E5` and 386 `1E153EBEB8831F19E0BBFE5585969A2EC750EF91BECCB5D8CC8BEA3483E933B5`. Version remains 1.0.0. Verification used synthetic native controls and offscreen previews; installed-host confirmation of the reported scrolling behavior remains pending.

## Earlier 1.0.0 native repair eligibility and Windows error 998

The reported screenshot fails inside permission-repair eligibility before an offer or any ACL/service mutation. The original administrator token statistics output was a Go `[56]byte` local with byte alignment. A genuine elevated linked-token query reproduced error 998 with mod4=3/mod8=7; an explicitly aligned output returned all 56 bytes. The prior synthetic identity-binding tests did not exercise this actual Windows API boundary. This was an installer implementation defect.

The native query now rounds inside a padded 63-byte allocation to an eight-byte address on both amd64 and 386, passes the exact 56-byte length and copies the result into its independent token snapshot before retaining the allocation through the call. Administrator elevation, enabled group membership, personal-recipient identity and unchanged-token checks remain mandatory. The current/linked elevated token is queried read-only; tests do not impersonate it, launch UAC, change privileges, modify the installed directories or control workstation services.

The native API stages now retain a narrow origin label and original error cause. The screenshot's known original-authority reason previously returned early from localization and left its subsequent inspection wrapper untouched. Known repair suffix lines, the exact Windows998 reason and the token-query stage labels now follow Arabic/English. An anchored statistics-stage parser accepts only the known mod4/mod8 ranges and 56-byte shape, retaining the alignment evidence. Unknown paths/SID/mask/flags/native text and private-value redaction remain intact.

Fresh verification:

- Real-token regressions cover genuine elevated eligibility, repeated token identity, genuine unelevated refusal, every possible byte offset of the padded buffer and canaries outside the native write range. The forced unaligned probe records observed API behavior: amd64 rejected it with 998 while WoW64 accepted it. The aligned-buffer requirements remain mandatory on both architectures.
- The screenshot localization regression failed before the suffix fix and passed afterward (5.001s RED / 4.217s GREEN). Stage-context regression failed before its exact mappings and passed afterward (2.997s RED / 3.090s GREEN), including LF/CRLF, language switching/idempotence, unknown evidence and secret redaction. Native real-elevated eligibility failed with 998 before the aligned-output fix and passed afterward.
- Fresh complete suites for the affected `cmd/clinic-setup`, `internal/platform` and `internal/setup` packages plus `go vet` passed sequentially on amd64 (20.461s/19.801s/40.345s) and 386 (17.105s/32.389s/76.541s). An independent verbose run passed all four genuine-token/alignment tests without skips on amd64 (2.278s) and 386 (2.179s), recording a genuine elevated linked token and the observed architecture difference. The final GUI-only rebuild additionally passed complete native UI tests (17.496s/18.968s) and vet for both architectures. Both canonical installers passed exact PE architecture, GUI subsystem, XML manifest, three-file payload, unchanged server bytes/version/digest, notices and checksum-sidecar validation. Logs and results are under ignored `.local/permission-repair-998-review`.
- Independent read-only review found no confirmed issue. Whitespace checks passed. No actual installed-host permission repair or service/clinic-data change was performed. These local results correct the reproduced API defect; successful repair on the reported installation remains unverified until the updated installer is run there.

| Current installer | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 28,360,192 | `D0A0236BB0252AAA5FF5F1A47D0BA70CD5EAF7D36A2F58A4573F066A3AA8549B` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 27,384,832 | `23BC3E64A308091055EB606724C40BB56923AB9ED5ABD007E804AFA9D38964A3` |

The exact previously verified bundled server digests remain amd64 `BC53313B25F9DBE33BA6A52338DD34BF8CF7FD1D4DDA3F7F2D5284F63BB4B5E5` and 386 `1E153EBEB8831F19E0BBFE5585969A2EC750EF91BECCB5D8CC8BEA3483E933B5`. These GUI hashes supersede the prior repair revision below. Version remains 1.0.0.

## Earlier 1.0.0 explicit installer permission repair

The updated installer offers an explicit repair when Explorer's Continue action has added a recognizable individual user's FullControl grant to its protected ProgramData or Program Files installation. The elevated administrator and the affected user are authenticated separately, so a standard user may confirm UAC using a different administrator. Exactly one known individual recipient is supported; groups, unknown/multiple recipients, unsupported grants, untrusted owners, incomplete installations and unrelated paths remain refused. The ordinary resume/publication validators and installed-versus-new-payload release guard remain unchanged.

Read-only eligibility pins the retained application/control files and validates the complete journal, effective plan, runtime, retained PE architecture/hash/manifest and exact SCM roles/configuration/authority. Bounded strict JSON rejects duplicate and unknown control fields; every authority path is confined lexically before metadata reads. These checks establish consistency of the retained installation, not historical custody or an independent signature of its previous contents. The confirmation explicitly discloses that boundary and shows mode, Windows account, data folder, backup folder and managed repair roots. Cancel before confirmation changes neither ACLs nor service state.

After confirmation, a responsive progress dialog remains visible while maintenance temporarily disables automatic SCM starts, stops the previously running managed services, inventories their now-quiescent files and removes only the selected grant. DACL-only writes preserve owners, group, protection/inheritance state and every remaining ACE, including the distinct clinic-service and DPAPI-file permissions. Mutable service/database bytes are not hashed, and private values are never decrypted or displayed. Retained control/executable bytes are cross-checked again before mutation and restoration. Broad file handles close before restoring the exact original start policies and restarting only services that were previously running, with the protection service first. Handled failures retain completed restrictions and report repair/restoration errors together; services with changed authority/configuration or bytes are not executed. This flow has no durable transaction receipt and does not claim recovery from sudden process termination or power loss during maintenance.

The worker owns inspect/confirm/apply/close and the named setup mutex on one OS thread. Language changes re-render the existing proposal; they do not repeat inspection or mutate the host. After successful repair, fresh ordinary permission checks reopen the existing setup screen without automatic installation, resume, browser launch or disclosure of private fields. Normal status text remains separate from localized error details.

Fresh verification:

- Genuine Windows/NTFS fixture regressions cover exact ACE removal and descriptor preservation, inherited leaves, unaffected siblings, immutable hash changes, mutable database writes, pinned rename/delete refusal, observed hard-link invalidation and partial restrictions. Windows can create hardlinks despite no-delete sharing: the final engine checks object identity/link count before reads return, before each DACL write and during final verification; it refuses observed changes instead of claiming absolute alias prevention. The unrestricted amd64/386 alias tests ran without skips. The symlink-creation fixture skips on this host because creation privilege is unavailable; the reparse-point rejection gates remain in force.
- Setup/controller regressions cover strict retained-state validation, changed bytes/services/recipients, cancel, maintenance order, start-policy freeze/thaw, stop/restart errors and closing mutable pins before restart. Review exposed a stopped/transitional protection-service state blocking configuration-only cleanup; both cases failed before the normalized configuration-validation fix and passed afterward. Initial eligibility and stable-stopped inventory checks retain their runtime checks.
- Native UI regressions cover explicit cancel-default consent, optional affected-account metadata, language/theme switching, worker ownership, non-dismissible progress and exact localized recipient/partial-failure diagnostics with technical evidence/redaction preserved. Final representative production-renderer captures were visually reviewed in Arabic and English, including a 360px dark offer and confirmations with mode/account/data/backup visible on the first page. Evidence is under ignored `.local/permission-repair-verification/visual`.
- Complete `go test -p 1 ./... -count=1 -timeout=180s` and `go vet -p 1 ./...` passed sequentially on Windows/amd64 and Windows/386. The final native UI package passed in 21.224s/22.678s, platform in 21.230s/34.421s and setup in 40.354s/88.500s. Initial concurrent runs exposed the hardlink assertion error and a pre-existing one-second cloud-backup timing failure; the existing backup test passed unchanged in isolation (3.535s) and in both final serial suites. The GUI-only rebuild additionally passed fresh complete UI tests (15.978s/18.086s) and vet for both architectures. Both canonical installers passed exact PE architecture, GUI subsystem, XML manifest, three-file payload, retained server bytes/version/digest, notices and checksum-sidecar validation. Final logs are under ignored `.local/permission-repair-verification/go-test-final-{amd64,386}.log`.
- Independent read-only review found no remaining confirmed serious finding after the cleanup correction. Combined whitespace checks passed. Reverted inspection/update packages remain absent. All permission mutations and simulated service controls occurred only in repository fixtures; no installed-host ACLs, services, runtime, keys, trust store, firewall or real clinic data were changed. Windows 10/physical 32-bit-host installation acceptance remains separate.

| Current installer | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 28,354,048 | `4C797A1AF9F608FE101E37F1D933531916ADC5BA15F7E326151954C080A2CB63` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 27,378,688 | `F0DD6B5F01C55BA2A39745906AEEFEA2C28FA9760EEA945716E008BD037C59F9` |

Both bundled installers retain the exact previously verified server bytes: amd64 `BC53313B25F9DBE33BA6A52338DD34BF8CF7FD1D4DDA3F7F2D5284F63BB4B5E5`, 386 `1E153EBEB8831F19E0BBFE5585969A2EC750EF91BECCB5D8CC8BEA3483E933B5`. These installer hashes supersede the earlier GUI hashes below. The new repair feature has not been applied to either reported installation.

## Earlier 1.0.0 startup authority localization

The current host's first screenshot fails in `ExistingPlan` before `showWizard`. Read-only ACL inspection confirmed that `C:\ProgramData\PraxisRX` is Administrators-owned with a protected DACL, but has an additional direct, inheritable full-control entry for the interactive user. `validatePrivateDescriptor` permits SYSTEM, Administrators, OWNER RIGHTS and the clinic service SID; it rejects that extra user entry. The same entry exists on the application directory. The service is Running. Protected configuration/journal and installed-server reads were unavailable under this token, so their contents/digests are not claimed as verified. The readable installed release metadata records the pre-symbol amd64 digest `92742A575C0E5F8D5DF9058DCE87DE41F98524C405909BAD5B5BD4650F32B107`.

The other host's screenshot uniquely matches the later payload-versus-authenticated-journal release digest guard in `Install`, before copying files, preparing directories or changing services. It is distinct from installed-file corruption. The screenshot establishes that rejection stage, not the other host's exact stored hash. The display version `1.0.0` does not determine byte identity. Existing host permissions and the release guard remain unchanged; no previously reverted inspection/update packages were recreated. Internal local evidence is `.local/startup-authority-review-20261009/read-only-local-evidence.json`.

The native UI now translates the complete known startup wrapper and four exact authority reasons (unexpected access, owner, protected DACL, private DACL) in Arabic/English. It distinguishes permission validation from owner identity instead of retaining the misleading raw English prefix. Paths, SIDs, masks, flags and unknown native evidence are retained, with credential redaction after translation. Three startup call sites use their existing catalog keys. The untrusted-plan failure still returns before the wizard is created.

Verification: the screenshot regression failed before the change and passed afterward (focused run 2.727s). Full `cmd/clinic-setup` tests passed on amd64 in 11.038s and 386 in 14.163s; package vet passed on both. Independent review found no actionable issue. GUI-only rebuilds retain the exact previously verified servers. Both installers passed PE architecture, GUI subsystem, exact XML manifest, three-file payload, version/digest/server-byte, notices and checksum-sidecar validation; whitespace checks passed. No service installation, ACL mutation, runtime/config/key change or actual host repair was performed.

| Current installer | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 28,046,336 | `1145F99C8CB5081396AF4456BAAE9E0E47DE603572A287F3FDFF3F5F0259E8F5` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 27,093,504 | `210D4282CF881343753169EB86F5BA0BD334875862E28C4210775D593E35F1D0` |

These GUI hashes supersede the preceding symbol revision. Server digests remain amd64 `BC53313B25F9DBE33BA6A52338DD34BF8CF7FD1D4DDA3F7F2D5284F63BB4B5E5` and 386 `1E153EBEB8831F19E0BBFE5585969A2EC750EF91BECCB5D8CC8BEA3483E933B5`. The underlying current-host authority and other-host release rejections are unresolved. Fixing an untrusted directory's ACL alone must not authorize adoption of a pre-existing journal; physical repair/update needs independently verified custody and a separate authorized plan.

## Earlier 1.0.0 selected system symbol

The first standalone P/R monogram now appears beside the live system name in the public header, authenticated sidebar and native installer. Original transparent light and matching dark PNGs are byte-identical across the web/native asset folders. Clinic logos and existing browser/PWA/window icon behavior remain independent. See [symbol provenance](brand-assets.md).

Fresh verification:

- Production TypeScript/Vite build, complete Windows/amd64 and Windows/386 `go test ./... -count=1 -timeout=180s`, `go vet ./...`, and both bundled GUI installer builds passed. Final embedded web bundles are `index-DBAt-kIP.js` and `index-H-TwtzFn.css`. Exact PE architecture, GUI subsystem, XML manifest, three-file payload, server bytes/version/digest, notices and checksum sidecars passed validation.
- A native header regression first failed without the symbol, then passed. Sixteen Arabic/English × light/dark × 72/96/144/240-DPI cases check actual colored/transparent pixels, orientation, name/version gaps, premultiplication and GDI handle cleanup.
- CUA reviewed public/authenticated branding, both languages/themes and a 360px mobile viewport. The Arabic mobile text initially extended into the close button; final 18px text has 9.59px measured clearance, a loaded symbol and no horizontal overflow. Final screenshots are under `.local/system-brand-review-20261009/final-web-*`.
- Fifteen public presentation tests passed across Chromium, Firefox and Windows WebKit. The existing language/theme persistence test passed on the final server in 5.4s (9.6s runner). Its concurrent attempt remained at Loading: the trace records 22.54s document and 15.41s setup-response delays, with public-clinic still pending at assertion expiry. A sequential rerun passed without code or timeout changes.
- The offline-theme regression first failed against the previous worker with dark-image `naturalWidth: 0`. Both symbol variants now join the nonclinical shell cache. Chromium passed in 8.3s and sequential Firefox in 6.8s, including offline API refusal and absence of API-cache entries. Windows WebKit offline emulation also prevented decoding valid cached PNGs via local `blob:` URLs, while those exact bytes decoded at 1254px before and after emulation. This new test has a documented Windows-only WebKit skip. Diagnostic evidence is `.local/system-brand-review-20261009/webkit-offline-diagnostic.json`; no successful Windows WebKit offline journey is claimed.
- Ten final native captures cover initial languages/themes, 72/240 DPI, local completion and the localized release-error popup. Two equivalent x86 views match x64 PNG bytes and decoded pixels. Captures are under `.local/system-brand-review-20261009/native-*`. The normal status card and completion/error behavior remain correct.
- Final consolidated symbol regression: **2 passed, 1 skipped** in 16.4s (Chromium 2.1s, Firefox 7.4s, the documented Windows WebKit skip). Results are under `.local/system-brand-review-20261009/final-brand-results`.
- Independent review identified the missing symbol precache; it was fixed and verified above. No other actionable finding remains. Changed frontend files pass Prettier; combined whitespace checks pass. Owned preview servers and the CUA tab were closed after verification; temporary viewport changes were reset. No installation, service, firewall, trust-store or real clinic-data changes were performed.

| Current installer | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 28,041,728 | `D1C70FF44F115022DE4AD374A86CA6B4E0EE44CA784ABAF8DF58A0D2540C6938` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 27,088,896 | `AE1A93016BF17761062430CB74A26A63883F226B76F5EDBF02B79C7E04238864` |

Server SHA256: amd64 `BC53313B25F9DBE33BA6A52338DD34BF8CF7FD1D4DDA3F7F2D5284F63BB4B5E5`; 386 `1E153EBEB8831F19E0BBFE5585969A2EC750EF91BECCB5D8CC8BEA3483E933B5`. The final tested preview server matches the packaged amd64 executable exactly. These values supersede earlier artifacts below. The displayed version remains 1.0.0; embedded web changes alter the server digest, and existing release/update/recovery guards remain in force. No target-host installation is claimed.

## Earlier 1.0.0 status card without error details

After failure, the lower native status edit and painted card remain visible at their original position and the form retains its full height. The card displays normal ready/existing-installation instructions in the current language, without either a failure summary or diagnostic details. Retry changes those instructions to actual progress. Completion still hides the card as previously agreed. Error details, their localized messages and any recovery-custody reminder remain exclusively in the popup or system fallback.

The retained-plan decision now precedes refreshing the normal status text, so a partial fresh installation recognized as an existing installation immediately displays the corresponding instructions. No release guard, controller, recovery binding, updater, server or localization mapping changed.

Fresh verification:

- The new native regression first failed in all four Arabic/English and fresh/existing failure cases because the card was hidden. It now checks the visible edit, normal instructions without diagnostics, absence of a diagnostic scrollbar, full form height, preserved Retry and subsequent progress. Theme switches and public status updates cannot inject error details into the card. The localized real-dialog, privacy, custody and existing-installation control-lock tests continue to pass.
- Complete `go test ./cmd/clinic-setup -count=1 -timeout=60s` and `go vet ./cmd/clinic-setup` passed on Windows/amd64 and Windows/386 (12.904s / 14.392s for the test suites). Both canonical bundled GUI installers rebuilt successfully around unchanged verified servers. Exact architecture, GUI subsystem, XML manifest, three-file payload, version, server bytes/digest, notices and checksum sidecars passed final validation.
- Twelve production native-renderer captures under `.local/error-status-review-20261009` cover the reported popup in both languages/themes and the retained status card after dismissal. All are 900×720, and all six x64/x86 pairs are byte-identical. Visual review confirms that the card retains only ordinary instructions. Independent code review found no remaining issue after the retained-plan text update.
- Whitespace checks passed. Previously reverted inspection/update packages remain absent. No installation, service, hosts, certificate trust, firewall, clipboard or clinical-data change was performed.

| Current installer under `bin/installers` | Bytes | SHA256 |
| --- | ---: | --- |
| `PraxisRX-Setup-x64.exe` | 26,311,680 | `C7560726D18C0F952A00A38253F63E9AC3F34A321498221007840CD8D6176BD4` |
| `PraxisRX-Setup-x86.exe` | 25,362,432 | `95339C279A23E7FBD2A648A67644D457F57ECADBDE848344167EE6A5B271F0F0` |

The embedded servers remain amd64 SHA256 `92742A575C0E5F8D5DF9058DCE87DE41F98524C405909BAD5B5BD4650F32B107` and 386 SHA256 `B1A3BA1364236DC8F9DEB873AD17E49037BB5277FDB1B17F979E4CF11586ADDD`. These current installer hashes supersede the prior GUI values below.

## Earlier 1.0.0 installer error popup and language

Failed installation details now appear only in the error dialog. The lower native status edit, scrollbar and painted card are hidden, and their space is collapsed. Retry restores the normal progress area and full window height. Theme/language switches retain the failure state without reviving the lower details. If a verified result contains a recovery phrase, the dialog retains the localized custody reminder without exposing the phrase or setup token. The native dialog and system fallback share the same localized, redacted detail.

The reported `a different release is already staged` diagnostic now explains the differing installer/existing files in Arabic or English, with retained clinic data, keys and recovery files. Ten further exact known installer diagnostics cover journal/configuration mismatches, overlapping or invalid folders, duplicate setup and retained recovery-phrase failures. Already translated messages follow later language switches. Existing folder/shortcut paths, SID/mask/flags and private-value redaction remain intact; unrecognized native diagnostics remain unchanged rather than receiving a guessed translation. No release guard, setup controller, recovery binding, deployment updater or clinic server changed.

Fresh verification:

- The native regression first reproduced duplicate details in status control 111 in both languages. It now verifies that the edit and scrollbar remain hidden across presentation changes, the text field is empty, Retry remains available, completed-installation information remains hidden, and progress returns on retry. A separate real-dialog test verifies the exact reported message in all language/theme combinations and retained recovery guidance with secret redaction.
- Localization regressions observed the raw English release error in both languages before the fix, then passed. The ten additional cases each failed in Arabic and English before their mappings, then passed with repeated-formatting/language-switch checks; unknown technical evidence/privacy regressions still pass.
- Complete `go test ./cmd/clinic-setup -count=1 -timeout=60s` and `go vet ./cmd/clinic-setup` passed on Windows/amd64 and Windows/386 (12.668s / 13.866s for the test suites). Both bundled GUI installers were rebuilt around the same previously verified servers. Windows temporarily rejected the initial manifest resource commits; retrying each exact resource operation succeeded. Final exact PE architecture, GUI subsystem, XML manifest, three-file embedded payload, version, server bytes/digest, notices and checksum sidecars passed validation.
- Sixteen production native-renderer PNG captures under `.local/error-popup-review-20261009` cover the reported error in Arabic/English light/dark, the closed error dialog, active progress and long scrollable details. All dimensions are correct, and all eight corresponding x64/x86 PNG pairs are byte-identical. Independent review found a preview-only control-state mismatch; its regression failed before correction, and the final release-error preview locks the same existing-installation inputs as production. No remaining actionable issue was found.
- The previously reverted inspection/update ZIPs and helper folders remain absent. No actual installation, service, hosts, trust store, firewall, clipboard or clinical-data changes were performed. No unchanged frontend/server suites were repeated for this GUI-only correction. The combined source diff passes whitespace checks.

| Current installer under `bin/installers` | Bytes | SHA256 |
| --- | ---: | --- |
| `PraxisRX-Setup-x64.exe` | 26,311,680 | `DF0BBF2906D9D60013D8D2862492ED178318BFB0F6234FDB5C5FFA746F55F5F6` |
| `PraxisRX-Setup-x86.exe` | 25,362,432 | `CFDDE8C8B528AEC77BC29E0485ED8A5C39FB448DC11A7F6D23872F8C016243EC` |

The embedded servers remain amd64 SHA256 `92742A575C0E5F8D5DF9058DCE87DE41F98524C405909BAD5B5BD4650F32B107` and 386 SHA256 `B1A3BA1364236DC8F9DEB873AD17E49037BB5277FDB1B17F979E4CF11586ADDD`. These installer hashes supersede the earlier GUI artifact values below.

## Earlier 1.0.0 clinic details and weekday hours

Setup and Settings now share multiline Arabic/English specialty and qualification editors, a multiline address, an optional HTTPS Maps link, and multiple phone numbers with mobile/landline/WhatsApp/other kinds and optional descriptions. Saved newlines remain visible on public/login pages and in optional print-template clinic fields. Record printing uses saved clinic values; preview accepts explicit overrides. CRLF/CR/LF line breaks are normalized consistently, and existing overflow checks remain active.

Each selected weekday has its own opening/closing times. Nonempty `weeklyHours` overrides the old shared hours, omitted weekdays are closed, and actual booking slots and booking boundaries use that day's hours. Existing singleton phones and shared-hours schedules remain compatible, including an empty weekly-hours list. Explicit contact edits migrate to typed numbers; unrelated edits preserve legacy free-text phones. Setup and clinic API updates mirror the first typed number into legacy `phone` before hashing/persistence.

Initial setup creates one stable UUID visit type named `كشف` / `Consultation`, without initial visit-name inputs. Duration and fees remain manually entered with clearer labels. Intake selection is weight, height, temperature, head circumference; chief complaint, weight and temperature retain their required defaults. The normal-flow footer fills the viewport on short/error pages and follows long content without covering controls.

Fresh verification:

- Regression failures were observed before the changes: single-line editors, missing map/typed contacts/manual first names, ignored per-day booking windows, collapsed CR-only print lines, and a startup-error footer above the viewport bottom. Independent review additionally reproduced lost contact descriptions, empty-list legacy-hour failures, legacy free-text phone rejection on unrelated saves and missing/stale API phone mirrors. The fixes and their regression tests passed; fresh independent review found no remaining actionable issue.
- A real first Setup saved multiline specialties/address, three typed phone numbers and a description, a Maps link, Sunday 10:00–14:00 and Monday 16:00–20:00, and exactly one generated consultation UUID. Read-only database assertions confirmed those values, the measurement order and required defaults. Settings reloaded the same values. Public/login views retained lines and every typed contact in Arabic and English; the mobile view had no horizontal overflow. Receipt and screenshots are under `.local/rich-clinic-setup-preview`.
- The real Settings regression seeded legacy contacts/shared hours, saved four phone kinds with a custom description and multiline clinic details, reloaded them, saved distinct Sunday/Tuesday/Thursday hours, reloaded them again, checked closed days and stable visit IDs, and restored the original settings. Phone input/select locators were corrected to their actual accessible textbox/combobox roles; no product change or relaxed assertion was needed.
- Final complete Playwright projects passed against fresh independent development backends: Chromium **28/28** (1.0m), Firefox **28/28** (1.4m), Windows WebKit **28/28** (3.2m), **84/84 total**. Each project includes 10 real workflow/API browser tests, 5 controlled public-presentation/geometry tests and 13 server-rendered editor/helper tests. Final result files are under `.local/clinic-details-regression-20261008-2304/final-{chromium,firefox,webkit}-results`; all report `passed` with no failed tests. All tested the exact final amd64 server below, embedding `index-BJH1JoeE.js`.
- `deployment/build-installers.ps1` completed successfully: production TypeScript/Vite build, complete Windows/amd64 and Windows/386 `go test ./... -count=1 -timeout=180s`, `go vet ./...`, and both bundled GUI installer builds. Exact PE architecture, GUI subsystem, XML manifest, three-file payload, embedded server bytes/digest/version, notices and checksum sidecars were validated for both installers. Changed frontend files pass Prettier; the combined patch passes whitespace checks.
- All owned preview/test servers were stopped, the browser preview was closed and its temporary viewport override was reset. No physical installation, production account, real clinic/patient data, service, trust store or firewall change was involved.

| Current installer under `bin/installers` | Bytes | SHA256 |
| --- | ---: | --- |
| `PraxisRX-Setup-x64.exe` | 26,306,560 | `11D41F91C42F4B14BE450D376BF197E56B46376B29702A5BDB62649C991E0D8A` |
| `PraxisRX-Setup-x86.exe` | 25,356,288 | `D9B6F1470DDC1788E374CAE76F7CC7D925A7C9F52E6C915856CD418EAB8E36E3` |

The final embedded servers are amd64 SHA256 `92742A575C0E5F8D5DF9058DCE87DE41F98524C405909BAD5B5BD4650F32B107` and 386 SHA256 `B1A3BA1364236DC8F9DEB873AD17E49037BB5277FDB1B17F979E4CF11586ADDD`. These canonical artifact values supersede the historical values below.

## Earlier 1.0.0 automatic visit-type identifiers and reconnect refresh

Clinic setup now creates its first visit-type UUID once for the form lifetime. Schedule settings generate a UUID when each new type is added. Both screens omit the internal identifier input in Arabic and English; existing identifiers remain in the serialized schedule when names, duration or fees are edited. API validation and existing records require no migration.

Complete browser verification exposed a missed-policy-update race: when a guardian's event connection was rejected after publication of a new policy, reconnect checked `/auth/me` but discarded the refreshed session. Reconnect now applies that session while the effect is active. Changed identity, permissions, password restrictions or pending guardian policies invalidate stale access data; an unchanged session retains its drafts. Backend authorization remains unchanged.

Fresh verification:

- A real setup form, with no manual type-code input, saved a valid UUID with the entered Arabic/English names, duration and price in an isolated development database. Booking displayed `كشف` / `Examination` and used the same stored identifier. Screenshot and read-only persistence evidence are under `.local/visit-type-auto-preview`.
- The schedule regression failed before implementation because four identifier inputs still required manual entry. It now saves two distinct UUIDs without entering codes, preserves the pre-existing identifiers, persists a changed label and preserves all identifiers after reload and further renaming.
- The policy regression now publishes a real updated policy while the guardian browser is offline and requires the approval screen after reconnecting. It failed before the reconnect fix and passed afterward, without relaxed timeouts or mocked APIs.
- Final complete browser suites passed on fresh independent backends: Chromium **9/9**, Firefox **9/9**, Windows WebKit **9/9**, **27/27 total**. All tested the final amd64 server SHA256 `E9E47A0C237FEDEE79DB8F46598D49A39838579472C36B19DA2A5A3335EAECAF`, embedding `index-CDECJAo4.js`. Results are under `.local/visit-type-id-regression-20261008-2049/final-{chromium,firefox,webkit}-results`. Temporary preview/test servers were stopped.
- Production TypeScript/Vite build, complete Windows/amd64 and Windows/386 `go test ./... -count=1 -timeout=180s`, and `go vet ./...` passed. Windows initially refused the x64 manifest commit; retrying that exact operation succeeded, then the remaining 386 build completed. Both canonical installers passed exact architecture, GUI subsystem, XML manifest, embedded payload, server digest/version and notices validation.
- Independent source review found no actionable issue in either change. Changed frontend files pass Prettier and the patch passes whitespace checks. No physical installation or real clinic data was involved.

| Current installer under `bin/installers` | Bytes | SHA256 |
| --- | ---: | --- |
| `PraxisRX-Setup-x64.exe` | 26,304,512 | `A06357D41652C658876158A74623864BA8D16936B009D9CBE65E2DF516AEF588` |
| `PraxisRX-Setup-x86.exe` | 25,349,120 | `58D49ABA873FCE3AD0E3076AD343C94DF8D28E199625D60EDF00AFD6BB365092` |

The final embedded 386 server SHA256 is `FDBA2F3C2A39BF813DDAD0C08224A0C3A2BC857F08B812E425FE139B7CA4DDC9`. These canonical artifact values supersede the historical values below.

## Earlier 1.0.0 shortcut-folder inheritance and target diagnostics

The next user screenshot reports the folder authority guard, rather than the earlier file guard. The user confirmed testing on another computer, whose actual ACL/token is unavailable here. A distinct native temporary Start Menu/Programs fixture reproduces this exact folder error: Windows turns the trusted ancestor's child-only DTSD entry into an active inherited directory ACE (`flags=0x13`, `mask=0x10040`). The previous leaf-only exception did not cover this boundary.

Shortcut folder validation now follows only the required inheritance chain. Every node retains trusted owner checks and rejects active foreign content/security writes. Only inherited deletion-only entries matching the immediate proven parent's exact SID/mask and container-inherit flag qualify; recursion ends at a trusted source with no unproven active mutation rights. Leaves require the object-inherit entry of their already proven folder. Explicit foreign deletions, forged inheritance, unknown owners and broader writes remain rejected. The original hosts policy and exact URL/single-link/non-reparse checks are unchanged; no extra account is trusted and no ACL is rewritten.

Required directories stay open with `FILE_LIST_DIRECTORY | READ_CONTROL | FILE_READ_ATTRIBUTES` and no delete sharing until the pinned URL rewrite ends. Native testing exposed that metadata-only opens did not enforce the share lock; the list-directory access fixes it. A readonly exact-path reopen compares volume/file IDs to bind the actual directory/leaf handles and reject forged `os.File.Name`. This avoids a path-normalization query that the restricted environment denied. These guards complement [Windows file sharing rules](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-createfilew) and [ACE inheritance rules](https://learn.microsoft.com/en-us/windows/win32/secauthz/ace-inheritance-rules).

Rejected shortcut operations now retain the failing path, reason and setup SID; unknown owners/ACE mutations additionally include the owner/trustee SID and mask/flags. Known diagnostic headings/reason labels follow Arabic/English, presentation changes preserve the evidence, and central redaction still removes private recovery/setup credentials. Unknown native diagnostics are retained. These details make a different target-machine failure diagnosable rather than replacing it with the same blanket message.

Fresh verification:

- Native folder-inheritance reproduction failed before the change and passes afterwards on amd64/386. Five new tests cover that successful rewrite with unchanged folder/file ACLs, thirteen native unsafe inheritance/ancestor rejection cases with retained bytes, four untrusted-owner/null-ACL cases, both directory-chain pins/release/idempotent close, and forged claimed-parent/native-handle rejection. Existing leaf/hosts/privacy/resume regressions remain in the suite.
- Full setup and installer suites plus vet passed sequentially on amd64 (27.407s / 4.131s) and 386 (51.950s / 4.892s). Subsequent preview-state changes passed full GUI rebuild checks/vet (3.899s / 4.456s), around unchanged verified servers. No extra full server/browser or physical target migration run was required for this installer-only change.
- Exact architecture/manifest/three-file payload/version/server bytes/checksum/notices validation passed. All twelve native captures in `.local/installer-folder-authority-review/` have requested dimensions; four equivalent architecture error pairs match byte-for-byte. Detailed Arabic/English light/dark and compact diagnostics and retained completion information were rendered with fictional paths/SIDs only.
- Independent source review found no unsafe exception, identity-trust expansion, handle leak or hosts-policy change. `git diff --check` passed. No actual installation, ACL, shortcut, service, hosts, trust-store, firewall, clipboard or clinical data was modified. The target computer's actual acceptance remains to be tested with the updated executable; unknown owners or broader rights deliberately continue to reject with the new evidence.

| Current installer under `bin/installers` | Bytes | SHA256 |
| --- | ---: | --- |
| `PraxisRX-Setup-x64.exe` | 26,290,688 | `76BA148CE5B334F82223C077034CA64BAEDF72655300E3C11065D35700862B3F` |
| `PraxisRX-Setup-x86.exe` | 25,336,832 | `AD04600FBF6B4641F9E23FC9D0E7D0E65E9E1098A1B18106979219839E549960` |

These hashes supersede the earlier controller/GUI revisions below. Version remains 1.0.0; embedded servers remain amd64 `690AB6D639E64E8F817710FF49AA2DC5FBC8A335FC5095B4BB49BA0F028451B6` and 386 `BB4E85BB758350515449DF5C452CC7CD4191C0E2A5EA8D4A88C8F5E25D9847DA`. Transfer the new executable to the test computer, close the older wizard, and resume with the retained directories.

## Earlier 1.0.0 inherited shortcut permissions on resume

The user reported `clinic shortcut does not have trusted administrator ownership` while resuming an existing installation. Read-only Public Desktop ACL inspection found multiple per-user inherit-only DTSD entries. `publishOwned` stages a new shortcut in that directory, so Windows turns those entries into effective inherited leaf permissions. A disposable directory reproducing this pattern produced the exact reported failure before the fix. The old shared hosts-file validator treated every foreign deletion right as content-mutation authority, even when the shortcut's owner was trusted.

The shortcut-specific leaf validator now accepts only an inherited deletion-only ACE whose SID and entire mask match an allow ACE with `OBJECT_INHERIT | INHERIT_ONLY` in its validated parent. This matches [Windows ACE inheritance rules](https://learn.microsoft.com/en-us/windows/win32/secauthz/ace-inheritance-rules). No additional administrator identities or permissions are granted. Leaf/parent ownership, active parent writes, foreign file content/security writes, explicit foreign deletes and unmatched inheritance remain rejected. The pinned non-reparse regular file, single-link and exact old/new URL-template checks remain. Rewriting preserves the original owner and ACL; the hosts-file validator is unchanged. The two known shortcut/folder authority diagnostics now follow the UI language, retaining unknown diagnostics and presentation-switch semantics.

Fresh verification:

- The native published shortcut inheritance regression failed with the exact pictured message before the change and passes afterwards on both architectures. New cases cover 26 security-descriptor combinations, native successful URL rewrite with byte-identical retained owner/DACL, and rejection with retained bytes/security. The optional hard-link fixture was unavailable because the sandbox denied creating it; the original single-link rejection guard remains unchanged.
- Full `internal/setup` tests and vet passed sequentially on amd64 and 386 (33.966s / 56.486s). Existing interrupted-migration, retained-authority, service/failure/retry, release-digest and recovery contracts remain in the full suite. No target-host migration or optional unchanged-server CLI fixture was run for this narrow shortcut-only change.
- Canonical installer rebuilds passed full `cmd/clinic-setup` tests and vet (4.299s / 4.560s) around unchanged verified 1.0.0 servers. Exact architecture/GUI manifest/three-file payload/version/server bytes/checksum/notices validation passed.
- All twelve actual executable captures under `.local/installer-shortcut-permissions-review/` have requested dimensions, and four equivalent x64/x86 error pairs match byte-for-byte. Arabic/English and light/dark shortcut-error popups, compact 78-DPI views and retained local completion information were rendered with fictional data only.
- Independent source review confirmed the exception's boundaries; `git diff --check` passed. Actual host operations were read-only ACL inspection. Tests changed only disposable development files; no installed shortcuts, service, hosts, certificate store, firewall, clinic data or clipboard were modified.

| Current installer under `bin/installers` | Bytes | SHA256 |
| --- | ---: | --- |
| `PraxisRX-Setup-x64.exe` | 26,271,744 | `6808E7C465C32EA90FCAE4B4B1C0EFDFA6D03CE9E5E6552A8EF001EFAD853DF8` |
| `PraxisRX-Setup-x86.exe` | 25,319,424 | `211E02FF8C7A3178345FC9AD967DB5B543E92EB93A1FB1BA6070BAFCD745F47A` |

These installer hashes supersede prior GUI/controller revisions below. Embedded server SHA256 remains amd64 `690AB6D639E64E8F817710FF49AA2DC5FBC8A335FC5095B4BB49BA0F028451B6` and 386 `BB4E85BB758350515449DF5C452CC7CD4191C0E2A5EA8D4A88C8F5E25D9847DA`; product version remains 1.0.0. Close the older setup executable and resume using the updated installer with the same retained directories.

## Earlier 1.0.0 installer brand colors

The application's brand has two text spans: Navy `براكسيس` / `Praxis` and Teal `أر إكس` / `RX`. The installer previously painted the entire brand in Navy. Its native header now paints the corresponding localized spans separately with the existing exact application palette: light Navy `#17334e`, Teal `#087778`; dark Navy `#e1eaf1`, Teal `#6ed3c5`. Arabic retains one measured space and right alignment; English retains adjacent spans and left alignment. The muted version is positioned beside the combined measured name, and existing fonts/slogan/completion behavior are retained.

Canonical GUI-only rebuilds passed full installer-package tests and vet on amd64/386 (4.027s / 4.400s). Exact PE/manifest/three-file payload/version/server/checksum/notices validation passed. All eighteen native executable captures under `.local/installer-brand-color-review/` have requested dimensions and contain both exact CSS brand ink colors. Four equivalent x64/x86 initial-view pairs are byte-identical. Arabic/English light/dark initial and completion-popup views, compact 78-DPI views and larger 120-DPI views retain the version and correct brand direction. No backend/application UI code or host installation settings changed.

| Current GUI artifact under `bin/installers` | Bytes | SHA256 |
| --- | ---: | --- |
| `PraxisRX-Setup-x64.exe` | 26,267,136 | `0556B3A696A2E48CBA3F760857FAC9098DB279F417B4E22D62EFA92DC2907C22` |
| `PraxisRX-Setup-x86.exe` | 25,314,816 | `F263E24EDFECB439CB7FFBCABEF3337206868D296E90A821AFCAD2E66ED436DA` |

These GUI hashes supersede the earlier revisions below. Product version remains 1.0.0; embedded server SHA256 remains amd64 `690AB6D639E64E8F817710FF49AA2DC5FBC8A335FC5095B4BB49BA0F028451B6` and 386 `BB4E85BB758350515449DF5C452CC7CD4191C0E2A5EA8D4A88C8F5E25D9847DA`.

## Earlier 1.0.0 completion-information popup

The bottom status card remains visible before setup, during progress and when setup fails for retry. Successful completion hides both native status controls and their painted card, reduces the client height by 88 logical pixels, and moves the footer upward. A localized themed modal shows the existing public handoff information before automatic browser launch. The new Setup information action reopens it after dismissal, using the current language and palette. Recovery phrase/setup token remain in their masked private controls; completion text centrally redacts both credentials even if a public path unexpectedly contains them.

The completion popup reuses the error popup's native modal lifecycle, selectable readonly multiline EDIT, conditional scrollbar, accessible STATIC labels and keyboard dismissal. Error text and behavior are preserved. Scroll synchronization checks the EDIT's own WS_VISIBLE flag so native text/font/selection updates cannot revive the completed card's scrollbar. The former completion-scroll theme regression now covers long running progress; a separate regression verifies hidden completion controls across language/theme changes.

Fresh verification:

- Canonical GUI-only rebuilds passed full `cmd/clinic-setup` tests and vet on amd64 and 386 (4.289s / 4.670s), around unchanged verified servers. Native tests cover preparation/running/retry visibility, persistent completion hiding, collapsed client size, popup reopening, public handoff completeness, malicious-path redaction, masked private fields, success/error localization, selection/scrolling and owner/focus/main-loop restoration.
- Exact PE architecture/GUI subsystem/manifest, three-file embedded payload, source-version agreement, server bytes/digests, checksum and notice validation passed for both installers.
- All 36 actual executable captures in `.local/installer-completion-popup-final-review/` have requested dimensions; all twelve equivalent x64/x86 pairs match byte-for-byte. Completion popups and dismissed completed forms cover Arabic/English and light/dark at 96 DPI, with compact 78-DPI and larger 120-DPI popups. Initial, running and error captures retain the status card. Native completion clients are 900 × 632 logical pixels; other states remain 900 × 720.
- `git diff --check` passed. Only owned offscreen synthetic UI and requested PNG outputs were used; no production installation, services, hosts, trust store, firewall, browser, actual clinic data or clipboard changes occurred.

| Current GUI artifact under `bin/installers` | Bytes | SHA256 |
| --- | ---: | --- |
| `PraxisRX-Setup-x64.exe` | 26,266,624 | `32D72EC4740FFE8E2CF8B4DD28F77930A83687A30529196B51957E576221D2D7` |
| `PraxisRX-Setup-x86.exe` | 25,313,792 | `EC839C6C4028530F7C3F40250868EC51CB8C7FE69C84D245DE234BDEC55A1EE1` |

Embedded 1.0.0 server SHA256 remains amd64 `690AB6D639E64E8F817710FF49AA2DC5FBC8A335FC5095B4BB49BA0F028451B6` and 386 `BB4E85BB758350515449DF5C452CC7CD4191C0E2A5EA8D4A88C8F5E25D9847DA`. These GUI hashes supersede the historical revisions below. The branded address remains `https://PraxisRX:8443` in both modes, with the local-only network boundary unchanged.

## Earlier 1.0.0 PraxisRX address in both modes

The user explicitly requested `https://PraxisRX:8443` in both modes. New local-only plans now use that origin and certificate SAN while retaining `127.0.0.1:8443`; LAN plans retain `:8443`. The protected owned loopback name mapping applies to either branded plan, and only LAN mode requests a firewall rule.

Owned legacy local installations can resume into the same branded address. A narrow journal marker derives only the local origin/SAN successor; the original plan, server digest and generated recovery-phrase binding remain immutable. The exact old/effective runtime is authenticated, the matching running service is stopped for existing CLI TLS checks and same-CA leaf renewal, and only owned runtime/shortcut contents are changed. Clinical data, recovery keys/package/phrase and setup token are retained; TLS maintenance legitimately records an audit/settings update. Pending retries reload the authenticated effective plan in the GUI and restore the previously running owned service on failure. Foreign settings/digests/hosts entries/shortcut contents remain rejected.

Shortcut migration additionally verifies the exact current elevated administrator SID, with enabled non-deny-only Administrators membership. This supports normal Windows inherited administrator DELETE/SYNCHRONIZE permissions without accepting foreign write/delete principals. Native pinned handles, hard-link rejection and exact old/new content checks remain; hosts authority rules are unchanged.

Fresh verification:

- Final full `internal/setup` and `cmd/clinic-setup` suites and vet passed sequentially on both architectures after the native ACL correction: amd64 44.286s / 4.185s; 386 50.033s / 3.979s. Real unchanged-release TLS checks/renewal, instance-lock enforcement and new-origin validation ran on disposable development storage for each architecture. Native inherited-ACL/token/pinned-shortcut contracts and failure/retry/manual-recovery/service-removal regressions passed. An initial parallel amd64 run exceeded an existing bounded-journal timing assertion; its full sequential rerun passed without changing the threshold.
- GUI-only canonical rebuilds passed final full installer tests/vet (amd64 3.161s, 386 3.829s) around the unchanged verified 1.0.0 backend. Exact architecture, GUI manifest, three-file payload, source-version, server bytes/digests, checksums and notices validation passed.
- All 22 actual executable captures in `.local/installer-both-mode-alias-review/` have requested dimensions; eight equivalent architecture pairs match byte-for-byte. Local and LAN completion views both display the branded URL with the correct selected mode, language/theme, masked private fields and v1.0.0 header.
- `git diff --check` passed. No production services, hosts file, trust store, firewall, actual clinic data or clipboard were changed on this machine; no frontend/browser rerun or rc6 folder was needed.

| Current GUI artifact under `bin/installers` | Bytes | SHA256 |
| --- | ---: | --- |
| `PraxisRX-Setup-x64.exe` | 26,259,968 | `B2F35A171067F0A6CB2B7A6FC3515368C239528E4BFFA2723D6807BACFBC33EF` |
| `PraxisRX-Setup-x86.exe` | 25,308,160 | `F34FF0212BD638EBD9D34FB4432A16FEF2257F5236F5963E71ABC9EEF96B5F3E` |

Embedded 1.0.0 server hashes remain amd64 `690AB6D639E64E8F817710FF49AA2DC5FBC8A335FC5095B4BB49BA0F028451B6` and 386 `BB4E85BB758350515449DF5C452CC7CD4191C0E2A5EA8D4A88C8F5E25D9847DA`. The current setup hashes supersede the historical GUI revisions below. Existing installations with a different server digest still require the protected upgrade workflow. Switching the browser origin can require a new login; it does not create a new clinic or new credentials.

## Earlier 1.0.0 themed installer error dialog verification

The installer now presents errors in an owned native popup using the current language, palette, fonts and rounded controls. Native STATIC labels expose the heading/details, a readonly multiline EDIT retains selectable diagnostics, and a conditional themed scrollbar handles long text. Enter, Escape, OK, X and external destruction restore the owner's prior enabled/focus state without ending the main message loop. Startup errors can create their own theme; a localized, redacted Windows fallback remains available if custom native resources cannot be created.

The pictured folder-ownership error is localized at the UI boundary with its unchanged path on a separate line and guidance to choose an empty or correct existing installation folder. Unknown diagnostics remain intact; every `showError` caller is centrally redacted before either rendering path. Backend folder/release/recovery safeguards remain unchanged. The developer-only error/long-error preview uses fictional locations, and its popup composite follows the actual native window region.

Fresh full installer-package tests and vet passed on Windows/amd64 and Windows/386 (final tests 3.338s / 3.876s), followed by GUI-only rebuilds around the unchanged verified 1.0.0 servers. The native regressions cover modal lifetime/keyboard/focus/owner restoration, readable/selectable/scrollable long text, accessible labels, startup resources, credential redaction and actual rounded-region capture fidelity. A desktop-global foreground assertion was corrected to check only the owned preview HWNDs/process and native nonactivation styles, allowing unrelated user activity.

Exact PE/payload/manifest/version/digest/license validation passed. All 32 exact executable captures under `.local/installer-error-review/` have requested dimensions and twelve equivalent architecture pairs match byte-for-byte. Independent review opened normal/long Arabic/English light/dark variants and compact Arabic views; no clipping, overlap or actionable findings remain. No physical installation, browser rerun, service/network/clipboard mutation or versioned duplicate folder was introduced.

| Current GUI artifact under `bin/installers` | Bytes | SHA256 |
| --- | ---: | --- |
| `PraxisRX-Setup-x64.exe` | 26,197,504 | `4D9F3DDB1E6856FFA922A1A4E1146CD3F872D2EF2B99D4E3F58F7E6C261DF2B7` |
| `PraxisRX-Setup-x86.exe` | 25,252,352 | `8535CA3DBB4FF8AA01F12B72D4FB63F977B3F56DB96AD713E83A3AA70F22E59B` |

These GUI digests supersede the earlier revisions below; embedded server SHA256 remains amd64 `690AB6D639E64E8F817710FF49AA2DC5FBC8A335FC5095B4BB49BA0F028451B6` and 386 `BB4E85BB758350515449DF5C452CC7CD4191C0E2A5EA8D4A88C8F5E25D9847DA`. Product version remains 1.0.0.

## Earlier 1.0.0 version and installer-folder consolidation

The user explicitly fixed the product version at **1.0.0** until they request a new version. `app.Version`, server CLI/health version and OpenAPI metadata now agree; the installer continues to read its version from the embedded server release metadata. Source comments, README and Arabic installation instructions preserve the policy. The two setup executables and their checksums/manifests are directly under **`bin/installers`**. Architecture-specific server build inputs remain under `x64` and `x86`; the duplicate `rc6` folder was removed after checking the canonical builds and the exact cleanup path/content whitelist. Current rebuild/validation/capture helpers also use the canonical folder.

Fresh verification:

- `deployment/build-installers.ps1` exited 0 with its default canonical output after production frontend build, full `go test ./... -count=1 -timeout=180s` and `go vet ./...` on both Windows/amd64 and Windows/386, then both server/GUI builds. The first sandboxed attempt hit Vite `EPERM`; the authorized rerun completed with the same source. Frontend assets remain `index-DJd3ed-2.js` / `index-CshKgFuO.css`.
- Exact PE architecture/GUI subsystem, UAC/compatibility/DPI manifest, three-file payload whitelist, source-version agreement, server bytes/digests, checksums and asset-license checks passed for both installers. Both standalone servers report `PraxisRX 1.0.0`.
- All 28 exact executable captures under `.local/installer-current-review/` have requested dimensions, and eight equivalent x64/x86 initial/completed pairs are byte-identical. Arabic/English, light/dark and compact headers display `v1.0.0` beside the product name, with the requested slogan and status line break preserved.
- Deployment security regressions, deployment PowerShell parsing and `git diff --check` passed. No physical installation, service/network mutation or browser rerun was performed for this version/output change.

| Current artifact under `bin/installers` | Bytes | SHA256 |
| --- | ---: | --- |
| `PraxisRX-Setup-x64.exe` | 26,108,416 | `D22B6BBE4E469AEF42F6563D8CD98D4EFD047AF10F2360F317EAE652516EA452` |
| `PraxisRX-Setup-x86.exe` | 25,170,432 | `80E262741ADDD63DEC5CD895DD866862B844C5AE19AC24F3F6B396DA7B6FCE7F` |

Embedded `PraxisRX 1.0.0` server SHA256: amd64 `690AB6D639E64E8F817710FF49AA2DC5FBC8A335FC5095B4BB49BA0F028451B6`; 386 `BB4E85BB758350515449DF5C452CC7CD4191C0E2A5EA8D4A88C8F5E25D9847DA`. These builds supersede the historical GUI/server artifacts below. Build identity and recovery/resume safeguards still use SHA256, so different server bytes require the protected upgrade flow even when their displayed product version remains 1.0.0.

## Earlier rc.6 installer slogan wording verification

The installer slogan now uses the user's exact Arabic wording **رعاية منظّمة، وسجل آمن.** and the corresponding English **Organized care, a secure record.** Fresh installer-package tests and vet passed on amd64/386; both GUI executables were rebuilt around the unchanged verified rc.6 server payloads. Exact architecture, manifest, embedded release and checksum validation passed. Ten exact executable captures under `.local/installer-slogan-review/` have their requested dimensions, and four equivalent x64/x86 normal-DPI pairs match byte-for-byte.

| Current GUI artifact under `bin/installers/rc6` | Bytes | SHA256 |
| --- | ---: | --- |
| `PraxisRX-Setup-x64.exe` | 26,108,928 | `4FA20E4A7A8862F8219C2656554A9A13D9D8247CB9465DE53ABE31F5C2CE88BC` |
| `PraxisRX-Setup-x86.exe` | 25,170,944 | `2227C73B923C845DD6CFA99196F640C86A9591C260E280BB548D25A44AA9C188` |

These GUI digests supersede the prior revisions below. Current aliases and checksums under `bin/installers` match. The embedded server version/digests and installation/recovery binding remain unchanged.

## Earlier rc.6 ready-message line break verification

The user requested that the Arabic recovery/setup-token sentence start on the second line. The ready message now inserts an explicit CRLF before that sentence, with the corresponding English sentence following the same layout. Fresh full installer-package tests and vet passed on amd64/386, followed by GUI-only rebuilds retaining the verified rc.6 servers. Exact binary/payload/manifest checks passed. All 28 captures in `.local/installer-status-line-review/` have requested dimensions; eight equivalent architecture pairs match byte-for-byte. The initial Arabic message fits two visible lines at normal and compact DPI without a scrollbar.

| Current GUI artifact under `bin/installers/rc6` | Bytes | SHA256 |
| --- | ---: | --- |
| `PraxisRX-Setup-x64.exe` | 26,108,928 | `615A0A7EDAF4399BC0CF27844DD234771BC4881C03907B0A197ED3FB5CD21198` |
| `PraxisRX-Setup-x86.exe` | 25,170,944 | `1361DD1772B53FE02350096716F678DFD967551392F8E92FE6FF5FDF1CB4D242` |

These setup digests supersede the prior GUI revision; backend version/hashes and installation/recovery binding are unchanged. Current aliases and checksums under `bin/installers` match the versioned artifacts.

## Earlier rc.6 installer version label verification

The latest GUI revision displays `v1.0.0-rc.6` beside the product name: left of the Arabic name and right of the English name, with a separate LTR Inter run. The number is read from the embedded server release metadata, with BOM support, bounded reads and refusal of missing/duplicate/invalid display metadata. It is not a second hardcoded application version. The server version and SHA256 remain unchanged, preserving the release identity used by existing installation and recovery validation.

Fresh full installer-package tests and vet passed on amd64 and 386, and both GUI executables were rebuilt around the already verified rc.6 servers. Exact binary/payload/manifest/license validation passed. All 28 new exact-bundle captures under `.local/installer-version-review/` have their requested dimensions, and eight equivalent x86/x64 initial/completed pairs are byte-identical. [Design QA](../design-qa.md) has the current header-label addendum; previous icon-change comparisons below remain historical GUI revision evidence.

| Current GUI artifact under `bin/installers/rc6` | Bytes | SHA256 |
| --- | ---: | --- |
| `PraxisRX-Setup-x64.exe` | 26,108,928 | `BF7497C012C38C871A548AEFDFD0169C6B124D49BCCA31083E6A04A361DF6996` |
| `PraxisRX-Setup-x86.exe` | 25,170,944 | `34FF778D4AB7C1301CBF593DC8B9AED13E25A5CBCE7BC8A3EAF0D230704A4808` |

The current aliases under `bin/installers` and matching manifests/checksums use this GUI revision. No backend/frontend code, runtime settings or installation/recovery authority changed; previous browser and physical acceptance scope remains as recorded below.

## Earlier rc.6 installer slogan, icon actions and focus verification

The user requested a slogan below the product name, icon-only language/theme controls, phrase copy/reveal beside the phrase field, token copy beside its own field, and removal of dotted mouse focus outlines. The final shortened slogan is **رعاية منظّمة، وسجل طبي.** / **Organized care, a medical record.** All five icon actions use the actual application's pinned Lucide 0.468.0 assets. Their localized native BUTTON names remain available for accessibility and native hover tooltips; only the visible pixels are icon-only. Header direction, both palettes, private masks and separate copy values are preserved.

Fresh final verification:

- `deployment/build-installers.ps1 -OutputDirectory bin/installers/rc6` exited 0 after production frontend build, complete `go test ./... -count=1 -timeout=180s` and `go vet ./...` for Windows/amd64 and Windows/386, then both GUI installers. The frontend remains `index-DJd3ed-2.js` / `index-CshKgFuO.css`; browser/application source did not change. rc.5 browser results below remain historical and were not rerun for this bounded native UI change.
- Actual native geometry tests verify phrase copy/reveal and token copy beside their matching fields in both directions. Tooltips retrieve real native text after GC, language/theme switches and phrase reveal/hide; tests verify ownership, compatible x86/x64 structure layouts, RTL flags, selected fonts and palette. Revealing the phrase leaves the setup token masked. An independently reproduced stale reveal-tooltip regression was fixed by refreshing after the action changes.
- Pointer clicks hide keyboard focus cues without clearing focus or changing selection. Tab, arrows and Space retain native behavior and show a solid outline. Tests cover actual owner buttons, radio groups, readonly private EDITs, narrow scrollbar focus pixels/positions and subclass cleanup. Native radio activation synthesizes mouse messages; a failing arrow regression exposed that interaction and the fix preserves keyboard cues through nested `BM_CLICK`.
- Real GDI tests cover all six library masks, both palettes, enabled/disabled states and 72/96/144/240 DPI, including alpha premultiplication, retained accessible names, source/provenance/license checks and temporary bitmap/DC cleanup. The two font OFLs and Lucide ISC license are embedded and included in shipped notices. No new runtime is needed on the clinic computer.
- **28 images from the exact delivered executables** cover all four language/theme combinations in initial/running/completed states, compact 78-DPI and larger 120-DPI initial views, plus x86 initial/completed views. All eight equivalent x86/x64 PNG pairs are byte-identical. Images, before/after comparisons and contact sheets are under `.local/installer-icon-review/`; [design QA](../design-qa.md) records final comparisons. Preview paths/credentials are fictional and masked, and the offscreen window never captures the desktop or performs an installation.
- A real preview test reproduced Windows constraining an oversized offscreen window to the monitor's maximum tracking size (1125 × 845 instead of the requested 1125 × 900). Preview-only fixed sizing now asserts the exact requested client size; fresh tests at 96/120/180 DPI pass. Interactive work-area fitting remains unchanged.
- The first default-path build passed amd64 checks but encountered a transient sharing violation during manifest header repair. The build-only helper now retries only native sharing/lock violations for at most 1.9 seconds while retaining the four-byte nontruncating write. Native real-PE read-sharing, byte-range-lock and permanently held-lock regressions pass on both architectures, with byte preservation and bounded failure verified. The versioned final build succeeded.
- Exact PE architecture/GUI subsystem, UAC/compatibility/DPI manifest, three-file payload whitelist, rc.6 version, server digest and all three asset notices passed independent binary validation. Both GUI executables ran six read-only local/LAN/optional-BitLocker plans successfully without creating selected folders. Deployment security regressions, parsing all eight deployment/notice scripts and `git diff --check` passed.

Final versioned artifacts are under `bin/installers/rc6`:

| Artifact | Bytes | SHA256 |
| --- | ---: | --- |
| `PraxisRX-Setup-x64.exe` | 26,103,808 | `D5008142D00E2A3A175C6374B699C0D7D05BE443A5FE9CF582C1741561562F91` |
| `PraxisRX-Setup-x86.exe` | 25,166,848 | `EC32F242AA02E7CD8A81E3E266DC54B858CC665F55A822BB7A8DDF3A35EE6326` |

Embedded `PraxisRX 1.0.0-rc.6` server SHA256: amd64 `A15A21BB4F087A9A2EE048ABCFCC3885D9C03401141E808E71E0A437AFCDF34A`; 386 `BF0C690876821BB72B06D3E04BA9196F366D552C306ABABD8A915816C3CED8E6`. Matching manifests and `.sha256` files accompany the installers. Current aliases under `bin/installers` were also published and their installer hashes match the versioned files. Generated binaries, captures, fixture data and logs remain ignored in Git.

The 386 tests/executables ran through development-host Windows compatibility support. Physical Windows 10 installation, interactive UAC/service installation, real clinic display/accessibility/LAN/storage/print acceptance remain separate checks. No actual hosts file, certificate store, firewall, service, router or clipboard was changed for this presentation task. Use the [acceptance worksheet](INSTALLATION-ACCEPTANCE.md) before patient use.

## Historical rc.5 bilingual installer and application branding verification

The native installer supports immediate Arabic/English and light/dark switching using the application's actual palettes and embedded Noto Sans Arabic/Inter fonts. Arabic shows the Arabic product name on the right; English shows PraxisRX on the left. The product mark, installation subtitle and Windows/architecture footer caption are removed. The application also uses a localized text-only product name; uploaded clinic logos remain supported. These presentation changes preserve selected folders, operation mode, protection choice and private values.

Fresh final verification:

- `deployment/build-installers.ps1` exited 0 after the production frontend build, complete `go test ./... -count=1 -timeout=180s` and `go vet ./...` for Windows/amd64 and Windows/386. The final frontend assets are `index-DJd3ed-2.js` and `index-CshKgFuO.css`. A subsequent bounded fix preserved the status scroll position when switching only the theme; fresh complete installer-package tests and vet passed for both architectures, and both GUI installers were rebuilt around the unchanged, already verified server payloads.
- Native regression checks cover four presentation variants, mirrored layouts, actual bundled Arabic font selection, overlapping private-value redaction and translated redaction markers, readonly path visibility, retained input/private state, radio click/Space/arrow behavior, focus and resource cleanup. Independent review exposed a radio group that reached the following path field and an Arabic brand font fallback; failing native regressions reproduced both issues before their fixes.
- The conditional vertical scrollbar follows the actual native multiline EDIT's wrapped lines and first visible line. Native keyboard, thumb, wheel and partial wheel-delta behavior are verified on both architectures. The bar hides when all text fits and appears on the left in Arabic or the right in English. Readonly path fields remain selectable and use the current palette during running/completed states.
- **28 captures from the exact delivered setup executables** cover all four presentation variants in initial/running/completed states, compact 78-DPI and larger 120-DPI initial layouts, and x86 initial/completed states. All eight equivalent x86/x64 PNG pairs are byte-identical. The captures use fictional paths and masked dummy credentials in an owned offscreen window; no desktop capture or actual installation occurs. Evidence is under `.local/installer-bilingual-review/`; fresh application Arabic-light and English-dark captures are under `.local/app-brand-review/`. [Design QA](../design-qa.md) records the seven requested acceptance rows and the final review.
- Both final GUI binaries ran read-only version and local/LAN/optional-BitLocker plans successfully. Binary inspection verified architecture, GUI subsystem, exact UAC/compatibility/DPI manifests, the exact three-file embedded payload, rc.5 version, server digest and notices. Selected same-drive folders, `https://PraxisRX:8443`, alias SANs and optional protection remain intact; plans create no selected folders.
- Chromium completed all eight journeys against the exact final standalone amd64 server, **8/8 passed in 32.6 seconds**, using fresh isolated synthetic data. Actual application language/theme preferences and text-only product headers were also inspected. Earlier Firefox/WebKit results remain historical; those engines were not rerun for this change.
- Final deployment security regressions passed; all eight deployment/notice PowerShell scripts parsed and `git diff --check` passed. Independent rc.5 design/source QA passed with no unresolved P1/P2 finding.

Current local artifacts replace the prior files under `bin/installers`:

| Artifact | Bytes | SHA256 |
| --- | ---: | --- |
| `PraxisRX-Setup-x64.exe` | 26,044,928 | `ACC83483346F0B2AD6D297D8C83392BA5B0A6DD22F2C5161A4AA66803BDC5C33` |
| `PraxisRX-Setup-x86.exe` | 25,107,968 | `49343FBC4090C805060CA72584423AB15585E27EBC60CB7225702064B0F29334` |

Embedded `PraxisRX 1.0.0-rc.5` server SHA256: amd64 `7FE81CE5DA5DA14373C5CB87432D2B677E1309174367E93F1A7601CAC5AE8369`; 386 `C1C38351100676F61129DBE8CC1BCD5357CD4CC6A63B7ACC54ED804BE3E0A512`. Matching manifests and `.sha256` files are beside the installers. Generated artifacts, captures, synthetic stores and logs remain ignored in Git.

The 386 tests and executables ran through Windows compatibility support on the development host. Physical Windows 10 installation, live Administrator/UAC installation and real clinic hardware, service/LAN/storage/print/accessibility acceptance remain unverified. No actual system hosts, certificate store, firewall, services, router or clipboard were modified for this presentation task. Use the [acceptance worksheet](INSTALLATION-ACCEPTANCE.md) before patient use.

## Historical rc.4 installer design verification

The Windows installer now uses the actual application's teal/navy/light palette, white rounded cards, Noto Sans Arabic and Inter families, and exact Lucide HeartPulse header mark. Full static fonts are privately registered from embedded bytes, with preserved Arabic shaping tables and complete license texts. The installer does not require a target-machine font installation, browser engine or new runtime. Native edit controls, auto-radio/checkbox state, Tab/Space input and separate masked recovery/setup-token actions remain intact; Enter is explicitly routed for owner-drawn actions. Window fitting reserves the real Windows frame and taskbar work area.

Fresh final verification:

- `deployment/build-installers.ps1` exited 0 after a production frontend build, complete `go test ./... -count=1 -timeout=180s` and `go vet ./...` for Windows/amd64 and Windows/386, followed by both bundled GUI installers. The existing frontend remains `index-Bm7hWoqo.js`; no browser or clinical workflow source changed for this UI correction. Browser journeys were not rerun for rc.4; the rc.3 results below remain historical.
- Native regression checks cover real palette/focus/disabled pixels, exact bundled face selection, resource cleanup, x86/x64 Win32 structure layouts, required input styles, small-screen/frame fitting, safe preview output, native path/password glyph ink and private result masking. Asset probes verified actual 400/600 weights in 32-bit and 64-bit GDI and Arabic contextual shaping through Uniscribe.
- Captures came from the **exact delivered setup executables**, using only fictional preview paths and masked dummy credentials in an owned offscreen, nonactivating tool window. Initial/running/complete states at 96 DPI, initial/complete at 120 DPI, compact 90/78-DPI initial states, and x86 initial/complete states were inspected. Initial and complete x86/x64 PNG bytes match exactly. Source-app and final installer comparisons are under `.local/installer-design-review/`; [design QA](../design-qa.md) records findings and acceptable native rendering differences.
- Early blank/black single-line EDIT captures were rejected. A bounded glyph/background regression exposed the capture defect; native single-line controls require visible ancestry, so the corrected preview prints the real controls from an offscreen window without activation, taskbar entry or desktop capture. The header subtitle/mark overlap was corrected before final artifact captures. No simulated field-text drawing was substituted for native rendering.
- Both final GUI binaries ran read-only version and local/LAN/optional-BitLocker plans successfully. Same-drive selected folders, `https://PraxisRX:8443`, matching alias SANs and optional protection remain unchanged. Plans created no selected directories. Binary inspection verified architecture, GUI subsystem, exact UAC/compatibility manifest, three-file embedded payload, rc.4 version, server digest and complete installer asset notices.
- Deployment security regressions passed; all eight deployment/notice PowerShell scripts parsed. Independent production-source review found no actionable issue. `git diff --check` passed.

Current local artifacts replace the prior files under `bin/installers`:

| Artifact | Bytes | SHA256 |
| --- | ---: | --- |
| `PraxisRX-Setup-x64.exe` | 25,989,120 | `23113EC942FC356CF0EB9FEA8C4D6D54EAB7ADEDE9A42E54B008192DFDD1F523` |
| `PraxisRX-Setup-x86.exe` | 25,059,840 | `7DFA6AB6265F27D0B99A7FCCCF990A69FD73B89AE094BD09D8EF956369831E41` |

Embedded `PraxisRX 1.0.0-rc.4` server SHA256: amd64 `8AFE13A4F3B5E3656B50BF2D61AFD29E8AAE7F3BAB9119EF39773D99663E46C2`; 386 `134FD08BFF66996A4E48FAD907A2CB1C2563708701E224462EF2F74964322F79`. Matching release manifests and `.sha256` files are beside the installers. Binaries, preview captures, synthetic stores and logs remain ignored in Git.

The 386 binaries ran under Windows compatibility support on the development host. Physical Windows 10 installation, live Administrator/UAC installation, real clinic hardware/display/accessibility acceptance and the remaining service/LAN/storage/print checks are still unverified. No actual system hosts, certificate store, firewall, services, router or clipboard were modified for this visual task. Use the [acceptance worksheet](INSTALLATION-ACCEPTANCE.md) before patient use.

## Historical rc.3 alias and generated recovery verification

The user requested `PraxisRX` instead of the detected Windows hostname for the LAN link and installer-generated recovery phrases. New LAN plans use `https://PraxisRX:8443` with matching certificate SANs and a managed loopback hosts entry on the installed computer only. Other devices still require their own name resolution to the real host IP and public-root trust. The change does not rename Windows or configure router/IP/DNS settings. Legacy owned plans keep their original origin.

The installer generates a 160-bit random recovery phrase, displays it privately with separate copy/show controls, and never asks for typed confirmation. It persists only a machine-DPAPI protected, plan/release-bound envelope in private config; its staged leaf is Administrator/SYSTEM-only and protected before ciphertext writes. Resume verifies the retained phrase against the actual recovery package; old manual packages are not replaced. Rejected private results are cleared from the GUI. Final recovery validation occurs before completion and rollback decisions.

Fresh final verification:

- `deployment/build-installers.ps1` exited 0 after a production frontend build and complete `go test ./... -count=1 -timeout=180s` plus `go vet ./...` for Windows/amd64 and Windows/386, then built both bundled GUI installers. Toolchain Go 1.27.1, CGO disabled. The 386 executables/tests ran through Windows compatibility support on the development host, not a physical 32-bit Windows 10 installation.
- Regression tests cover case-normalized browser origins without authorizing other hosts/ports/Unicode lookalikes, real authenticated SQLite session mutation, private phrase generation/custody/retry/legacy compatibility, competing-stash refusal, package/binding/authority rejection, no phrase serialization/log/error exposure, rejected GUI-result clearing, and late verification rollback. Important independent review findings about stale GUI phrase reuse and verification after rollback were reproduced as failing tests and repaired. Safe cancellation error identity was also preserved with a failing-then-passing regression.
- Real DPAPI and descriptor checks passed. Hosts-file tests used disposable files and exercised byte/encoding preservation, exclusive writers, trusted system owners, nonadmin-write refusal, bounded retries, conflict refusal and owned-line cleanup. No actual Windows hosts file, certificate store, firewall or service was changed by these tests.
- Both delivered setup executables ran read-only version and local/LAN/optional-BitLocker plans successfully. LAN origin and certificate SAN were `PraxisRX`, same-drive selected folders remained allowed, and BitLocker remained disabled by default. Independent binary inspection confirmed architecture, GUI subsystem, exact UAC/compatibility manifest, exact three-file ZIP payload, version, server digest and notices.
- Deployment security regression checks passed and all seven deployment PowerShell scripts parsed. `git diff --check` passed. Updated installation/recovery instructions received an independent consistency review.
- Chromium completed all eight journeys against the exact final standalone amd64 server, **8/8 passed in 26.2 seconds**; its SHA256 matches the final embedded server below. An initial custom-port run had 7/8 passes because the existing print journey hardcodes port 8080; rerunning on the standard port with fresh isolated synthetic data passed. The earlier rc.2 Firefox/WebKit results remain historical; those engines were not rerun for this bounded installation change. Browser fixtures never accessed production data.

Final local artifacts replace the earlier files under `bin/installers`:

| Artifact | Bytes | SHA256 |
| --- | ---: | --- |
| `PraxisRX-Setup-x64.exe` | 24,699,904 | `117AE4076FE6CA083195F651DB32F72D45E3B24EF692A21060D691CCA78DDE44` |
| `PraxisRX-Setup-x86.exe` | 23,785,472 | `8F87D31D89FD14F6F3D3771F1AD0E72433C6BEFD1770079427F25F0557264FEA` |

Embedded `PraxisRX 1.0.0-rc.3` server SHA256: amd64 `66427892E1F550F39198287BF0D2B4C1216DF0CAD2D0239C3DDA2CF5B3BB7EF0`; 386 `F81391A33FAA60F7514B8D61A793A3A2B332EC13229B1C734DE3BCB7A468F8BD`. The matching release manifests and `.sha256` files are beside the installers. Generated binaries, synthetic stores and test logs remain ignored in Git.

Physical Windows 10 installation, real Administrator/UAC setup, actual system hosts publication, LAN-client name resolution/trust, non-ACL volumes, cold boot, replacement physical host and print acceptance remain unverified. Use the [acceptance worksheet](INSTALLATION-ACCEPTANCE.md). The new friendly link is not automatic network-wide DNS registration, and the local encrypted phrase envelope does not replace separate operator custody for disaster recovery.

## Historical rc.2 automatic installation verification

Fresh checks on 2026-10-07, Windows/amd64 development host, Go 1.27.1, `CGO_ENABLED=0`:

- `deployment/build-installers.ps1` completed successfully. It built the embedded frontend (`index-Bm7hWoqo.js`), ran `go test ./... -count=1 -timeout=180s` and `go vet ./...` for both Windows/amd64 and Windows/386, then emitted both bundled installers. The 386 binaries and tests actually executed under Windows compatibility support on this host; this is not evidence of installation on a physical 32-bit Windows 10 computer.
- Both setup executables ran read-only `--version` and `--plan` successfully. Local/LAN plans verified selected same-drive folders, separated protected state, BitLocker disabled by default and explicit protection opt-in. These commands do not install services or change the host.
- Independent binary inspection verified x64/x86 PE machine types, GUI subsystem, exact embedded UAC/Windows compatibility manifest, the three-file ZIP whitelist, payload version/architecture, matching server SHA256 and third-party notices. Each installer contains its matching standalone server and requires no target-machine Go, Node or SQL Server installation.
- Native regression tests cover Home/Pro and Windows 10/11 policy without edition/build expiry, same-device backup, filesystem capability checks without an NTFS-name requirement, optional encryption and guard lifecycle, protected-state separation, old/new recovery and TLS interruption reconciliation. Real Windows file/directory handle tests verify bounded publication retries, no competing-file overwrite and retained prior data. Five consecutive 386 installer-package runs and five consecutive recovery/TLS publication runs passed after the transient-handle fixes.
- Independent review findings about untrusted setup-journal adoption, interrupted TLS publication and overly broad same-name firewall rules were fixed and covered by regression tests. Native authority checks reject untrusted existing files before privileged adoption/publication.
- Deployment security regressions passed; seven PowerShell deployment scripts parsed successfully. `git diff --check` found no whitespace errors.
- Current rc.2 browser verification: eight journeys passed in each of Chromium, Firefox and Windows WebKit, **24 successful journeys total** against the standalone embedded server and separate data/state directories. Firefox reported 1.3 minutes and WebKit 1.2 minutes. A first aggregate attempt exceeded the unchanged per-IP authentication limit while sharing one loopback backend; Firefox and WebKit were rerun with fresh isolated synthetic backends. No limiter or security setting was weakened. This evidence is separate engine runs, not a successful consolidated 24-test run.

Final local release artifacts:

| Artifact | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 24,568,320 | `5542F441D2822967AED158034C14128E3A6617F8B7BA15E375252B51353E1676` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 23,672,320 | `94215552D83F0277053EC2E07A824EDF21491030A4905E1C14F55DFEC480A9E5` |

Embedded `PraxisRX 1.0.0-rc.2` server SHA256: amd64 `823784C3019875E6285AC3B51BE352AF272588DBF58CA928518A72B708800819`; 386 `0766708E38192B6C5FB9F32F004E1CF0D89A7F849D776816EEDB66F413D2870E`. Matching `.sha256`, architecture `release.json` files and `installers.json` are delivered alongside the artifacts. Generated binaries/logs/synthetic stores stay ignored in Git.

Administrator-only installation tests skip when elevation is unavailable. No real service installation, certificate-store trust, firewall mutation, interactive UAC approval, physical Windows 10 installation, real FAT/exFAT volume, cold boot, replacement physical host or printer acceptance was performed. Those checks remain on the [installation acceptance worksheet](INSTALLATION-ACCEPTANCE.md). Ordinary and dedicated computer deployment, same-disk backups, non-NTFS selected data/backup storage and optional BitLocker are the current supported application policy; physical acceptance is still required before patient use.

The remaining implementation, browser, performance and document measurements describe the historical rc.1 artifact; the acceptance checklist at the end follows the current flexible requirements. The previous benchmark and document render checks were not rerun as part of this installation change.

## Native implementation and contracts

The native test suite uses real SQLite transactions and authenticated HTTP handlers. `go test ./... -count=1 -timeout=180s` and `go vet ./...` pass on Windows/amd64 with Go 1.27.1 and `CGO_ENABLED=0`. The executable's bundled SQLite reports 3.53.4, with WAL, foreign keys and synchronous FULL enabled. The published OpenAPI 3.1 contract contains 184 operations; an integration test checks each operation against the actual registered Go route.

The tests cover:

- Separate authentication/session pipelines, CSRF, password/session races, temporary credential expiry and single use, current policy acknowledgement, delegation limits and last-administrator protection.
- Exact in-person guardian bindings, revocation, relationship isolation, signed clinical visibility, restriction ancestry, reviewed results, authorized attachments, and patient-scoped live invalidation without protected item identifiers.
- Transaction-time authorization before mutations and cached command replay; optimistic versions, idempotency, atomic audit/outbox writes, and actionable localized errors.
- Duplicate review and traceable merges, complete booking intervals, concurrent booking/room-entry attempts, Cairo date boundaries, cancellation, staff-recorded no-show, late attendance, required observations and distinct room entry/exit/finalization/task completion.
- Structured longitudinal history, signed records and amendments, physician-entered prescriptions, linked result review, follow-up/task retries, stock administration/consumption, quarantine/waste/adjustments and explicit discrepancies.
- Attendance charging once, optional advances, receipt verification, immutable allocations and releases, complete ledger summaries, approval-controlled refunds and over-refund refusal.
- Bounded pagination while preserving complete operational counts, active room context, financial totals and historical provenance; registry-only dashboard responses omit financial queries and all financial aggregate fields.
- Encrypted vault tampering, missing-key refusal, authenticated consistent snapshots, interruption/corruption handling, portable recovery, replacement key wrapping, instance locking, certificate-root preservation and slow-cloud/local-backup independence.
- Real SQLite capacity failure: safe storage-capacity error, preserved prior clinical data, and no partial domain/audit write.
- Genuine bilingual PDF/SVG, DOCX and XLSX output, immutable issued documents, bounded semantic PDF upload validation, growth-domain selection and independently validated reference-pack activation.

Administrator-only service/storage installation tests explicitly skip when the current Windows token cannot perform those operations. Unit tests of native service code and storage policy do not imply that clinic hardware has been installed or accepted.

## Browser workflows

Playwright runs against the compiled Go executable and embedded frontend, without a Vite proxy or mocked APIs. Chromium, Firefox and Windows WebKit execute eight journeys each: guardian registration/mobile keyboard access; clinical/room/task/cash/refund workflow across independent staff sessions; Arabic/English and independent theme preferences; registry and disabled offline commands; verified guardian visibility/live restriction/upload/download; the actual SVG/PWA/CSP integration; temporary-password/current-policy gates; and older clinical-history pagination.

The suite checks automatic physician patient/visit context after room entry and live assistant-task delivery after room exit, retaining the two-second visibility assertions. A consolidated Windows WebKit run exposed throttling of the client event-batching timer in a background tab; event invalidation now uses microtask batching with a stopped-workspace guard. Test timing attachments record the actual socket and task-fetch events. Clinical content and drafts remain memory-only; the service worker caches the public/static shell, excludes API requests, and supplies no offline clinical write queue. The tests refuse a backend that is not explicitly in development mode.

Final consolidated run: **24/24 passed**, eight each in Chromium, Firefox and Windows WebKit, with Playwright-reported elapsed time **3.8 minutes**. The tested executable has the final `322C3057...` SHA256 below and embeds `index-Bm7hWoqo.js`; no production source changes followed this run. Screenshots, timing attachments and retained traces remain local verification artifacts under ignored `web/test-results`; they contain synthetic fixtures. Arabic light, English dark, guardian mobile, doctor and secretary screens were visually reviewed.

## Performance

`go test ./internal/operations -run '^$' -bench BenchmarkClinicSearchSave100000Visits10Clients -benchtime=200x -count=1 -v` passed against 20,000 synthetic patients, 100,000 completed visits and 100,000 exited room sessions. Ten separately authenticated HTTP clients issued 200 search/save pairs with CSRF, resource versions and fresh idempotency keys.

Reference host: Windows/amd64, AMD Ryzen 5 7520U, eight logical CPUs, Go 1.27.1, SQLite 3.53.4, WAL/FULL. Search p95 was **58.41 ms**; observation-save p95 was **23.10 ms**. Aggregate concurrent pair time was 5.232259 ms. Sampled heap peak was 2.843 MiB; working set was 74.04 MiB and lifetime peak 127.8 MiB. Every measured request succeeded. See [benchmark method](operations-api.md#measured-searchsave-benchmark).

This measures local HTTP clients on the development host. Repeat on the actual clinic reference host with ten physical LAN HTTPS clients, and verify committed push propagation, before accepting the installation's performance target.

## Documents and standalone runtime

The Go PDF engine produced real A5 portrait and landscape files. Poppler rendered the pages; pdfplumber extracted exact logical Arabic and Latin text. Pypdf retained both scripts but its bidi heuristic reverses Arabic extraction order, so it is not a logical-string oracle. Unicode ActualText and shaped glyph outlines are preserved. This evidence supports digital rendering/search; manual Adobe/Chrome selection/search and physical A5 alignment remain acceptance gates.

The build embeds the React assets, local fonts, timezone data, API contract and third-party notices into `clinic-server.exe`. The native executable was built with `CGO_ENABLED=0`, `-trimpath` and stripped symbols. Its version command runs with Go and Node absent from PATH. The complete browser journeys exercise that standalone executable. Clean-Windows cold boot without development tooling remains a separate hardware acceptance check.

The final `PraxisRX 1.0.0-rc.1` binary is 31,372,288 bytes and embeds `index-Bm7hWoqo.js`. Its SHA256 is `322C3057D2CF460EC90C3423532404BF7EB47A9175B9310118E65D0BEAD22109`. The binary and SHA256 manifest are local artifacts in ignored `bin/`; a repeatable release build is provided by `deployment/build.ps1`. Source, dependency lockfiles and deployment scripts are preserved in Git; clinical databases, keys, recovery packages, development credentials, generated build output and browser traces are excluded.

## Installation acceptance still required

The software fails closed when required production configuration/protection is missing. Building this repository does not supply clinic branding, treatment references or infrastructure credentials. Before real patient use, the authorized installer must verify:

1. Actual bilingual clinic/physician identity and logo, fees, schedules/types/priorities/durations, policy versions, receiving channels, urgent-contact guidance and recovery custody.
2. The chosen Windows 10/11 computer and matching x86/x64 setup, selected writable data/backup directories (same disk allowed; NTFS and BitLocker optional), restricted dedicated service SID behavior, startup before sign-in and restart after failure/power loss. Check the SYSTEM storage guard only when required BitLocker protection is explicitly enabled.
3. Trusted LAN hostname/HTTPS on supported devices, native PWA installation, real wired-client responsiveness, WAN/tunnel loss and reconnection.
4. Initial encrypted snapshot, retention, disk-full/interruption drills, portable recovery on a replacement physical host, and upgrade/rollback with preserved data paths and keys.
5. Separate actual Cloudflare staff/guardian public origins and native tunnel service when enabled; real R2 credentials/restore when optionally enabled. R2 remains Disabled by default. Running SCM status alone does not prove tunnel connectivity.
6. Authentic versioned WHO/CDC packs with provenance, checksums and independent validation fixtures before growth activation. Unsupported/unvalidated calculations remain disabled.
7. Installed Word/Excel interoperability, manual PDF-reader search/selection, and a physical 100% A5 test print before a prescription template is published.

See [deployment](deployment.md), [backup/recovery](backup.md), [document/growth contracts](documents-api.md) and the [implementation ledger](IMPLEMENTATION.md). No production host installation, external provisioning, real patient import or physical print approval was performed in this development session.

## Administration redesign verification — 2026-10-13

This dated section verifies the separate administration directory and applications in the current source. It supersedes older browser evidence only for this scope; it does not identify a newly delivered installer. The product version remains 1.0.0.

The full-permission directory contains 39 tools in eight groups. Permission filtering and application deep links use the existing capabilities; selecting an administrator role alone grants none. Administration has no sidebar, and each application exposes only its own sections. Partial settings saves retain hidden values, optimistic versions and metadata. Removing a visit type also removes its obsolete capacity references without discarding unrelated limits. Existing work/guardian navigation and in-memory clinical context remain covered by regressions.

| Local check | Result |
| --- | --- |
| Production `npm.cmd run build` (TypeScript and Vite) | Passed, 1.0.0; existing bundle-size advisory only |
| `administration-applications.spec.ts` and `workspace-navigation.spec.ts` | 111/111 across Chromium, Firefox and WebKit before the final scroll regression was added |
| `administration-operations.spec.ts` | 33/33 across the three engines; payment isolation was rechecked after its final change |
| `administration-settings-preservation.spec.ts` | 27/27 across the three engines, including visit-type reference pruning and Cancel without a write |
| Account access, visit/portal capacity, clinic setup, staff workflow, guardian workspace and system shell regressions | 204/204 across the three engines |
| Final responsive, history and scroll subset | 24/24 across the three engines after the administration scroll correction; covers both languages and 390/768/1440px layouts |
| Actual Go backend: schedule/booking generation, multiline clinic/contact/hours persistence, actual SVG print engine | 3/3 Chromium journeys, 9.2 seconds, using authenticated real handlers and isolated synthetic data |
| Formatting, whitespace and independent scoped code review | Passed; the review's visit-type deletion finding was fixed and independently rechecked |

The final navigation suite contains one extra scroll test (three engine executions). The 24-case final subset and earlier responsive/payment rechecks are reruns, not additional distinct coverage. Full suites with mocked APIs verify frontend behavior; the three backend journeys separately verify actual settings persistence, booking and printing integration. They do not constitute a full backend-suite rerun.

The actual integration server was built with `go build -o .local/administration-integration/clinic-server.exe ./cmd/clinic-server` and run in development mode on loopback port 8080 with separate `.local/administration-integration/data` and `backups` directories. The focused journeys restore their changed settings. The final server was rebuilt after the scroll change and its current embedded module was confirmed in the live preview. No production service, patient store, key, recovery package or machine configuration was used or changed.

Current local identities:

| Artifact | SHA256 |
| --- | --- |
| `web/dist/assets/index-vhp6ptUj.js` | `479AAACE23EEAA2EE4705863A15641388B658CBD25D10381EB5720A5E47631EF` |
| `web/dist/assets/index-D0tmE-6D.css` | `E99EA1652DBDF0F61310FD965DDA10E0FF3C620694D39DF2F333C2A6D0CCA19C` |
| `.local/administration-integration/clinic-server.exe` | `76FC78CC6F161B5196B2F6DF07B73D4E484D204C528B0D09F61A7E180BC1DE51` |

Retained evidence remains under `.local/administration-applications`, `.local/administration-visual-final`, `.local/administration-regressions`, `.local/administration-navigation-final` and `.local/administration-integration`. The test sources preserve the operations and partial-save coverage. The visual reference/render comparison and residual P3 observation are recorded in `design-qa.md`.

Environment diagnostics were resolved separately from product failures: sandboxed Vite realpath/browser loopback access was blocked and the same checks passed in the permitted execution environment; one interrupted run lost an agent-owned preview server and passed after restarting a coordinator-owned server. An initial real-backend run on a custom port hit the existing exact-origin CSRF restriction; the successful run used the supported development port 8080 without weakening that restriction.

At the initial UI implementation sign-off, canonical `bin/installers` packages had not been rebuilt or deployed for this redesign. The user's subsequent installer request was completed in the packaging verification below. Installed clinic-host acceptance and physical client acceptance remain separate work.

## Administration installer packaging — 2026-10-13

The user requested the installer after the administration implementation. Both host installers were rebuilt from the current checkout with the product version retained at 1.0.0. Before rebuilding, file-only validation reproduced the stale packaged frontend index. The previous canonical directory was copied to `.local/administration-installer-build-20261013/prior-installers`; both prior host hashes were checked against that snapshot. No old journal or installation authority was deleted or bypassed.

`deployment/build-installers.ps1 -OutputDirectory .local/administration-installer-build-20261013/installers` completed with exit 0. It generated notices, rebuilt the frontend, ran complete `go test ./... -count=1 -timeout=300s` and `go vet ./...` on Windows/amd64 and Windows/386, and built both clients, servers and bundled host installers with the pinned Go 1.27.1 toolchain and CGO disabled. Both native test passes succeeded; `internal/setup` reported 143.034s and 161.220s respectively. The 386 executables and tests ran on the development host through Windows compatibility support, not a physical 32-bit clinic computer.

Staged file-only verification passed before publication, and an independent reviewer repeated it successfully. Eighteen generated files were copied to canonical `bin/installers`, checked byte-for-byte against staging, and canonical `deployment/verify-installers.py` then passed with exit 0. The verifier checked PE architectures/GUI subsystem, exact manifests, both embedded ZIPs, metadata, notices, sidecars, embedded server digests and all current frontend/PWA bytes. It reported `frontendMatchesCurrentBuild: true`, version 1.0.0 and schema/update protocol 1. The verifier itself launches no executable.

Canonical artifact identity at the initial administration packaging (superseded by the shared-header build below):

| Artifact | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 39,250,944 | `84293EFE22F51A1F547567D1592C7EEEE53908EE7E8A20C5C0C5471636755D8D` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 38,184,960 | `AE0097BC6CFD726B980F34FABD2CBE3249743DAF1E592F26201B23FD02FC3EE4` |
| `bin/installers/x64/clinic-server.exe` | — | `946971A6E8F2F7D6CA51F3D094BF0B6B45CE9D09C20BDCFED27A6E8D26B7CFE0` |
| `bin/installers/x86/clinic-server.exe` | — | `3414C203A37CF7DF13D3B2DAF1A9E86F849C60C6A620DCFF92BF8D38888F7A09` |

The embedded frontend remains `index-vhp6ptUj.js` and `index-D0tmE-6D.css`, with the same hashes recorded in the administration UI verification above. The prior source/browser coverage therefore applies to the exact packaged frontend bytes. Browser journeys were not rerun for this packaging-only follow-up.

Separate read-only executable checks passed on both canonical architectures: server `version` and `release-info`, host setup `--version`, and six `--plan` cases (local, LAN and optional BitLocker requirement on each architecture). Product version was PraxisRX 1.0.0; the native setup version query correctly identifies its separate setup protocol 1. The plans retained `https://PraxisRX:8443`, loopback-only listening in local mode, LAN listening only when selected and BitLocker disabled by default. Client executables were inspected file-only and were not launched.

The plan harness initially failed to capture GUI-subsystem output because direct PowerShell assignment returned before native completion. A minimal reproduction returned null output/exit code; piping the same exact executable through `Out-String` returned the expected protocol and exit 0 for both architectures. The corrected harness then passed all six cases. An early canonical validation started while copying was still underway; after publication completed, the complete canonical validation was rerun and passed. Neither diagnostic required a product or security-policy change.

Evidence is retained in `.local/administration-installer-build-20261013/build.log`, `verify-staged.json`, `verify-canonical.json`, `read-only-plans.json`, six plan JSON files and the reusable `check-plans.ps1`. Staged and previous artifacts are retained alongside the canonical outputs. Physical installation, affected clinic-host update/data-retention acceptance and physical LAN-client acceptance were not performed.

These different-byte 1.0.0 packages are for fresh installation. The supported update path still rejects replacing a completed older 1.0.0 installation with different bytes carrying the same version; updating it requires a separately approved higher version. No version bump, installer execution for installation, or forced same-version replacement was performed.

## Shared system header and unified palette — 2026-10-13

The user requested the normal system colors in administration and the administration header design on every system page. `SystemHeader` now supplies the full-width global header for landing, setup, staff/guardian login and guardian registration, all authenticated workspaces, mandatory password change and policy acknowledgement. Sidebar identity remains in work/guardian, with its duplicate logo/logout action moved into the global header. Administration remains without a sidebar. Authenticated home actions use existing client navigation, preserving patient context and drafts; account controls, notification guards and permission-controlled administration switching retain their prior authorization boundaries.

The two administration-only purple variable overrides were removed. Administration now inherits the existing light/dark teal, surface and text tokens. The shared header uses the same theme tokens, wraps its controls and maintains at least 44px touch targets. A measured header-height CSS variable offsets fixed sidebars and mobile overlays; print styles hide the global application controls.

Current local verification:

- Production TypeScript/Vite build passed. Formatting and `git diff --check` passed; independent source review found no actionable regression.
- The shared-header and affected mobile-branding checks passed **63/63** across Chromium, Firefox and WebKit in 10.0 minutes. They cover seven surfaces, AR/EN, 390/768/1440px layouts, account/logout, permission-based switching, menu offsets/close, preferences/reload, and actual primary-action/header color equality in both themes. Existing narrow-header checks additionally cover 320/360px. All use isolated mocked APIs.
- Seven broader suites ran 255 cases across the three engines: administration applications, app installation, guardian workspaces, landing, staff workflows, system shell and workspace navigation. **254 passed**, with one Firefox timeout while tearing down its browser context after the legacy-clinic refresh case. The unchanged case was rerun alone and **passed in 10.8 seconds**. No assertion relaxation, source fix or timeout increase was used. Original failure context/trace and targeted rerun evidence are retained. The 63 scoped executions include six narrow-header cases also present in this broader set; they are not additional unique coverage.
- The normal installer builder ran complete Go tests and vet for both architectures and finished both packages, exit 0. Setup package tests reported 292.292s on amd64 and 230.380s on 386. The existing Vite size advisory remains nonfatal.
- Staged file-only package verification passed and was independently repeated. After copying all 18 staged files with per-file hash checks and waiting for publication to finish, canonical file-only verification also passed. It confirmed the current frontend/PWA bytes, payload structure, PE/manifests, metadata, notices and hashes, with version 1.0.0 and schema/protocol 1.
- Six read-only local/LAN/optional-BitLocker plan cases and both server release descriptors passed on the canonical executables. Client installers were not launched, and no host installation/update was performed.

The actual embedded x64 development server was opened through the in-app browser with the existing isolated synthetic store on loopback 8080. Its directory showed all 39 cards and one shared header; switching to the work surface showed the same header and its retained sidebar, with no captured JavaScript error logs. The current `/assets/index-fV_h3S-G.js` module was confirmed, and the work preview was left open. This is a synthetic development preview, not clinic-host acceptance or a fresh full backend browser-journey run.

Latest canonical identities, superseding the preceding administration build:

| Artifact | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 39,249,920 | `1F0B6C7C3C95DD96B9F1A13A0AD6A100A2881F23DFD3A876FD3944D2D3994D49` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 38,185,984 | `68EE49BB07816A5A6717CAE717BDFD5BC75AAA0F30C5E0C3873B8D7A0919DAD3` |
| Embedded amd64 server | — | `32EFB8A9070FCD7739D6C506B310A7920202863740E7358D64F52160B9B83954` |
| Embedded 386 server | — | `7F2BBE9E409983E366F58B8E36B2BC439869913B21CE3AD7414393F8777AA379` |
| `web/dist/assets/index-fV_h3S-G.js` | — | `92772A104356C9427D77FBF42BAE46CFEEA0FB24B7925517165E46B861447AAB` |
| `web/dist/assets/index-M38gm2RN.css` | — | `A0D0E607014F066E182B71D003655515FC029B46D39F56950F896F16FFBACCC6` |

Visual evidence is under `.local/shared-header-review`; broad and targeted browser artifacts are under `.local/shared-header-regressions` and `.local/shared-header-targeted`. Build, staged/canonical reports, plan outputs and the immediate prior installer snapshot remain under `.local/shared-header-installer-build-20261013`. Earlier installer snapshots remain retained. The fixed 1.0.0 fresh-install-only boundary and separate physical clinic-host acceptance described above still apply.

## Reception redesign and portal adjustments: installer refresh — 2026-10-14

Both canonical installers now contain the current reception booking/registration desk redesign, matching clinic-identity sizes on the portal entry pages, and removal of the shared refresh controls. The rebuilt frontend references `index-DxUoSvp8.js` and `index-7c2LFQzn.css`.

The canonical packaging procedure was copied into an evidence-local runner with only four deployment-path substitutions and two native-test reuse substitutions. All 522 native/build inputs matched the prior final input snapshot, with no missing or new native files; both architecture-specific `go vet` calls were retained and passed. Prior amd64 evidence consists of retained passing cases across runs and the successful eight-case ACL-sensitive rerun, not one clean full-suite invocation. The prior complete 386 suite passed. The frontend production build and all native packaging steps ran afresh. The tracked canonical builder was not changed.

Staged verification passed and was independently repeated. All 18 generated files were then copied with per-file SHA256 equality checks; canonical verification passed after publication. Both embedded servers match the exact current frontend/PWA bytes and default policies, with correct PE/UAC, ZIP allowlists, release metadata, notices and checksums. Version remains 1.0.0; schema and update protocol remain 1.

| Canonical installer | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 40,287,744 | `bc79b286758d5f157eb7679377509b14a102eb31cc11fca1ea6d197708f70e39` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 39,207,936 | `1be0eeb16ed1b20990c39e3fda1838a51cb55bbd33fa00111f8201bc8cbc7358` |

Build provenance, logs, native input equality, staged/independent/canonical verifier reports, copied-file hashes and the preceding installer snapshot are retained in `.local/reception-redesign-installer-build-20261014`. Verification was file-only; packaging queried server version/release descriptors but did not perform host installation or update. Physical clinic-host acceptance remains unperformed. These different-byte 1.0.0 installers are for fresh installation; the existing same-version replacement guard remains intact.

## Complete reception applications and dialogs — 2026-10-14

The current implementation and canonical installers cover all six approved reception applications, real pending request/task counters and the complete registration/booking/preparation/review/followup/edit/cancellation dialog workflows. The clinic identity sizing and shared refresh-control removals remain included. The default mobile desk stacks both panels; the four view buttons retain explicit single-panel/overlay selection. The exact selected interactive HTML source and all rendered comparisons are recorded in `design-qa.md`.

Local verification:

- Production TypeScript/Vite build passed; formatting of changed frontend files passed with existing Windows line endings preserved (`--end-of-line auto`), and `git diff --check` passed.
- Forty-one desk/layout cases and 37 other-tab cases have passing scoped evidence across runs and corrected targeted reruns. The dialog ledger records 95 distinct registration/preparation/results/state cases across retained checkpoints; two additional doctor-result regressions passed, proving capture-once across unresolved upload resumption and unrelated-patient rejection while preserving authorized pre-merge/previous-visit provenance. Ten affected preparation cases passed after the footer change, including pending/revoked command and read-only guards; existing custom source preservation also passed. These are coverage statements across retained runs, not a claim that one final 95-case suite ran cleanly.
- All 16 new concept behavior cases and 56 screenshot cases have passing evidence across coordinated waves. The 56 comparisons cover six tabs and eight dialog states at 1024 × 900 / 390 × 900, light/dark, with full-frame, focused and internal-scroll bottom evidence. Final focused repairs passed 21/21 and source localization 5/5. All reported P2 findings were closed; no captured page error or horizontal overflow remains. The 16 concept behaviors passed in Firefox and WebKit (32 executions); final preparation hierarchy passed in all three engines.
- Both complete affected Go packages, `internal/operations` and `internal/app`, passed on Windows/amd64 and Windows/386 with pinned Go 1.27.1, CGO disabled and serial compilation. Four new aggregate-filter tests verify arrived and needs-preparation semantics, permissions and filtering before pagination. The packaging guard matched all 523 fresh native inputs and 520 unchanged inputs against retained prior native evidence, allowing only the two operations changes and new test. Unaffected amd64 evidence comprises retained passing cases across runs plus eight compatible-temp ACL reruns; unaffected 386 evidence is a retained complete suite. Both architecture-specific `go vet` calls ran afresh and passed.
- The unchanged canonical packaging script was copied into an evidence-local runner with four deployment-path substitutions and two explicitly guarded native-test reuse substitutions. Every frontend, native client/server, resource/manifest, payload ZIP and bundled installer packaging step ran afresh. The original 18-file installer directory was copied and hash-verified once before rebuilding. An initial completed packaging pass preceded the final source localization and was superseded by the subsequent complete build; its logs are retained in `before-source-localization`.
- Final staged payload verification passed and was independently repeated after the second build completed. All 18 files were published with per-file SHA256 equality checks, then canonical verification passed. It confirms both PE architectures/UAC manifests, exact payload allowlists, current frontend/PWA/public assets, metadata, notices, default policies and checksum sidecars. The result is `frontendMatchesCurrentBuild: true`, `defaultPoliciesMatchSource: true`, `executablesLaunched: false`, version 1.0.0 and schema/update protocol 1. The 99 frozen frontend source/public/config inputs remained identical after packaging and publication.

Latest canonical identities, superseding the earlier desk-only reception packages:

| Canonical installer | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 40,303,104 | `4adc3d1e85b2d342fde6c36267c8aa4bb423577256d71225ce5a9eb64d7a8ecb` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 39,228,416 | `a63f90b0f1f4d0a35b4861d5ed25be5f1b045c6ac5132014bb500360db63e691` |

Embedded current frontend: `index-DjJ8Mb6e.js` and `index-DHjC2z8W.css`. The built synthetic desk and registration window were also inspected in the in-app browser; this is a local demonstration with isolated records. No host installer was executed for installation/update, no completed installation was replaced, and no product version was changed.

The exact source/actual matrix, final findings and actual six-tab overview are under `.local/reception-complete-visual-qa`. Browser coverage and rerun ledgers are retained in the corresponding `.local/reception-*` directories. Native architecture logs/input snapshots are in `.local/reception-complete-native-tests`. The final build/provenance, source freeze, staged/independent/canonical reports, copied-file hashes and previous installers are in `.local/reception-complete-installer-build-20261014`.

These different-byte 1.0.0 installers are for fresh installation. The supported update path still rejects a completed older 1.0.0 installation with different bytes at the same version. Physical clinic-host installation, data-retention and LAN-client acceptance remain unperformed.

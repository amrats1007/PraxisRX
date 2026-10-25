# Network description alignment and checkbox redraw — 2026-10-25

The English hardware description inherited Arabic STATIC right alignment/RTL reading. It now retains left alignment, LTR reading and its existing Latin font; localized labels and profile summaries retain RTL.

The native auto-checkbox could draw directly during state changes, while its custom subclass only invalidated asynchronously. The themed checkbox now finishes repainting before native input/state messages return, including press, capture, cancellation and pointer paths. The Arabic host native glyph side matches its custom right-side glyph. The same redraw correction applies to the client manual-network checkbox. Native state, Space, capture and accessibility remain authoritative; combo redraw and window visibility are unchanged.

## Verification

- Semantic RED reproduced the description's SS_RIGHT/WS_EX_RTLREADING and both checkbox controls returning with pending invalidation and no new custom WM_PAINT.
- GREEN checks native styles, Latin font and actual left-anchored description pixels in Arabic/English at 96/192 DPI. Checkbox checks observe real state, WM_PAINT delivery and no pending update immediately after check/press/release/click at 120 DPI, before any external pump, print or update can hide the artifact.
- Full host/client tests and vet passed on amd64 and 386.
- Twelve synthetic native captures cover Arabic/English, light/dark and before/checked/unchecked states. Root and independent visual review confirmed left-anchored English descriptions and only the custom right-side checkbox, with coherent approval state.
- 497 actual native-dependency/packaging source/resource input hashes remained identical during final tests/build; temporary source server payload restored exactly. Final artifact hashes were independently re-read. The broad initial snapshot also observed two concurrent internal/clinic encounter-documentation changes; both Go dependency output and a conservative import-graph check confirm this package is outside either installer. Those changes were preserved and excluded from this task.
- Both host/client architectures and complete public client ZIP rebuilt. Explicit installed-compatible packaging verification passed. The exact server payloads and current host manifest/root identity remain preserved; concurrent calendar/frontend and clinical work remain excluded under the scope documented in the preceding installer consistency report.

## Artifacts

| Artifact | SHA256 |
| --- | --- |
| `bin\installers\client-tools\PraxisRX-Client-Setup-windows-x86.exe` | `9136febdbba214d7ffc194fbda4e2feb85f86c75b820586c7ac1cb29371d6171` |
| `bin\installers\client-tools\PraxisRX-Client-Setup-windows-x64.exe` | `3765c2084500ee6bf2f83dd1ab57a6b10d5cc61db4a451046ed8e380c29daad7` |
| `bin\installers\PraxisRX-Setup-x64.exe` | `f85f04c86f1c5590762502b55aef6aa062e8dc2959fc2c055677d173c88781b5` |
| `bin\installers\PraxisRX-Setup-x86.exe` | `5308c95fc38cf8e4f56d08efd1278be0759126368d54c613b8ed74a8c394c3cf` |
| `bin/installers/clinic-client/PraxisRX-Client-Package.zip` | `9a75ebc394c562b3034eef3bc7c207b42102a12fd46d03467fe5376fb1939c61` |

Evidence, before image, RED/GREEN logs, dependency/source/package checks and captures are under `.local/network-control-paint-20261025/`. Delivered installers were not executed for installation. No live network/profile/trust/ACL/service/clinical-data changes, commits or push occurred.

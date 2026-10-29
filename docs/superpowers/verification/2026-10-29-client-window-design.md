# Clinic device installer windows — 2026-10-29

## Delivered

- Shared native dialogs now separate the heading, description, selectable details card and fixed action footer. Heading icons distinguish confirmation, information, success and destructive/error states.
- Trust, static-address, component-adoption and removal confirmations use specific localized titles. Completion uses the success presentation, including standalone removal completion.
- Arabic/English layout, bundled fonts, light/dark appearance, native selection/scrolling, Enter/Escape, initial cancellation focus and modal-owner restoration remain in place.
- On short work areas at high DPI, header/footer/content padding contracts before the text viewports shrink. Very long details retain native scrolling.
- Main form cards have clearer section icons, quieter borders, a status icon and a distinct footer. Button backgrounds match the footer surface.
- Existing concurrent centering, version-label and header-focus changes remain in place. No commit or push was made.

## Verification

- `GOARCH=amd64 go test -buildvcs=false ./cmd/clinic-client-setup ./internal/installerui -count=1 -timeout=180s`: passed.
- Matching amd64 `go vet -buildvcs=false`: passed.
- `GOARCH=386 CGO_ENABLED=0` matching test and vet commands: passed.
- Native layout coverage includes 96/144/192 DPI, both languages/themes, long diagnostic selection/scrolling, section bounds, action footer bounds and keyboard/modal lifecycle behavior.
- 67 synthetic native captures were produced under `.local/client-window-design-20261029/final-captures/`. Reviewed main automatic/manual forms and representative confirmation, error, removal and success dialogs, including constrained 200% rendering.
- Fresh independent review found no remaining actionable findings after correcting the footer button corner fill.
- `git diff --check` for the client source and plan: passed.

All previews use synthetic data. No real installation, trust, network, receipt recovery or clinic-data mutation was invoked.

## Built artifacts

Build helper: `.local/client-window-design-20261029/build-clients.ps1`.

The build checked that client sources/assets stayed unchanged across both architectures. Client tools use version 1.0.0 and the native Windows GUI subsystem, with the expected administrator/DPI manifest. The verifier reused `deployment/verify-installers.py` PE, manifest and sidecar validation and checked ZIP members against the built files.

| File | SHA-256 |
| --- | --- |
| `release/client-tools/PraxisRX-Client-Setup-windows-x64.exe` | `09446e0c3a4fd8ebb96f1547888d238dab5a1cfe1a8c5ca679f8994011be94b0` |
| `release/client-tools/PraxisRX-Client-Setup-windows-x86.exe` | `a8c394b3f85ffc07b5171b427504edc12cba54acaeed2884a7e799fa5091e640` |

Paths above are under `.local/client-window-design-20261029/`. `release/PraxisRX-Client-Tools.zip` contains both tools, their metadata and the existing bilingual usage instructions. These generic tools require the clinic-specific `manifest.json` and `root-ca.crt` from the host's complete connection package. No delivered installer executable was launched, and canonical server installers or installed client packages were not replaced.

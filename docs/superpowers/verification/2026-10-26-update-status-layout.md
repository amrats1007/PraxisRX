# Update wizard Arabic status layout — 2026-10-26

The update summary used a fixed 64-unit native EDIT height. English's three lines fit, while the bundled Arabic font uses 29-pixel line cells at 96 DPI and exposed only two lines plus a scrollbar. The final same-version explanation was therefore initially hidden.

The update wizard now measures native wrapped display lines and the actual selected font. It expands the status control, its card and the window together, moving the footer actions below the text. Expansion is bounded and uses the current monitor's work area. Genuine longer diagnostics remain scrollable. Language changes recalculate the size; ordinary setup and completed-window layouts retain their existing sizes. Update eligibility, version checks, data access and actions are unchanged.

Changed source:

- `cmd/clinic-setup/update_wizard_windows.go`
- `cmd/clinic-setup/wizard_windows.go`
- `cmd/clinic-setup/update_status_layout_windows_test.go`

Verification:

- The regression test failed before the fix at 96 DPI in both Arabic themes: 3 wrapped lines, 2 visible, native line height 29.
- The corrected test passed for Arabic and English, light and dark, at 78/96/120/144/192 DPI. It checks actual native line capacity, hidden redundant scrollbar, vertical centering, footer bounds, repeated language changes, bounded long-text scrolling and reset to the ordinary setup size.
- `go test ./cmd/clinic-setup -count=1 -timeout=180s` passed on final source (40.696s).
- Reviewed native synthetic captures in both languages. Arabic shows the complete same-version explanation and all three lines without scrolling. Captures use only test-owned HWNDs and fictional paths, under `.local/verification/update-status-layout/`.
- Independent review identified a primary-monitor-only work-area calculation. Both sizing and positioning were corrected to use `errorDialogWorkArea(w.window)`; the final review reported no remaining actionable findings.
- `git diff --check -- cmd/clinic-setup` passed (line-ending warnings only).

Installer rebuild:

- `deployment/build-installers.ps1` completed successfully. It rebuilt the frontend, ran the complete Go suite and `go vet ./...` for both amd64 and 386, and rebuilt both host installers and both embedded client tools.
- `python deployment/verify-installers.py` passed. It confirmed PE architectures, manifests, sidecar SHA-256 values, both embedded release archives, current frontend assets, policy defaults and release metadata.
- Host x64: `bin/installers/PraxisRX-Setup-x64.exe`, SHA-256 `72460edcae8e8b08fa4b437a128cda0f43a426329b35fe6cff6f7e31c1e7a2ba`.
- Host x86: `bin/installers/PraxisRX-Setup-x86.exe`, SHA-256 `f416e69cda088168ee956d34a6eb27c35677136cc477678e8e8fa899f346c9ab`.

The product version remains 1.0.0 and existing update eligibility rules remain in force. No real installation, clinic update or uninstall operation was run. Verification of the rendered layout used synthetic native windows; package verification did not launch the installers. No commit or push was requested or performed.

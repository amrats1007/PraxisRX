# Identical Patients application across doctor and reception workspaces

The doctor workspace now uses the same Patients interface and workflow as reception: the search field and Add patient action, directory columns, fixed ten-row space, patient selection, basic details, contacts/family table, editing dialog and previous visits. The former doctor-only profile header, clinical shortcuts, guardian tools, inline merge form and demographic-history panel are removed from this application.

`Patients` no longer branches on the active workspace role or requests the doctor-only supporting resources. Both workspaces use the existing `ReceptionShell` application wrapper. Doctor navigation, active role, permissions and the separate Patient files application remain intact. Creation still requires `patients.create`; demographic editing still requires `patients.register`; reading remains behind the existing Patients application boundary.

The shell exposes its active application for presentation. Doctor-specific CSS excludes Patients through a zero-specificity `:where` condition; all declarations and unrelated selector behavior are preserved. The shared reception rules also cover Patients in the doctor workspace, including page spacing, typography and touch controls. The shared Patients heading omits the former doctor date annotation.

## Verification

- Production TypeScript/Vite build passed. The existing large-chunk advisory remains.
- The initial paired-role browser check reproduced the difference: six legacy profile elements were present only in the doctor workspace.
- Paired-role checks compare markup, geometry and computed styles for the directory, selected profile and previous visits at 390/1440 px in Arabic/light and English/dark. They also open the shared creation/edit dialogs and check that no unrelated guardian/history/duplicate requests or mutations occur. Transitions are disabled in these comparisons so both snapshots represent the settled interface.
- Existing form checks were updated to the current dialog controls: one Save button in the footer, with Escape closing the dialog. The tests still verify discarding unsaved changes, saving demographics and patient-only registration.
- All ten form cases have passing outcomes across the corrected runs on Chromium and WebKit. Nine passed in the final form suite; the remaining Arabic/1440 WebKit case exceeded that run's 45-second limit and passed on its isolated retry (28.9 seconds, with a 90-second limit). No product change was needed for the retry.
- Independent read-only review found no actionable issue. An esbuild-normalized stylesheet comparison confirmed that all declarations and unrelated selectors remain unchanged.
- The broad Chromium/WebKit regression run passed 62 cases. Its remaining cases were the ten outdated dialog assertions addressed above and two 1440 px WebKit comparisons that exceeded 45 seconds. Both wide comparisons passed when rerun with the 90-second allowance now assigned to this two-workspace journey. Consequently all eight paired-role comparisons, and 74 distinct browser cases overall, have passing outcomes across the completed runs. This is not a claim that the initial 74-case run was clean.
- Prettier and scoped Git whitespace checks passed after the final test updates.

Browser evidence is under `.local/doctor-patients-identical-20261025/`. Arabic desktop and English dark mobile screenshots were visually inspected.

This change was verified locally using browser fixtures. No clinic data, server process, installer, account grant or product version was changed.

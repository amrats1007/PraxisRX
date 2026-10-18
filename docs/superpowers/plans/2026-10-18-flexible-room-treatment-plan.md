# Flexible room admission and doctor visit controls

Implement inline in the existing dirty checkout. Preserve unrelated work, current patient/account/settings data, authorization/version/idempotency checks and version 1.0.0. The user explicitly confirmed that Finish consultation signs saved drafts and moves the visit out of the room to Consulted.

- [x] Prove out-of-turn admission warns without denial, multiple distinct active visits are admitted, and the same visit cannot gain duplicate active sessions. Keep intake/operating-day/current-authority checks.
- [x] Migrate the old global single-room index to per-visit active-session uniqueness without changing room-session rows. Return all occupied visits while preserving the legacy first-room projection.
- [x] Show the order warning in entry confirmation and command results. Remove occupancy-based UI blocking and the marked post-consultation row badge.
- [x] Display complaint and measurements as adjacent neutral bordered summary cards matching allergy/chronic cards.
- [x] Replace doctor Records and Clinical documentation tabs with a saved, editable Treatment plan; preserve historical records in patient files and guardian readers. Remove the prescription's internal title.
- [x] Replace the Review/finalize tab with an accessible Finish consultation icon beside each room patient. Check unsaved drafts for that exact visit, confirm the action, and atomically sign valid saved drafts and exit only that visit. Roll back on invalid drafts/stale versions and preserve unrelated occupants. Re-entered finalized visits can be finished again.
- [x] Verify focused Go and cross-browser behaviors, responsive visual captures, and a guarded development refresh with backup, retained-row hashes and served-asset comparison.

Review focus: avoid nested interactive elements; finishing another patient's card must inspect that patient's local drafts; one room exit must not release another occupant; removed tabs must not orphan existing signed history; no incomplete draft may be signed during finishing.

Evidence: full operations/clinic/store/app Go run passed, followed by focused rollback/multiroom-dashboard tests. 79 Chromium cases passed; 24 selected Firefox/WebKit cases passed. Visual inspection found a mobile wrapper flex-basis regression; its new width assertion failed before rebuild and passed after the scoped CSS repair. The final production build and 24 final Chromium/Firefox/WebKit cases passed. Guarded development refresh retained hashes for patients, appointments, visits, users, registry_history, settings, records and room_sessions; served assets match current dist and SQLite integrity is ok. Runtime evidence and captures are in `.local/flexible-room-20261018/`. No retained clinical records were signed or changed by the agent.

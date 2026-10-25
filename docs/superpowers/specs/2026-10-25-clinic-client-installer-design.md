# Clinic client installer design — 2026-10-25

The user supplied two current screenshots and requested direct execution of a comprehensive improvement matching the existing PraxisRX design. Preserve native Windows/Go, clinic trust checks, explicit install/removal confirmations, Arabic/English, light/dark and version 1.0.0.

## Intended experience

- Use the system's existing navy/teal palette, Noto Sans Arabic/Inter roles, crisp canonical brand/icon filtering, 48px fields and rounded cards. Preserve RTL reading order while keeping addresses/fingerprints LTR.
- Show a human network-adapter selector, retaining GUID internally. Wi-Fi 6 is an adapter name, not an application status.
- Default to keeping the existing network configuration, whether DHCP or static. Show a readable current-network summary. Display editable IP/prefix/gateway/DNS only for explicit static setup; label optional gateway/DNS and automatic DNS semantics accurately.
- Derive safe prefills only from the selected adapter's observed state. Never invent an address, use the host's address or turn DHCP DNS into explicit servers. Preserve drafts and selection on language/theme/DPI changes.
- Derive actions from an authenticated receipt under the native client lock. Fresh client: Install only. Existing client: Repair/Remove. Pending removal: Continue removal and block install. Inspection errors stay errors. Existing kit/network binding remains enforced.
- Use consistent themed localized dialogs for startup errors, trust/unique-address confirmation, install errors/completion, adoption, removal confirmation and cleanup. Cancellation must not report success.
- Remove always-visible native scrollbar arrows from status/adapter text. Long modal text may scroll only when needed. Show technical identifiers in details, not primary UI.
- Check synthetic fresh/existing/removing and automatic/manual states in both languages/themes and representative DPI. No preview may install trust, change networking or call native receipt recovery.

## Implementation decisions

Continue existing native presentation rather than introducing a web runtime or replacing the installer. Use the canonical host render algorithms without importing either package main or refactoring unrelated clinical UI. Keep the existing compact form footprint; automatic mode replaces manual fields with a summary. Add per-thread/per-window DPI handling where Windows supports it and retain older Windows fallbacks.

Existing installed server payloads must remain byte-identical when rebuilding compatible host installers. The copied clinic-specific ZIP is refreshed only as an explicitly labelled new public package; never alter its installed original or trust material.

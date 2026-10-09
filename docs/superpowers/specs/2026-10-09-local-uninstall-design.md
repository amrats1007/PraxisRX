# Local PraxisRX uninstall

The user's latest scope is uninstall on the host computer only. Both local-only and LAN host installations support services-only removal retaining everything and complete removal of the inspected local installation and local records. This implements removal capabilities; development must never uninstall the real clinic host.

## User flow

The current setup executable exposes an Uninstall action for a completed host installation and an explicit `--uninstall` entry. An incomplete first installation remains resumable without exposing the removal action. The entry works independently of embedded server payloads and preserves its arguments through UAC, including authenticated full-removal receipt retry. Detect an authenticated local host installation, including the other executable architecture's Program Files layout. Default to services-only. Show machine role, services, folders, local certificate fingerprint and network artifacts. Enter and Escape default to cancel. Full removal has a separate explicit confirmation displaying actual inspected paths and the consequences for local records and keys.

Services-only removes the clinic and optional guard registrations, retaining binaries, data, backups, journal, runtime, keys, recovery, TLS files, certificate trust, shortcuts, hosts and firewall settings. A subsequent authenticated setup may re-register absent services without reinitializing records. Missing services are acceptable, including a guard-only retry.

Full host removal additionally removes exact local certificate trust, owned shortcuts/firewall/hosts entries, installed program files, protected state/config/recovery and configured local data/backup folders. Public root identification uses exact DER even when expired. It does not erase external/cloud archives or edit other computers. A running setup inside a deletion root must be rejected before mutation; the normal downloaded installer remains outside the installed program folder.

Host authority is mandatory for either mode. A missing journal without a private host retry receipt returns an explicit host-required result with no proposal or effects. Browser/PWA cleanup, personal client trust/shortcuts, client origin/CA flags and client preview states are removed. Network client computers retain their own local components; stopping/removing the host affects their ability to reach the clinic. Authenticated host receipt-only cleanup remains explicitly bounded and partial.

## Execution and custody

Inspect/confirm/apply/close own the setup mutex and native handles on one worker OS thread. The UI receives copied summaries and progress, and never calls native proposal getters across threads. Cancel before apply has no host effects. Progress is responsive; completion has no browser launch or credential disclosure. Failure reports completed and remaining items and permits authenticated retry, never false success.

Read retained control files through bounded, identity-pinned handles; reject duplicate/unknown JSON, UNC/device/root paths and conflicting plans. Authenticate service executable/config/account/type/SID/descriptor and retain SCM handles. Freeze starts, stop clinic before guard, and acquire the existing instance lock before storage deletion. Recheck captured control bytes and service evidence before mutations. Restore authenticated original running/start state only before irreversible removal. Never restart a partly erased clinic.

Before file deletion, persist a private removal manifest containing inspected mode/plan/release, exact artifact evidence, root/object identities and per-effect intent/completion. On retry accept missing objects only through recorded intent; reject replaced survivors, reparse points, hardlinks, unknown/new objects and changed service authority. Keep retry authority until final cleanup. Remove pinned objects children-first by native handle; never recursively delete a pathname tree or use a shell cleanup helper. Non-NTFS local data/backup storage remains supported when identity/pinning works; NTFS and BitLocker are not new requirements.

## Implementation boundary

Use `internal/platform` for pinned local file inventories and handle deletion; `internal/setup` for authenticated host proposals, durable progress and service/side-effect orchestration; `cmd/clinic-setup` for native selection/confirmation/worker/progress and CLI entry. Keep existing permission-repair and scrolling fixes. Optional separately configured cloudflared requires explicit evidence binding its binary/config to this installation before removing its local service/files; preserve an unrelated same-name service.

## Verification

Behavioral controller tests cover host-only eligibility, both modes, service-only retention, LAN/local parity, missing services, partial retries, substitution/alias rejection, expired exact certificate matching and failure ordering. Real native file fixtures exercise safe pinned removal, ancestor protection, changed contents/entries, reparse/hardlink refusal, read-only failures and actual x86/x64 structures. UI fixtures cover rejection of client options, default cancel, explicit full consent, copied worker ownership, responsive progress and no automatic browser launch. All host changes in tests stay within owned synthetic fixtures or injected effects. Complete affected checks, vet, both canonical installers and binary/payload validation are required. Version remains 1.0.0. Real removal acceptance remains a disposable host check.

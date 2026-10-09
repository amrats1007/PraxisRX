# Clinic host networking and client setup

The user explicitly requested implementation on 2026-10-09 after reviewing the design in chat. This approval includes the refinements below. Work proceeds in the existing clean checkout; tests must never reconfigure the development host, trust a real certificate, or remove its services.

## Outcomes and compatibility

- Keep PraxisRX 1.0.0, Windows 10/11, x86/x64, optional BitLocker and existing flexible storage policy.
- Local-only installation leaves adapter configuration and firewall unchanged.
- A LAN host selects its network adapter, sees the current address and editable IPv4/prefix/gateway/DNS. Gateway and DNS may be empty on an isolated switch network. The selected static address persists across restart and is included in TLS SANs.
- Changing a Public network to Private is explicit opt-in, with the selected network shown. Preserve DomainAuthenticated and unrelated network profiles. Do not silently enable discovery, file/printer sharing or disable protection.
- Preserve original DHCP/static addressing and the independent automatic/manual DNS source before any mutation. Recover a failed attempt, interrupted attempt and complete host uninstall conditionally, without overwriting subsequent administrator changes. Services-only removal retains networking.
- Existing journals without network metadata remain readable and must not imply ownership of pre-existing network settings.

## Host package

After successful LAN installation, publish `ClientSetup/PraxisRX-Client-Package.zip` under the actual installed application directory. The ZIP contains both native x86/x64 client executables, a strict versioned manifest, public root certificate, exact DER SHA256 fingerprint, actual origin, host IPv4/prefix and public instructions. It contains no patient information, private keys, runtime secrets, setup tokens, recovery package or phrase.

Creation is automatic and repeatable. Show the absolute package path as selectable/copyable text in the completion dialog and reopened installation information. Keep certificate technical detail placement. No export button or additional save-location prompt.

## Client tool

Use a separate `cmd/clinic-client-setup` native Windows application. The public kit is beside the extracted executable. Require administrator rights; preserve arguments through UAC. Offer installation/repair and removal, with a machine-wide protected client receipt separate from the host journal. Register an installed copy in Windows Apps for removal. Refuse to act as a client on an authenticated clinic host.

Validate the public manifest, CA, fingerprint, IP/prefix and HTTPS origin; show origin and CA fingerprint before trust. Verify the endpoint with the supplied CA and hostname without weakening TLS or relying on an already trusted certificate. A replacement manifest plus CA is not independent authentication: explain comparison with the host information.

Install exact public CA trust, a uniquely marked hosts mapping, desktop/Start Menu shortcuts, installed client tool/public metadata and an Apps entry. Use existing protected Windows/pinned artifact primitives where appropriate. Respect conflicting entries. Record created versus pre-existing effects. A retry repairs only owned effects. Rollback removes only effects created by that attempt. Persist per-effect intent and completion before/after OS operations.

For networks with DHCP, preserve client addressing. In explicit no-DHCP mode, show an adapter and editable unique client IPv4/prefix using the kit's subnet, optional gateway/DNS, and preserve its original settings. Never use the host IP as the client IP. Check present duplicate-address conflicts; absence of a response cannot prove an offline address is unused.

Removal works offline and with an expired exact saved public CA. Show its inspected local effects and require the removal action. Remove only authenticated owned CA/mapping/shortcuts/registry/files and conditionally restore owned client networking. Retain progress after partial failure, allow retry, preserve unrelated hosts lines and changed artifacts. Pre-existing manual components are retained unless explicitly reviewed and adopted. No erasure of arbitrary browser profiles, passwords, downloads or host data. Running executable cleanup must happen outside its deletion root or report a genuine pending-reboot state with retry authority.

## Firewall and protection

Keep Windows Firewall, Microsoft Defender and SmartScreen enabled. LAN inbound permission remains limited to the clinic executable/TCP 8443/local clinic subnet and the intended interface/address where supported. Existing Private/Domain policy remains the normal flow; a Public profile without opt-in must return an actionable network result rather than silently widen the rule. Client browser outbound access normally needs no inbound rule. Diagnose actual blocked checks; never add broad antivirus exclusions speculatively.

DHCP exclusion is needed only if a DHCP provider exists, and is an external network-admin action. A plain switch-only subnet can operate with static IPs and no gateway/DNS. No router management, DHCP-server installation or Internet dependency is introduced.

## Verification

Behavioral tests cover optional/legacy schema, validation, saved-before mutation, crash/retry/rollback, DNS source, conflicting profiles/adapters, certificate/name/IP verification, package allowlist and absence of secrets, client ownership/adoption, offline removal and partial failure. Native file tests use synthetic protected fixtures only. UI tests use previews/injected controllers; no actual adapter or security mutation. Run affected Go tests/vet for amd64/386, complete existing required checks, build both host and client executables with manifests, inspect PE/payloads and update installation/acceptance documentation. Physical Windows 10/11 installation and switch/router/client acceptance remain separate evidence.

# Internet access

PraxisRX can publish the staff and guardian portals on the internet through a
Cloudflare Tunnel. An administrator manages everything from **Administration →
Internet Access** after installation. The installer never enables internet
access, and no `runtime.json` edit, script or extra Windows service is needed.
See the [Arabic administrator guide](INTERNET-ACCESS-AR.md) for the step-by-step
setup.

## Address modes

| Mode | Addresses | Links |
|---|---|---|
| One address | `clinic.example.com` | `https://clinic.example.com/staff`, `https://clinic.example.com/guardian` |
| Two subdomains | `staff.example.com`, `parents.example.com` | each portal on its own host |

Each portal has its own on/off switch in both modes. In two-subdomain mode a
host serves only its portal: a guardian host never reaches `/api/v1/staff/*`,
and a page link to the other portal redirects to that portal's host. One address
shares a browser origin between the portals, as the LAN address already does;
two subdomains add browser isolation between them.

## How it works

- `clinic-server.exe` embeds a pinned `cloudflared` build
  (`deployment/cloudflared.lock.json`, SHA256-checked by
  `deployment/fetch-cloudflared.ps1`). At run time it is extracted to
  `<state>\tunnel\cloudflared-<sha256>.exe` and verified again, under a handle
  that denies writes and deletes, before every start.
- The service starts the connector as its own child process (LocalService) in
  a Windows job with kill-on-close, so the connector stops when PraxisRX stops
  or crashes. The tunnel token reaches the connector only through its
  environment (`TUNNEL_TOKEN`).
- The connector forwards the public hostname(s) to one loopback HTTP listener,
  `127.0.0.1:<local port>` (default 9081). Requests there must come from
  loopback; the Host header and path decide which portal may answer.
  `CF-Connecting-IP` becomes the client address for rate limiting.
- Sign-in is throttled twice. Each client address gets 20 attempts a minute.
  Each account, whichever addresses the guesses come from, gets 5 failures
  free, then a delay of 30 seconds that doubles per further failure up to
  15 minutes; a success, or an hour without failures, clears it. During a
  delay even the correct password is refused (`429`, with `Retry-After`).
  Accounts are throttled separately for the internet listener and for the
  clinic network, so guesses through the tunnel can never lock staff or
  guardians out at the clinic. Unknown usernames are delayed exactly like real
  ones, and unknown or inactive accounts cost the same password derivation as
  a wrong password, so neither the delay nor the response time shows which
  accounts exist. Re-checking the current password (password change,
  sensitive commands) has its own per-account delay. The state is in memory
  and resets when the service restarts.
- At most four Argon2id derivations (19 MiB each) run at once; further
  sign-ins wait their turn.
- Health shows the connector state from its `/ready` metrics endpoint.

## Who may change it, and from where

- Changes need `settings.manage` with level 3 on the **Internet Access**
  application, the administrator's current password, and an idempotency key.
  They are recorded as the `internetAccess.update` command.
- Changes are accepted only from the clinic (LAN) address. A request that only
  switches portals off is accepted from anywhere, so access can be stopped
  remotely in an emergency.
- The feature is unavailable in development mode.

## Secrets and backups

- Non-secret choices (mode, addresses, switches, local port, optional Access
  policy, retired addresses) live in the `internetAccess` settings row and are
  included in backups.
- The tunnel token is stored only on this computer, machine-protected with
  DPAPI, in `<state>\tunnel\token.dpapi`. It is never written to settings,
  command logs, responses or health; only a fingerprint and the tunnel ID are.
- Backups do not contain the token. After restoring onto a replacement
  computer, internet access shows "Add the tunnel token" until it is entered
  there, so two computers never answer for the same tunnel by accident.

## Changing addresses

When the addresses change while access is on, the old hosts are kept as
*retired* (at most four). Pages opened on a retired host redirect (307) to the
new address; API calls get 421 `use_clinic_address`. Redirects work only while
Cloudflare still routes the old hostname to the tunnel. Users must sign in
again, and an installed app must be reinstalled from the new address.

## Cloudflare setup

1. Add the clinic's domain to a Cloudflare account.
2. In Zero Trust → Networks → Tunnels, create a Cloudflared tunnel and copy its
   token (the install command shown there may be pasted whole; PraxisRX keeps
   only the token).
3. Add one public hostname per address shown on the PraxisRX page, each with
   the service shown there (`http://127.0.0.1:9081` by default).
4. Paste the token in PraxisRX, choose the mode and addresses, switch the
   portals on, save with the password, then use **Test Connection**. "Reaches
   this clinic" is proven with a per-process HMAC of a fresh nonce, so another
   server cannot pass the test.

## Optional Cloudflare Access

Enter the team issuer (`https://<team>.cloudflareaccess.com`) and the
application audience (AUD) to require a Cloudflare Access assertion on every
`/api/v1/staff/*` request that arrives over the internet. Access never replaces
the PraxisRX login, sessions or permissions. In Cloudflare, protect the whole
staff hostname (two subdomains) or the paths `/staff` and `/api/v1/staff`
(one address). The LAN address never requires Access.

### Assertion verification

The server reads exactly one `Cf-Access-Jwt-Assertion` header and verifies an
RS256 signature with RSA keys fetched only from
`https://<team>.cloudflareaccess.com/cdn-cgi/access/certs`. It checks the exact
issuer and audience, integer `exp`/`iat` and optional `nbf` without grace,
rejects duplicate names, unsupported critical extensions, other algorithms and
assertions over 16 KiB. Token-supplied key locations are ignored. Key fetches
have a five-second deadline, a 256 KiB limit, at most 16 keys of 2048–8192 bits,
reject redirects, are cached for at most 15 minutes and refreshed at most once
per 30 seconds; stale keys fail closed. Denials return 403
`cloudflare_access_required` with `Cache-Control: no-store`, and no assertion
material is logged.

## Updates and legacy configuration

- The connector is updated only with PraxisRX releases; there is no internet
  update check. Cloudflare supports connector versions for a limited time, so
  update `deployment/cloudflared.lock.json` with each release.
- Older manual configurations (`remoteStaffListen`, `remoteGuardianListen`,
  `staffOrigin`, `guardianOrigin`, `cloudflaredService`, `cloudflareAccess` in
  `runtime.json`) are ignored and reported in System Health. Uninstall still
  reports an unbound legacy `cloudflared` service without removing it.

## Acceptance still required on a real account

Automated tests use a fake connector and simulated Cloudflare responses. Before
relying on internet access, verify with a real Cloudflare account: both portals
open from mobile data in each mode, writes succeed, the connection test passes,
switching off from outside works while changing addresses from outside is
refused, the optional Access policy blocks the staff API until Access login,
and a restored replacement computer does not connect until its token is
entered.

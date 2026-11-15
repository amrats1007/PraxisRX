# Cloudflare Access on the staff tunnel

Cloudflare Access verification is an explicit, optional boundary on the
`remote-staff` listener. It supplements the application's login, session, CSRF
and permission checks. An Access email, subject or forwarded identity header
does not log a user in or grant an application permission.

## Configuration and independent listeners

The following fields belong in the protected runtime configuration, alongside
the existing production HTTPS, storage and tunnel configuration. Replace the
example team and audience with the actual values from the staff Access
application; these example values do not activate a provider.

```json
{
  "remoteStaffListen": "127.0.0.1:9081",
  "staffOrigin": "https://staff.example.com",
  "cloudflareAccess": {
    "issuer": "https://your-team.cloudflareaccess.com",
    "audience": "your-staff-application-audience-tag"
  }
}
```

The issuer must be the exact HTTPS team origin: one team hostname under
`cloudflareaccess.com`, without a port, slash, path, query, fragment or user
information. The audience is the exact Application Audience (AUD) tag for the
staff application. A partial or invalid Access object is a startup validation
error. Access configuration also requires a production staff tunnel listener
and staff HTTPS origin; it is rejected in development mode.

Omitting `cloudflareAccess` (or setting it to `null`) preserves legacy runtime
configurations. That state means **Access verification is unconfigured**; it
does not prove traffic passed Access. The existing loopback, host, portal,
remote-enable and application authentication checks still apply. This opt-in
does not create or enable the tunnel or set `remoteStaffEnabled`.

With a valid Access object, every request on the staff listener, including its
assets, health and public API paths, requires an assertion. There are no staff
health or login exceptions. Missing or rejected assertions return HTTP 403
with `cloudflare_access_required` and `Cache-Control: no-store`.

The LAN and development listeners do not require Access. The separately bound
`remote-guardian` listener remains independent and retains its own portal and
application checks. Do not point the public guardian hostname at the staff
listener. Existing public hostname checks and loopback-only tunnel bindings
remain required; assertions do not permit a non-loopback connection or a wrong
host. Requests must continue through the application's own authorization.

## Verification and key lifecycle

The server reads exactly one `Cf-Access-Jwt-Assertion` header and verifies an
RS256 signature using RSA keys from only
`https://your-team.cloudflareaccess.com/cdn-cgi/access/certs`. It validates the
exact issuer, expected audience, required integer `exp` and `iat`, and optional
integer `nbf`. Expiration has no grace period, and future `iat` or `nbf` values
are rejected. Keep the origin's clock synchronized. Duplicate JWT header or
claim names, unsupported critical extensions and other algorithms are
rejected. The assertion limit is 16 KiB.

Token `jku`, `x5u`, embedded keys, email and similar fields do not select a key
source or an application identity. HTTPS certificate verification stays
enabled. Key-source redirects are rejected. Each fetch has a five-second
deadline, a 256 KiB body limit and at most 16 key entries; supported RSA keys
must be between 2048 and 8192 bits.

Keys are cached in memory for at most 15 minutes. A new key ID triggers a
refresh, limited to one fetch attempt per 30 seconds per handler. That cooldown
also applies after failure, bounding unknown-key and outage traffic. A newly
rotated key can therefore be denied for up to 30 seconds after a recent fetch.
A successful refresh replaces the previous key set. A failed refresh never
authorizes an unknown key or extends the old cache lifetime. Already cached
keys remain usable only within their original freshness window, and stale
keys fail closed. Expired assertions fail regardless of key cache state.

This checks a signed application token, not a live per-request Cloudflare
session-revocation API. An unexpired Access token remains usable while its
signing key is trusted. Application logout, disabled users, expired/revoked
application sessions and current permissions remain independently enforced.
No assertion or signing material is included in denial responses or logs.

## Deployment evidence and remaining acceptance

The implementation is tested with controlled RSA keys, a TLS JWKS server,
rotation, source failure, bounded refresh and the real application listener.
Those tests establish code behavior; they are not a live Cloudflare account,
policy, DNS, tunnel or production activation test. No actual team issuer or AUD
tag has been supplied for this upgrade, and no live runtime has been changed.

Before calling a deployment active, configure the real staff Access
application and its intended identity policy, configure the tunnel to the
loopback staff listener, protect the runtime file and verify the approved
public staff hostname end to end. Check a valid Access user still must log in
to PraxisRX, a missing/invalid/wrong-audience/expired assertion is denied,
application logout and user disable still block access, and the LAN and
guardian journeys operate independently. Confirm the actual running binary
and configuration, not just source files. Do not put Access assertions in
support logs or test artifacts.

## Provider reference

Cloudflare documents the assertion header, team JWKS endpoint, signing-key
rotation and per-application AUD tag in
[Validate JWTs](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/).
Its [Application token](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/application-token/)
reference explains the token's destination and time claims. These references
were reviewed on 2026-11-14; the local bounds above are application policy.

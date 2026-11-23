export type InternetMode = "single" | "split";
export type PortalKey = "staff" | "guardian";

export interface InternetAccessSettings {
  mode: InternetMode;
  address?: string;
  staffAddress?: string;
  guardianAddress?: string;
  staffEnabled: boolean;
  guardianEnabled: boolean;
  localPort: number;
  access?: { issuer: string; audience: string } | null;
  retiredHosts?: { host: string; portal: PortalKey | "both" }[];
}

export interface TunnelStatus {
  state: "off" | "starting" | "connected" | "reconnecting" | "failed";
  connections: number;
  lastError?: string;
  restarts: number;
  since: string;
}

export interface InternetAccessView {
  version: number;
  value: InternetAccessSettings;
  status: {
    available: boolean;
    listener: "off" | "listening" | "port_unavailable";
    token: { configured: boolean; tunnelId?: string; error?: string };
    connector?: string;
    connectorError?: string;
    tunnel: TunnelStatus;
    invalidConfiguration?: boolean;
  };
  listener: string;
  canChange: boolean;
  blockedCode?: string;
}

export interface ProbeResult {
  host: string;
  portals: PortalKey[];
  result:
    | "ok"
    | "access_protected"
    | "tunnel_not_connected"
    | "wrong_destination"
    | "unreachable";
  status?: number;
}

const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** Accepts what people paste (scheme, path, port, upper case) and keeps the host. */
export function normalizeAddress(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
    .split(/[/?#]/)[0]
    .replace(/:\d+$/, "")
    .replace(/\.$/, "");
}

/** Mirrors the server's ValidHost: a bare public DNS name. */
export function validAddress(host: string): boolean {
  if (host.length < 4 || host.length > 253 || !host.includes(".")) return false;
  if (host === "localhost" || host.endsWith(".localhost")) return false;
  if (/^\d+(\.\d+){3}$/.test(host) || host.includes(":")) return false;
  return host.split(".").every((part) => label.test(part));
}

/** The Cloudflare dashboard shows an install command; keep only the token. */
export function extractTunnelToken(text: string): string {
  const matches = text.match(/eyJ[A-Za-z0-9+/=_-]{40,}/g);
  return matches ? matches[matches.length - 1] : text.trim();
}

export const serviceURL = (s: InternetAccessSettings) =>
  `http://127.0.0.1:${s.localPort}`;

export function configuredHosts(s: InternetAccessSettings): string[] {
  return (
    s.mode === "single" ? [s.address] : [s.staffAddress, s.guardianAddress]
  ).filter((host): host is string => !!host);
}

export function portalLinks(
  s: InternetAccessSettings,
): Partial<Record<PortalKey, string>> {
  const links: Partial<Record<PortalKey, string>> = {};
  for (const portal of ["staff", "guardian"] as PortalKey[]) {
    const enabled = portal === "staff" ? s.staffEnabled : s.guardianEnabled;
    const host =
      s.mode === "single"
        ? s.address
        : portal === "staff"
          ? s.staffAddress
          : s.guardianAddress;
    if (enabled && host && validAddress(host))
      links[portal] = `https://${host}/${portal}`;
  }
  return links;
}

/** The public hostnames to add to the tunnel in Cloudflare, with their service. */
export function cloudflareRoutes(s: InternetAccessSettings) {
  const hosts =
    s.mode === "single"
      ? [s.address]
      : [
          s.staffEnabled ? s.staffAddress : "",
          s.guardianEnabled ? s.guardianAddress : "",
        ];
  return [
    ...new Set(hosts.filter((h): h is string => !!h && validAddress(h))),
  ].map((host) => ({ host, service: serviceURL(s) }));
}

export type SettingsProblem =
  | "address_required"
  | "address_invalid"
  | "addresses_identical"
  | "port_invalid"
  | "access_incomplete"
  | "access_issuer_invalid"
  | "access_audience_invalid";

/** Mirrors the server's CloudflareAccessConfig.Validate. */
const accessIssuer =
  /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.cloudflareaccess\.com$/;
const accessAudience = /^[!-~]{1,256}$/;

function accessProblem(s: InternetAccessSettings): SettingsProblem | null {
  const issuer = s.access?.issuer || "";
  const audience = s.access?.audience || "";
  if (!issuer && !audience) return null;
  if (!issuer || !audience) return "access_incomplete";
  if (!accessIssuer.test(issuer)) return "access_issuer_invalid";
  if (!accessAudience.test(audience)) return "access_audience_invalid";
  return null;
}

/** Problems shown in Advanced Settings rather than next to the addresses. */
export const advancedProblems: SettingsProblem[] = [
  "port_invalid",
  "access_incomplete",
  "access_issuer_invalid",
  "access_audience_invalid",
];

/**
 * The connector is still coming up or recovering, so the page should keep
 * refreshing its status. Off, connected and setup problems need no polling.
 */
export function awaitingConnection(view: InternetAccessView): boolean {
  const { value, status } = view;
  return (
    (value.staffEnabled || value.guardianEnabled) &&
    status.listener === "listening" &&
    status.token.configured &&
    !status.connectorError &&
    status.tunnel.state !== "connected" &&
    status.tunnel.state !== "off"
  );
}

/** Inputs keep what the user types; everything derived uses this form. */
export function normalizeSettings(
  s: InternetAccessSettings,
): InternetAccessSettings {
  const host = (value?: string) => (value ? normalizeAddress(value) : value);
  return {
    ...s,
    address: host(s.address),
    staffAddress: host(s.staffAddress),
    guardianAddress: host(s.guardianAddress),
  };
}

export function settingsProblem(
  s: InternetAccessSettings,
): SettingsProblem | null {
  if (
    !Number.isInteger(s.localPort) ||
    s.localPort < 1024 ||
    s.localPort > 65535
  )
    return "port_invalid";
  const missing =
    s.mode === "single"
      ? (s.staffEnabled || s.guardianEnabled) && !s.address
      : (s.staffEnabled && !s.staffAddress) ||
        (s.guardianEnabled && !s.guardianAddress);
  if (missing) return "address_required";
  if (configuredHosts(s).some((host) => !validAddress(host)))
    return "address_invalid";
  if (
    s.mode === "split" &&
    s.staffAddress &&
    s.staffAddress === s.guardianAddress
  )
    return "addresses_identical";
  return accessProblem(s);
}

/** True when saving would move people who use the current public address. */
export function addressesChanged(
  previous: InternetAccessSettings,
  next: InternetAccessSettings,
) {
  const enabled = previous.staffEnabled || previous.guardianEnabled;
  return (
    enabled &&
    (previous.mode !== next.mode ||
      configuredHosts(previous).join("|") !== configuredHosts(next).join("|"))
  );
}

/** The payload the server accepts: only the active mode's address fields. */
export function payloadSettings(
  s: InternetAccessSettings,
): InternetAccessSettings {
  const base = {
    mode: s.mode,
    staffEnabled: s.staffEnabled,
    guardianEnabled: s.guardianEnabled,
    localPort: s.localPort,
    access: s.access?.issuer || s.access?.audience ? s.access : undefined,
  };
  return s.mode === "single"
    ? { ...base, address: s.address || undefined }
    : {
        ...base,
        staffAddress: s.staffAddress || undefined,
        guardianAddress: s.guardianAddress || undefined,
      };
}

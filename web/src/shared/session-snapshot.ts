import type { Actor } from "./api";

// The last confirmed sign-in for each portal, kept for this browser tab only.
// When a reload happens while the clinic server is unreachable, the app can
// still open the signed-in workspace (showing the connection problem inside
// it) instead of falling back to the public pages. The server re-checks the
// session as soon as it is reachable again.
type SessionSnapshot = { actor: Actor; policiesAcknowledged: boolean };

const key = (portal: string) => "praxisrx-session-" + portal;

export function saveSessionSnapshot(
  actor: Actor,
  policiesAcknowledged: boolean,
) {
  try {
    sessionStorage.setItem(
      key(actor.portal),
      JSON.stringify({ actor, policiesAcknowledged }),
    );
  } catch {
    // Storage can be unavailable; the snapshot is only a convenience.
  }
}

export function readSessionSnapshot(portal: string): SessionSnapshot | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key(portal)) || "null");
    return value?.actor?.portal === portal ? value : null;
  } catch {
    return null;
  }
}

export function clearSessionSnapshot(portal?: string) {
  try {
    if (portal) sessionStorage.removeItem(key(portal));
    else {
      sessionStorage.removeItem(key("staff"));
      sessionStorage.removeItem(key("guardian"));
    }
  } catch {
    // Nothing to clear.
  }
}

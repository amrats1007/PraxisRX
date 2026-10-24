export type PWAInstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform?: string }>;
};

export type PWAInstallState = {
  available: boolean;
  installed: boolean;
};

declare global {
  interface Window {
    __praxisrxPWAInstall?: {
      prompt: PWAInstallPrompt | null;
      installed: boolean;
    };
  }
}

const stateEvent = "praxisrx-install-state";
let relatedAppInstalled = false;

type RelatedApp = { platform: string; id?: string; url?: string };

function isCurrentApp(app: RelatedApp): boolean {
  if (app.platform !== "webapp" || (!app.id && !app.url)) return false;
  try {
    const appID = new URL("/", location.origin).href;
    if (app.id && new URL(app.id, location.origin).href !== appID) return false;
    if (app.url) {
      const manifest = new URL(app.url, location.origin);
      if (
        manifest.origin !== location.origin ||
        manifest.pathname !== "/manifest.webmanifest"
      )
        return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function getPWAInstallState(): PWAInstallState {
  const state = window.__praxisrxPWAInstall;
  const installed =
    !!state?.installed ||
    relatedAppInstalled ||
    window.matchMedia("(display-mode: standalone)").matches ||
    !!(navigator as Navigator & { standalone?: boolean }).standalone;
  return { available: !installed && !!state?.prompt, installed };
}

export function subscribePWAInstallState(
  subscriber: (state: PWAInstallState) => void,
): () => void {
  const update = () => subscriber(getPWAInstallState());
  const installedApps = (
    navigator as Navigator & {
      getInstalledRelatedApps?: () => Promise<RelatedApp[]>;
    }
  ).getInstalledRelatedApps;
  let active = true;
  let checking = false;
  const refresh = async () => {
    if (!installedApps || checking) return;
    checking = true;
    try {
      const apps = await installedApps.call(navigator);
      if (!active || !Array.isArray(apps)) return;
      relatedAppInstalled = apps.some(isCurrentApp);
      // Keep the appinstalled event and standalone signals independent: a
      // delayed browser query must never undo an installation just completed.
      window.dispatchEvent(new Event(stateEvent));
    } catch {
      // Unsupported/temporarily unavailable detection must leave installation
      // and the browser-specific installation instructions usable.
    } finally {
      checking = false;
    }
  };
  const visible = () => {
    if (document.visibilityState === "visible") void refresh();
  };
  const displayMode = window.matchMedia("(display-mode: standalone)");
  window.addEventListener(stateEvent, update);
  displayMode.addEventListener("change", update);
  window.addEventListener("focus", refresh);
  window.addEventListener("pageshow", refresh);
  document.addEventListener("visibilitychange", visible);
  // Read again after subscribing so an event between React's render and effect
  // cannot leave the install control with an older snapshot.
  update();
  void refresh();
  return () => {
    active = false;
    window.removeEventListener(stateEvent, update);
    displayMode.removeEventListener("change", update);
    window.removeEventListener("focus", refresh);
    window.removeEventListener("pageshow", refresh);
    document.removeEventListener("visibilitychange", visible);
  };
}

export function takePWAInstallPrompt(): PWAInstallPrompt | null {
  const state = window.__praxisrxPWAInstall;
  if (!state?.prompt || getPWAInstallState().installed) return null;
  const prompt = state.prompt;
  // Browser prompt events are single-use. Consume synchronously; the caller
  // must invoke prompt() directly from the user's click, before any await.
  state.prompt = null;
  window.dispatchEvent(new Event(stateEvent));
  return prompt;
}

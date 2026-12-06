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

export type PWAUpdateState = {
  phase:
    | "unknown"
    | "installing"
    | "waiting-for-windows"
    | "active"
    | "install-failed"
    | "update-failed";
};

// A newly started host/browser may reject the first registration or shell
// fetch. Retry preparation in place; never reload a page containing drafts.
export function registerPWAUpdates(
  container: ServiceWorkerContainer,
  subscriber: (state: PWAUpdateState) => void,
): () => void {
  const delays = [1000, 3000, 10000];
  let active = true;
  let attempts = 0;
  let registration: ServiceWorkerRegistration | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let stopObserving = () => {};
  const failed = () => {
    if (!active) return;
    stopObserving();
    stopObserving = () => {};
    const delay = delays[attempts - 1];
    if (delay === undefined) {
      subscriber({
        phase:
          container.controller || registration?.active
            ? "update-failed"
            : "install-failed",
      });
      return;
    }
    subscriber({ phase: "installing" });
    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      void register();
    }, delay);
  };
  const register = async () => {
    if (!active) return;
    attempts++;
    let current: ServiceWorkerRegistration;
    try {
      current = await container.register("/sw.js");
      // Some hosts (e.g. blocked service workers) resolve without a registration.
      if (!current) throw new Error("service worker registration missing");
    } catch {
      failed();
      return;
    }
    if (!active) return;
    registration = current;
    stopObserving = observePWAUpdate(current, (state) => {
      if (state.phase === "update-failed") failed();
      else if (active) subscriber(state);
    });
  };
  subscriber({ phase: "installing" });
  void register();
  return () => {
    active = false;
    clearTimeout(retryTimer);
    stopObserving();
  };
}

// Observation only: a waiting worker remains waiting until the browser retires
// every old controlled page, even when another page is frozen or unresponsive.
// A page must never acknowledge that another window's draft has been saved.
export function observePWAUpdate(
  registration: ServiceWorkerRegistration,
  subscriber: (state: PWAUpdateState) => void,
): () => void {
  let active = true;
  const workers = new Map<ServiceWorker, () => void>();
  const update = () => {
    if (!active) return;
    subscriber({
      phase: registration.waiting
        ? "waiting-for-windows"
        : registration.installing
          ? "installing"
          : registration.active
            ? "active"
            : "unknown",
    });
  };
  const watch = () => {
    const worker = registration.installing;
    if (worker && !workers.has(worker)) {
      const changed = () => {
        if (!active) return;
        if (worker.state === "activated") {
          // Its later normal retirement is not a failed installation.
          worker.removeEventListener("statechange", changed);
          workers.delete(worker);
          subscriber({ phase: "active" });
        } else if (worker.state === "installed" && registration.active)
          subscriber({ phase: "waiting-for-windows" });
        else if (worker.state === "redundant")
          subscriber({ phase: "update-failed" });
        else update();
      };
      workers.set(worker, changed);
      worker.addEventListener("statechange", changed);
    }
    update();
  };
  registration.addEventListener("updatefound", watch);
  watch();
  return () => {
    active = false;
    registration.removeEventListener("updatefound", watch);
    for (const [worker, listener] of workers)
      worker.removeEventListener("statechange", listener);
    workers.clear();
  };
}

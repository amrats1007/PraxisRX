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

export function getPWAInstallState(): PWAInstallState {
  const state = window.__praxisrxPWAInstall;
  const installed =
    !!state?.installed ||
    window.matchMedia("(display-mode: standalone)").matches ||
    !!(navigator as Navigator & { standalone?: boolean }).standalone;
  return { available: !installed && !!state?.prompt, installed };
}

export function subscribePWAInstallState(
  subscriber: (state: PWAInstallState) => void,
): () => void {
  const update = () => subscriber(getPWAInstallState());
  const displayMode = window.matchMedia("(display-mode: standalone)");
  window.addEventListener(stateEvent, update);
  displayMode.addEventListener("change", update);
  // Read again after subscribing so an event between React's render and effect
  // cannot leave the install control with an older snapshot.
  update();
  return () => {
    window.removeEventListener(stateEvent, update);
    displayMode.removeEventListener("change", update);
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

(() => {
  // Capture the browser's single-use prompt before the application mounts.
  if (window.__praxisrxPWAInstall) return;
  const state = { prompt: null, installed: false };
  window.__praxisrxPWAInstall = state;
  const notify = () =>
    window.dispatchEvent(new Event("praxisrx-install-state"));
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    state.prompt = event;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    state.installed = true;
    state.prompt = null;
    notify();
  });
})();

(() => {
  // Restore preferences before body content or application styles can paint.
  try {
    const lang =
      localStorage.getItem("praxisrx-language") === "en" ? "en" : "ar";
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.documentElement.dataset.theme =
      localStorage.getItem("praxisrx-theme") === "dark" ? "dark" : "light";
  } catch {
    // The document defaults still provide a readable loading state.
  }

  let retrying = false;
  try {
    retrying = !!sessionStorage.getItem("praxisrx-startup-retry");
    sessionStorage.removeItem("praxisrx-startup-retry");
  } catch {
    // Reload still works when tab storage is unavailable.
  }

  let failed = false;
  const fail = () => {
    if (failed) return;
    failed = true;
    const screen = document.getElementById("startup-screen");
    if (!screen) return;
    screen.dataset.error = "true";
    screen.setAttribute("aria-busy", "false");
    screen.querySelector("p[lang=ar]").textContent =
      "تعذر تحميل النظام. تحقق من الاتصال ثم أعد التحميل.";
    screen.querySelector("p[lang=en]").textContent =
      "The system could not load. Check the connection and reload.";
    const retry = document.getElementById("startup-retry");
    retry.hidden = false;
    retry.addEventListener(
      "click",
      () => {
        try {
          sessionStorage.setItem("praxisrx-startup-retry", "1");
        } catch {}
        window.location.reload();
      },
      { once: true },
    );
  };
  // Capture early failures too, before DOMContentLoaded installs the waiters.
  document.addEventListener(
    "error",
    (event) => {
      const link = event.target;
      if (
        link instanceof HTMLLinkElement &&
        link.hasAttribute("data-startup-styles")
      ) {
        link.dataset.startupFailed = "true";
        if (document.readyState === "loading")
          document.addEventListener("DOMContentLoaded", fail, { once: true });
        else fail();
      }
    },
    true,
  );

  document.addEventListener(
    "DOMContentLoaded",
    async () => {
      document
        .querySelector(".startup-spinner")
        ?.setAttribute(
          "aria-label",
          document.documentElement.lang === "ar" ? "جار التحميل" : "Loading",
        );
      const entries = [
        ...document.querySelectorAll("script[data-startup-entry]"),
      ];
      // Vite development mode handles its own CSS imports and module execution.
      if (!entries.length) return;
      try {
        const styles = [
          ...document.querySelectorAll("link[data-startup-styles]"),
        ].map(
          (link) =>
            new Promise((resolve, reject) => {
              const ready = () => {
                link.media = "all";
                resolve();
              };
              if (link.dataset.startupFailed)
                return reject(new Error("Styles unavailable"));
              if (link.sheet) return ready();
              link.addEventListener("load", ready, { once: true });
              link.addEventListener("error", reject, { once: true });
            }),
        );
        // Fetch bytes without creating a module identity. A retry refreshes the
        // canonical HTTP resource before the module loader can retain a failure.
        const sources = new Set([
          ...entries.map((entry) => entry.getAttribute("src")),
          ...[...document.querySelectorAll("link[data-startup-code]")].map(
            (link) => link.getAttribute("href"),
          ),
        ]);
        const code = [...sources].map(async (source) => {
          if (!source) throw new Error("Entry unavailable");
          const response = await fetch(source, {
            cache: retrying ? "reload" : "default",
            credentials: "same-origin",
          });
          if (!response.ok) throw new Error("Entry unavailable");
          await response.arrayBuffer();
        });
        await Promise.all([...styles, ...code]);
        if (failed) return;
        for (const entry of entries) {
          const script = document.createElement("script");
          script.type = "module";
          for (const name of [
            "src",
            "crossorigin",
            "integrity",
            "referrerpolicy",
            "nonce",
          ])
            if (entry.hasAttribute(name))
              script.setAttribute(name, entry.getAttribute(name));
          script.addEventListener("error", fail, { once: true });
          entry.replaceWith(script);
        }
      } catch {
        fail();
      }
    },
    { once: true },
  );
})();

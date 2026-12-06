import { useLayoutEffect } from "react";

/** Reveal the shell after the header's own fonts and images have settled. */
export function useStartupHandoff(bootstrapped: boolean) {
  useLayoutEffect(() => {
    const screen = document.getElementById("startup-screen");
    if (!bootstrapped || !screen) return;
    const header = document.querySelector(".system-header");
    let cancelled = false;
    let firstFrame = 0;
    let secondFrame = 0;
    let timeout = 0;
    const fonts = new Map<string, string>();
    for (const element of header?.querySelectorAll("*") || []) {
      const text = element.textContent?.trim();
      if (!text || element instanceof SVGElement) continue;
      const style = getComputedStyle(element);
      const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      fonts.set(font, (fonts.get(font) || "") + text);
    }
    const assets = [
      ...[...fonts].map(([font, text]) =>
        document.fonts.load(font, text).catch(() => {}),
      ),
      ...[...(header?.querySelectorAll("img") || [])].map((image) =>
        image.decode().catch(() => {}),
      ),
    ];
    // A missing logo/font must not leave a working application behind a loader.
    const deadline = new Promise<void>((resolve) => {
      timeout = window.setTimeout(resolve, 4000);
    });
    void Promise.race([Promise.all(assets), deadline]).then(() => {
      if (cancelled) return;
      clearTimeout(timeout);
      firstFrame = requestAnimationFrame(() => {
        secondFrame = requestAnimationFrame(() => {
          if (!cancelled) screen.remove();
        });
      });
    });
    return () => {
      cancelled = true;
      clearTimeout(timeout);
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
    };
  }, [bootstrapped]);
}

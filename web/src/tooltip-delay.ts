import { useCallback, useEffect, useRef } from "react";

export const TOOLTIP_HOVER_DELAY = 1000;

export function useTooltipHoverDelay() {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const cleanup = useRef<() => void>(undefined);
  const cancel = useCallback(() => {
    clearTimeout(timer.current);
    cleanup.current?.();
    cleanup.current = undefined;
  }, []);
  const start = useCallback(
    (show: () => void) => {
      cancel();
      const escape = (event: KeyboardEvent) => {
        if (event.key === "Escape") cancel();
      };
      document.addEventListener("keydown", escape, true);
      document.addEventListener("scroll", cancel, true);
      window.addEventListener("blur", cancel);
      window.addEventListener("resize", cancel);
      cleanup.current = () => {
        document.removeEventListener("keydown", escape, true);
        document.removeEventListener("scroll", cancel, true);
        window.removeEventListener("blur", cancel);
        window.removeEventListener("resize", cancel);
      };
      timer.current = setTimeout(() => {
        cancel();
        show();
      }, TOOLTIP_HOVER_DELAY);
    },
    [cancel],
  );
  useEffect(() => cancel, [cancel]);
  return { start, cancel };
}

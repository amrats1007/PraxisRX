import { useLayoutEffect, type RefObject } from "react";

// Inline separators (a border on an item's inline-start edge) only make sense
// between items that share a line. When a flex row wraps, the item that starts
// the new line is marked with data-line-start so CSS can hide its separator.
// A marked item also drops its separator padding so its text starts at the
// line edge. Lines are always measured with every separator in place, so
// marking an item never feeds back into how the row wraps.
const SEPARATOR = "[data-line-separator]";

function previousItem(element: Element, root: Element) {
  let node: Element | null = element;
  while (node && node !== root) {
    let previous = node.previousElementSibling;
    while (previous && previous.getClientRects().length === 0)
      previous = previous.previousElementSibling;
    if (previous) return previous;
    node = node.parentElement;
  }
  return null;
}

export function markLineStarts(root: Element) {
  const items = [...root.querySelectorAll<HTMLElement>(SEPARATOR)];
  // Measure and write in one synchronous pass, so the unmarked layout is never
  // painted.
  for (const item of items) item.removeAttribute("data-line-start");
  const starts = items.map((item) => {
    const previous = previousItem(item, root);
    const box = item.getBoundingClientRect();
    const before = previous?.getBoundingClientRect();
    return !(
      before &&
      Math.min(box.bottom, before.bottom) - Math.max(box.top, before.top) > 1
    );
  });
  items.forEach((item, index) => {
    if (starts[index]) item.setAttribute("data-line-start", "true");
  });
}

export function useLineSeparators(
  ref: RefObject<HTMLElement | null>,
  dependency?: unknown,
) {
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    let frame = 0;
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => update());
    // Observing an element twice is a no-op, so items mounted later are picked
    // up whenever the tree changes.
    const observeItems = () => {
      observer?.observe(root);
      for (const item of root.querySelectorAll(SEPARATOR)) {
        observer?.observe(item);
        const previous = previousItem(item, root);
        if (previous) observer?.observe(previous);
      }
    };
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        observeItems();
        markLineStarts(root);
      });
    };
    observeItems();
    markLineStarts(root);
    const mutations = new MutationObserver(update);
    mutations.observe(root, { childList: true, subtree: true });
    window.addEventListener("resize", update);
    document.fonts?.ready.then(update).catch(() => {});
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      mutations.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [ref, dependency]);
}

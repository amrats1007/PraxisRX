/**
 * Feeds the system tooltip (`data-tooltip`, see system-tooltips.tsx) so every
 * hint in the app uses the same styled popup instead of the browser default:
 *
 * - A native `title` attribute is moved to `data-tooltip`, which also stops the
 *   browser's own tooltip from showing.
 * - Text that CSS cut off (text-overflow: ellipsis or -webkit-line-clamp) gets
 *   its full text as a hint, removed again once the text fits.
 */
const MAX_DEPTH = 6;
const AUTO = "data-tooltip-auto";
// Elements whose title is not a hover hint (frame names, form option labels).
const KEEP_TITLE = "iframe, frame, object, embed, option, style, link, abbr";
const SKIP = new Set(["INPUT", "TEXTAREA", "SELECT", "OPTION", "BODY", "HTML"]);

function isTruncated(el: HTMLElement) {
  const style = getComputedStyle(el);
  if (style.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1)
    return true;
  const clamp =
    style.getPropertyValue("-webkit-line-clamp") ||
    (style as unknown as { webkitLineClamp?: string }).webkitLineClamp;
  return !!clamp && clamp !== "none" && el.scrollHeight > el.clientHeight + 1;
}

const fullText = (el: HTMLElement) =>
  (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();

function promoteTitle(el: HTMLElement) {
  const title = el.getAttribute("title");
  if (title == null || el.matches(KEEP_TITLE)) return;
  el.removeAttribute("title");
  if (!title.trim()) return;
  if (!el.hasAttribute("data-tooltip")) el.setAttribute("data-tooltip", title);
  // A title was the only accessible name of icon-only controls; keep it.
  if (
    !el.hasAttribute("aria-label") &&
    !el.hasAttribute("aria-labelledby") &&
    !fullText(el)
  )
    el.setAttribute("aria-label", title);
}

/** Prepares hints on and around `target` before the tooltip looks for one. */
export function prepareHints(target: EventTarget | null) {
  let el = target instanceof Element ? target : null;
  if (el?.closest('[role="tooltip"]')) return;
  for (let depth = 0; el && depth < MAX_DEPTH; depth++, el = el.parentElement) {
    if (!(el instanceof HTMLElement)) continue; // an icon's <svg>/<path>
    if (SKIP.has(el.tagName)) return;
    promoteTitle(el);
    if (el.hasAttribute(AUTO)) {
      const text = isTruncated(el) ? fullText(el) : "";
      if (text) {
        el.setAttribute("data-tooltip", text);
        return;
      }
      el.removeAttribute("data-tooltip");
      el.removeAttribute(AUTO);
      continue;
    }
    // The page's own hint for this spot wins over an automatic one.
    if (el.hasAttribute("data-tooltip")) return;
    if (isTruncated(el)) {
      const text = fullText(el);
      if (text) {
        el.setAttribute("data-tooltip", text);
        el.setAttribute(AUTO, "");
      }
      return;
    }
  }
}

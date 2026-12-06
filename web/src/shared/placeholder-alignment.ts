import { observeNativePlaceholders } from "./native-placeholder";

const placeholderControls = "input[placeholder], textarea[placeholder]";

function alignPlaceholder(element: Element) {
  if (!element.matches("input, textarea")) return;
  const placeholder = element.getAttribute("placeholder");
  if (!placeholder?.trim()) {
    element.removeAttribute("data-placeholder-direction");
    return;
  }
  // Ignore leading punctuation/digits. Technical examples without letters are LTR.
  const letter = placeholder.match(/\p{Letter}/u)?.[0];
  const direction = letter && /\p{Script=Arabic}/u.test(letter) ? "rtl" : "ltr";
  if (element.getAttribute("data-placeholder-direction") !== direction)
    element.setAttribute("data-placeholder-direction", direction);
}

// Cover every workspace and portal, including dialogs mounted outside the root.
// Observe only new controls and hint changes, never typing or stored form values.
export function observePlaceholderAlignment(page: Document = document) {
  const stopNativeHints = observeNativePlaceholders(page);
  page.querySelectorAll(placeholderControls).forEach(alignPlaceholder);
  const observer = new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.type === "attributes") {
        alignPlaceholder(change.target as Element);
        continue;
      }
      for (const node of change.addedNodes) {
        if (!(node instanceof Element)) continue;
        alignPlaceholder(node);
        node.querySelectorAll(placeholderControls).forEach(alignPlaceholder);
      }
    }
  });
  observer.observe(page.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["placeholder"],
  });
  return () => {
    observer.disconnect();
    stopNativeHints();
  };
}

const nativeTypes = new Set([
  "date",
  "time",
  "datetime-local",
  "month",
  "week",
]);
const nativeControls = [...nativeTypes]
  .map((type) => `input[type="${type}"]`)
  .join(",");

function updateNativeHint(element: Element) {
  if (!(element instanceof HTMLInputElement)) return;
  const empty =
    nativeTypes.has(element.getAttribute("type")?.toLowerCase() || "") &&
    element.value === "" &&
    !element.validity.badInput;
  if (element.hasAttribute("data-native-placeholder") !== empty)
    element.toggleAttribute("data-native-placeholder", empty);
}

/** Style native date/time masks without changing field values or validation. */
export function observeNativePlaceholders(page: Document) {
  let active = true;
  page.querySelectorAll(nativeControls).forEach(updateNativeHint);
  const observer = new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.type === "attributes") {
        updateNativeHint(change.target as Element);
      } else {
        for (const node of change.addedNodes) {
          if (!(node instanceof Element)) continue;
          updateNativeHint(node);
          node.querySelectorAll(nativeControls).forEach(updateNativeHint);
        }
      }
    }
  });
  observer.observe(page.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["type", "value"],
  });
  const update = (event: Event) => {
    if (event.target instanceof Element) updateNativeHint(event.target);
  };
  const reset = (event: Event) => {
    const form = event.target;
    // A form's native reset happens after its reset event handlers run.
    queueMicrotask(() => {
      if (active && form instanceof HTMLFormElement)
        form.querySelectorAll(nativeControls).forEach(updateNativeHint);
    });
  };
  const events = ["input", "change", "focusin", "focusout"];
  events.forEach((event) => page.addEventListener(event, update, true));
  page.addEventListener("reset", reset, true);
  return () => {
    active = false;
    observer.disconnect();
    events.forEach((event) => page.removeEventListener(event, update, true));
    page.removeEventListener("reset", reset, true);
  };
}

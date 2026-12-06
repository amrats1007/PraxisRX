import { useSyncExternalStore } from "react";

/**
 * Which interface the current screen gets.
 *
 * - phone: narrow screens (under 600px), whatever the input.
 * - tablet: 600px or wider with a touch screen as the main pointer.
 * - desktop: everything else. The desktop layout stays exactly as it was.
 *
 * The decision follows screen size and input type, never the device or
 * browser name, so rotating a tablet or resizing a window switches live.
 */
export type DeviceClass = "phone" | "tablet" | "desktop";

const phoneQuery = "(max-width: 599.98px)";
const touchQuery = "(pointer: coarse) and (hover: none)";
const fingerQuery = "(pointer: coarse)";

function read(): DeviceClass {
  if (typeof window === "undefined" || !window.matchMedia) return "desktop";
  if (window.matchMedia(phoneQuery).matches) return "phone";
  if (window.matchMedia(touchQuery).matches) return "tablet";
  return "desktop";
}

const readFinger = () =>
  typeof window !== "undefined" &&
  !!window.matchMedia &&
  window.matchMedia(fingerQuery).matches;

let current: DeviceClass = read();
let finger = readFinger();
const listeners = new Set<() => void>();

/** html[data-device], plus html[data-finger] on a phone or tablet used by finger. */
function mark() {
  const root = document.documentElement;
  root.dataset.device = current;
  if (current !== "desktop" && finger) root.dataset.finger = "";
  else delete root.dataset.finger;
}

function apply() {
  current = read();
  finger = readFinger();
  mark();
  listeners.forEach((listener) => listener());
}

if (typeof window !== "undefined" && window.matchMedia) {
  mark();
  for (const query of [phoneQuery, touchQuery, fingerQuery])
    window.matchMedia(query).addEventListener("change", apply);
}

export function deviceClass(): DeviceClass {
  return current;
}

export function useDeviceClass(): DeviceClass {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
    () => "desktop",
  );
}

/**
 * A phone or tablet used by finger. A narrow desktop window is a "phone" too
 * but keeps its mouse; controls that only make sense for fingers (steppers,
 * folding long summaries) follow this instead.
 */
export function useFingerInput(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current !== "desktop" && finger,
    () => false,
  );
}

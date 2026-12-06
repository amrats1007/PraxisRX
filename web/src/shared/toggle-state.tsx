import { toggleStateText } from "./toggle-state-text";

/**
 * Renders a toggle's state label while reserving the width of the longest
 * state ("غير فعّال" / "Disabled"), so the control keeps exactly the same size
 * whether it is on or off.
 *
 * The reserved label is emitted as a hidden pseudo-element (see the
 * `system-toggle-state` rules in `system-toggle.css`), so it never shows in the
 * visible text or the accessible name.
 */
export function ToggleState({
  ar,
  enabled,
  feminine = false,
}: {
  ar: boolean;
  enabled: boolean;
  feminine?: boolean;
}) {
  return (
    <span
      className="system-toggle-state"
      data-ghost={toggleStateText(ar, false, feminine)}
    >
      {toggleStateText(ar, enabled, feminine)}
    </span>
  );
}

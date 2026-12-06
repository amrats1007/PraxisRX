/**
 * Unified state text for enable/disable toggles and status chips.
 *
 * The visible name follows the current state: an active control is labelled
 * "فعّال" (Enabled) and an inactive one "غير فعّال" (Disabled) system-wide.
 */
export function toggleStateText(
  ar: boolean,
  enabled: boolean,
  feminine = false,
): string {
  if (!ar) return enabled ? "Enabled" : "Disabled";
  return enabled
    ? feminine
      ? "فعّالة"
      : "فعّال"
    : feminine
      ? "غير فعّالة"
      : "غير فعّال";
}

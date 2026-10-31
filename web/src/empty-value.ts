/** Neutral placeholders follow the interface, while populated values keep their bidi rules. */
export function emptyValueProps(value: unknown, lang: string) {
  if (
    value != null &&
    (typeof value !== "string" || !["", "—"].includes(value.trim()))
  )
    return {};
  const direction = lang === "ar" ? ("rtl" as const) : ("ltr" as const);
  return {
    "data-empty-value": true,
    dir: direction,
    style: {
      direction,
      unicodeBidi: "isolate" as const,
      textAlign: "start" as const,
    },
  };
}

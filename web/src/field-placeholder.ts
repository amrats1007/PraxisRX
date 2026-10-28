const placeholderTypes = new Set([
  "text",
  "search",
  "email",
  "url",
  "tel",
  "password",
  "number",
  "textarea",
  "select",
]);

/** Derive an empty-field hint from its visible label, without altering its value. */
export function fieldPlaceholder(
  label: string,
  type = "text",
  language?: "ar" | "en",
): string | undefined {
  if (!placeholderTypes.has(type)) return undefined;
  const title = String(label ?? "")
    .replace(/\s*\*\s*$/, "")
    .trim();
  const ar = language
    ? language === "ar"
    : /\p{Script=Arabic}/u.test(title.match(/\p{Letter}/u)?.[0] || "");
  if (type === "search") {
    if (/^ابحث(?:\s|$)/u.test(title)) return title;
    if (/^Search\s+\S/i.test(title)) return title;
    const subject = title
      .replace(/^(?:البحث|بحث)(?:\s+(?:في|عن))?(?:\s+|$)/u, "")
      .replace(/^Search(?:\s+for)?(?:\s+|$)/i, "");
    return ar
      ? subject
        ? `ابحث عن ${subject}`
        : "ابحث..."
      : subject
        ? `Search ${subject}`
        : "Search...";
  }
  if (type === "select") {
    if (
      /^(?:اختر|حدد)\s+\S/u.test(title) ||
      /^(?:Choose|Select)\s+\S/i.test(title)
    )
      return title;
    return ar ? `اختر ${title || "قيمة"}` : `Choose ${title || "an option"}`;
  }
  if (
    /^(?:أدخل|ادخل|اكتب)\s+\S/u.test(title) ||
    /^(?:Enter|Type)\s+\S/i.test(title)
  )
    return title;
  return ar ? `أدخل ${title || "قيمة"}` : `Enter ${title || "a value"}`;
}

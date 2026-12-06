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

// English labels use Title Case ("Visit Fee (EGP)"); inside a hint they follow a verb in sentence
// case ("Enter visit fee (EGP)"). Proper nouns, acronyms and mixed-case brands keep their spelling.
const keepCapitalized =
  /^(?:Arabic|English|Cairo|Celsius|Fahrenheit|Kelvin|Google|Maps|Gregorian)$/;
const sentenceObject = (title: string) =>
  title.replace(/\p{L}+(?:[-/]\p{L}+)*/gu, (word) =>
    word
      .split(/([-/])/)
      .map((part) =>
        /^\p{Lu}\p{Ll}+$/u.test(part) && !keepCapitalized.test(part)
          ? part.toLowerCase()
          : part,
      )
      .join(""),
  );

// A label that already starts with its verb ("Search Accounts") keeps the verb and reads as a sentence.
const sentenceHint = (title: string) =>
  title.replace(
    /^(\S+\s+)(.*)$/su,
    (_, verb: string, rest: string) => verb + sentenceObject(rest),
  );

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
    if (/^Search\s+\S/i.test(title)) return sentenceHint(title);
    const subject = title
      .replace(/^(?:البحث|بحث)(?:\s+(?:في|عن))?(?:\s+|$)/u, "")
      .replace(/^Search(?:\s+for)?(?:\s+|$)/i, "");
    return ar
      ? subject
        ? `ابحث عن ${subject}`
        : "ابحث..."
      : subject
        ? `Search ${sentenceObject(subject)}`
        : "Search...";
  }
  if (type === "select") {
    if (/^(?:اختر|حدد)\s+\S/u.test(title)) return title;
    if (/^(?:Choose|Select)\s+\S/i.test(title)) return sentenceHint(title);
    return ar
      ? `اختر ${title || "قيمة"}`
      : `Choose ${sentenceObject(title) || "an option"}`;
  }
  if (/^(?:أدخل|ادخل|اكتب)\s+\S/u.test(title)) return title;
  if (/^(?:Enter|Type)\s+\S/i.test(title)) return sentenceHint(title);
  return ar
    ? `أدخل ${title || "قيمة"}`
    : `Enter ${sentenceObject(title) || "a value"}`;
}

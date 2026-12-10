export type ParsedTestResultMessage = {
  updated: boolean;
  testName: string;
  result: string;
  attachments?: number;
};

const FULL_HEADINGS: ReadonlyArray<{ pattern: RegExp; updated: boolean }> = [
  { pattern: /^تحديث نتيجة الفحص المطلوب «(.+)»$/, updated: true },
  { pattern: /^نتيجة الفحص المطلوب «(.+)»$/, updated: false },
  {
    pattern: /^Updated result for the requested test [“"](.+)[”"]$/,
    updated: true,
  },
  { pattern: /^Result for the requested test [“"](.+)[”"]$/, updated: false },
];

const TRUNCATED_HEADINGS: ReadonlyArray<{ pattern: RegExp; updated: boolean }> =
  [
    { pattern: /^تحديث نتيجة الفحص المطلوب «(.+)…$/, updated: true },
    { pattern: /^نتيجة الفحص المطلوب «(.+)…$/, updated: false },
    {
      pattern: /^Updated result for the requested test [“"](.+)…$/,
      updated: true,
    },
    {
      pattern: /^Result for the requested test [“"](.+)…$/,
      updated: false,
    },
  ];

const ATTACHMENT_LINE = /^(?:المرفقات|Attachments):\s*(\d+)$/;
const TRUNCATED_ATTACHMENT_LINE =
  /^(?:المرفقات:.*|Attachments:.*|المرف[^ \n]*|Attac[^ \n]*)…$/;
const RESULT_LABEL_PREFIX = /^(?:النتيجة|Result):[ \t]*(?:\n|$)/;
const TRUNCATED_RESULT_LABEL = /^(?:النتي[^ \n]*|Res[^ \n]*)…$/;

const RTL_CHARS = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;
const LTR_CHARS = /[A-Za-z\u00C0-\u02B8\u0370-\u052F\u1E00-\u1FFF]/;

function matchHeading(
  line: string,
  patterns: ReadonlyArray<{ pattern: RegExp; updated: boolean }>,
) {
  for (const { pattern, updated } of patterns) {
    const match = pattern.exec(line);
    if (match) return { updated, testName: match[1] };
  }
  return null;
}

/**
 * Parses an automatic guardian requested-test result message into its
 * structured parts, supporting both legacy bodies (without a "Result:" label)
 * and current bodies saved in either Arabic or English.
 */
export function parseGuardianTestResultMessage(
  body: string,
): ParsedTestResultMessage | null {
  const normalized = body.replace(/\r\n/g, "\n").trim();
  if (!normalized) return null;
  const newline = normalized.indexOf("\n");
  const firstLine = newline === -1 ? normalized : normalized.slice(0, newline);
  const heading = matchHeading(firstLine, FULL_HEADINGS);
  if (!heading) return null;
  if (newline === -1) return { ...heading, result: "" };
  if (normalized.slice(newline, newline + 2) !== "\n\n") return null;

  let rest = normalized.slice(newline + 2);
  let attachments: number | undefined;
  const lastGap = rest.lastIndexOf("\n\n");
  const tail = lastGap === -1 ? rest : rest.slice(lastGap + 2);
  const attachmentMatch = ATTACHMENT_LINE.exec(tail.trim());
  if (attachmentMatch) {
    attachments = Number(attachmentMatch[1]);
    rest = lastGap === -1 ? "" : rest.slice(0, lastGap);
  }
  rest = rest.replace(RESULT_LABEL_PREFIX, "");
  return {
    ...heading,
    result: rest.trim(),
    attachments,
  };
}

/**
 * Parses either a full automatic test-result message or its 160-rune inbox
 * preview so the inbox can display localized labels in the viewer's language.
 */
export function parseGuardianTestResultPreview(
  body: string,
): ParsedTestResultMessage | null {
  const full = parseGuardianTestResultMessage(body);
  if (full) return full;

  const normalized = body.replace(/\r\n/g, "\n").trim();
  if (!normalized) return null;
  const newline = normalized.indexOf("\n");
  const firstLine = newline === -1 ? normalized : normalized.slice(0, newline);
  const fullHeading = matchHeading(firstLine, FULL_HEADINGS);
  if (fullHeading) {
    if (newline === -1) return { ...fullHeading, result: "" };
    if (normalized.slice(newline, newline + 2) !== "\n\n") return null;
    let rest = normalized.slice(newline + 2);
    let attachments: number | undefined;
    const lastGap = rest.lastIndexOf("\n\n");
    const tail = (lastGap === -1 ? rest : rest.slice(lastGap + 2)).trim();
    const attachmentMatch = ATTACHMENT_LINE.exec(tail);
    if (attachmentMatch) {
      attachments = Number(attachmentMatch[1]);
      rest = lastGap === -1 ? "" : rest.slice(0, lastGap);
    } else if (TRUNCATED_ATTACHMENT_LINE.test(tail)) {
      rest = lastGap === -1 ? "" : rest.slice(0, lastGap);
    }
    if (TRUNCATED_RESULT_LABEL.test(rest.trim())) rest = "";
    else rest = rest.replace(RESULT_LABEL_PREFIX, "");
    return {
      ...fullHeading,
      result: rest.trim(),
      attachments,
    };
  }

  if (newline === -1) {
    const truncatedHeading = matchHeading(firstLine, TRUNCATED_HEADINGS);
    if (truncatedHeading) {
      return {
        updated: truncatedHeading.updated,
        testName: truncatedHeading.testName + "…",
        result: "",
      };
    }
  }
  return null;
}

/**
 * Resolves base paragraph direction from the first strong character, falling
 * back to the UI direction for digits-only or symbol-only strings.
 */
export function textDirection(
  text: string,
  fallback: "rtl" | "ltr",
): "rtl" | "ltr" {
  const rtlIndex = text.search(RTL_CHARS);
  const ltrIndex = text.search(LTR_CHARS);
  if (rtlIndex === -1 && ltrIndex === -1) return fallback;
  if (rtlIndex !== -1 && (ltrIndex === -1 || rtlIndex < ltrIndex)) return "rtl";
  return "ltr";
}

/**
 * Returns per-line directions only when multi-line text mixes RTL and LTR
 * lines; single-direction or neutral-only text renders as a single paragraph.
 */
export function splitDirectionalLines(
  text: string,
  fallback: "rtl" | "ltr",
): {
  blockDir: "rtl" | "ltr";
  lines: Array<{ text: string; dir: "rtl" | "ltr" }> | null;
} {
  const blockDir = textDirection(text, fallback);
  const rawLines = text.replace(/\r\n/g, "\n").split("\n");
  if (rawLines.length <= 1) return { blockDir, lines: null };

  let hasRtl = false;
  let hasLtr = false;
  const lines = rawLines.map((line) => {
    const dir = textDirection(line, blockDir);
    if (line.search(RTL_CHARS) !== -1 && dir === "rtl") hasRtl = true;
    if (line.search(LTR_CHARS) !== -1 && dir === "ltr") hasLtr = true;
    return { text: line, dir };
  });
  return { blockDir, lines: hasRtl && hasLtr ? lines : null };
}

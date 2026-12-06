/**
 * The formatted form of a treatment plan, stored as a JSON string beside its
 * plain text. The server checks that both carry the same words.
 */
export type PlanRun = {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  fontSize?: number;
};
export type PlanParagraph = {
  type: "paragraph";
  align?: "left" | "right" | "center";
  rtl?: boolean;
  /** Millimetres from the reading side. */
  indent?: number;
  runs?: PlanRun[];
};
export type PlanCell = { span?: number; blocks: PlanParagraph[] };
export type PlanTable = {
  type: "table";
  rtl?: boolean;
  borders?: boolean;
  widths: number[];
  rows: PlanCell[][];
};
export type PlanBlock = PlanParagraph | PlanTable | { type: "rule" };
export type PlanDocument = { blocks: PlanBlock[] };

/** Largest stored document, in UTF-8 bytes, the server accepts. */
export const maxPlanDocumentBytes = 200000;

export function parsePlanDocument(value: unknown): PlanDocument | null {
  if (typeof value !== "string" || !value) return null;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed?.blocks) ? parsed : null;
  } catch {
    return null;
  }
}

const paragraphText = (paragraph: PlanParagraph) =>
  (paragraph.runs || []).map((run) => run.text).join("");

/** The same words as plain text: a line per paragraph and per table row. */
export function planDocumentText(document: PlanDocument): string {
  const lines: string[] = [];
  for (const block of document.blocks)
    if (block.type === "paragraph") lines.push(paragraphText(block));
    else if (block.type === "table")
      for (const row of block.rows) {
        const line = row
          .map((cell) => cell.blocks.map(paragraphText).join(" "))
          .join("\t");
        if (line.trim()) lines.push(line);
      }
  return lines.join("\n").trim();
}

/** Plain text as a document, so a formatted plan can be added to it. */
export function textPlanDocument(text: string): PlanDocument {
  return {
    blocks: text.split(/\r?\n/).map((line) => {
      const strong = line.match(/\p{L}/u)?.[0] || "ا";
      const rtl = /[\u0590-\u08ff\ufb1d-\ufefc]/.test(strong);
      return {
        type: "paragraph",
        rtl,
        align: rtl ? "right" : "left",
        runs: line ? [{ text: line }] : [],
      };
    }),
  };
}

/** Adds a run, joining it to the previous one when the format is the same. */
export function pushPlanRun(runs: PlanRun[], run: PlanRun) {
  if (!run.text) return;
  const last = runs[runs.length - 1];
  if (
    last &&
    !last.bold === !run.bold &&
    !last.italic === !run.italic &&
    !last.underline === !run.underline &&
    last.fontSize === run.fontSize
  )
    last.text += run.text;
  else runs.push(run);
}

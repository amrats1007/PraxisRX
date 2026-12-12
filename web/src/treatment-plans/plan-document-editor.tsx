import { useLayoutEffect, useRef } from "react";
import {
  parsePlanDocument,
  planDocumentText,
  pushPlanRun,
  type PlanBlock,
  type PlanCell,
  type PlanDocument,
  type PlanParagraph,
  type PlanRun,
} from "./plan-document";
import "./plan-document.css";

function paragraphElement(paragraph: PlanParagraph) {
  const element = document.createElement("p");
  element.dir = paragraph.rtl ? "rtl" : "ltr";
  element.style.textAlign =
    paragraph.align || (paragraph.rtl ? "right" : "left");
  if (paragraph.indent) {
    element.style.marginInlineStart = `${paragraph.indent}mm`;
    element.style.setProperty("--plan-indent", `${paragraph.indent}mm`);
  }
  for (const run of paragraph.runs || []) {
    const span = document.createElement("span");
    span.textContent = run.text;
    if (run.bold) span.style.fontWeight = "bold";
    if (run.italic) span.style.fontStyle = "italic";
    if (run.underline) span.style.textDecoration = "underline";
    if (run.fontSize) span.style.fontSize = `${run.fontSize}pt`;
    element.append(span);
  }
  // An empty paragraph, or one ending in a line break, needs a visible line.
  const text = element.textContent || "";
  if (!text || text.endsWith("\n"))
    element.append(document.createElement("br"));
  return element;
}

function blockElement(block: PlanBlock): HTMLElement {
  if (block.type === "rule") return document.createElement("hr");
  if (block.type === "paragraph") return paragraphElement(block);
  const table = document.createElement("table");
  table.dir = block.rtl ? "rtl" : "ltr";
  if (block.borders) table.dataset.borders = "true";
  const total = block.widths.reduce((sum, width) => sum + width, 0);
  const columns = document.createElement("colgroup");
  for (const width of block.widths) {
    const column = document.createElement("col");
    column.style.width = `${(width / total) * 100}%`;
    columns.append(column);
  }
  const body = document.createElement("tbody");
  for (const row of block.rows) {
    const line = document.createElement("tr");
    for (const cell of row) {
      const element = document.createElement("td");
      if (cell.span) element.colSpan = cell.span;
      element.append(...cell.blocks.map(paragraphElement));
      line.append(element);
    }
    body.append(line);
  }
  table.append(columns, body);
  return table;
}

function fill(host: HTMLElement, value: string) {
  host.replaceChildren(
    ...(parsePlanDocument(value)?.blocks || []).map(blockElement),
  );
}

type Format = Omit<PlanRun, "text">;

function readRuns(node: Node, format: Format, runs: PlanRun[]) {
  node.childNodes.forEach((child) => {
    if (child.nodeType === Node.TEXT_NODE) {
      pushPlanRun(runs, { text: child.textContent || "", ...format });
      return;
    }
    if (!(child instanceof HTMLElement)) return;
    if (child.tagName === "BR") {
      pushPlanRun(runs, { text: "\n", ...format });
      return;
    }
    const next: Format = { ...format },
      { fontWeight, fontStyle, textDecorationLine, fontSize } = child.style;
    if (/^(B|STRONG)$/.test(child.tagName)) next.bold = true;
    if (/^(I|EM)$/.test(child.tagName)) next.italic = true;
    if (child.tagName === "U") next.underline = true;
    if (fontWeight)
      next.bold = fontWeight === "bold" || Number(fontWeight) >= 600;
    if (fontStyle) next.italic = fontStyle === "italic";
    if (textDecorationLine)
      next.underline = textDecorationLine.includes("underline");
    if (fontSize.endsWith("pt"))
      next.fontSize = Math.min(40, Math.max(6, parseFloat(fontSize)));
    readRuns(child, next, runs);
  });
}

function readParagraph(element: HTMLElement): PlanParagraph {
  const runs: PlanRun[] = [];
  readRuns(element, {}, runs);
  // The last line break only holds the line open for the caret.
  const last = runs[runs.length - 1];
  if (element.lastElementChild?.tagName === "BR" && last?.text.endsWith("\n")) {
    last.text = last.text.slice(0, -1);
    if (!last.text) runs.pop();
  }
  const rtl = getComputedStyle(element).direction === "rtl",
    align = element.style.textAlign,
    indent = parseFloat(element.style.marginInlineStart);
  return {
    type: "paragraph",
    align:
      align === "center" || align === "left" || align === "right"
        ? align
        : rtl
          ? "right"
          : "left",
    ...(rtl && { rtl }),
    ...(indent > 0 && { indent: Math.min(60, indent) }),
    runs,
  };
}

/** Paragraphs of a container, including text the browser left outside one. */
function readParagraphs(host: HTMLElement): PlanParagraph[] {
  const out: PlanParagraph[] = [];
  let loose: PlanParagraph | null = null;
  host.childNodes.forEach((node) => {
    if (node instanceof HTMLElement && /^(P|DIV)$/.test(node.tagName)) {
      loose = null;
      out.push(readParagraph(node));
      return;
    }
    const wrapper = document.createElement("p");
    wrapper.append(node.cloneNode(true));
    const runs: PlanRun[] = [];
    readRuns(wrapper, {}, runs);
    if (!loose) {
      const rtl = getComputedStyle(host).direction === "rtl";
      loose = {
        type: "paragraph",
        align: rtl ? "right" : "left",
        ...(rtl && { rtl }),
        runs: [],
      };
      out.push(loose);
    }
    for (const run of runs) pushPlanRun(loose.runs!, run);
  });
  return out;
}

function readTable(table: HTMLTableElement): PlanBlock | null {
  const rows = [...table.rows]
    .map((row) =>
      [...row.cells].map((cell): PlanCell => ({
        ...(cell.colSpan > 1 && { span: cell.colSpan }),
        blocks: readParagraphs(cell),
      })),
    )
    .filter((row) => row.length);
  const widths = [...table.querySelectorAll("col")].map(
    (column) => parseFloat(column.style.width) || 1,
  );
  if (!rows.length || !widths.length) return null;
  return {
    type: "table",
    ...(table.dir === "rtl" && { rtl: true }),
    ...(table.dataset.borders && { borders: true }),
    widths,
    rows,
  };
}

function read(host: HTMLElement): PlanDocument {
  const blocks: PlanBlock[] = [];
  let group = document.createElement("div");
  group.dir = getComputedStyle(host).direction;
  const flush = () => {
    if (group.childNodes.length) blocks.push(...readParagraphs(group));
    group.replaceChildren();
  };
  host.childNodes.forEach((node) => {
    if (node instanceof HTMLHRElement) {
      flush();
      blocks.push({ type: "rule" });
    } else if (node instanceof HTMLTableElement) {
      flush();
      const table = readTable(node);
      if (table) blocks.push(table);
    } else if (node instanceof HTMLElement && /^(P|DIV)$/.test(node.tagName)) {
      flush();
      blocks.push(readParagraph(node));
    } else group.append(node.cloneNode(true));
  });
  flush();
  return { blocks };
}

/** A formatted treatment plan, as it was written or imported from Word. */
export function PlanDocumentView({ value }: { value: string }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (host.current) fill(host.current, value);
  }, [value]);
  return <div ref={host} className="plan-document" />;
}

/** Edits a formatted plan in place, keeping its lines, tables and alignment. */
export function PlanDocumentEditor({
  value,
  label,
  disabled,
  onChange,
}: {
  value: string;
  label: string;
  disabled: boolean;
  onChange: (value: string, text: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null),
    shown = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!host.current || shown.current === value) return;
    fill(host.current, value);
    shown.current = value;
  }, [value]);
  return (
    <div
      ref={host}
      className="plan-document plan-document-editor"
      role="textbox"
      aria-multiline="true"
      aria-label={label}
      aria-disabled={disabled}
      tabIndex={disabled ? -1 : 0}
      contentEditable={!disabled}
      suppressContentEditableWarning
      onPaste={(event) => {
        // Pasted pages bring foreign styles; keep their words only.
        event.preventDefault();
        document.execCommand(
          "insertText",
          false,
          event.clipboardData.getData("text/plain"),
        );
      }}
      onDrop={(event) => event.preventDefault()}
      onInput={(event) => {
        const next = read(event.currentTarget),
          json = JSON.stringify(next);
        shown.current = json;
        onChange(json, planDocumentText(next));
      }}
    />
  );
}

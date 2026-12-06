/**
 * Reads a Word (.docx) document in the browser, without uploading it, as a
 * formatted treatment plan: alignment, direction, bold/italic/underline, text
 * size, numbering, horizontal lines and tables. Pictures are not read.
 */
import {
  planDocumentText,
  pushPlanRun,
  type PlanBlock,
  type PlanCell,
  type PlanDocument,
  type PlanParagraph,
  type PlanRun,
  type PlanTable,
} from "../treatment-plans/plan-document";

export class DocxTextError extends Error {
  constructor(public code: "not_docx" | "unsupported" | "empty") {
    super(code);
  }
}

const maxDocumentXmlBytes = 20 * 1024 * 1024;

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Returns one uncompressed entry of a zip archive, or null when absent. */
async function zipEntry(
  bytes: Uint8Array,
  name: string,
): Promise<Uint8Array | null> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end-of-central-directory record sits in the last 64 KiB + 22 bytes.
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--)
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw new DocxTextError("not_docx");
  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (
      offset + 46 > bytes.length ||
      view.getUint32(offset, true) !== 0x02014b50
    )
      throw new DocxTextError("not_docx");
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const size = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const local = view.getUint32(offset + 42, true);
    const entryName = decoder.decode(
      bytes.subarray(offset + 46, offset + 46 + nameLength),
    );
    offset += 46 + nameLength + extraLength + commentLength;
    if (entryName !== name) continue;
    if (size > maxDocumentXmlBytes || local + 30 > bytes.length)
      throw new DocxTextError("unsupported");
    const start =
      local +
      30 +
      view.getUint16(local + 26, true) +
      view.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + compressedSize);
    if (method === 0) return data;
    if (method === 8) return inflateRaw(data);
    throw new DocxTextError("unsupported");
  }
  return null;
}

const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function decodeXml(text: string) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (match, entity: string) => {
    if (entity[0] === "#")
      return String.fromCodePoint(
        entity[1].toLowerCase() === "x"
          ? parseInt(entity.slice(2), 16)
          : parseInt(entity.slice(1), 10),
      );
    return entities[entity] ?? match;
  });
}

type Element = {
  name: string;
  attributes: Record<string, string>;
  children: (Element | string)[];
};

function parseXml(xml: string): Element {
  const root: Element = { name: "", attributes: {}, children: [] };
  const stack = [root];
  const tokens =
    /<!--[\s\S]*?-->|<[?!][^>]*>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  for (const [, closing, name, attributes, empty, text] of xml.matchAll(
    tokens,
  )) {
    const parent = stack[stack.length - 1];
    if (text !== undefined) parent.children.push(decodeXml(text));
    else if (closing) {
      if (stack.length > 1) stack.pop();
    } else if (name) {
      const element: Element = { name, attributes: {}, children: [] };
      for (const [, key, a, b] of attributes.matchAll(
        /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
      ))
        element.attributes[key] = decodeXml(a ?? b);
      parent.children.push(element);
      if (!empty) stack.push(element);
    }
  }
  return root;
}

const elements = (parent: Element | undefined, name?: string) =>
  (parent?.children || []).filter(
    (item): item is Element =>
      typeof item !== "string" && (!name || item.name === name),
  );
const child = (parent: Element | undefined, ...path: string[]) =>
  path.reduce<Element | undefined>((at, name) => elements(at, name)[0], parent);
const val = (element: Element | undefined) => element?.attributes["w:val"];
const toggle = (element: Element | undefined) =>
  element && !["0", "false", "off", "none"].includes(val(element) || "");

/** Later sources win, like Word's style inheritance. */
function property(sources: (Element | undefined)[], name: string) {
  for (let i = sources.length - 1; i >= 0; i--) {
    const found = child(sources[i], name);
    if (found) return found;
  }
  return undefined;
}

const millimetres = (twips: string | undefined) =>
  Math.round(((Number(twips) || 0) / 1440) * 254) / 10;

function letters(value: number, alphabet: string) {
  const symbols = [...alphabet];
  return symbols[(value - 1) % symbols.length].repeat(
    Math.ceil(value / symbols.length),
  );
}
function roman(value: number) {
  let out = "";
  for (const [size, text] of [
    [1000, "m"],
    [900, "cm"],
    [500, "d"],
    [400, "cd"],
    [100, "c"],
    [90, "xc"],
    [50, "l"],
    [40, "xl"],
    [10, "x"],
    [9, "ix"],
    [5, "v"],
    [4, "iv"],
    [1, "i"],
  ] as const)
    while (value >= size) {
      out += text;
      value -= size;
    }
  return out;
}
function listNumber(value: number, format: string | undefined) {
  const latin = "abcdefghijklmnopqrstuvwxyz";
  if (value < 1) return String(value);
  if (format === "lowerLetter") return letters(value, latin);
  if (format === "upperLetter") return letters(value, latin.toUpperCase());
  if (format === "lowerRoman") return roman(value);
  if (format === "upperRoman") return roman(value).toUpperCase();
  if (format === "arabicAlpha")
    return letters(value, "أبتثجحخدذرزسشصضطظعغفقكلمنهوي");
  if (format === "arabicAbjad")
    return letters(value, "أبجدهوزحطيكلمنسعفصقرشتثخذضظغ");
  return String(value);
}

/** Symbol-font characters live in a private area no text font can draw. */
const readable = (text: string) => text.replace(/[\ue000-\uf8ff]/g, "•");

export type DocxParts = {
  document: string;
  styles?: string;
  numbering?: string;
};

/** Converts WordprocessingML parts into a formatted plan. */
export function docxPlanDocument(parts: DocxParts): {
  document: PlanDocument;
  omitted: boolean;
} {
  const styleRoot = child(parseXml(parts.styles || ""), "w:styles");
  const numberRoot = child(parseXml(parts.numbering || ""), "w:numbering");
  const styles = new Map(
    elements(styleRoot, "w:style").map((style) => [
      style.attributes["w:styleId"],
      style,
    ]),
  );
  const normal = elements(styleRoot, "w:style").find(
    (style) =>
      style.attributes["w:type"] === "paragraph" &&
      toggle({
        ...style,
        attributes: { "w:val": style.attributes["w:default"] || "0" },
      }),
  );
  const defaults = child(styleRoot, "w:docDefaults");
  const styleChain = (id: string | undefined) => {
    const chain: Element[] = [];
    for (
      let style = id ? styles.get(id) : undefined;
      style && !chain.includes(style);
      style = styles.get(val(child(style, "w:basedOn")) || "")
    )
      chain.unshift(style);
    return chain;
  };
  const baseRuns = [
    child(defaults, "w:rPrDefault", "w:rPr"),
    child(normal, "w:rPr"),
  ];
  const baseSize = {
    "w:sz": Number(val(property(baseRuns, "w:sz"))) || 20,
    "w:szCs": Number(val(property(baseRuns, "w:szCs"))) || 20,
  };
  let omitted = false;
  const counters = new Map<string, number[]>();

  function listLevel(properties: (Element | undefined)[]) {
    const number = property(properties, "w:numPr");
    const id = val(child(number, "w:numId"));
    if (!id || id === "0") return undefined;
    const level = Number(val(child(number, "w:ilvl"))) || 0;
    const instance = elements(numberRoot, "w:num").find(
      (item) => item.attributes["w:numId"] === id,
    );
    const abstract = elements(numberRoot, "w:abstractNum").find(
      (item) =>
        item.attributes["w:abstractNumId"] ===
        val(child(instance, "w:abstractNumId")),
    );
    const definition = (at: number) =>
      elements(abstract, "w:lvl").find(
        (item) => Number(item.attributes["w:ilvl"]) === at,
      );
    const start = (at: number) => {
      const override = elements(instance, "w:lvlOverride").find(
        (item) => Number(item.attributes["w:ilvl"]) === at,
      );
      return Number(
        val(child(override, "w:startOverride")) ??
          val(child(definition(at), "w:start")) ??
          1,
      );
    };
    const counts = counters.get(id) || [];
    counters.set(id, counts);
    counts[level] = (counts[level] ?? start(level) - 1) + 1;
    counts.length = level + 1;
    const current = definition(level);
    const text =
      val(child(current, "w:numFmt")) === "none"
        ? ""
        : (val(child(current, "w:lvlText")) ?? "•").replace(
            /%(\d)/g,
            (_, digit) =>
              listNumber(
                counts[digit - 1] ?? start(digit - 1),
                val(child(definition(digit - 1), "w:numFmt")),
              ),
          );
    return { text: readable(text), properties: child(current, "w:pPr") };
  }

  function paragraph(element: Element): PlanParagraph {
    const direct = child(element, "w:pPr");
    const chain = styleChain(
      val(child(direct, "w:pStyle")) || normal?.attributes["w:styleId"],
    );
    const inherited = [
      child(defaults, "w:pPrDefault", "w:pPr"),
      ...chain.map((style) => child(style, "w:pPr")),
    ];
    const list = listLevel([...inherited, direct]);
    const properties = [...inherited, list?.properties, direct];
    const rtl = !!toggle(property(properties, "w:bidi"));
    // In a right-to-left paragraph Word stores the reading side as "left".
    const justify = val(property(properties, "w:jc")) || "start";
    const end = justify === "right" || justify === "end";
    const runs: PlanRun[] = [];
    if (list?.text) pushPlanRun(runs, { text: list.text + " " });
    const styleRuns = [
      child(defaults, "w:rPrDefault", "w:rPr"),
      ...chain.map((style) => child(style, "w:rPr")),
    ];
    const walk = (parent: Element) => {
      for (const item of elements(parent)) {
        if (item.name === "w:r") {
          const own = child(item, "w:rPr");
          const sources = [
            ...styleRuns,
            ...styleChain(val(child(own, "w:rStyle"))).map((style) =>
              child(style, "w:rPr"),
            ),
            own,
          ];
          if (toggle(property(sources, "w:vanish"))) continue;
          const complex = !!toggle(property(sources, "w:rtl"));
          const sizeName = complex ? "w:szCs" : "w:sz";
          const size = Number(val(property(sources, sizeName)));
          const format: Omit<PlanRun, "text"> = {};
          if (toggle(property(sources, complex ? "w:bCs" : "w:b")))
            format.bold = true;
          if (toggle(property(sources, complex ? "w:iCs" : "w:i")))
            format.italic = true;
          if (toggle(property(sources, "w:u"))) format.underline = true;
          if (size && size !== baseSize[sizeName])
            format.fontSize = Math.min(40, Math.max(6, size / 2));
          for (const part of elements(item)) {
            let text = "";
            if (part.name === "w:t") text = readable(part.children.join(""));
            else if (part.name === "w:tab") text = "\t";
            else if (part.name === "w:cr") text = "\n";
            else if (part.name === "w:br")
              text = part.attributes["w:type"] === "page" ? "" : "\n";
            else if (part.name === "w:noBreakHyphen") text = "-";
            else if (part.name === "w:sym") text = "•";
            else if (
              [
                "w:drawing",
                "w:pict",
                "w:object",
                "mc:AlternateContent",
              ].includes(part.name)
            )
              omitted = true;
            pushPlanRun(runs, { text, ...format });
          }
        } else if (
          !["w:pPr", "w:del", "w:moveFrom", "w:sdtPr", "w:sdtEndPr"].includes(
            item.name,
          )
        )
          walk(item);
      }
    };
    walk(element);
    const indentation = property(properties, "w:ind")?.attributes;
    const indent = Math.min(
      60,
      Math.max(
        0,
        millimetres(indentation?.["w:start"] ?? indentation?.["w:left"]),
      ),
    );
    return {
      type: "paragraph",
      align: justify === "center" ? "center" : rtl !== end ? "right" : "left",
      ...(rtl && { rtl }),
      ...(indent && { indent }),
      runs,
    };
  }

  /** Unwraps content controls and tracked insertions around blocks. */
  const contents = (parent: Element): Element[] =>
    elements(parent).flatMap((item) =>
      ["w:sdt", "w:sdtContent", "w:ins", "w:customXml"].includes(item.name)
        ? contents(item)
        : [item],
    );

  function table(element: Element): PlanTable | null {
    const rows: PlanCell[][] = [];
    const properties = child(element, "w:tblPr");
    const cellParagraphs = (cell: Element): PlanParagraph[] =>
      contents(cell).flatMap((item) =>
        item.name === "w:p"
          ? [paragraph(item)]
          : ["w:tbl", "w:tr", "w:tc"].includes(item.name)
            ? cellParagraphs(item)
            : [],
      );
    for (const row of contents(element).filter((r) => r.name === "w:tr")) {
      const cells: PlanCell[] = contents(row)
        .filter((cell) => cell.name === "w:tc")
        .map((cell) => {
          const span = Number(val(child(cell, "w:tcPr", "w:gridSpan"))) || 1;
          return { ...(span > 1 && { span }), blocks: cellParagraphs(cell) };
        });
      if (cells.length) rows.push(cells);
    }
    const columns = Math.max(
      0,
      ...rows.map((row) => row.reduce((n, cell) => n + (cell.span || 1), 0)),
    );
    if (!columns) return null;
    if (columns > 20 || rows.length > 500)
      throw new DocxTextError("unsupported");
    const grid = elements(child(element, "w:tblGrid"), "w:gridCol").map(
      (column) => Number(column.attributes["w:w"]) || 1,
    );
    const borders = [
      ...styleChain(val(child(properties, "w:tblStyle"))).map((style) =>
        child(style, "w:tblPr"),
      ),
      properties,
    ];
    return {
      type: "table",
      ...(toggle(child(properties, "w:bidiVisual")) && { rtl: true }),
      ...(elements(property(borders, "w:tblBorders")).some(
        (edge) => !["none", "nil"].includes(val(edge) || "none"),
      ) && { borders: true }),
      widths: Array.from({ length: columns }, (_, i) => grid[i] || 1),
      rows,
    };
  }

  const body = child(parseXml(parts.document), "w:document", "w:body");
  const items = body ? contents(body) : [];
  const border = (item: Element | undefined) =>
    item?.name === "w:p" ? child(item, "w:pPr", "w:pBdr") : undefined;
  const line = (item: Element | undefined, side: string) => {
    const edge = child(border(item), side);
    return !!edge && !["none", "nil"].includes(val(edge) || "none");
  };
  const blocks: PlanBlock[] = [];
  items.forEach((item, index) => {
    if (item.name === "w:p") {
      // Neighbouring paragraphs with the same border share one outline.
      const same = (other: Element | undefined) =>
        JSON.stringify(border(item)) === JSON.stringify(border(other));
      if (line(item, "w:top") && !same(items[index - 1]))
        blocks.push({ type: "rule" });
      blocks.push(paragraph(item));
      if (line(item, "w:bottom") && !same(items[index + 1]))
        blocks.push({ type: "rule" });
    } else if (item.name === "w:tbl") {
      const value = table(item);
      if (value) blocks.push(value);
    }
  });
  return { document: { blocks }, omitted };
}

/** Reads a .docx file as a formatted plan and the same words as plain text. */
export async function readDocx(file: Blob) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b)
    throw new DocxTextError("not_docx");
  const read = async (name: string) => {
    const entry = await zipEntry(bytes, name);
    return entry ? new TextDecoder().decode(entry) : undefined;
  };
  const main = await read("word/document.xml");
  if (!main) throw new DocxTextError("not_docx");
  const { document, omitted } = docxPlanDocument({
    document: main,
    styles: await read("word/styles.xml"),
    numbering: await read("word/numbering.xml"),
  });
  const text = planDocumentText(document);
  if (!text) throw new DocxTextError("empty");
  return { document, text, omitted };
}

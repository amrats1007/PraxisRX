/**
 * Reads the plain text of a Word (.docx) document in the browser, without
 * uploading it. A .docx file is a zip archive whose body lives in
 * word/document.xml; paragraphs become lines, tabs and line breaks are kept,
 * and list items are prefixed with a bullet so the plan keeps its structure.
 */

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

/** Converts WordprocessingML body XML into plain text lines. */
export function documentXmlText(xml: string): string {
  const body = xml.match(/<w:body[\s>][\s\S]*<\/w:body>/)?.[0] ?? xml;
  const lines: string[] = [];
  let line = "";
  let listItem = false;
  let inText = false;
  // <w:tab/> inside <w:tabs> defines tab stops; it is not a tab character.
  let inTabStops = false;
  const tags = /<(\/?)(w:[A-Za-z]+)([^>]*?)(\/?)>|([^<]+)/g;
  for (const match of body.matchAll(tags)) {
    const [, closing, tag, , selfClosing, text] = match;
    if (text !== undefined) {
      if (inText) line += decodeXml(text);
      continue;
    }
    if (tag === "w:t") inText = !closing && !selfClosing;
    else if (tag === "w:numPr" && !closing) listItem = true;
    else if (tag === "w:tabs") inTabStops = !closing && !selfClosing;
    else if (tag === "w:tab" && !closing && !inTabStops) line += "\t";
    else if ((tag === "w:br" || tag === "w:cr") && !closing) line += "\n";
    else if (tag === "w:p" && !closing && !selfClosing) {
      line = "";
      listItem = false;
    } else if (tag === "w:p" && (closing || selfClosing)) {
      const value = line.replace(/[ \t]+$/gm, "");
      lines.push(listItem && value.trim() ? `• ${value}` : value);
      line = "";
      listItem = false;
    }
  }
  // Collapse runs of blank paragraphs left by Word spacing.
  return lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Extracts the text of a .docx file's main document. */
export async function docxText(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b)
    throw new DocxTextError("not_docx");
  const xml = await zipEntry(bytes, "word/document.xml");
  if (!xml) throw new DocxTextError("not_docx");
  const text = documentXmlText(new TextDecoder().decode(xml));
  if (!text) throw new DocxTextError("empty");
  return text;
}

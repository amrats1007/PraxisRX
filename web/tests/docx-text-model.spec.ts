import { expect, test } from "@playwright/test";
import { deflateRawSync } from "node:zlib";
import { DocxTextError, docxPlanDocument, readDocx } from "../src/shared/docx-text";

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (data: Buffer) => {
  let c = 0xffffffff;
  for (const byte of data) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** Builds a minimal zip archive like Word writes (deflate or stored). */
function zip(entries: Record<string, string>, deflate = true) {
  const locals: Buffer[] = [],
    centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(entries)) {
    const raw = Buffer.from(content, "utf8"),
      data = deflate ? deflateRawSync(raw) : raw,
      nameBytes = Buffer.from(name, "utf8");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(crc32(raw), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(deflate ? 8 : 0, 10);
    central.writeUInt32LE(crc32(raw), 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    centrals.push(central, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Blob([Buffer.concat([...locals, directory, end])]);
}

const w =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const line = '<w:pBdr><w:bottom w:val="single" w:sz="6"/></w:pBdr>';
const documentXml = `<?xml version="1.0"?><w:document ${w}><w:body>
<w:p><w:pPr>${line}<w:jc w:val="center"/></w:pPr></w:p>
<w:p><w:pPr><w:pStyle w:val="Title"/><w:bidi/><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr><w:r><w:rPr><w:rtl/></w:rPr><w:t>خطة العلاج</w:t></w:r></w:p>
<w:p/><w:p/><w:p/>
<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t xml:space="preserve">Rest </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>3 days</w:t></w:r></w:p>
<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>5 ml &amp; fluids</w:t><w:br/><w:t>daily</w:t><w:instrText>PAGE</w:instrText><w:delText>removed</w:delText></w:r></w:p>
<w:tbl><w:tblPr><w:bidiVisual/><w:tblStyle w:val="Grid"/></w:tblPr><w:tblGrid><w:gridCol w:w="100"/><w:gridCol w:w="200"/></w:tblGrid><w:tr><w:tc><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc><w:tc><w:p/></w:tc></w:tr></w:tbl>
<w:sectPr/></w:body></w:document>`;
const stylesXml = `<w:styles ${w}><w:style w:type="paragraph" w:styleId="Title"><w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:bCs/><w:szCs w:val="36"/></w:rPr></w:style><w:style w:type="table" w:styleId="Grid"><w:tblPr><w:tblBorders><w:top w:val="single"/></w:tblBorders></w:tblPr></w:style></w:styles>`;
const numberingXml = `<w:numbering ${w}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:pPr><w:ind w:left="1440"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;

const blank = { type: "paragraph", align: "left", runs: [] };
const expected = [
  { type: "paragraph", align: "center", runs: [] },
  { type: "rule" },
  {
    type: "paragraph",
    align: "center",
    rtl: true,
    runs: [{ text: "خطة العلاج", bold: true, fontSize: 18 }],
  },
  blank,
  blank,
  blank,
  {
    type: "paragraph",
    align: "left",
    indent: 25.4,
    runs: [{ text: "1. Rest " }, { text: "3 days", bold: true }],
  },
  {
    type: "paragraph",
    align: "left",
    indent: 25.4,
    runs: [{ text: "2. 5 ml & fluids\ndaily" }],
  },
  {
    type: "table",
    rtl: true,
    borders: true,
    widths: [100, 200],
    rows: [
      [
        {
          blocks: [{ type: "paragraph", align: "left", runs: [{ text: "A" }] }],
        },
        { blocks: [blank] },
      ],
    ],
  },
];

test("Word alignment, lines, numbering, styles and tables are kept", () => {
  expect(
    docxPlanDocument({
      document: documentXml,
      styles: stylesXml,
      numbering: numberingXml,
    }),
  ).toEqual({ document: { blocks: expected }, omitted: false });
});

test("a compressed or stored .docx archive is read", async () => {
  for (const deflate of [true, false]) {
    const result = await readDocx(
      zip(
        {
          "word/document.xml": documentXml,
          "word/styles.xml": stylesXml,
          "word/numbering.xml": numberingXml,
        },
        deflate,
      ),
    );
    expect(result.document.blocks).toEqual(expected);
    expect(result.text).toBe(
      "خطة العلاج\n\n\n\n1. Rest 3 days\n2. 5 ml & fluids\ndaily\nA",
    );
  }
});

test("non-Word and empty documents are rejected with a reason", async () => {
  await expect(readDocx(new Blob(["plain text, not a zip"]))).rejects.toEqual(
    new DocxTextError("not_docx"),
  );
  await expect(readDocx(zip({ "xl/workbook.xml": "<x/>" }))).rejects.toEqual(
    new DocxTextError("not_docx"),
  );
  await expect(
    readDocx(
      zip({
        "word/document.xml": "<w:document><w:body><w:p/></w:body></w:document>",
      }),
    ),
  ).rejects.toEqual(new DocxTextError("empty"));
});

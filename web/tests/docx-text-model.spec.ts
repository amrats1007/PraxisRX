import { expect, test } from "@playwright/test";
import { deflateRawSync } from "node:zlib";
import { DocxTextError, docxText, documentXmlText } from "../src/docx-text";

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

const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr><w:r><w:t>خطة العلاج</w:t></w:r></w:p>
<w:p/>
<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t xml:space="preserve">راحة تامة </w:t></w:r><w:r><w:t>لمدة 3 أيام</w:t></w:r></w:p>
<w:p><w:r><w:t>Paracetamol</w:t><w:tab/><w:t>5 ml &amp; fluids</w:t><w:br/><w:t>every 6 hours</w:t></w:r></w:p>
<w:p/><w:p/><w:p/>
<w:p><w:r><w:instrText>PAGE</w:instrText><w:delText>removed</w:delText><w:t>متابعة بعد أسبوع</w:t></w:r></w:p>
<w:sectPr/></w:body></w:document>`;

const expected =
  "خطة العلاج\n\n• راحة تامة لمدة 3 أيام\nParacetamol\t5 ml & fluids\nevery 6 hours\n\nمتابعة بعد أسبوع";

test("Word paragraphs, lists, tabs and breaks become plan lines", () => {
  expect(documentXmlText(documentXml)).toBe(expected);
});

test("text is read from a compressed or stored .docx archive", async () => {
  for (const deflate of [true, false])
    expect(
      await docxText(
        zip(
          {
            "[Content_Types].xml": "<Types/>",
            "word/document.xml": documentXml,
          },
          deflate,
        ),
      ),
    ).toBe(expected);
});

test("non-Word and empty documents are rejected with a reason", async () => {
  await expect(docxText(new Blob(["plain text, not a zip"]))).rejects.toEqual(
    new DocxTextError("not_docx"),
  );
  await expect(docxText(zip({ "xl/workbook.xml": "<x/>" }))).rejects.toEqual(
    new DocxTextError("not_docx"),
  );
  await expect(
    docxText(
      zip({
        "word/document.xml": "<w:document><w:body><w:p/></w:body></w:document>",
      }),
    ),
  ).rejects.toEqual(new DocxTextError("empty"));
});

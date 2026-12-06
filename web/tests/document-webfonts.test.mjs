import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";

test("all preview font containers match verified source/output hashes and CSS uses only their WOFF2 files", async () => {
  const root = resolve("..");
  const manifest = JSON.parse(
    await readFile(
      resolve(root, "web/src/assets/document-fonts/manifest.json"),
      "utf8",
    ),
  );
  assert.equal(manifest.version, 1);
  assert.equal(manifest.fonts.length, 7);
  const css = await readFile(
    resolve(root, "web/src/prescriptions/prescription-fonts.css"),
    "utf8",
  );
  assert.doesNotMatch(css, /truetype|\.ttf|https?:/i);
  const urls = [...css.matchAll(/url\("([^"]+)"\)/g)].map((match) => match[1]);
  assert.equal(urls.length, manifest.fonts.length);
  for (const font of manifest.fonts) {
    assert.ok(css.includes(`font-family: "${font.family}"`));
    const output = await readFile(resolve(root, font.output));
    const source = await readFile(resolve(root, font.source));
    const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
    assert.equal(
      hash(source),
      font.sourceSha256,
      `${font.family}: original font changed; regenerate and verify its tables`,
    );
    assert.equal(
      hash(output),
      font.outputSha256,
      `${font.family}: browser container changed`,
    );
    assert.equal(output.subarray(0, 4).toString("ascii"), "wOF2");
    assert.ok(
      urls.some(
        (url) => resolve(root, "web/src/prescriptions", url) === resolve(root, font.output),
      ),
    );
  }
});

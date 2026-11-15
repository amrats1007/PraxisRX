import { test } from "node:test";
import assert from "node:assert/strict";
import {
  initialFiles,
  inspectBuild,
  violations,
} from "./check-performance.mjs";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("document-preview fonts have explicit budgets without hiding interface or total font costs", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "praxis-font-budget-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "assets"));
  await mkdir(join(root, ".vite"));
  const files = {
    "main.js": 1,
    "interface.woff2": 20,
    "preview.woff2": 30,
    "unknown.woff2": 10,
  };
  for (const [file, bytes] of Object.entries(files))
    await writeFile(join(root, "assets", file), Buffer.alloc(bytes));
  await writeFile(
    join(root, ".vite/manifest.json"),
    JSON.stringify({
      "index.html": { isEntry: true, file: "assets/main.js" },
      "src/assets/document-fonts/Preview.woff2": {
        file: "assets/preview.woff2",
      },
    }),
  );
  await writeFile(
    join(root, "shell-assets.json"),
    JSON.stringify(Object.keys(files).map((file) => "/assets/" + file)),
  );
  const report = await inspectBuild(root);
  assert.equal(report.metrics.fontBytes, 60);
  assert.equal(report.metrics.fontFiles, 3);
  assert.equal(report.metrics.interfaceFontBytes, 30);
  assert.equal(report.metrics.interfaceFontFiles, 2);
  assert.equal(report.metrics.documentFontBytes, 30);
  assert.equal(report.metrics.documentFontFiles, 1);
  assert.equal(violations(report, { interfaceFontBytes: 29 }).length, 1);
  assert.equal(violations(report, { documentFontBytes: 29 }).length, 1);
  assert.equal(violations(report, { fontBytes: 59 }).length, 1);
});

test("initial budget includes shared static imports and CSS once, excluding lazy routes", () => {
  assert.deepEqual(
    [
      ...initialFiles({
        entry: {
          isEntry: true,
          file: "entry.js",
          css: ["base.css"],
          imports: ["shared", "other"],
          dynamicImports: ["settings"],
        },
        shared: { file: "shared.js", css: ["base.css"] },
        other: { file: "other.js", imports: ["shared"] },
        settings: { file: "settings.js", css: ["settings.css"] },
      }),
    ],
    ["entry.js", "base.css", "shared.js", "other.js"],
  );
});
test("budget failures and missing metrics fail closed", () => {
  assert.equal(
    violations(
      { metrics: {}, assets: [], catalogueProblems: ["absent deferred CSS"] },
      {},
    ).length,
    1,
  );
  assert.equal(
    violations({ metrics: { size: 10 }, assets: [] }, { size: 10 }).length,
    0,
  );
  assert.equal(
    violations({ metrics: { size: 11 }, assets: [] }, { size: 10 }).length,
    1,
  );
  assert.equal(violations({ metrics: {}, assets: [] }, { size: 10 }).length, 1);
  assert.throws(() => initialFiles({}), /no entry/);
  assert.throws(
    () =>
      initialFiles({
        entry: { isEntry: true, file: "entry.js", imports: ["missing"] },
      }),
    /Missing/,
  );
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { initialFiles, violations } from "./check-performance.mjs";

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

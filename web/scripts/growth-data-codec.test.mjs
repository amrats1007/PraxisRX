import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { packGrowthData, unpackGrowthData } from "../src/growth/growth-data-codec.mjs";

for (const name of ["growth-reference-data", "growth-score-data"]) {
  test(`${name} is smaller to transfer and decodes every source value exactly`, () => {
    const source = JSON.parse(
      readFileSync(new URL(`../src/growth/${name}.json`, import.meta.url), "utf8"),
    );
    const packed = packGrowthData(source);
    const gzipBytes = (value) => gzipSync(JSON.stringify(value)).length;
    assert.deepEqual(unpackGrowthData(packed), source);
    assert.ok(gzipBytes(packed) < gzipBytes(source) * 0.8);
  });
}

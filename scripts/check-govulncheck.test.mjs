import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const config = {
  config: {
    protocol_version: "v1.0.0",
    scanner_name: "govulncheck",
    scan_level: "symbol",
    scan_mode: "source",
  },
};
const sbom = {
  SBOM: {
    modules: [{ path: "example.test/clinic" }],
    roots: ["example.test/clinic"],
  },
};
const finding = (id, frame) => ({
  finding: {
    osv: id,
    trace: [{ module: "example.test/dependency", ...frame }],
  },
});
const stream = (...messages) =>
  messages.map((value) => JSON.stringify(value, null, 2)).join("\n");
async function fixture(t, bytes) {
  const root = await mkdtemp(join(tmpdir(), "praxis-govulncheck-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, "scan.json");
  await writeFile(path, bytes);
  return (scannerExit = "0") =>
    spawnSync(
      process.execPath,
      [
        resolve("scripts/check-govulncheck.mjs"),
        path,
        "--scanner-exit-code",
        scannerExit,
      ],
      { encoding: "utf8" },
    );
}

test("reachable JSON finding fails even when analyzer exits zero", async (t) => {
  const run = await fixture(
    t,
    stream(
      config,
      sbom,
      finding("GO-TEST-1", {
        package: "example.test/dependency",
        function: "Danger",
        receiver: "Type",
      }),
    ),
  );
  const result = run();
  assert.equal(result.status, 3, result.stderr);
  const summary = JSON.parse(result.stdout);
  assert.equal(summary.status, "reachable_findings");
  assert.equal(summary.reachableAdvisories, 1);
  assert.equal(summary.findings[0].osv, "GO-TEST-1");
});

test("module/package findings remain counted without being called reachable", async (t) => {
  const run = await fixture(
    t,
    stream(
      config,
      sbom,
      finding("GO-TEST-1", {}),
      finding("GO-TEST-2", { package: "example.test/dependency" }),
    ),
  );
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const summary = JSON.parse(result.stdout);
  assert.equal(summary.reachableAdvisories, 0);
  assert.equal(summary.nonReachableAdvisories, 2);
  assert.equal(summary.findingMessages, 2);
  assert.equal(summary.status, "no_reachable_findings");
});

test("valid no-finding stream needs no optional progress messages", async (t) => {
  const run = await fixture(t, "\ufeff" + stream(config, sbom));
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).findingMessages, 0);
});

test("unique advisory counts preserve repeated module, package and symbol messages", async (t) => {
  const run = await fixture(
    t,
    stream(
      config,
      sbom,
      finding("GO-TEST-1", {}),
      finding("GO-TEST-1", { function: "Danger" }),
      finding("GO-TEST-1", { function: "Other" }),
    ),
  );
  const result = run();
  assert.equal(result.status, 3, result.stderr);
  const summary = JSON.parse(result.stdout);
  assert.equal(summary.advisories, 1);
  assert.equal(summary.reachableAdvisories, 1);
  assert.equal(summary.nonReachableAdvisories, 0);
  assert.equal(summary.reachableFindingMessages, 2);
});

test("empty, truncated, missing, wrong-level and malformed streams fail closed", async (t) => {
  for (const bytes of [
    "",
    " ",
    stream(config),
    stream(sbom),
    stream(config, sbom) + '\n{"finding":',
    stream(config, sbom) + "junk",
    "[]",
    stream(config, sbom, { error: { message: "analyzer failed" } }),
    stream({ config: { ...config.config, scan_level: "module" } }, sbom),
    stream(config, { SBOM: {} }),
    stream(config, sbom, { finding: { osv: "GO-TEST-1", trace: [] } }),
    stream(config, sbom, finding("GO-TEST-1", { function: 0 })),
  ]) {
    const run = await fixture(t, bytes);
    const result = run();
    assert.equal(result.status, 1, bytes);
    assert.match(result.stderr, /Govulncheck result rejected:/);
  }
});

test("analyzer nonzero never becomes a clean scan", async (t) => {
  const run = await fixture(t, stream(config, sbom));
  const result = run("2");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /scanner exited 2/);
});

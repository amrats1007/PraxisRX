import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

const script = resolve("scripts/build-evidence.mjs");
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "praxis-evidence-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "web"), { recursive: true });
  await mkdir(join(root, "internal/documents/fonts"), { recursive: true });
  await mkdir(join(root, "web/src/assets/document-fonts"), { recursive: true });
  await writeFile(
    join(root, "web/src/assets/document-fonts/Fixture.woff2"),
    "wOF2fixture",
  );
  await writeFile(
    join(root, "go.mod"),
    "module example.test/clinic\n\ngo 1.27.1\n",
  );
  await writeFile(join(root, "go.sum"), "example.test/mod v1.0.0 h1:fixture\n");
  await writeFile(
    join(root, "web/package-lock.json"),
    JSON.stringify({
      packages: {
        "": { name: "clinic-web", version: "1.0.0" },
        "node_modules/runtime": { version: "2.0.0", license: "MIT" },
        "node_modules/devtool": { version: "3.0.0", dev: true },
      },
    }),
  );
  await writeFile(
    join(root, "modules.json"),
    JSON.stringify([
      { Path: "example.test/clinic", Main: true },
      { Path: "example.test/mod", Version: "v1.0.0", Sum: "h1:fixture" },
    ]),
  );
  await writeFile(
    join(root, "internal/documents/fonts/Fixture-OFL.txt"),
    "SIL OPEN FONT LICENSE Version 1.1\n",
  );
  await writeFile(join(root, "app.exe"), "fixture artifact bytes");
  const run = (...args) =>
    spawnSync(
      process.execPath,
      [
        script,
        "--root",
        root,
        "--output",
        join(root, "evidence"),
        "--go-modules",
        join(root, "modules.json"),
        ...args,
      ],
      { encoding: "utf8" },
    );
  return {
    root,
    run,
    json: async (name) =>
      JSON.parse(await readFile(join(root, "evidence", name), "utf8")),
  };
}

test("evidence hashes exact inputs and keeps graph scope and unknown licenses explicit", async (t) => {
  const f = await fixture(t);
  const run = f.run("--artifact", join(f.root, "app.exe"));
  assert.equal(run.status, 0, run.stderr);
  const evidence = await f.json("evidence.json");
  assert.equal(
    evidence.artifact.sha256,
    createHash("sha256").update("fixture artifact bytes").digest("hex"),
  );
  assert.equal(evidence.source.status, "unavailable");
  assert.equal(evidence.checkStatus, "not_run");
  assert.equal(
    evidence.inputs.find((item) => item.path === "go.mod").sha256,
    createHash("sha256")
      .update("module example.test/clinic\n\ngo 1.27.1\n")
      .digest("hex"),
  );
  const sbom = await f.json("sbom.cdx.json");
  assert.equal(sbom.bomFormat, "CycloneDX");
  assert.equal(sbom.specVersion, "1.6");
  assert.ok(
    sbom.components.some(
      (item) =>
        item["bom-ref"] === "file:web/src/assets/document-fonts/Fixture.woff2",
    ),
  );
  const dev = sbom.components.find((item) => item.name === "devtool");
  assert.equal(dev.scope, "excluded");
  assert.ok(
    dev.properties.some(
      (item) =>
        item.name === "praxisrx:inventory-scope" &&
        item.value === "npm-lock-build-graph",
    ),
  );
  const licenses = await f.json("licenses.json");
  assert.equal(
    licenses.components.find((item) => item.name === "example.test/mod").status,
    "unresolved",
  );
  assert.equal(
    licenses.components.find((item) => item.name === "runtime").declaration,
    "MIT",
  );
  assert.equal(
    licenses.notices[0].path,
    "internal/documents/fonts/Fixture-OFL.txt",
  );
});

test("failed or unrun supplied checks produce evidence and a failing exit status", async (t) => {
  const f = await fixture(t);
  await writeFile(
    join(f.root, "checks.json"),
    JSON.stringify([
      { id: "build", status: "passed" },
      { id: "security", status: "failed" },
      { id: "browser", status: "not_run" },
    ]),
  );
  const run = f.run("--checks", join(f.root, "checks.json"));
  assert.equal(run.status, 1, run.stderr);
  const evidence = await f.json("evidence.json");
  assert.equal(evidence.checkStatus, "failed");
  assert.equal(
    evidence.checks.find((item) => item.id === "browser").status,
    "not_run",
  );
  assert.equal(evidence.artifact.status, "not_supplied");
});

test("missing explicitly supplied artifacts fail rather than fabricate successful provenance", async (t) => {
  const f = await fixture(t);
  const run = f.run("--artifact", join(f.root, "missing.exe"));
  assert.equal(run.status, 1);
  assert.match(run.stderr, /missing|ENOENT/i);
});

test("source evidence retains committed identity and reports subsequent edits as dirty", async (t) => {
  const f = await fixture(t);
  const git = (...args) => {
    const run = spawnSync("git", ["-C", f.root, ...args], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout.trim();
  };
  await writeFile(join(f.root, ".gitignore"), "evidence/\n");
  git("init", "-q");
  git("add", "--all");
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "commit",
    "--no-gpg-sign",
    "-qm",
    "fixture",
  );
  const commit = git("rev-parse", "HEAD");
  const clean = f.run();
  assert.equal(clean.status, 0, clean.stderr);
  assert.equal((await f.json("evidence.json")).source.dirty, false);
  await writeFile(
    join(f.root, "go.mod"),
    "module example.test/clinic\n\ngo 1.27.1\n// draft change\n",
  );
  const run = f.run();
  assert.equal(run.status, 0, run.stderr);
  const evidence = await f.json("evidence.json");
  assert.equal(evidence.source.status, "available");
  assert.equal(evidence.source.commit, commit);
  assert.equal(evidence.source.dirty, true);
  assert.ok(evidence.source.changes.some((item) => item.includes("go.mod")));
});

import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { resolve, relative, join, basename } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const slash = (value) => value.replaceAll("\\", "/");
const json = (bytes) => JSON.parse(String(bytes).replace(/^\ufeff/, ""));

// go list emits a sequence of JSON objects, not one JSON array. Nested Replace
// and quoted braces must not split an object early.
function moduleObjects(text) {
  if (text.trimStart().startsWith("[")) return json(text);
  const objects = [];
  let depth = 0,
    quoted = false,
    escaped = false,
    start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') quoted = false;
      continue;
    }
    if (c === '"') {
      quoted = true;
      continue;
    }
    if (c === "{") {
      if (depth === 0) start = i;
      depth++;
    }
    if (c === "}") {
      depth--;
      if (depth === 0) objects.push(json(text.slice(start, i + 1)));
    }
  }
  if (depth !== 0 || quoted || objects.length === 0)
    throw new Error("Invalid go list module JSON");
  return objects;
}

async function exists(path) {
  try {
    return await readFile(path);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function notices(directory, root) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  const output = [];
  for (const entry of entries) {
    if (!entry.isFile() || !/(?:license|copying|notice|ofl)/i.test(entry.name))
      continue;
    const path = join(directory, entry.name),
      bytes = await readFile(path);
    output.push({ path: slash(relative(root, path)), sha256: sha256(bytes) });
  }
  return output.sort((a, b) => a.path.localeCompare(b.path));
}

function gitSource(root) {
  try {
    const run = (...args) =>
      execFileSync("git", ["-C", root, ...args], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }).trim();
    const commit = run("rev-parse", "HEAD");
    const changes = run("status", "--porcelain=v1", "--untracked-files=normal")
      .split(/\r?\n/)
      .filter(Boolean);
    return { status: "available", commit, dirty: changes.length > 0, changes };
  } catch {
    return { status: "unavailable", commit: null, dirty: null };
  }
}

const property = (name, value) => ({
  name: `praxisrx:${name}`,
  value: String(value),
});
const declaredLicense = (declaration) =>
  declaration ? [{ license: { name: declaration } }] : [];

export async function buildEvidence({
  root,
  output,
  artifact,
  goModules,
  checks,
}) {
  root = resolve(root);
  output = resolve(output);
  const generatedAt = new Date().toISOString();
  const source = gitSource(root);
  const inputs = [];
  for (const path of ["go.mod", "go.sum", "web/package-lock.json"]) {
    const bytes = await readFile(join(root, path));
    inputs.push({ path, sha256: sha256(bytes) });
  }
  const lock = json(await readFile(join(root, "web/package-lock.json")));
  if (!lock.packages || typeof lock.packages !== "object")
    throw new Error("npm lockfile packages are required");
  const rawModules = goModules
    ? await readFile(resolve(goModules), "utf8")
    : execFileSync("go", ["list", "-m", "-json", "all"], {
        cwd: root,
        encoding: "utf8",
        maxBuffer: 32 * 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
      });
  const modules = moduleObjects(rawModules);
  const components = [],
    licenseComponents = [];
  for (const item of modules) {
    if (item.Error)
      throw new Error(
        `Go module graph incomplete: ${item.Path}: ${item.Error.Err}`,
      );
    if (item.Main) continue;
    if (!item.Path || !item.Version)
      throw new Error("Go module identity/version missing");
    const effective = item.Replace || item;
    const name = effective.Path || item.Path,
      version = effective.Version || item.Version;
    const ref = `golang:${item.Path}@${item.Version}`;
    const moduleNotices = effective.Dir
      ? await notices(effective.Dir, effective.Dir)
      : [];
    components.push({
      type: "library",
      "bom-ref": ref,
      name,
      version,
      purl: `pkg:golang/${name}@${version}`,
      scope: "required",
      properties: [
        property("inventory-scope", "go-selected-module-build-graph"),
        property("declared-module", item.Path),
        property("module-sum", effective.Sum || "unavailable"),
        ...(item.Replace
          ? [
              property(
                "replacement",
                `${effective.Path}@${effective.Version || "local"}`,
              ),
            ]
          : []),
      ],
    });
    licenseComponents.push({
      ref,
      name,
      version,
      ecosystem: "golang",
      status: "unresolved",
      declaration: null,
      notices: moduleNotices,
      reason:
        "Go module metadata has no authoritative license field; notices require review",
    });
  }
  for (const [path, item] of Object.entries(lock.packages)) {
    if (!path) continue;
    if (item.link) continue; // The resolved workspace package gets its own entry.
    const name =
      item.name || path.slice(path.lastIndexOf("node_modules/") + 13);
    if (!name || !item.version)
      throw new Error(`npm package identity/version missing: ${path}`);
    const ref = `npm:${path}@${item.version}`;
    const declaration =
      typeof item.license === "string" && item.license.trim()
        ? item.license
        : null;
    const purl = `pkg:npm/${name.startsWith("@") ? "%40" + name.slice(1) : name}@${item.version}`;
    components.push({
      type: "library",
      "bom-ref": ref,
      name,
      version: item.version,
      purl,
      scope: item.dev ? "excluded" : "required",
      ...(declaration ? { licenses: declaredLicense(declaration) } : {}),
      properties: [
        property("inventory-scope", "npm-lock-build-graph"),
        property("lock-path", path),
        property("development-only", Boolean(item.dev)),
        property("package-integrity", item.integrity || "unavailable"),
      ],
    });
    licenseComponents.push({
      ref,
      name,
      version: item.version,
      ecosystem: "npm",
      status: declaration ? "declared" : "unresolved",
      declaration,
      reason: declaration
        ? "Declaration from npm lockfile; not a compliance determination"
        : "No license declaration in locked package metadata",
    });
  }
  components.sort((a, b) => a["bom-ref"].localeCompare(b["bom-ref"]));
  licenseComponents.sort((a, b) => a.ref.localeCompare(b.ref));
  const bundledNotices = [
    ...(await notices(join(root, "internal/documents/fonts"), root)),
    ...(await notices(join(root, "web/public"), root)),
  ];
  const fontEntries = [];
  for (const directory of [
    "internal/documents/fonts",
    "web/src/assets/document-fonts",
  ]) {
    try {
      for (const entry of await readdir(join(root, directory), {
        withFileTypes: true,
      })) {
        if (!entry.isFile() || !/\.(?:ttf|woff2)$/.test(entry.name)) continue;
        const path = `${directory}/${entry.name}`,
          bytes = await readFile(join(root, path));
        fontEntries.push({
          path,
          sha256: sha256(bytes),
          status: "notice_review_required",
        });
        components.push({
          type: "file",
          "bom-ref": `file:${path}`,
          name: entry.name,
          hashes: [{ alg: "SHA-256", content: sha256(bytes) }],
          properties: [
            property("inventory-scope", "bundled-font-file"),
            property("license-status", "notice_review_required"),
          ],
        });
      }
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  let artifactEvidence = { status: "not_supplied" };
  if (artifact) {
    const bytes = await readFile(resolve(artifact));
    artifactEvidence = {
      status: "hashed",
      name: basename(artifact),
      sha256: sha256(bytes),
      bytes: bytes.length,
    };
  }
  const checkRecords = checks ? json(await readFile(resolve(checks))) : [];
  if (
    !Array.isArray(checkRecords) ||
    checkRecords.some(
      (item) =>
        !item.id ||
        !["passed", "failed", "not_run", "blocked"].includes(item.status),
    )
  )
    throw new Error("Invalid check records; use passed/failed/not_run/blocked");
  const ids = checkRecords.map((item) => item.id);
  if (new Set(ids).size !== ids.length) throw new Error("Duplicate check IDs");
  const checkStatus = checkRecords.some((item) => item.status === "failed")
    ? "failed"
    : checkRecords.length === 0
      ? "not_run"
      : checkRecords.every((item) => item.status === "passed")
        ? "passed"
        : "incomplete";
  const evidence = {
    formatVersion: 1,
    generatedAt,
    source,
    inputs,
    artifact: artifactEvidence,
    checkStatus,
    checks: checkRecords,
    inventory: {
      scope:
        "selected Go module graph plus all npm locked packages including development/optional/platform packages; not an exact shipped runtime inventory",
      moduleSource: goModules
        ? "supplied_module_list"
        : "go_list_selected_modules",
      components: components.length,
      unresolvedLicenses: licenseComponents.filter(
        (item) => item.status === "unresolved",
      ).length,
    },
    limitations: [
      "An SBOM is an inventory, not a clean vulnerability or license-compliance result.",
      "npm declarations and Go notices require review; no runtime reachability is inferred.",
      "Schema/database compatibility and product release approval are independent of this artifact.",
    ],
  };
  const sbom = {
    $schema: "http://cyclonedx.org/schema/bom-1.6.schema.json",
    bomFormat: "CycloneDX",
    specVersion: "1.6",
    serialNumber: `urn:uuid:${randomUUID()}`,
    version: 1,
    metadata: {
      timestamp: generatedAt,
      component: {
        type: "application",
        name: "PraxisRX Pediatrics",
        version: lock.packages[""]?.version || "unspecified",
      },
      tools: {
        components: [
          {
            type: "application",
            name: "PraxisRX build-evidence",
            version: "1",
          },
        ],
      },
      properties: [
        property("inventory-scope", evidence.inventory.scope),
        property("source-commit", source.commit || "unavailable"),
        property(
          "source-dirty",
          source.dirty === null ? "unknown" : source.dirty,
        ),
        property("artifact-sha256", artifactEvidence.sha256 || "not_supplied"),
      ],
    },
    components,
  };
  const licenses = {
    generatedAt,
    scope: evidence.inventory.scope,
    complianceStatus: "not_assessed",
    components: licenseComponents,
    notices: bundledNotices,
    fonts: fontEntries,
  };
  await mkdir(output, { recursive: true });
  for (const [name, value] of Object.entries({
    "evidence.json": evidence,
    "sbom.cdx.json": sbom,
    "licenses.json": licenses,
  }))
    await writeFile(join(output, name), JSON.stringify(value, null, 2) + "\n");
  return {
    evidence,
    sbom,
    licenses,
    exitCode: checks && checkStatus !== "passed" ? 1 : 0,
  };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const options = {
      root: process.cwd(),
      output: resolve(".local/build-evidence"),
    };
    const names = {
      "--root": "root",
      "--output": "output",
      "--artifact": "artifact",
      "--go-modules": "goModules",
      "--checks": "checks",
    };
    for (let i = 2; i < process.argv.length; i += 2) {
      const name = names[process.argv[i]];
      if (!name || !process.argv[i + 1])
        throw new Error(
          "Usage: build-evidence.mjs [--root path] [--output path] [--artifact path] [--go-modules path] [--checks path]",
        );
      options[name] = process.argv[i + 1];
    }
    const result = await buildEvidence(options);
    console.log(
      `Build evidence: checks=${result.evidence.checkStatus}; components=${result.evidence.inventory.components}; unresolved licenses=${result.evidence.inventory.unresolvedLicenses}`,
    );
    process.exitCode = result.exitCode;
  } catch (error) {
    console.error(`Build evidence failed: ${error.message}`);
    process.exitCode = 1;
  }
}

import { buildSync } from "esbuild";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const web = fileURLToPath(new URL("../", import.meta.url));
const definitions = JSON.parse(
  readFileSync(
    new URL("../../internal/core/application_manifest.json", import.meta.url),
    "utf8",
  ),
);
const result = buildSync({
  absWorkingDir: web,
  entryPoints: ["src/administration/administration-catalog.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  packages: "external",
  write: false,
});
const registry = { exports: {} };
new Function("module", "exports", "require", result.outputFiles[0].text)(
  registry,
  registry.exports,
  createRequire(import.meta.url),
);
const actual = registry.exports.administrationApplications
  .map((app) => app.id)
  .sort();
const declared = [
  ...new Set(definitions.map((app) => app.administrationId).filter(Boolean)),
].sort();
const ids = definitions.map((app) => app.id);
if (
  new Set(ids).size !== ids.length ||
  JSON.stringify(actual) !== JSON.stringify(declared)
) {
  throw new Error(
    `Application registry and role catalog disagree. Actual: ${actual.join(", ")}; defined: ${declared.join(", ")}`,
  );
}
console.log(
  `Application catalog matches ${actual.length} current administration applications.`,
);

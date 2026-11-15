import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// govulncheck -json is a sequence of JSON objects, not NDJSON or one array.
// v1.1.4's JSON handler does not turn reachable findings into a failing exit.
export function readGovulncheckMessages(input) {
  const text = input.replace(/^\ufeff/, "");
  const messages = [];
  let cursor = 0;
  while (cursor < text.length) {
    if (/\s/.test(text[cursor])) {
      cursor++;
      continue;
    }
    if (text[cursor] !== "{")
      throw new Error(`Expected JSON object at offset ${cursor}`);
    const start = cursor;
    let depth = 0,
      quoted = false,
      escaped = false,
      complete = false;
    for (; cursor < text.length; cursor++) {
      const character = text[cursor];
      if (quoted) {
        if (escaped) escaped = false;
        else if (character === "\\") escaped = true;
        else if (character === '"') quoted = false;
      } else if (character === '"') quoted = true;
      else if (character === "{" || character === "[") depth++;
      else if (character === "}" || character === "]") {
        depth--;
        if (depth === 0) {
          messages.push(JSON.parse(text.slice(start, ++cursor)));
          complete = true;
          break;
        }
      }
    }
    if (!complete) throw new Error("Truncated JSON message");
  }
  if (!messages.length) throw new Error("Empty scan output");
  return messages;
}

const object = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const nonempty = (value) =>
  typeof value === "string" && value.trim().length > 0;

export function checkGovulncheck(input, scannerExitCode) {
  if (!Number.isInteger(scannerExitCode))
    throw new Error("Scanner exit code is required");
  if (scannerExitCode !== 0)
    throw new Error(
      `scanner exited ${scannerExitCode}; analysis did not complete successfully`,
    );
  const messages = readGovulncheckMessages(input);
  let config,
    sbom,
    findingMessages = 0,
    reachableFindingMessages = 0;
  const advisories = new Map();
  for (const [index, message] of messages.entries()) {
    if (!object(message) || Object.keys(message).length !== 1)
      throw new Error("Invalid protocol message");
    const [kind] = Object.keys(message),
      value = message[kind];
    if (!object(value)) throw new Error(`Invalid ${kind} message`);
    switch (kind) {
      case "config":
        if (index !== 0 || config)
          throw new Error("Config must occur once as the first message");
        if (
          value.protocol_version !== "v1.0.0" ||
          value.scanner_name !== "govulncheck" ||
          value.scan_level !== "symbol" ||
          value.scan_mode !== "source"
        )
          throw new Error(
            "Expected govulncheck protocol v1.0.0 source/symbol scan",
          );
        config = value;
        break;
      case "SBOM":
        if (
          sbom ||
          !Array.isArray(value.modules) ||
          !value.modules.length ||
          value.modules.some((item) => !object(item) || !nonempty(item.path)) ||
          !Array.isArray(value.roots) ||
          !value.roots.length ||
          value.roots.some((item) => !nonempty(item))
        )
          throw new Error("Missing or malformed source SBOM modules/roots");
        sbom = value;
        break;
      case "progress":
        if (value.message !== undefined && typeof value.message !== "string")
          throw new Error("Malformed progress message");
        break;
      case "osv":
        if (!nonempty(value.id)) throw new Error("Malformed advisory");
        break;
      case "finding": {
        if (
          !nonempty(value.osv) ||
          !Array.isArray(value.trace) ||
          !value.trace.length ||
          value.trace.some(
            (frame) =>
              !object(frame) ||
              !nonempty(frame.module) ||
              (frame.function !== undefined &&
                typeof frame.function !== "string"),
          )
        )
          throw new Error("Malformed finding trace");
        findingMessages++;
        const first = value.trace[0];
        const reachable = nonempty(first.function);
        if (reachable) reachableFindingMessages++;
        let advisory = advisories.get(value.osv);
        if (!advisory) {
          advisory = {
            osv: value.osv,
            reachable: false,
            modules: new Set(),
            fixedVersions: new Set(),
            symbols: new Set(),
          };
          advisories.set(value.osv, advisory);
        }
        advisory.reachable ||= reachable;
        advisory.modules.add(first.module);
        if (nonempty(value.fixed_version))
          advisory.fixedVersions.add(value.fixed_version);
        if (reachable)
          advisory.symbols.add(
            [first.package, first.receiver, first.function]
              .filter(nonempty)
              .join("."),
          );
        break;
      }
      default:
        throw new Error(`Unknown or analyzer-error message: ${kind}`);
    }
  }
  if (!config || !sbom) throw new Error("Missing config or source SBOM");
  const findings = [...advisories.values()]
    .sort((a, b) => a.osv.localeCompare(b.osv))
    .map((item) => ({
      ...item,
      modules: [...item.modules].sort(),
      fixedVersions: [...item.fixedVersions].sort(),
      symbols: [...item.symbols].sort(),
    }));
  const reachableAdvisories = findings.filter((item) => item.reachable).length;
  return {
    status: reachableAdvisories
      ? "reachable_findings"
      : "no_reachable_findings",
    scannerExitCode,
    scanLevel: config.scan_level,
    scanMode: config.scan_mode,
    advisories: findings.length,
    reachableAdvisories,
    nonReachableAdvisories: findings.length - reachableAdvisories,
    findingMessages,
    reachableFindingMessages,
    findings,
    limitation:
      "Protocol has no completion marker. Scanner exit status must come from the actual completed process; a complete JSON prefix cannot independently prove completion.",
  };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const [, , path, flag, exit] = process.argv;
    if (
      !path ||
      flag !== "--scanner-exit-code" ||
      !/^-?\d+$/.test(exit || "") ||
      process.argv.length !== 5
    )
      throw new Error(
        "Usage: check-govulncheck.mjs scan.json --scanner-exit-code CODE",
      );
    const result = checkGovulncheck(await readFile(path, "utf8"), Number(exit));
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.reachableAdvisories ? 3 : 0;
  } catch (error) {
    console.error(`Govulncheck result rejected: ${error.message}`);
    process.exitCode = 1;
  }
}

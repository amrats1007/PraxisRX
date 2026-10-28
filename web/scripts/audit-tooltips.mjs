import { readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const source = resolve(dirname(fileURLToPath(import.meta.url)), "../src");
const issues = [];
const counts = { triggers: 0, styledSurfaces: 0, frameNames: 0 };
for (const file of await readdir(source, { recursive: true })) {
  if (!file.endsWith(".tsx")) continue;
  const text = await readFile(join(source, file), "utf8");
  const tree = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const report = (node, message) =>
    issues.push(
      `${file}:${tree.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${message}`,
    );
  const visit = (node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(tree);
      const attributes = node.attributes.properties.filter(ts.isJsxAttribute);
      const attribute = (name) =>
        attributes.find((item) => item.name.getText(tree) === name);
      if (tag === "title")
        report(
          node,
          "Native SVG hover title; use explicit data-tooltip and preserve the chart name/description.",
        );
      if (/^[a-z]/.test(tag) && attribute("title")) {
        if (tag === "iframe") counts.frameNames++;
        else
          report(
            node,
            "Native browser tooltip; use data-tooltip and retain accessibility text.",
          );
      }
      if (attribute("data-tooltip")) counts.triggers++;
      if (attribute("role")?.initializer?.getText(tree) === '"tooltip"') {
        if (
          attribute("className")
            ?.initializer?.getText(tree)
            .includes("system-tooltip-surface")
        )
          counts.styledSurfaces++;
        else
          report(
            node,
            "Tooltip surface does not use the shared notes-card appearance.",
          );
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
}
console.log(
  JSON.stringify({ ...counts, gaps: issues.length, issues }, null, 2),
);
if (issues.length) process.exitCode = 1;

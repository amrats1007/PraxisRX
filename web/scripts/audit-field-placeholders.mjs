import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ts = createRequire(join(web, "package.json"))("typescript");
const supported = new Set([
  "text",
  "search",
  "email",
  "url",
  "tel",
  "password",
  "number",
  "textarea",
]);
const records = [];
const failures = [];
const attr = (node, name) =>
  node.attributes.properties.find(
    (prop) => ts.isJsxAttribute(prop) && prop.name.getText() === name,
  );
const expression = (prop) =>
  prop?.initializer &&
  (ts.isJsxExpression(prop.initializer)
    ? prop.initializer.expression
    : prop.initializer);
function strings(node) {
  if (!node) return [];
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isParenthesizedExpression(node)) return strings(node.expression);
  if (ts.isConditionalExpression(node)) {
    const yes = strings(node.whenTrue),
      no = strings(node.whenFalse);
    return yes.length && no.length ? [...yes, ...no] : [];
  }
  return [];
}
function meaningful(node) {
  const values = strings(node);
  return !!node && (!values.length || values.every((value) => !!value.trim()));
}
function spreadProvidesHint(node) {
  // Resolve the locally assembled props object, rather than treating all spreads
  // as coverage. ClinicalNoteField passes the same object to both native types.
  for (const spread of node.attributes.properties.filter(
    ts.isJsxSpreadAttribute,
  )) {
    if (!ts.isIdentifier(spread.expression)) continue;
    let scope = node.parent;
    while (scope && !ts.isFunctionLike(scope)) scope = scope.parent;
    if (!scope?.body) continue;
    let found = false;
    const visit = (child) => {
      if (child !== scope.body && ts.isFunctionLike(child)) return;
      if (
        ts.isVariableDeclaration(child) &&
        ts.isIdentifier(child.name) &&
        child.name.text === spread.expression.text &&
        child.initializer &&
        ts.isObjectLiteralExpression(child.initializer)
      ) {
        found ||= child.initializer.properties.some(
          (prop) =>
            ts.isPropertyAssignment(prop) &&
            prop.name.getText() === "placeholder" &&
            meaningful(prop.initializer),
        );
      }
      ts.forEachChild(child, visit);
    };
    visit(scope.body);
    if (found) return true;
  }
  return false;
}
function childrenMeaningful(children) {
  return children.some((child) => {
    if (ts.isJsxText(child)) return !!child.text.replace(/[\s—–-]/g, "");
    if (ts.isJsxExpression(child)) {
      const values = strings(child.expression);
      return values.length
        ? values.every((value) => !!value.replace(/[\s—–-]/g, ""))
        : !!child.expression;
    }
    return true;
  });
}
function scan(path) {
  const source = ts.createSourceFile(
    path,
    readFileSync(path, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const file = relative(web, path).replaceAll("\\", "/");
  const visit = (node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText();
      if (["input", "textarea", "select", "Field"].includes(tag)) {
        const types =
          tag === "textarea" || tag === "select"
            ? [tag]
            : attr(node, "options")
              ? ["select"]
              : attr(node, "type")
                ? strings(expression(attr(node, "type")))
                : ["text"];
        const record = {
          file,
          line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
          tag,
          types: types.length ? [...new Set(types)] : ["dynamic"],
        };
        if (tag === "Field") record.coverage = "shared-default";
        else if (tag === "select") {
          record.coverage = "native-selection";
          const options = node.parent.children || [];
          for (const option of options) {
            const opening = ts.isJsxElement(option)
              ? option.openingElement
              : ts.isJsxSelfClosingElement(option)
                ? option
                : null;
            if (
              opening?.tagName.getText() !== "option" ||
              !strings(expression(attr(opening, "value"))).includes("")
            )
              continue;
            if (!childrenMeaningful(option.children || []))
              failures.push({
                ...record,
                reason: "Empty choice needs a meaningful prompt",
              });
          }
        } else if (types.length && types.every((type) => !supported.has(type)))
          record.coverage = "native-type-exception";
        else if (meaningful(expression(attr(node, "placeholder"))))
          record.coverage = "explicit-hint";
        else if (spreadProvidesHint(node)) record.coverage = "local-props-hint";
        else {
          record.coverage = "missing";
          failures.push({
            ...record,
            reason: "Eligible native field needs a placeholder",
          });
        }
        records.push(record);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}
function walk(path) {
  for (const item of readdirSync(path, { withFileTypes: true })) {
    const child = join(path, item.name);
    if (item.isDirectory()) walk(child);
    else if (item.name.endsWith(".tsx")) scan(child);
  }
}
walk(join(web, "src"));
const byCoverage = Object.fromEntries(
  [...new Set(records.map((r) => r.coverage))].map((coverage) => [
    coverage,
    records.filter((r) => r.coverage === coverage).length,
  ]),
);
const report = { declarations: records.length, byCoverage, failures, records };
const outputIndex = process.argv.indexOf("--json");
if (outputIndex >= 0 && process.argv[outputIndex + 1])
  writeFileSync(
    resolve(process.argv[outputIndex + 1]),
    JSON.stringify(report, null, 2) + "\n",
  );
console.log(
  JSON.stringify(
    { declarations: report.declarations, byCoverage, failures },
    null,
    2,
  ),
);
// This checks source declarations and prompt text; browser checks cover dynamic
// label resolution, language changes, shared defaults, native UI and saved values.
process.exitCode = failures.length ? 1 : 0;

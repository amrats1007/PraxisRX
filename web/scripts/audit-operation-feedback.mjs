import { readFileSync, readdirSync } from "node:fs";
import { join, basename } from "node:path";
import ts from "typescript";

// These paths display loading/read failures or preserve a coded recovery state.
const reads = {
  "main.tsx": ["boot"],
  "patient-merge.tsx": ["review"],
  "registration-dialog.tsx": ["loadEdit", "reviewRecords", "reviewAppointment"],
  "visit-preparation-form.tsx": ["check"],
  "certificate-renewal.tsx": ["renew"],
};
const failures = [];
let reporters = 0;
function owner(node, source) {
  while (node) {
    if (ts.isFunctionDeclaration(node) && node.name) return node.name.text;
    if (
      (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) &&
      ts.isVariableDeclaration(node.parent)
    )
      return node.parent.name.getText(source);
    node = node.parent;
  }
  return "";
}
function scan(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) {
      scan(file);
      continue;
    }
    if (!file.endsWith(".tsx")) continue;
    const source = ts.createSourceFile(
      file,
      readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    function visit(node) {
      if (ts.isCallExpression(node)) {
        const call = node.expression.getText(source);
        if (call === "reportError" || call === "notifyOperationError")
          reporters++;
        if (call === "setError") {
          let parent = node.parent;
          while (parent && !ts.isCatchClause(parent)) parent = parent.parent;
          if (parent && !reads[basename(file)]?.includes(owner(parent, source)))
            failures.push(
              `${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}: operation failures must use reportError/notifyOperationError`,
            );
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
}
scan("src");
if (failures.length) {
  console.error(failures.join("\n"));
  process.exitCode = 1;
} else
  console.log(
    `Operation feedback audit passed (${reporters} shared failure handlers; loading and recovery exceptions checked).`,
  );

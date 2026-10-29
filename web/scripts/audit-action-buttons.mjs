import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

// Detect visible record-action labels that bypass the shared presentation.
const verb =
  /(?:["'](?:حفظ|تعديل|إلغاء|إغلاق|غلق|فتح)(?:[ "'])|["'](?:Save|Edit|Cancel|Close|Reopen|Open)(?:[ "'])|\bt\(["'](?:save|edit|cancel|close|open)["']\))/;
const clearSelection = /إلغاء (?:الكتم|التحديد|اختيار الصورة)/;
const failures = [];
let shared = 0;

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
      if (ts.isJsxElement(node)) {
        const tag = node.openingElement.tagName.getText(source);
        if (tag === "ActionButton") shared++;
        if (tag === "button") {
          const label = node.children
            .map((child) => child.getText(source))
            .join(" ");
          const ariaLabel = node.openingElement.attributes.properties.find(
            (attribute) =>
              ts.isJsxAttribute(attribute) &&
              attribute.name.getText(source) === "aria-label",
          );
          // A visit selector can contain status text such as "Open visit".
          const actionLabel =
            !ariaLabel || verb.test(ariaLabel.getText(source));
          if (actionLabel && verb.test(label) && !clearSelection.test(label)) {
            failures.push(
              `${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}: use ActionButton for this action`,
            );
          }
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
} else {
  console.log(
    `Action button audit passed (${shared} shared action controls; no literal action labels bypass the shared component).`,
  );
}

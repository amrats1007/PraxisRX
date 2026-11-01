import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

// Detect visible record-action labels that bypass the shared presentation.
const verb =
  /(?:["'](?:حفظ|تعديل|إلغاء|إغلاق|غلق|فتح)(?:[ "'])|["'](?:Save|Edit|Cancel|Close|Reopen|Open)(?:[ "'])|["'](?:تم|Done)["']|\bt\(["'](?:save|edit|cancel|close|open|done)["']\))/;
const clearSelection = /إلغاء (?:الكتم|التحديد|اختيار الصورة)/;
const deletionLabel =
  /حذف|إزالة|\b(?:Delete|Remove|Trash2)\b|\bt\(["'](?:delete|remove)["']\)/i;
const failures = [];
let shared = 0;
let sources = 0;
let native = 0;
let forms = 0;
let deletions = 0;

function scan(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) {
      scan(file);
      continue;
    }
    if (!file.endsWith(".tsx")) continue;
    sources++;
    const source = ts.createSourceFile(
      file,
      readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    function visit(node) {
      const opening = ts.isJsxElement(node)
        ? node.openingElement
        : ts.isJsxSelfClosingElement(node)
          ? node
          : null;
      if (opening) {
        const tag = opening.tagName.getText(source);
        if (tag === "ActionButton") shared++;
        if (tag === "button") native++;
        if (tag === "button") {
          const attributes = opening.attributes.properties.filter(
            ts.isJsxAttribute,
          );
          const labels = attributes
            .filter((attribute) =>
              ["aria-label", "title", "data-tooltip"].includes(
                attribute.name.getText(source),
              ),
            )
            .map((attribute) => attribute.getText(source))
            .join(" ");
          const contents = ts.isJsxElement(node)
            ? node.children.map((child) => child.getText(source)).join(" ")
            : "";
          if (deletionLabel.test(`${contents} ${labels}`)) {
            deletions++;
            const action = attributes.find(
              (attribute) => attribute.name.getText(source) === "data-action",
            );
            if (
              action?.initializer
                ?.getText(source)
                .replace(/[{}"']/g, "")
                .trim() !== "delete"
            )
              failures.push(
                `${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}: deletion controls require data-action="delete" for shared styling`,
              );
          }
        }
        if (tag === "CommandForm") {
          forms++;
          const attributes = new Set(
            opening.attributes.properties
              .filter(ts.isJsxAttribute)
              .map((attribute) => attribute.name.getText(source)),
          );
          if (
            attributes.has("submitLabel") &&
            !attributes.has("submitAction") &&
            !attributes.has("submitIcon")
          ) {
            failures.push(
              `${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}: custom submit labels require an explicit submitAction or submitIcon`,
            );
          }
        }
      }
      if (ts.isJsxElement(node)) {
        const tag = node.openingElement.tagName.getText(source);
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
          const modeToggle = node.openingElement.attributes.properties.some(
            (attribute) =>
              ts.isJsxAttribute(attribute) &&
              attribute.name.getText(source) === "aria-pressed",
          );
          if (
            actionLabel &&
            !modeToggle &&
            verb.test(label) &&
            !clearSelection.test(label)
          ) {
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
    `Action button audit passed (${sources} TSX files; ${native} native buttons; ${shared} shared action controls; ${forms} command forms; ${deletions} native deletion controls). Record actions and deletion controls follow the shared presentation contract.`,
  );
}

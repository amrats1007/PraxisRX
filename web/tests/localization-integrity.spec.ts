import { expect, test } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import ts from "typescript";
import { dictionary } from "../src/shared/i18n";
import { emptyMessages } from "../src/shared/empty-messages";

test("Arabic and English dictionaries have the same nonempty translations", () => {
  expect(Object.keys(dictionary.en).sort()).toEqual(
    Object.keys(dictionary.ar).sort(),
  );
  for (const [lang, translations] of Object.entries(dictionary)) {
    for (const [key, value] of Object.entries(translations)) {
      expect(value.trim(), `${lang}.${key}`).not.toBe("");
      if (lang === "en")
        expect(value, `English translation: ${key}`).not.toMatch(
          /\p{Script=Arabic}/u,
        );
    }
  }
});

test("every literal translation key used by the UI exists in both dictionaries", async () => {
  const source = new URL("../src/", import.meta.url);
  const missing: string[] = [];
  for (const name of (await readdir(source)).filter((name) =>
    /\.tsx?$/.test(name),
  )) {
    const file = ts.createSourceFile(
      name,
      await readFile(new URL(name, source), "utf8"),
      ts.ScriptTarget.Latest,
      true,
      name.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const visit = (node: ts.Node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "t" &&
        node.arguments.length &&
        ts.isStringLiteralLike(node.arguments[0])
      ) {
        const key = node.arguments[0].text;
        const line =
          file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
        for (const lang of ["ar", "en"] as const)
          if (!Object.hasOwn(dictionary[lang], key))
            missing.push(`${name}:${line}: ${lang}.${key}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  expect(missing).toEqual([]);
});

test("every empty-state context has a complete Arabic and English pair", () => {
  for (const [context, pair] of Object.entries(emptyMessages)) {
    expect(pair, context).toHaveLength(2);
    expect(pair[0].trim(), `${context}.ar`).not.toBe("");
    expect(pair[1].trim(), `${context}.en`).not.toBe("");
    expect(pair[0], `${context}.ar`).toMatch(/\p{Script=Arabic}/u);
    expect(pair[1], `${context}.en`).not.toMatch(/\p{Script=Arabic}/u);
  }
});

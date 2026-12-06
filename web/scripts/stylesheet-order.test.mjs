import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pageModules, stylesheetOrder, stylesheetPlan } from "./stylesheet-order.mjs";

test("startup CSS excludes lazy pages and lazy groups follow established cascade order", async (t) => {
  const src = await mkdtemp(join(tmpdir(), "praxis-styles-"));
  t.after(() => rm(src, { recursive: true, force: true }));
  const files = {
    "main.tsx": `
      import "./base.css";
      import("./first");
      import("./second");
    `,
    "first.tsx": `
      import "./first.css";
      import "./shared.css";
      import "./base.css";
    `,
    "second.tsx": `
      import "./second.css";
      import "./shared.css";
    `,
    "base.css": ".base { color: black }",
    "first.css": ".shared { color: blue }",
    "shared.css": ".shared { color: green }",
    "second.css": ".shared { color: red }",
  };
  await Promise.all(
    Object.entries(files).map(([file, value]) => writeFile(join(src, file), value)),
  );
  const plan = stylesheetPlan(src);

  assert.deepEqual(plan.initial, ["base.css"]);
  assert.deepEqual(
    [...plan.initial, ...plan.deferred.flat()],
    stylesheetOrder(src),
  );
  const pageFiles = (name) =>
    plan.pages[name].flatMap((index) => plan.deferred[index]);
  assert.deepEqual(pageFiles("first"), ["first.css", "shared.css"]);
  assert.deepEqual(pageFiles("second"), ["shared.css", "second.css"]);
});

test("lazily loaded pages in feature folders are found by module name", async (t) => {
  const src = await mkdtemp(join(tmpdir(), "praxis-pages-"));
  t.after(() => rm(src, { recursive: true, force: true }));
  await mkdir(join(src, "reception"));
  await mkdir(join(src, "shared"));
  await writeFile(join(src, "main.tsx"), `import("./reception/reception-home");\nimport("./shared/plain");`);
  await writeFile(join(src, "reception/reception-home.tsx"), `import "./reception-home.css";`);
  await writeFile(join(src, "reception/reception-home.css"), ".home { color: blue }");
  await writeFile(join(src, "shared/plain.tsx"), "export const plain = 1;");

  assert.deepEqual(pageModules(src), {
    "reception-home": "reception/reception-home.tsx",
    plain: "shared/plain.tsx",
  });
  assert.deepEqual(stylesheetPlan(src).pages, { "reception-home": [0] });
  assert.deepEqual(stylesheetOrder(src), ["reception/reception-home.css"]);

  await mkdir(join(src, "guardian"));
  await writeFile(join(src, "guardian/plain.tsx"), "export const plain = 2;");
  await writeFile(join(src, "main.tsx"), `import("./shared/plain");\nimport("./guardian/plain");`);
  assert.throws(() => pageModules(src), /two lazily loaded pages are named plain/);
});

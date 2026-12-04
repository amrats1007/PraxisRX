import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { stylesheetOrder, stylesheetPlan } from "./stylesheet-order.mjs";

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

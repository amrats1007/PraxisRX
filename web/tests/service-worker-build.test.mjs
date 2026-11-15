import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  createServiceWorkerBuild,
  PUBLIC_SHELL,
} from "../scripts/service-worker-build.mjs";

const source = await readFile(
  new URL("../public/sw.js", import.meta.url),
  "utf8",
);
function files() {
  const files = new Map(PUBLIC_SHELL.map((path) => [path, Buffer.from(path)]));
  files.set(
    "/manifest.webmanifest",
    Buffer.from('{"name":"PraxisRX","id":"/"}'),
  );
  files.set(
    "/index.html",
    Buffer.from('<script src="/assets/app-same.js"></script>'),
  );
  files.set("/shell-assets.json", Buffer.from('["/assets/app-same.js"]'));
  files.set("/assets/app-same.js", Buffer.from("export const build = 'first'"));
  return files;
}

test("worker identity is deterministic and changes with shell, catalogue, asset or worker content", () => {
  const original = createServiceWorkerBuild(source, files());
  assert.match(original.build.id, /^[a-f0-9]{64}$/);
  assert.equal(
    createServiceWorkerBuild(source, files()).source,
    original.source,
  );
  for (const path of ["/index.html", "/startup.js", "/assets/app-same.js"]) {
    const changed = files();
    changed.set(path, Buffer.from("changed public bytes"));
    assert.notEqual(
      createServiceWorkerBuild(source, changed).build.id,
      original.build.id,
    );
  }
  const added = files();
  added.set("/assets/lazy.js", Buffer.from("export default 1"));
  added.set(
    "/shell-assets.json",
    Buffer.from('["/assets/app-same.js","/assets/lazy.js"]'),
  );
  assert.notEqual(
    createServiceWorkerBuild(source, added).build.id,
    original.build.id,
  );
  assert.notEqual(
    createServiceWorkerBuild(source + "\n// revised worker", files()).build.id,
    original.build.id,
  );
});

test("build catalogue cannot authorize API, traversal, arbitrary navigation or duplicate files", () => {
  for (const entries of [
    ["/api/v1/patients"],
    ["/assets/../api.js"],
    ["/private-patient"],
    ["/assets/test.js?secret"],
    ["/assets/app-same.js", "/assets/app-same.js"],
  ]) {
    const changed = files();
    changed.set("/shell-assets.json", Buffer.from(JSON.stringify(entries)));
    assert.throws(
      () => createServiceWorkerBuild(source, changed),
      /Invalid public offline catalogue/,
    );
  }
  const absent = files();
  absent.delete("/startup.js");
  assert.throws(
    () => createServiceWorkerBuild(source, absent),
    /Missing public shell file/,
  );
});

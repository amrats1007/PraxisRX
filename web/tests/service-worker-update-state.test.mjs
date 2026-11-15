import test from "node:test";
import assert from "node:assert/strict";
import { observePWAUpdate } from "../src/pwa-install.ts";

test("two page observers report waiting without forcing worker activation or reloading drafts", () => {
  const registration = new EventTarget();
  const worker = new EventTarget();
  worker.state = "installed";
  let forced = 0;
  worker.postMessage = () => {
    forced++;
  };
  registration.waiting = worker;
  registration.installing = null;
  registration.active = { state: "activated" };
  const first = [],
    frozen = [];
  const stopFirst = observePWAUpdate(registration, (state) =>
    first.push(state),
  );
  const stopFrozen = observePWAUpdate(registration, (state) =>
    frozen.push(state),
  );
  assert.equal(first.at(-1).phase, "waiting-for-windows");
  assert.equal(frozen.at(-1).phase, "waiting-for-windows");
  assert.equal(forced, 0);
  stopFirst();
  registration.dispatchEvent(new Event("updatefound"));
  assert.equal(forced, 0);
  stopFrozen();
});

test("failed new worker is reported while the old active generation remains intact", () => {
  const registration = new EventTarget();
  const worker = new EventTarget();
  worker.state = "installing";
  registration.installing = worker;
  registration.waiting = null;
  registration.active = { state: "activated" };
  const states = [];
  const stop = observePWAUpdate(registration, (state) => states.push(state));
  worker.state = "redundant";
  worker.dispatchEvent(new Event("statechange"));
  assert.equal(states.at(-1).phase, "update-failed");
  assert.equal(registration.active.state, "activated");
  stop();
  const count = states.length;
  worker.dispatchEvent(new Event("statechange"));
  assert.equal(states.length, count);
});

test("installed transition is waiting even before registration exposes waiting and retirement is not failure", () => {
  const registration = new EventTarget();
  const worker = new EventTarget();
  worker.state = "installing";
  registration.installing = worker;
  registration.waiting = null;
  registration.active = { state: "activated" };
  const states = [];
  const stop = observePWAUpdate(registration, (state) => states.push(state));
  worker.state = "installed";
  worker.dispatchEvent(new Event("statechange"));
  assert.equal(states.at(-1).phase, "waiting-for-windows");
  registration.installing = null;
  registration.active = worker;
  worker.state = "activated";
  worker.dispatchEvent(new Event("statechange"));
  worker.state = "redundant";
  worker.dispatchEvent(new Event("statechange"));
  assert.equal(states.at(-1).phase, "active");
  stop();
});

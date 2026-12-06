import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { observePWAUpdate, registerPWAUpdates } from "../src/shared/pwa-install.ts";

const settle = () => setImmediate();
function activeRegistration() {
  const registration = new EventTarget();
  registration.active = { state: "activated" };
  registration.installing = registration.waiting = null;
  return registration;
}

test("first registration retries a temporary failure without reporting a failed update", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let attempts = 0;
  const paths = [],
    states = [];
  const stop = registerPWAUpdates(
    {
      controller: null,
      async register(path) {
        paths.push(path);
        if (++attempts === 1)
          throw new TypeError("Temporary registration failure");
        return activeRegistration();
      },
    },
    (state) => states.push(state),
  );
  await settle();
  assert.equal(states.at(-1).phase, "installing");
  t.mock.timers.tick(1000);
  await settle();
  assert.deepEqual(paths, ["/sw.js", "/sw.js"]);
  assert.equal(states.at(-1).phase, "active");
  assert.ok(!states.some((state) => state.phase.endsWith("failed")));
  stop();
});

test("a failed first shell installation is retried through normal registration", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const worker = new EventTarget();
  worker.state = "installing";
  const first = new EventTarget();
  first.installing = worker;
  first.active = first.waiting = null;
  const states = [];
  let attempts = 0;
  const stop = registerPWAUpdates(
    {
      controller: null,
      async register() {
        return ++attempts === 1 ? first : activeRegistration();
      },
    },
    (state) => states.push(state),
  );
  await settle();
  first.installing = null;
  worker.state = "redundant";
  worker.dispatchEvent(new Event("statechange"));
  assert.equal(states.at(-1).phase, "installing");
  t.mock.timers.tick(1000);
  await settle();
  assert.equal(attempts, 2);
  assert.equal(states.at(-1).phase, "active");
  stop();
});

for (const existing of [false, true]) {
  test(`persistent registration failure is bounded and identifies ${existing ? "an update" : "initial preparation"}`, async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const states = [];
    let attempts = 0;
    const stop = registerPWAUpdates(
      {
        controller: existing ? { state: "activated" } : null,
        async register() {
          attempts++;
          throw new TypeError("Unavailable");
        },
      },
      (state) => states.push(state),
    );
    await settle();
    for (const delay of [1000, 3000, 10000]) {
      assert.equal(states.at(-1).phase, "installing");
      t.mock.timers.tick(delay);
      await settle();
    }
    assert.equal(attempts, 4);
    assert.equal(
      states.at(-1).phase,
      existing ? "update-failed" : "install-failed",
    );
    t.mock.timers.tick(60000);
    await settle();
    assert.equal(attempts, 4);
    stop();
  });
}

test("disposing the registration cancels a pending retry", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let attempts = 0;
  const stop = registerPWAUpdates(
    {
      controller: null,
      async register() {
        attempts++;
        throw new TypeError("Unavailable");
      },
    },
    () => {},
  );
  await settle();
  stop();
  t.mock.timers.tick(60000);
  await settle();
  assert.equal(attempts, 1);
});

test("disposing during registration prevents late state notifications", async () => {
  let resolve;
  const pending = new Promise((done) => {
    resolve = done;
  });
  const states = [];
  const stop = registerPWAUpdates(
    { controller: null, register: () => pending },
    (state) => states.push(state),
  );
  stop();
  const count = states.length;
  resolve(activeRegistration());
  await settle();
  assert.equal(states.length, count);
});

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

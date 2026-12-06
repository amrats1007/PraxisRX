import test from "node:test";
import assert from "node:assert/strict";
import {
  initialConnectivityStatus,
  updateConnectivityStatus,
  connectivityPresentation,
} from "../src/shared/connectivity-status.ts";

test("browser link hints never establish server or WAN availability", () => {
  let state = initialConnectivityStatus(true);
  assert.equal(state.server, "unknown");
  assert.equal(state.wan, "unknown");
  assert.equal(connectivityPresentation(state, "en").canSave, false);
  state = updateConnectivityStatus(state, {
    type: "browser-link",
    online: false,
  });
  assert.equal(state.server, "unknown");
  assert.equal(state.wan, "unknown");
  assert.match(connectivityPresentation(state, "en").label, /unverified/);
});

test("verified LAN server remains usable when WAN alone is down or browser reports offline", () => {
  let state = initialConnectivityStatus(true);
  state = updateConnectivityStatus(state, {
    type: "server",
    status: "reachable",
    observedAt: 100,
  });
  state = updateConnectivityStatus(state, {
    type: "wan",
    status: "unreachable",
    observedAt: 101,
  });
  state = updateConnectivityStatus(state, {
    type: "browser-link",
    online: false,
  });
  const view = connectivityPresentation(state, "en");
  assert.equal(view.canSave, true);
  assert.match(view.label, /server reachable/i);
  assert.match(view.detail, /WAN unavailable/);
});

test("server failure does not claim WAN failure and later link events do not claim recovery", () => {
  let state = updateConnectivityStatus(initialConnectivityStatus(true), {
    type: "server",
    status: "unreachable",
    observedAt: 100,
  });
  assert.equal(state.wan, "unknown");
  assert.equal(connectivityPresentation(state, "en").canSave, false);
  state = updateConnectivityStatus(state, {
    type: "browser-link",
    online: true,
  });
  assert.equal(state.server, "unreachable");
  assert.match(connectivityPresentation(state, "ar").label, /خادم/);
});

test("older server observations cannot overwrite a newer result", () => {
  let state = updateConnectivityStatus(initialConnectivityStatus(true), {
    type: "server",
    status: "reachable",
    observedAt: 200,
  });
  state = updateConnectivityStatus(state, {
    type: "server",
    status: "unreachable",
    observedAt: 100,
  });
  assert.equal(state.server, "reachable");
});

import { test, expect, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import ts from "typescript";
import { resolve } from "node:path";
import { parseApiEnvelope } from "../src/shared/api-contract";

const bundle = buildSync({
  stdin: {
    contents:
      'import {api,setCSRF,setApplicationScope} from "./src/shared/api"; import {commandAttempt} from "./src/reception/reception-state"; import {runReceptionAttempt} from "./src/reception/reception-command"; Object.assign(window,{api,setCSRF,setApplicationScope,commandAttempt,runReceptionAttempt});',
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  alias: sourceAliases,
  platform: "browser",
  format: "iife",
  write: false,
});
async function start(page: Page) {
  await page.route("http://127.0.0.1:39871/", (r) =>
    r.fulfill({
      body: "<!doctype html><title>Command boundary</title>",
      contentType: "text/html",
    }),
  );
  await page.goto("http://127.0.0.1:39871/");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(() => (window as any).setCSRF("session-one"));
}

test("browser offline hint does not block a reachable clinic server", async ({
  page,
}) => {
  await start(page);
  await page.route("**/api/v1/staff/patients", (r) =>
    r.fulfill({ json: { data: { count: 0, active: false } } }),
  );
  const result = await page.evaluate(async () => {
    Object.defineProperty(Navigator.prototype, "onLine", {
      configurable: true,
      get: () => false,
    });
    return (window as any).api("/staff/patients");
  });
  expect(result).toEqual({ count: 0, active: false });
});

test("cancelled mutation stays uncertain without declaring the server offline", async ({
  page,
}) => {
  await start(page);
  const result = await page.evaluate(async () => {
    const states: unknown[] = [];
    window.addEventListener("praxisrx-connection", (event) =>
      states.push((event as CustomEvent).detail),
    );
    const controller = new AbortController();
    controller.abort();
    try {
      await (window as any).api(
        "/staff/patients",
        "POST",
        { name: "Draft" },
        undefined,
        undefined,
        { signal: controller.signal },
      );
    } catch (error) {
      const failure = error as { code: string; outcome: string };
      return { code: failure.code, outcome: failure.outcome, states };
    }
  });
  expect(result).toEqual({
    code: "request_unconfirmed",
    outcome: "uncertain",
    states: [],
  });
});

test("explicit replay retains committed JSON bytes, key and original application despite mutable draft changes", async ({
  page,
}) => {
  await start(page);
  const requests: { key: string; body: string; scope: string }[] = [];
  const receipts = new Map<string, string>();
  let effects = 0;
  await page.route("**/api/v1/staff/patients/source/merge", async (r) => {
    const req = r.request(),
      key = req.headers()["idempotency-key"],
      body = req.postData()!;
    requests.push({
      key,
      body,
      scope: req.headers()["x-praxisrx-application"],
    });
    if (!receipts.has(key)) {
      receipts.set(key, body);
      effects++;
      return r.abort("failed");
    }
    if (receipts.get(key) !== body)
      return r.fulfill({
        status: 409,
        json: {
          error: { code: "idempotency_conflict", message: "Different command" },
        },
      });
    return r.fulfill({ json: { data: { canonicalId: "target", version: 2 } } });
  });
  const outcome = await page.evaluate(async () => {
    const w = window as any;
    w.setApplicationScope("patients");
    const attempt = w.commandAttempt(
      undefined,
      "/staff/patients/source/merge",
      "POST",
      { targetId: "target", version: 1, reason: "Reviewed" },
    );
    try {
      await w.runReceptionAttempt(attempt);
    } catch {}
    const uncertain = attempt.status;
    attempt.body.reason = "Changed after send";
    w.setApplicationScope("visits");
    try {
      return {
        uncertain,
        result: await w.runReceptionAttempt(attempt),
        status: attempt.status,
      };
    } catch (e) {
      return { uncertain, code: (e as any).code, status: attempt.status };
    }
  });
  expect(outcome).toMatchObject({
    uncertain: "uncertain",
    status: "confirmed",
    result: { canonicalId: "target", version: 2 },
  });
  expect(requests).toHaveLength(2);
  expect(requests[1]).toEqual(requests[0]);
  expect(effects).toBe(1);
});

test("a changed payload cannot replace an unresolved attempt with a new key", async ({
  page,
}) => {
  await start(page);
  const result = await page.evaluate(() => {
    const w = window as any,
      first = w.commandAttempt(
        undefined,
        "/staff/patients/source/merge",
        "POST",
        { version: 1, targetId: "target" },
      );
    first.status = "uncertain";
    try {
      w.commandAttempt(first, first.path, "POST", {
        version: 1,
        targetId: "different",
      });
      return "replaced";
    } catch (e) {
      return (e as any).code;
    }
  });
  expect(result).toBe("command_unresolved");
});

test("missing data envelope is a coded error rather than successful empty data", async ({
  page,
}) => {
  await start(page);
  await page.route("**/api/v1/staff/patients", (r) =>
    r.fulfill({ json: { unexpected: [] } }),
  );
  const result = await page.evaluate(async () => {
    try {
      await (window as any).api("/staff/patients");
      return "success";
    } catch (e) {
      return (e as any).code;
    }
  });
  expect(result).toBe("invalid_response");
});

test("bare 5xx from the proxy in front of the clinic is an unreachable server", async ({
  page,
}) => {
  await start(page);
  await page.route("**/api/v1/staff/patients", (r) =>
    r.fulfill({ status: 502, contentType: "text/plain", body: "" }),
  );
  await page.route("**/api/v1/staff/patients/merge", (r) =>
    r.fulfill({ status: 504, contentType: "text/html", body: "<h1>504</h1>" }),
  );
  const result = await page.evaluate(async () => {
    const reachability: boolean[] = [];
    window.addEventListener("praxisrx-connection", (event) =>
      reachability.push((event as CustomEvent).detail),
    );
    const outcome = async (run: () => Promise<unknown>) => {
      try {
        await run();
        return "success";
      } catch (e) {
        return [(e as any).code, (e as any).outcome ?? null].join(":");
      }
    };
    const w = window as any;
    return {
      read: await outcome(() => w.api("/staff/patients")),
      command: await outcome(() =>
        w.api("/staff/patients/merge", "POST", { version: 1 }),
      ),
      reachability,
    };
  });
  expect(result).toEqual({
    read: "disconnected:",
    command: "disconnected:uncertain",
    reachability: [false, false],
  });
});

test("an enveloped 5xx still comes from a reachable clinic server", async ({
  page,
}) => {
  await start(page);
  await page.route("**/api/v1/staff/patients", (r) =>
    r.fulfill({
      status: 500,
      json: { error: { code: "internal", message: "Internal failure" } },
    }),
  );
  const result = await page.evaluate(async () => {
    const reachability: boolean[] = [];
    window.addEventListener("praxisrx-connection", (event) =>
      reachability.push((event as CustomEvent).detail),
    );
    try {
      await (window as any).api("/staff/patients");
      return { code: "success", reachability };
    } catch (e) {
      return { code: (e as any).code, reachability };
    }
  });
  expect(result).toEqual({ code: "internal", reachability: [true] });
});

test("uncertain replay is bounded and never loops automatically", async ({
  page,
}) => {
  await start(page);
  let sends = 0;
  await page.route("**/api/v1/staff/patients/source/merge", (r) => {
    sends++;
    return r.abort("failed");
  });
  const codes = await page.evaluate(async () => {
    const w = window as any,
      attempt = w.commandAttempt(
        undefined,
        "/staff/patients/source/merge",
        "POST",
        { version: 1, targetId: "target" },
      );
    const errors = [];
    for (let i = 0; i < 5; i++)
      try {
        await w.runReceptionAttempt(attempt);
      } catch (e) {
        errors.push((e as any).code);
      }
    return errors;
  });
  expect(sends).toBe(3);
  expect(codes.slice(3)).toEqual([
    "command_retry_exhausted",
    "command_retry_exhausted",
  ]);
});

test("a definitive rejection keeps its actionable error on repeated saves without resending", async ({
  page,
}) => {
  await start(page);
  let sends = 0;
  await page.route("**/api/v1/staff/visits", (route) => {
    sends++;
    return route.fulfill({
      status: 409,
      json: {
        error: {
          code: "patient_booking_pending",
          message: "Use the existing booking",
          details: { reason: "existing_booking" },
        },
      },
    });
  });
  const result = await page.evaluate(async () => {
    const w = window as any;
    let attempt = w.commandAttempt(undefined, "/staff/visits", "POST", {
      patientId: "child",
    });
    const errors = [];
    for (let i = 0; i < 3; i++) {
      attempt = w.commandAttempt(attempt, attempt.path, attempt.method, {
        patientId: "child",
      });
      try {
        await w.runReceptionAttempt(attempt);
      } catch (error) {
        const e = error as any;
        errors.push({
          code: e.code,
          message: e.message,
          outcome: e.outcome,
          details: e.details,
        });
      }
    }
    // A reviewed, corrected command can proceed after a definite rejection.
    const corrected = w.commandAttempt(attempt, attempt.path, attempt.method, {
      patientId: "child",
      appointmentId: "booking",
    });
    return {
      errors,
      newKey: corrected.idempotencyKey !== attempt.idempotencyKey,
    };
  });
  expect(sends).toBe(1);
  expect(result.errors).toEqual(
    Array(3).fill({
      code: "patient_booking_pending",
      message: "Use the existing booking",
      outcome: "rejected",
      details: { reason: "existing_booking" },
    }),
  );
  expect(result.newKey).toBe(true);
});

test("revoked authority blocks further sends while original outcome stays unresolved", async ({
  page,
}) => {
  await start(page);
  let sends = 0;
  await page.route("**/api/v1/staff/patients/source/merge", (r) => {
    sends++;
    return sends === 1
      ? r.abort("failed")
      : r.fulfill({
          status: 403,
          json: { error: { code: "forbidden", message: "Permission revoked" } },
        });
  });
  const result = await page.evaluate(async () => {
    const w = window as any,
      attempt = w.commandAttempt(
        undefined,
        "/staff/patients/source/merge",
        "POST",
        { version: 1, targetId: "target" },
      );
    const errors = [];
    for (let i = 0; i < 3; i++)
      try {
        await w.runReceptionAttempt(attempt);
      } catch (e) {
        errors.push((e as any).code);
      }
    return { errors, status: attempt.status };
  });
  expect(sends).toBe(2);
  expect(result).toMatchObject({
    errors: ["disconnected", "forbidden", "command_retry_blocked"],
    status: "uncertain",
  });
});

test("credential-producing commands cannot replay an uncertain reply", async ({
  page,
}) => {
  await start(page);
  let sends = 0;
  await page.route("**/api/v1/staff/guardian-accounts", (r) => {
    sends++;
    return r.abort("failed");
  });
  const code = await page.evaluate(async () => {
    const w = window as any,
      attempt = w.commandAttempt(
        undefined,
        "/staff/guardian-accounts",
        "POST",
        { name: "Synthetic" },
      );
    try {
      await w.runReceptionAttempt(attempt);
    } catch {}
    try {
      await w.runReceptionAttempt(attempt);
      return "retried";
    } catch (e) {
      return (e as any).code;
    }
  });
  expect(sends).toBe(1);
  expect(code).toBe("command_retry_ineligible");
});

test("5xx never creates a new identity and an explicit retry can confirm the original result", async ({
  page,
}) => {
  await start(page);
  const keys: string[] = [];
  await page.route("**/api/v1/staff/patients", (r) => {
    keys.push(r.request().headers()["idempotency-key"]);
    return keys.length === 1
      ? r.fulfill({
          status: 503,
          json: { error: { code: "internal", message: "Unavailable" } },
        })
      : r.fulfill({ json: { data: { id: "created", version: 1 } } });
  });
  const result = await page.evaluate(async () => {
    const w = window as any,
      attempt = w.commandAttempt(undefined, "/staff/patients", "POST", {
        name: "Synthetic",
      });
    let failure;
    try {
      await w.runReceptionAttempt(attempt);
    } catch (e) {
      failure = { code: (e as any).code, outcome: (e as any).outcome };
    }
    const status = attempt.status;
    return { failure, status, result: await w.runReceptionAttempt(attempt) };
  });
  expect(result).toMatchObject({
    failure: { code: "internal", outcome: "uncertain" },
    status: "uncertain",
    result: { id: "created" },
  });
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
});

test("an unresolved command cannot cross into a replacement signed-in session", async ({
  page,
}) => {
  await start(page);
  let sends = 0;
  await page.route("**/api/v1/staff/patients/source/merge", (r) => {
    sends++;
    return r.abort("failed");
  });
  const result = await page.evaluate(async () => {
    const w = window as any,
      attempt = w.commandAttempt(
        undefined,
        "/staff/patients/source/merge",
        "POST",
        { version: 1, targetId: "target" },
      );
    try {
      await w.runReceptionAttempt(attempt);
    } catch {}
    w.setCSRF("different-session");
    try {
      await w.runReceptionAttempt(attempt);
      return "sent";
    } catch (e) {
      return (e as any).code;
    }
  });
  expect(result).toBe("command_session_changed");
  expect(sends).toBe(1);
});

test("contract envelopes distinguish false, zero, null and missing data", () => {
  expect(parseApiEnvelope({ data: false })).toEqual({ data: false });
  expect(parseApiEnvelope({ data: 0 })).toEqual({ data: 0 });
  expect(parseApiEnvelope({ data: null })).toEqual({ data: null });
  expect(parseApiEnvelope({})).toBeNull();
  expect(
    parseApiEnvelope({ data: [], error: { code: "x", message: "x" } }),
  ).toBeNull();
  expect(
    parseApiEnvelope({
      error: {
        code: "conflict",
        message: "Changed",
        details: { version: 0, enabled: false },
      },
    }),
  ).toMatchObject({ error: { details: { version: 0, enabled: false } } });
});

test("typed API contracts reject nonexistent request/response fields and invalid command states", () => {
  const program = ts.createProgram(
    [resolve("tests/contracts/api-contract.typecheck.ts")],
    {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      types: [],
    },
  );
  expect(
    ts
      .getPreEmitDiagnostics(program)
      .map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n")),
  ).toEqual([]);
});

import { test, expect } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
const bundle = buildSync({
  stdin: {
    contents:
      'import {sanitizeReceptionDrafts,receptionCommandPermissions} from "./src/reception/reception-state"; import {applicationMutationPermissions} from "./src/access/permissions"; window.sanitizeReceptionDrafts=sanitizeReceptionDrafts; window.receptionCommandPermissions=receptionCommandPermissions; window.applicationMutationPermissions=applicationMutationPermissions;',
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  alias: sourceAliases,
  platform: "browser",
  format: "iife",
  write: false,
});

test("retired visibility grants never enable a mutation stage", async ({
  page,
}) => {
  await page.goto("about:blank");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const cases = await page.evaluate(() =>
    [
      ["results.read", "clinical.restrict"],
      ["results.read"],
      ["clinical.restrict"],
      ["results.capture"],
      ["clinical.read", "clinical.restrict"],
      ["results.capture", "clinical.restrict"],
      ["*"],
    ].map((permissions) =>
      (window as any).receptionCommandPermissions({
        id: "staff",
        portal: "staff",
        permissions,
      }),
    ),
  );
  expect(cases.map((value) => value["result.restrict"])).toEqual([
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
  expect(cases[0]["result.correct"]).toBe(false);
  expect(cases[0]["result.capture"]).toBe(false);
  const mutationGrants = await page.evaluate(
    () => (window as any).applicationMutationPermissions.results,
  );
  expect(mutationGrants).not.toContain("clinical.restrict");
  expect(mutationGrants).not.toContain("results.read");
});
test("revoked attempts lose all status payloads while authorized stages and completion metadata survive", async ({
  page,
}) => {
  await page.goto("about:blank");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const results = await page.evaluate(() =>
    ["pending", "uncertain", "confirmed"].map((status) => {
      const actor = {
        id: "same",
        portal: "staff",
        permissions: ["appointments.manage", "appointments.create"],
        mustChangePassword: false,
      };
      const attempt = (path: string) => ({
        idempotencyKey: "nonce",
        path,
        method: "POST",
        body: { private: "revoked secret" },
        status,
        result: { private: "protected response" },
      });
      const ref = {
        current: {
          draft: {
            key: "draft",
            context: { patientId: "p", notes: "protected context" },
            completedStages: ["patient.create"],
            versions: { patient: 1 },
            sections: {
              patient: { phone: "secret" },
              booking: { visitType: "exam" },
            },
            attempts: {
              "patient.create": attempt("/staff/patients"),
              "visit.arrive": attempt("/staff/visits"),
              "appointment.book": attempt("/staff/appointments"),
              registration: attempt("/staff/visits"),
              toString: attempt("/staff/visits"),
            },
          },
        },
      };
      (window as any).sanitizeReceptionDrafts(ref, actor);
      const sanitized = structuredClone(ref.current);
      (window as any).sanitizeReceptionDrafts(ref, {
        ...actor,
        permissions: ["*"],
      });
      return { sanitized, regranted: ref.current };
    }),
  );
  for (const { sanitized, regranted } of results) {
    expect(sanitized.draft.attempts).not.toHaveProperty(["patient.create"]);
    expect(sanitized.draft.attempts).not.toHaveProperty(["visit.arrive"]);
    expect(Object.hasOwn(sanitized.draft.attempts, "registration")).toBe(false);
    expect(Object.hasOwn(sanitized.draft.attempts, "toString")).toBe(false);
    expect(sanitized.draft.attempts).toHaveProperty(["appointment.book"]);
    expect(sanitized.draft.sections).toEqual({
      booking: { visitType: "exam" },
    });
    expect(sanitized.draft.completedStages).toEqual(["patient.create"]);
    expect(sanitized.draft.context).toEqual({ patientId: "p" });
    expect(regranted).toEqual(sanitized);
  }
});

test("patient.update has explicit read and write authority and sanitizes its dedicated section and all attempt outcomes", async ({
  page,
}) => {
  await page.goto("about:blank");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const values = await page.evaluate(() =>
    ["pending", "uncertain", "confirmed"].map((status) => {
      const draft = {
        key: "edit",
        context: {
          patientId: "child",
          appointmentId: "appt",
          visitId: "visit",
        },
        completedStages: ["patient.update"],
        versions: { patientEdit: 7 },
        sections: {
          patientEdit: { fields: { phone: "secret" } },
          booking: { visitType: "exam" },
          patient: { fields: { name: "Manually entered synthetic identity" } },
        },
        attempts: {
          "patient.create": {
            path: "/staff/patients",
            method: "POST",
            body: { name: "Manual synthetic identity" },
            idempotencyKey: "manual-key",
            status,
          },
          "patient.update": {
            idempotencyKey: "private-key",
            path: "/staff/patients/child",
            method: "PUT",
            body: { private: "secret" },
            result: { private: "secret" },
            status,
          },
        },
      };
      const ref = { current: { edit: draft } };
      (window as any).sanitizeReceptionDrafts(ref, {
        portal: "staff",
        permissions: [
          "patients.read",
          "patients.register",
          "patients.create",
          "appointments.manage",
        ],
      });
      const authorized = structuredClone(ref.current);
      (window as any).sanitizeReceptionDrafts(ref, {
        portal: "staff",
        permissions: [
          "patients.register",
          "patients.create",
          "appointments.manage",
        ],
      });
      const revoked = structuredClone(ref.current);
      (window as any).sanitizeReceptionDrafts(ref, {
        portal: "staff",
        permissions: ["*"],
      });
      return { authorized, revoked, regranted: ref.current };
    }),
  );
  for (const v of values) {
    expect(v.authorized.edit.sections).toHaveProperty("patientEdit");
    expect(v.authorized.edit.attempts).toHaveProperty(["patient.update"]);
    expect(v.revoked.edit.sections).not.toHaveProperty("patientEdit");
    expect(v.revoked.edit.sections).toHaveProperty("patient");
    expect(v.revoked.edit.attempts).toHaveProperty(["patient.create"]);
    expect(v.revoked.edit.attempts).not.toHaveProperty(["patient.update"]);
    expect(v.revoked.edit.versions["reviewRequired:patient.update"]).toBe(1);
    expect(v.regranted).toEqual(v.revoked);
  }
});
test("fetched intake drops on clinical read loss despite retained clinical writer", async ({
  page,
}) => {
  await page.goto("about:blank");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const results = await page.evaluate(() =>
    ["pending", "uncertain", "confirmed"].map((status) => {
      const draft = {
        key: "fetched",
        context: { patientId: "p" },
        completedStages: ["visit.intake"],
        versions: { intake: 3 },
        sections: { intake: { chiefComplaint: "fetched private complaint" } },
        attempts: {
          "visit.intake": {
            path: "/staff/visits/v/observations",
            method: "POST",
            body: { chiefComplaint: "fetched private complaint" },
            result: { observations: "private" },
            idempotencyKey: "secret-key",
            status,
          },
        },
      };
      const ref = { current: { fetched: draft } };
      (window as any).sanitizeReceptionDrafts(ref, {
        id: "same",
        portal: "staff",
        permissions: ["clinical.write", "queue.read"],
      });
      return ref.current;
    }),
  );
  for (const result of results) {
    expect(JSON.stringify(result)).not.toContain("private");
    expect(JSON.stringify(result)).not.toContain("secret-key");
    expect(result.fetched.versions["reviewRequired:visit.intake"]).toBe(1);
  }
});

test("money, result and file stages sanitize outcomes and discard retired approval attempts", async ({
  page,
}) => {
  await page.goto("about:blank");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const stages = [
    "register.manage",
    "payment.record",
    "payment.allocate",
    "transfer.report",
    "payment.verify",
    "refund.request",
    "refund.execute",
    "result.capture",
    "result.correct",
    "result.review",
    "result.review.visibility",
    "result.restrict",
    "result.upload",
    "external.upload",
  ];
  const output = await page.evaluate(
    (stages) =>
      stages.flatMap((stage) =>
        ["pending", "uncertain", "confirmed"].map((status) => {
          const draft = {
            key: "d",
            context: {
              patientId: "original",
              visitId: "v",
              appointmentId: "a",
            },
            completedStages: [stage],
            versions: {},
            sections: {
              paymentRecord: { private: "secret-section" },
              results: { private: "secret-section" },
              externalUpload: { private: "secret-section" },
              allocation: { private: "secret-section" },
              refundExecution: { private: "secret-section" },
            },
            attempts: {
              [stage]: {
                status,
                path: "/private",
                method: "POST",
                body: { private: "secret-body" },
                result: { private: "secret-result" },
                idempotencyKey: "secret-key",
              },
            },
          };
          const ref = { current: { d: draft } };
          (window as any).sanitizeReceptionDrafts(ref, {
            id: "same",
            portal: "staff",
            permissions: ["queue.read"],
          });
          return { stage, status, draft: ref.current.d };
        }),
      ),
    stages,
  );
  for (const { stage, draft } of output) {
    expect(JSON.stringify(draft)).not.toMatch(/secret-|\/private/);
    expect(draft.versions["reviewRequired:" + stage]).toBe(
      [
        "transfer.report",
        "payment.verify",
        "result.review",
        "result.review.visibility",
        "result.restrict",
      ].includes(stage)
        ? undefined
        : 1,
    );
    expect(draft.attempts).toEqual({});
    expect(draft.context.patientId).toBe("original");
  }
});

test("retired task draft content and commands are discarded", async ({
  page,
}) => {
  await page.goto("about:blank");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const draft = await page.evaluate(() => {
    const ref = {
      current: {
        legacy: {
          key: "legacy",
          context: { taskId: "retired", patientId: "p" },
          completedStages: [],
          versions: {},
          sections: {
            taskReview: { instructions: "retired source" },
            taskBooking: { notes: "retired notes" },
          },
          attempts: {
            "task.book": {
              idempotencyKey: "retired-key",
              path: "/staff/tasks/t/book",
              method: "POST",
              body: {},
              status: "pending",
            },
          },
        },
      },
    };
    (window as any).sanitizeReceptionDrafts(ref, {
      id: "staff",
      portal: "staff",
      permissions: ["*"],
    });
    return ref.current.legacy;
  });
  expect(draft.context).toEqual({ patientId: "p" });
  expect(draft.sections).toEqual({});
  expect(draft.attempts).toEqual({});
});

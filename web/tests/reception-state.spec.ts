import { test, expect } from "@playwright/test";
import { buildSync } from "esbuild";
const bundle = buildSync({
  stdin: {
    contents:
      'import {sanitizeReceptionDrafts} from "./src/reception-state"; window.sanitizeReceptionDrafts=sanitizeReceptionDrafts;',
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  platform: "browser",
  format: "iife",
  write: false,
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
        permissions: ["appointments.manage"],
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
          "appointments.manage",
        ],
      });
      const authorized = structuredClone(ref.current);
      (window as any).sanitizeReceptionDrafts(ref, {
        portal: "staff",
        permissions: ["patients.register", "appointments.manage"],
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

test("fix1 every introduced money result and file stage sanitizes all attempt outcomes", async ({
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
    expect(draft.versions["reviewRequired:" + stage]).toBe(1);
    expect(draft.attempts).toEqual({});
    expect(draft.context.patientId).toBe("original");
  }
});

test("task booking AND grants sanitize every outcome while task-only source and filters remain", async ({
  page,
}) => {
  await page.goto("about:blank");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const results = await page.evaluate(() =>
    ["pending", "uncertain", "confirmed"].flatMap((status) =>
      [
        ["tasks.manage"],
        ["appointments.manage"],
        ["tasks.manage", "appointments.manage"],
      ].map((permissions) => {
        const ref = {
          current: {
            task: {
              key: "task",
              context: { taskId: "t", patientId: "p", private: "secret" },
              completedStages: ["task.book"],
              versions: { task: 2 },
              sections: {
                taskReview: {
                  task: {
                    id: "t",
                    source: { instructions: "Released recommendation" },
                  },
                },
                taskBooking: { notes: "private booking" },
                taskFilters: { kind: "followup" },
              },
              attempts: {
                "task.book": {
                  idempotencyKey: "k",
                  path: "/staff/tasks/t/book",
                  method: "POST",
                  body: { notes: "private booking" },
                  result: { appointment: { id: "a" } },
                  status,
                },
              },
            },
          },
        };
        (window as any).sanitizeReceptionDrafts(ref, {
          id: "s",
          portal: "staff",
          permissions,
        });
        return { status, permissions, draft: ref.current.task };
      }),
    ),
  );
  for (const { permissions, draft } of results) {
    const tasks = permissions.includes("tasks.manage"),
      both = tasks && permissions.includes("appointments.manage");
    expect(!!draft.attempts["task.book"]).toBe(both);
    expect(!!draft.sections.taskBooking).toBe(both);
    expect(!!draft.sections.taskReview).toBe(tasks);
    expect(!!draft.sections.taskFilters).toBe(tasks);
    expect(draft.context.private).toBeUndefined();
    if (!both) expect(draft.versions["reviewRequired:task.book"]).toBe(1);
  }
});

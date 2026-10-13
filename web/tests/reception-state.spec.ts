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

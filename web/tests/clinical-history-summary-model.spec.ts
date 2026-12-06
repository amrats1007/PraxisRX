import { expect, test } from "@playwright/test";
import { clinicalHistoryAssessment } from "../src/clinical/clinical-history-summary-model";

const record = (id: string, visitId: string, profile: object, extra = {}) => ({
  id,
  patientId: "patient",
  visitId,
  kind: "longitudinal_history",
  status: "saved",
  createdAt: "2026-10-01T09:00:00Z",
  body: JSON.stringify({ profile }),
  ...extra,
});

for (const kind of ["allergy", "condition"] as const) {
  const allergy = kind === "allergy";
  const assessmentKey = allergy ? "allergyAssessment" : "conditionAssessment";
  const entriesKey = allergy ? "allergies" : "chronicConditions";
  const profile = (entries: object[], assessment = "recorded") => ({
    [assessmentKey]: assessment,
    [entriesKey]: entries,
  });

  test(`${kind} summary keeps earlier positives after a later negative or unfinished section`, () => {
    const rows = [
      record("previous", "old", profile([{ name: "Previous entry" }])),
      record("negative", "later", profile([], "none"), {
        createdAt: "2026-10-02T09:00:00Z",
      }),
      record("unfinished", "current", {
        ...profile([{ name: "Unsaved sibling" }]),
        historySections: { allergies: false, chronic_conditions: false },
      }),
      record("draft", "current", profile([{ name: "Draft entry" }]), {
        status: "draft",
      }),
    ];
    expect(clinicalHistoryAssessment(rows, kind)).toEqual(
      profile([{ name: "Previous entry" }]),
    );
  });

  test(`${kind} summary uses corrections within a visit and preserves copies made in another visit`, () => {
    const rows = [
      record("original", "old", profile([{ name: "Incorrect entry" }])),
      record("correction", "old", profile([{ name: "Corrected entry" }]), {
        sourceId: "original",
        createdAt: "2026-10-02T09:00:00Z",
      }),
      record("copy", "current", profile([{ name: "New Entry" }]), {
        sourceId: "correction",
        createdAt: "2026-10-03T09:00:00Z",
      }),
    ];
    expect(clinicalHistoryAssessment(rows, kind)).toEqual(
      profile([{ name: "New Entry" }, { name: "Corrected entry" }]),
    );
  });

  test(`${kind} summary collapses identical copied rows but retains different clinical details`, () => {
    const detail = allergy ? "reaction" : "notes";
    const rows = [
      record(
        "first",
        "old",
        profile([{ name: "Same name", [detail]: "First details" }]),
      ),
      record(
        "second",
        "current",
        profile([
          { [detail]: "First details", name: "Same name" },
          { name: "Same name", [detail]: "Different details" },
        ]),
        { createdAt: "2026-10-02T09:00:00Z" },
      ),
    ];
    const before = JSON.stringify(rows);
    expect(clinicalHistoryAssessment(rows, kind)).toEqual(
      profile([
        { name: "Same name", [detail]: "First details" },
        { name: "Same name", [detail]: "Different details" },
      ]),
    );
    expect(JSON.stringify(rows)).toBe(before);
  });

  test(`${kind} summary keeps unknown distinct from an explicit negative when there are no positive entries`, () => {
    expect(clinicalHistoryAssessment([], kind)).toEqual(profile([], "unknown"));
    expect(
      clinicalHistoryAssessment(
        [record("negative", "old", profile([], "none"))],
        kind,
      ),
    ).toEqual(profile([], "none"));
    expect(
      clinicalHistoryAssessment(
        [
          record("negative", "old", profile([], "none")),
          record("unknown", "current", profile([], "unknown"), {
            createdAt: "2026-10-02T09:00:00Z",
          }),
        ],
        kind,
      ),
    ).toEqual(profile([], "unknown"));
  });
}

import { expect, test } from "@playwright/test";
import {
  investigationDraft,
  investigationValue,
  catalogWithInvestigation,
  catalogWithoutInvestigation,
  filteredInvestigations,
  investigationSettingsSnapshot,
} from "../src/investigations/investigation-settings-model";

test("confirmed absent documents use version zero but partial or malformed settings cannot discard a draft", () => {
  expect(investigationSettingsSnapshot({ _versions: {} }, "en")).toEqual({
    value: {},
    version: 0,
  });
  expect(
    investigationSettingsSnapshot(
      { _versions: { clinicalMasterData: 7 }, clinicalMasterData: {} },
      "en",
    ),
  ).toEqual({ value: {}, version: 7 });
  for (const result of [
    null,
    {},
    [],
    { _versions: {}, clinicalMasterData: {} },
    { _versions: { clinicalMasterData: 7 } },
    {
      _versions: { clinicalMasterData: 7 },
      clinicalMasterData: { investigations: "invalid" },
    },
    { _versions: { clinicalMasterData: -1 }, clinicalMasterData: {} },
  ])
    expect(() => investigationSettingsSnapshot(result, "en")).toThrow();
});

const catalog = {
  investigations: [
    {
      id: "cbc",
      nameAr: "صورة دم",
      nameEn: "CBC",
      category: "laboratory",
      enabled: true,
      code: "legacy-code",
      doses: [],
    },
    {
      id: "xray",
      nameAr: "أشعة الصدر",
      nameEn: "Chest X-ray",
      category: "imaging",
      enabled: false,
    },
    { id: "legacy", nameAr: "قديم", nameEn: "Legacy", category: "" },
  ],
  investigationCategories: ["Respiratory"],
  diagnoses: [{ id: "d", nameAr: "تشخيص", nameEn: "Diagnosis", enabled: true }],
  medications: [],
};

test("saving one investigation preserves IDs, optional data, siblings and order", () => {
  const before = structuredClone(catalog);
  const draft = investigationDraft(catalog.investigations[0]);
  draft.nameEn = "  Complete blood count  ";
  draft.enabled = false;
  const saved = catalogWithInvestigation(catalog, draft, "en");
  expect(saved).toEqual({
    ...catalog,
    investigations: [
      {
        ...catalog.investigations[0],
        nameEn: "Complete blood count",
        enabled: false,
      },
      ...catalog.investigations.slice(1),
    ],
  });
  expect(catalog).toEqual(before);
});

test("a new investigation gets a stable ID and does not initialize unrelated catalogs", () => {
  const draft = investigationDraft();
  draft.nameAr = "فحص جديد";
  draft.nameEn = "New test";
  const saved = catalogWithInvestigation(
    { diagnoses: catalog.diagnoses },
    draft,
    "en",
  );
  expect(saved).toEqual({
    diagnoses: catalog.diagnoses,
    investigations: [
      {
        id: draft.source.id,
        nameAr: "فحص جديد",
        nameEn: "New test",
        category: "",
        enabled: true,
      },
    ],
  });
});

test("Other custom names reuse saved category spelling and explicit additions persist once", () => {
  const draft = investigationDraft(catalog.investigations[0]);
  draft.category = "other";
  draft.otherCategory = "  respiratory  ";
  expect(investigationValue(draft, catalog, "en").category).toBe("Respiratory");
  draft.category = "Cardiology";
  draft.newCategories = ["  Cardiology  ", "cardiology", "RESPIRATORY"];
  const saved = catalogWithInvestigation(catalog, draft, "en");
  expect(saved.investigationCategories).toEqual(["Respiratory", "Cardiology"]);
  expect(saved.investigations[0].category).toBe("Cardiology");
});

test("removing a catalog row retains configured categories and sibling catalogs", () => {
  expect(catalogWithoutInvestigation(catalog, "cbc")).toEqual({
    ...catalog,
    investigations: catalog.investigations.slice(1),
  });
});

test("filters match both names and localized categories, while omitted enabled remains disabled", () => {
  const filter = (
    search = "",
    category = "all",
    status: "all" | "enabled" | "disabled" = "all",
  ) =>
    filteredInvestigations(catalog, { search, category, status }).map(
      (row) => row.id,
    );
  expect(filter("أَشعّة")).toEqual(["xray"]);
  expect(filter("تحليل")).toEqual(["cbc"]);
  expect(filter("Laboratory CBC")).toEqual(["cbc"]);
  expect(filter("", "category:imaging", "disabled")).toEqual(["xray"]);
  expect(filter("", "uncategorized")).toEqual(["legacy"]);
  expect(filter("", "all", "disabled")).toEqual(["xray", "legacy"]);
  expect(investigationDraft(catalog.investigations[2]).enabled).toBe(false);
});

test("validation enforces required names and UTF-8 boundaries without truncating input", () => {
  const draft = investigationDraft();
  expect(() => investigationValue(draft, catalog, "en")).toThrow();
  draft.nameAr = "ا".repeat(150);
  draft.nameEn = "a".repeat(300);
  expect(investigationValue(draft, catalog, "en").nameAr).toBe(draft.nameAr);
  draft.nameAr += "ا";
  expect(() => investigationValue(draft, catalog, "en")).toThrow();
  draft.nameAr = "اسم";
  draft.category = "other";
  draft.otherCategory = "ا".repeat(101);
  expect(() => investigationValue(draft, catalog, "en")).toThrow();
});

test("catalog limits reject new rows and registered categories without altering saved data", () => {
  const draft = investigationDraft();
  draft.nameAr = "فحص";
  draft.nameEn = "Test";
  const full = {
    investigations: Array.from({ length: 2000 }, (_, index) => ({
      ...catalog.investigations[0],
      id: String(index),
    })),
  };
  expect(() => catalogWithInvestigation(full, draft, "en")).toThrow();
  draft.newCategories = ["new"];
  expect(() =>
    catalogWithInvestigation(
      {
        investigationCategories: Array.from(
          { length: 200 },
          (_, i) => `Category ${i}`,
        ),
      },
      draft,
      "en",
    ),
  ).toThrow();
});

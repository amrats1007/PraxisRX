import { expect, test } from "@playwright/test";
import {
  diagnosisCatalogSummary,
  diagnosisDuplicates,
  diagnosisMatchesStatus,
  diagnosisNeedsEnglishName,
  disabledDiagnosisParent,
} from "../src/diagnoses/diagnosis-catalog-model";

const catalog = [
  { id: "resp", nameAr: "أمراض تنفسية", nameEn: "Respiratory", code: "J00", enabled: true },
  { id: "quick", nameAr: "التهاب اللوزتين", nameEn: "التهاب اللوزتين", parentId: "resp", enabled: true },
  { id: "dup", nameAr: "حمى", nameEn: "  respiratory ", enabled: false },
  { id: "child", nameAr: "طفح", nameEn: "Rash", parentId: "dup", code: "j00", enabled: true },
];

test("clinician quick-added names are flagged until an English name is entered", () => {
  expect(diagnosisNeedsEnglishName(catalog[0])).toBe(false);
  expect(diagnosisNeedsEnglishName(catalog[1])).toBe(true);
  expect(diagnosisNeedsEnglishName({ nameAr: "س", nameEn: "سعال" })).toBe(true);
  expect(diagnosisNeedsEnglishName({ nameAr: "Cough", nameEn: "cough" })).toBe(true);
});

test("duplicates match names across languages and codes like the server", () => {
  const duplicates = diagnosisDuplicates(catalog);
  expect([...duplicates.keys()].sort()).toEqual(["child", "dup", "resp"]);
  expect([...duplicates.get("resp")!].sort()).toEqual(["child", "dup"]);
  expect(duplicates.has("quick")).toBe(false);
});

test("status filters and summary counts", () => {
  const duplicates = diagnosisDuplicates(catalog);
  const ids = (status: Parameters<typeof diagnosisMatchesStatus>[1]) =>
    catalog
      .filter((item) => diagnosisMatchesStatus(item, status, duplicates))
      .map((item) => item.id);
  expect(ids("all")).toHaveLength(4);
  expect(ids("disabled")).toEqual(["dup"]);
  expect(ids("incomplete")).toEqual(["quick"]);
  expect(ids("uncoded")).toEqual(["quick", "dup"]);
  expect(diagnosisCatalogSummary(catalog)).toEqual({
    total: 4,
    enabled: 3,
    main: 2,
    incomplete: 1,
    uncoded: 2,
    duplicates: 3,
  });
});

test("only a disabled direct parent moves an entry to the top level for clinicians", () => {
  expect(disabledDiagnosisParent(catalog[3], catalog)?.id).toBe("dup");
  expect(disabledDiagnosisParent(catalog[1], catalog)).toBeUndefined();
  expect(disabledDiagnosisParent(catalog[0], catalog)).toBeUndefined();
});

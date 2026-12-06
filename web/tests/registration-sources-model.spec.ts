import { test, expect } from "@playwright/test";
import {
  defaultRegistrationSources,
  registrationSourceOptions,
  registrationSourceName,
} from "../src/registration/registration-sources-model";

test("source options respect configured order, disabled sources and historical values", () => {
  const catalog = defaultRegistrationSources();
  catalog.sources = [
    { id: "custom", nameAr: "تحويل", nameEn: "Referral", enabled: true },
    ...catalog.sources.map((source) => ({
      ...source,
      enabled: source.id !== "phone",
    })),
  ];
  expect(registrationSourceOptions(catalog).map((source) => source.id)).toEqual(
    ["custom", "walk-in", "guardian", "staff", "doctor-followup"],
  );
  expect(
    registrationSourceOptions(catalog, "phone").map((source) => source.id),
  ).toContain("phone");
  expect(registrationSourceName(catalog, "phone", "ar")).toBe("الهاتف");
  expect(registrationSourceName(catalog, "custom", "en")).toBe("Referral");
  expect(
    registrationSourceOptions(catalog, "legacy source").at(-1)?.nameAr,
  ).toBe("legacy source");
  expect(registrationSourceName(catalog, "legacy source", "ar")).toBe(
    "legacy source",
  );
});

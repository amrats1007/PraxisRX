import { test, expect } from "@playwright/test";
import {
  measurementUnits,
  measurementUnitLabel,
  measurementUnitOptionLabel,
  measurementUnitOptions,
} from "../src/measurements/measurement-units";
import { formattedMeasurementResult } from "../src/measurements/intake-measurements";

test("the measurement unit list includes every system unit and has unique stored codes", () => {
  const codes = measurementUnits.map(([code]) => code);
  expect(new Set(codes).size).toBe(codes.length);
  for (const code of ["kg", "cm", "kg/m²", "°C", "bpm", "/min", "%", "mmHg"])
    expect(codes).toContain(code);
  expect(measurementUnitOptionLabel("cm", "ar")).toBe("سنتيمتر (cm)");
  expect(measurementUnitOptionLabel("cm", "en")).toBe("Centimeter (cm)");
});

test("unit labels translate known codes and aliases without discarding old custom values", () => {
  for (const [code, arabic, english] of [
    ["kg", "كيلوجرام", "kg"],
    ["kg/m2", "كيلوجرام/متر مربع", "kg/m²"],
    ["°C", "درجة مئوية", "°C"],
    ["bpm", "نبضة/دقيقة", "bpm"],
    ["ml", "ملليلتر", "mL"],
    ["old custom unit", "old custom unit", "old custom unit"],
  ]) {
    expect(measurementUnitLabel(code, "ar")).toBe(arabic);
    expect(measurementUnitLabel(code, "en")).toBe(english);
  }
  expect(measurementUnitOptions("old custom unit")).toContain(
    "old custom unit",
  );
  expect(
    measurementUnitOptions("kg").filter((unit) => unit === "kg"),
  ).toHaveLength(1);
});

test("measurement results keep the value before its localized unit without conversion or mutation", () => {
  const original = { value: 20.5, unit: "kg" };
  expect(
    formattedMeasurementResult({}, original.value, original.unit, "ar"),
  ).toBe("20.5 كيلوجرام");
  expect(
    formattedMeasurementResult({}, original.value, original.unit, "en"),
  ).toBe("20.5 kg");
  expect(formattedMeasurementResult({}, 0, "points", "ar")).toBe("0 نقطة");
  expect(formattedMeasurementResult({ type: "boolean" }, false, "", "ar")).toBe(
    "لا",
  );
  expect(formattedMeasurementResult({}, undefined, "kg", "ar")).toBe("—");
  expect(formattedMeasurementResult({}, 2, "old unit", "ar")).toBe(
    "2 old unit",
  );
  expect(original).toEqual({ value: 20.5, unit: "kg" });
});

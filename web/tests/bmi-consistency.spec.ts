import { test, expect } from "@playwright/test";
import {
  BMI_REVIEW_TOLERANCE,
  bmiMismatch,
  bmiMismatchText,
} from "../src/measurements/intake-measurements";

test("BMI matching weight and height within rounding raises no review prompt", () => {
  // 12.3 kg, 87 cm -> 16.25 kg/m²; recorded values rounded either way agree.
  for (const bmi of [16.25, 16.2, 16.3, "16.3", 16.25 + BMI_REVIEW_TOLERANCE])
    expect(bmiMismatch(12.3, 87, bmi)).toBeNull();
});

test("BMI far from the recorded weight and height returns the implied value", () => {
  const expected = bmiMismatch("12.3", "87", "18.4");
  expect(expected).toBeCloseTo(12.3 / 0.87 ** 2, 10);
  expect(
    bmiMismatch(12.3, 87, 16.25 - BMI_REVIEW_TOLERANCE - 0.01),
  ).not.toBeNull();
  // A BMI entered from a stale height is a typical mismatch.
  expect(bmiMismatch(20, 110, 20 / 1.0 ** 2)).toBeCloseTo(16.53, 2);
});

test("missing, empty or invalid inputs never produce a BMI prompt", () => {
  for (const [weight, height, bmi] of [
    [undefined, 87, 18],
    [12.3, "", 18],
    [12.3, 87, ""],
    [12.3, 87, null],
    [0, 87, 18],
    [12.3, -87, 18],
    ["bad", 87, 18],
    [12.3, 87, Number.NaN],
  ])
    expect(bmiMismatch(weight, height, bmi)).toBeNull();
});

test("BMI prompt states the implied value in both languages", () => {
  expect(bmiMismatchText(16.25, "en")).toBe(
    "BMI does not match the weight and height recorded in the same visit (they give 16.3 kg/m²); review the values.",
  );
  expect(bmiMismatchText(16.25, "ar")).toContain("16.3 كيلوجرام/متر مربع");
  expect(bmiMismatchText(16.25, "ar")).toContain("راجع القيم");
});

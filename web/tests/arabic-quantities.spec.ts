import { expect, test } from "@playwright/test";
import { receptionAge } from "../src/reception/reception-model";
import { formatQuantity } from "../src/shared/i18n";

test("Arabic newborn ages use the counted form for zero, one, two, few and many days", () => {
  for (const [days, expected] of [
    [0, "0 يوم"],
    [1, "يوم واحد"],
    [2, "يومان"],
    [3, "3 أيام"],
    [10, "10 أيام"],
    [11, "11 يوم"],
    [15, "15 يوم"],
    [21, "21 يوم"],
    [30, "30 يوم"],
  ] as const) {
    const today = new Date(Date.UTC(2026, 9, 1 + days))
      .toISOString()
      .slice(0, 10);
    expect(receptionAge("2026-10-01", today, "ar")).toBe(expected);
  }
});

test("Arabic ages inflect months and years including compound and century counts", () => {
  for (const [months, expected] of [
    [1, "شهر واحد"],
    [2, "شهران"],
    [3, "3 أشهر"],
    [10, "10 أشهر"],
    [11, "11 شهر"],
    [12, "سنة واحدة"],
    [14, "سنة واحدة وشهران"],
    [24, "سنتان"],
    [36, "3 سنوات"],
    [120, "10 سنوات"],
    [132, "11 سنة"],
    [180, "15 سنة"],
    [252, "21 سنة"],
    [1188, "99 سنة"],
    [1200, "100 سنة"],
    [1224, "102 سنة"],
    [1236, "103 سنوات"],
    [1332, "111 سنة"],
  ] as const) {
    const dob = new Date(Date.UTC(2026, 9 - months, 16))
      .toISOString()
      .slice(0, 10);
    expect(receptionAge(dob, "2026-10-16", "ar")).toBe(expected);
  }
});

test("age presentation keeps invalid dates distinct from numeric zero", () => {
  expect(receptionAge(undefined, "2026-10-16", "ar")).toBe(
    "تاريخ الميلاد غير مسجل",
  );
  for (const dob of ["2026-02-30", "2026-10-17"])
    expect(receptionAge(dob, "2026-10-16", "ar")).toBe("راجع تاريخ الميلاد");
});

test("quantity forms preserve Western digits and treat fractions separately from small integers", () => {
  for (const [count, expected] of [
    [0, "0 أداة إدارية"],
    [1, "أداة إدارية واحدة"],
    [2, "أداتان إداريتان"],
    [3, "3 أدوات إدارية"],
    [10, "10 أدوات إدارية"],
    [11, "11 أداة إدارية"],
    [15, "15 أداة إدارية"],
    [100, "100 أداة إدارية"],
    [102, "102 أداة إدارية"],
    [103, "103 أدوات إدارية"],
    [111, "111 أداة إدارية"],
  ] as const)
    expect(formatQuantity(count, "administrativeTool", "ar")).toBe(expected);
  expect(formatQuantity(3.5, "day", "ar")).toBe("3.5 يوم");
  expect(formatQuantity(1.0001, "year", "ar")).toBe("1.0001 سنة");
  expect(formatQuantity(NaN, "day", "ar")).toBe("—");
  expect(formatQuantity(Infinity, "day", "ar")).toBe("—");
  for (const [unit, singular, plural] of [
    ["day", "day", "days"],
    ["month", "month", "months"],
    ["year", "year", "years"],
    ["administrativeTool", "administrative tool", "administrative tools"],
  ] as const) {
    expect(formatQuantity(1, unit, "en")).toBe(`1 ${singular}`);
    expect(formatQuantity(2, unit, "en")).toBe(`2 ${plural}`);
  }
});

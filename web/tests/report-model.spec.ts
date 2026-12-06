import { expect, test } from "@playwright/test";
import {
  reportPeriodError,
  reportPresetPeriod,
  reportToday,
  reportSearchText,
} from "../src/reports/report-model";

test("report presets follow Cairo's date and Saturday week without timezone drift", () => {
  expect(reportToday(new Date("2026-10-05T21:30:00Z"))).toBe("2026-10-06");
  expect(reportToday(new Date("2026-10-29T21:30:00Z"))).toBe("2026-10-29");
  expect(reportPresetPeriod("30days", "2026-10-28")).toEqual({
    from: "2026-09-29",
    to: "2026-10-28",
  });
  expect(reportPresetPeriod("week", "2026-10-28")).toEqual({
    from: "2026-10-24",
    to: "2026-10-28",
  });
  expect(reportPresetPeriod("week", "2026-10-24")).toEqual({
    from: "2026-10-24",
    to: "2026-10-24",
  });
  expect(reportPresetPeriod("month", "2024-02-29")).toEqual({
    from: "2024-02-01",
    to: "2024-02-29",
  });
  expect(reportPresetPeriod("yesterday", "2026-01-01")).toEqual({
    from: "2025-12-31",
    to: "2025-12-31",
  });
});

test("custom reports reject impossible reversed and oversized periods and accept leap days", () => {
  expect(reportPeriodError({ from: "2026-02-29", to: "2026-03-01" })).toBe(
    "missing",
  );
  expect(reportPeriodError({ from: "", to: "2026-03-01" })).toBe("missing");
  expect(reportPeriodError({ from: "2026-03-02", to: "2026-03-01" })).toBe(
    "order",
  );
  expect(
    reportPeriodError({ from: "2024-01-01", to: "2024-12-31" }),
  ).toBeNull();
  expect(reportPeriodError({ from: "2024-01-01", to: "2025-01-01" })).toBe(
    "range",
  );
  expect(reportSearchText("تَشْخِيص ٢٣")).toBe("تشخيص 23");
});

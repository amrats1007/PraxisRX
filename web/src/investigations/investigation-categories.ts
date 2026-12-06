import { list, type Row } from "../shared/api";

export function investigationCategories(catalog?: Row, current = "") {
  return [
    ...new Set(
      [
        "laboratory",
        "imaging",
        ...(Array.isArray(catalog?.investigationCategories)
          ? catalog.investigationCategories
          : []),
        ...list(catalog?.investigations).map((item) => item.category),
        current,
      ].filter(
        (value): value is string =>
          typeof value === "string" && !!value.trim() && value !== "other",
      ),
    ),
    "other",
  ];
}

export function investigationCategoryLabel(value: string, ar: boolean) {
  const labels: Record<string, [string, string]> = {
    laboratory: ["تحليل", "Laboratory"],
    imaging: ["أشعة", "Imaging"],
    other: ["أخرى", "Other"],
  };
  return labels[value]?.[ar ? 0 : 1] || value;
}

import type { Row } from "../shared/api";

export function diagnosisTypeLabel(type: unknown, ar: boolean) {
  return type === "final"
    ? ar
      ? "نهائى"
      : "Final"
    : type === "provisional"
      ? ar
        ? "مبدئى"
        : "Provisional"
      : ar
        ? "غير محدد"
        : "Not Specified";
}

export function diagnosisDisplayValues(
  body: Row,
  ar: boolean,
  catalog: Row[] = [],
) {
  const name =
    (ar ? body.diagnosisNameAr : body.diagnosisNameEn) ||
    body.diagnosisNameAr ||
    body.diagnosisNameEn;
  // Only older records without a category snapshot use the current catalogue.
  const category =
    body.diagnosisCategory ??
    catalog.find((item) => item.id === body.diagnosisId)?.category;
  return {
    name: String(name ?? "").trim(),
    code: String(body.diagnosisCode ?? "").trim(),
    category: String(category ?? "").trim(),
  };
}

export function diagnosisDisplay(body: Row, ar: boolean, catalog: Row[] = []) {
  return Object.values(diagnosisDisplayValues(body, ar, catalog))
    .filter(Boolean)
    .join(" · ");
}

import type { Row } from "../shared/api";

// Disabled visit types stay on existing bookings and visits but are hidden
// from new selections, like payment choices and registration sources. The
// recorded type keeps its stored names even when the clinic list omits it.
export function visitTypeChoices(types: Row[], recorded?: Row): Row[] {
  const choices = types.filter((type) => type.enabled !== false);
  const id = recorded?.visitType;
  if (id && !choices.some((type) => type.id === id)) {
    const saved = types.find((type) => type.id === id);
    choices.push({
      id,
      nameAr: recorded.visitTypeNameAr || saved?.nameAr || "",
      nameEn: recorded.visitTypeNameEn || saved?.nameEn || "",
      enabled: false,
    });
  }
  return choices;
}

export function visitTypeChoiceLabel(type: Row, ar: boolean): string {
  return (
    type[ar ? "nameAr" : "nameEn"] ||
    type[ar ? "nameEn" : "nameAr"] ||
    (ar ? "نوع زيارة غير متاح" : "Visit Type Unavailable")
  );
}

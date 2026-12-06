import type { Row } from "../shared/api";

function firstText(values: unknown[]) {
  return values.find(
    (value) =>
      value !== undefined && value !== null && String(value).trim() !== "",
  );
}

export function medicineName(medicine: Row, language: string) {
  return String(
    firstText(
      language === "ar"
        ? [medicine.nameAr, medicine.nameEn, medicine.name]
        : [medicine.nameEn, medicine.nameAr, medicine.name],
    ) ?? "",
  );
}

export function medicineDoseText(
  medicine: Row,
  language: string,
  separator = " · ",
) {
  const name = firstText(
    language === "ar"
      ? [medicine.doseNameAr, medicine.doseNameEn]
      : [medicine.doseNameEn, medicine.doseNameAr],
  );
  return [
    name,
    medicine.amount,
    medicine.unit,
    medicine.schedule,
    medicine.duration,
    medicine.instructions,
  ]
    .filter((value) => firstText([value]) !== undefined)
    .join(separator);
}

export function prescriptionDisplayLayout(layout: Row, language: string) {
  const style = layout.prescriptionStyle || {};
  return {
    ...layout,
    prescriptionStyle: {
      ...style,
      medicineLanguage: style.medicineLanguage || language,
      doseLanguage: style.doseLanguage || language,
    },
  };
}

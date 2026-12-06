import type { CSSProperties } from "react";
import "./prescription-fonts.css";

export const prescriptionFontOptions = [
  { value: "Amiri", ar: "أميري", en: "Amiri" },
  { value: "NotoSans", ar: "نوتو سانس", en: "Noto Sans" },
  { value: "NotoSansArabic", ar: "نوتو سانس العربي", en: "Noto Sans Arabic" },
  { value: "Cairo", ar: "القاهرة", en: "Cairo" },
  { value: "Almarai", ar: "المراعي", en: "Almarai" },
  { value: "Tajawal", ar: "تجوال", en: "Tajawal" },
  {
    value: "NotoNaskhArabic",
    ar: "نوتو نسخ العربي",
    en: "Noto Naskh Arabic",
  },
] as const;

export type PrescriptionFont =
  (typeof prescriptionFontOptions)[number]["value"];

export function prescriptionFontLabel(font: PrescriptionFont, ar: boolean) {
  const option = prescriptionFontOptions.find((item) => item.value === font);
  return option ? (ar ? option.ar : option.en) : font;
}

const prescriptionFontFamilies: Record<PrescriptionFont, string> = {
  Amiri: '"Prescription Amiri", "Prescription Noto Sans", serif',
  NotoSans: '"Prescription Noto Sans", "Prescription Amiri", sans-serif',
  NotoSansArabic:
    '"Prescription Noto Sans Arabic", "Prescription Noto Sans", sans-serif',
  Cairo:
    '"Prescription Cairo", "Prescription Noto Sans Arabic", "Prescription Noto Sans", sans-serif',
  Almarai:
    '"Prescription Almarai", "Prescription Noto Sans Arabic", "Prescription Noto Sans", sans-serif',
  Tajawal:
    '"Prescription Tajawal", "Prescription Noto Sans Arabic", "Prescription Noto Sans", sans-serif',
  NotoNaskhArabic:
    '"Prescription Noto Naskh Arabic", "Prescription Amiri", serif',
};

export type PrescriptionTextFormat = {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  font?: PrescriptionFont;
  fontSize?: number;
  highlight?: "yellow" | "green" | "pink" | "blue";
};

export const prescriptionHighlights = {
  yellow: "#fff3a3",
  green: "#d6f5d6",
  pink: "#ffd6e7",
  blue: "#d9edff",
};

export function prescriptionTextStyle(
  format?: PrescriptionTextFormat,
): CSSProperties {
  return {
    ...(format?.bold !== undefined
      ? { fontWeight: format.bold ? 700 : 400 }
      : {}),
    fontStyle: format?.italic ? "italic" : "normal",
    textDecoration: format?.underline ? "underline" : "none",
    ...(format?.font && prescriptionFontFamilies[format.font]
      ? { fontFamily: prescriptionFontFamilies[format.font] }
      : {}),
    ...(format?.fontSize ? { fontSize: `${format.fontSize}pt` } : {}),
    ...(format?.highlight
      ? {
          backgroundColor: prescriptionHighlights[format.highlight],
          color: "#111",
        }
      : {}),
  };
}

/** Whole-field weight for print templates (the renderer draws a synthetic bold). */
export function fontWeightOptions(ar: boolean): string[][] {
  return [
    ["normal", ar ? "عادي" : "Regular"],
    ["bold", ar ? "عريض" : "Bold"],
  ];
}

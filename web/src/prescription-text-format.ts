import type { CSSProperties } from "react";
import "./prescription-fonts.css";

export type PrescriptionTextFormat = {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  font?: "Amiri" | "NotoSans";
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
    ...(format?.font
      ? {
          fontFamily:
            format.font === "Amiri"
              ? '"Prescription Amiri", "Prescription Noto Sans", serif'
              : '"Prescription Noto Sans", "Prescription Amiri", serif',
        }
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

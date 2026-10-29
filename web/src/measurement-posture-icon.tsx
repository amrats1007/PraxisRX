import { PersonStanding } from "lucide-react";
import { useApp } from "./ui";
import "./measurement-posture-icon.css";

export function MeasurementPostureIcon({ posture }: { posture?: string }) {
  const { lang } = useApp();
  const position =
    posture === "standing"
      ? "standing"
      : posture === "recumbent" || posture === "lying"
        ? "recumbent"
        : undefined;
  if (!position) return null;
  const ar = lang === "ar";
  const label =
    (ar ? "وضع قياس الطول: " : "Height measurement position: ") +
    (position === "standing"
      ? ar
        ? "واقف"
        : "Standing"
      : ar
        ? "مستلقي"
        : "Lying");
  return (
    <span
      className="measurement-posture-icon"
      data-posture={position}
      data-tooltip={label}
      role="img"
      aria-label={label}
      tabIndex={0}
    >
      <span aria-hidden="true">(</span>
      <PersonStanding size={16} aria-hidden="true" />
      <span aria-hidden="true">)</span>
    </span>
  );
}

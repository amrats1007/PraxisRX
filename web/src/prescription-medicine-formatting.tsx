import { useState } from "react";
import { Bold, Italic, RotateCcw, Type, Underline } from "lucide-react";
import { useApp } from "./ui";
import type { PrescriptionTextFormat } from "./prescription-text-format";

export function PrescriptionMedicineFormatting({
  medicineName,
  nameFormat,
  doseFormat,
  onChange,
}: {
  medicineName: string;
  nameFormat?: PrescriptionTextFormat;
  doseFormat?: PrescriptionTextFormat;
  onChange: (
    target: "nameFormat" | "doseFormat",
    format?: PrescriptionTextFormat,
  ) => void;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const [target, setTarget] = useState<"nameFormat" | "doseFormat">(
    "nameFormat",
  );
  const format = (target === "nameFormat" ? nameFormat : doseFormat) || {};
  const update = (change: Partial<PrescriptionTextFormat>) => {
    const next = { ...format, ...change };
    for (const key of Object.keys(next) as (keyof PrescriptionTextFormat)[])
      if (next[key] === undefined) delete next[key];
    onChange(target, Object.keys(next).length ? next : undefined);
  };
  const sizes = Array.from({ length: 35 }, (_, index) => index + 6);
  if (format.fontSize && !sizes.includes(format.fontSize))
    sizes.push(format.fontSize);
  return (
    <details className="prescription-medicine-formatting">
      <summary>
        <Type size={16} aria-hidden="true" />
        {ar ? "تنسيق النص" : "Text formatting"}
      </summary>
      <div
        className="prescription-format-toolbar"
        role="toolbar"
        aria-label={(ar ? "تنسيق " : "Formatting for ") + medicineName}
      >
        <div
          className="prescription-format-target"
          role="group"
          aria-label={ar ? "تطبيق التنسيق على" : "Apply formatting to"}
        >
          <button
            type="button"
            aria-pressed={target === "nameFormat"}
            onClick={() => setTarget("nameFormat")}
          >
            {ar ? "اسم الدواء" : "Medicine name"}
          </button>
          <button
            type="button"
            aria-pressed={target === "doseFormat"}
            onClick={() => setTarget("doseFormat")}
          >
            {ar ? "الجرعة" : "Dose"}
          </button>
        </div>
        <div className="prescription-format-toggles">
          {(
            [
              ["bold", ar ? "عريض" : "Bold", Bold],
              ["italic", ar ? "مائل" : "Italic", Italic],
              ["underline", ar ? "تسطير" : "Underline", Underline],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              aria-label={label}
              data-tooltip={label}
              aria-pressed={!!format[key]}
              onClick={() => update({ [key]: !format[key] })}
            >
              <Icon size={16} aria-hidden="true" />
            </button>
          ))}
        </div>
        <label>
          <span>{ar ? "نوع الخط" : "Font"}</span>
          <select
            value={format.font || ""}
            onChange={(e) =>
              update({
                font: (e.target.value ||
                  undefined) as PrescriptionTextFormat["font"],
              })
            }
          >
            <option value="">{ar ? "حسب القالب" : "Template default"}</option>
            <option value="Amiri">{ar ? "أميري" : "Amiri"}</option>
            <option value="NotoSans">Noto Sans</option>
          </select>
        </label>
        <label>
          <span>{ar ? "حجم الخط" : "Font size"}</span>
          <select
            value={format.fontSize || ""}
            onChange={(e) =>
              update({
                fontSize: e.target.value ? Number(e.target.value) : undefined,
              })
            }
          >
            <option value="">{ar ? "حسب القالب" : "Template default"}</option>
            {sizes
              .sort((a, b) => a - b)
              .map((size) => (
                <option key={size} value={size}>
                  {size} pt
                </option>
              ))}
          </select>
        </label>
        <label>
          <span>{ar ? "تظليل" : "Highlight"}</span>
          <select
            value={format.highlight || ""}
            onChange={(e) =>
              update({
                highlight: (e.target.value ||
                  undefined) as PrescriptionTextFormat["highlight"],
              })
            }
          >
            <option value="">{ar ? "بدون تظليل" : "None"}</option>
            <option value="yellow">{ar ? "أصفر" : "Yellow"}</option>
            <option value="green">{ar ? "أخضر" : "Green"}</option>
            <option value="pink">{ar ? "وردي" : "Pink"}</option>
            <option value="blue">{ar ? "أزرق" : "Blue"}</option>
          </select>
        </label>
        <button
          type="button"
          aria-label={ar ? "إعادة التنسيق الافتراضي" : "Reset formatting"}
          data-tooltip={ar ? "إعادة التنسيق الافتراضي" : "Reset formatting"}
          onClick={() => onChange(target, undefined)}
        >
          <RotateCcw size={16} aria-hidden="true" />
        </button>
      </div>
    </details>
  );
}

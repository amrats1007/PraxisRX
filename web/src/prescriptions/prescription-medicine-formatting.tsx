import { useEffect, useRef, useState } from "react";
import {
  AArrowDown,
  AArrowUp,
  Bold,
  CaseSensitive,
  Highlighter,
  Italic,
  RotateCcw,
  Type,
  Underline,
} from "lucide-react";
import { useApp } from "../shared/ui";
import {
  prescriptionFontLabel,
  prescriptionFontOptions,
  prescriptionTextStyle,
} from "./prescription-text-format";
import type { PrescriptionTextFormat } from "./prescription-text-format";

const MIN_FONT_SIZE = 6;
const MAX_FONT_SIZE = 40;
const DEFAULT_FONT_SIZE = 12;

export function PrescriptionFormatToggle({
  medicineName,
  open,
  panelId,
  onToggle,
}: {
  medicineName: string;
  open: boolean;
  panelId: string;
  onToggle: () => void;
}) {
  const { lang } = useApp(),
    ar = lang === "ar",
    label = (ar ? "تنسيق النص" : "Text Formatting") + " · " + medicineName;
  return (
    <button
      type="button"
      className="prescription-format-toggle"
      aria-label={label}
      data-tooltip={ar ? "تنسيق النص" : "Text Formatting"}
      aria-expanded={open}
      aria-controls={panelId}
      onClick={onToggle}
    >
      <Type size={16} aria-hidden="true" />
    </button>
  );
}

export function PrescriptionFormatPanel({
  id,
  hidden,
  medicineName,
  nameFormat,
  doseFormat,
  onChange,
}: {
  id: string;
  hidden?: boolean;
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
  const [menu, setMenu] = useState<"font" | "highlight" | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (menu)
      menuRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [menu]);
  const format = (target === "nameFormat" ? nameFormat : doseFormat) || {};
  const update = (change: Partial<PrescriptionTextFormat>) => {
    const next = { ...format, ...change };
    for (const key of Object.keys(next) as (keyof PrescriptionTextFormat)[])
      if (next[key] === undefined) delete next[key];
    onChange(target, Object.keys(next).length ? next : undefined);
  };
  const fontSize = format.fontSize || DEFAULT_FONT_SIZE;
  const stepFontSize = (delta: number) =>
    update({
      fontSize: Math.min(
        MAX_FONT_SIZE,
        Math.max(MIN_FONT_SIZE, fontSize + delta),
      ),
    });
  const choose = (change: Partial<PrescriptionTextFormat>) => {
    update(change);
  };
  const fonts = prescriptionFontOptions.map((font) => ({
    value: font.value,
    label: ar ? font.ar : font.en,
  }));
  const highlights = [
    { value: "", label: ar ? "بدون تظليل" : "None" },
    { value: "yellow", label: ar ? "أصفر" : "Yellow" },
    { value: "green", label: ar ? "أخضر" : "Green" },
    { value: "pink", label: ar ? "وردي" : "Pink" },
    { value: "blue", label: ar ? "أزرق" : "Blue" },
  ];
  return (
    <div id={id} className="prescription-format-panel" hidden={hidden}>
      <div
        className="prescription-format-toolbar"
        role="toolbar"
        aria-label={(ar ? "تنسيق " : "Formatting for ") + medicineName}
      >
        <div
          className="prescription-format-target"
          role="group"
          aria-label={ar ? "تطبيق التنسيق على" : "Apply Formatting to"}
        >
          <button
            type="button"
            aria-pressed={target === "nameFormat"}
            onClick={() => setTarget("nameFormat")}
          >
            {ar ? "الدواء" : "Medicine Name"}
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
              className="prescription-format-icon"
              aria-label={label}
              data-tooltip={label}
              aria-pressed={!!format[key]}
              onClick={() => update({ [key]: !format[key] })}
            >
              <Icon size={16} aria-hidden="true" />
            </button>
          ))}
        </div>
        <button
          type="button"
          className="prescription-format-icon"
          aria-label={ar ? "تصغير حجم الخط" : "Decrease Font Size"}
          data-tooltip={
            (ar ? "تصغير حجم الخط" : "Decrease Font Size") + ` (${fontSize} pt)`
          }
          disabled={fontSize <= MIN_FONT_SIZE}
          onClick={() => stepFontSize(-1)}
        >
          <AArrowDown size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="prescription-format-icon"
          aria-label={ar ? "تكبير حجم الخط" : "Increase Font Size"}
          data-tooltip={
            (ar ? "تكبير حجم الخط" : "Increase Font Size") + ` (${fontSize} pt)`
          }
          disabled={fontSize >= MAX_FONT_SIZE}
          onClick={() => stepFontSize(1)}
        >
          <AArrowUp size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="prescription-format-icon"
          aria-label={ar ? "نوع الخط" : "Font"}
          data-tooltip={
            (ar ? "نوع الخط" : "Font") +
            (format.font ? " · " + prescriptionFontLabel(format.font, ar) : "")
          }
          aria-expanded={menu === "font"}
          onClick={() => setMenu(menu === "font" ? null : "font")}
        >
          <CaseSensitive size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="prescription-format-icon"
          aria-label={ar ? "تظليل" : "Highlight"}
          data-tooltip={ar ? "تظليل" : "Highlight"}
          aria-expanded={menu === "highlight"}
          onClick={() => setMenu(menu === "highlight" ? null : "highlight")}
        >
          <Highlighter size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="prescription-format-icon"
          aria-label={ar ? "إعادة التنسيق الافتراضي" : "Reset Formatting"}
          data-tooltip={ar ? "إعادة التنسيق الافتراضي" : "Reset Formatting"}
          onClick={() => onChange(target, undefined)}
        >
          <RotateCcw size={16} aria-hidden="true" />
        </button>
        {menu === "font" && (
          <div
            ref={menuRef}
            className="prescription-format-options"
            role="group"
            aria-label={ar ? "نوع الخط" : "Font"}
          >
            {fonts.map((font) => (
              <button
                key={font.value}
                type="button"
                aria-pressed={format.font === font.value}
                style={prescriptionTextStyle({ font: font.value })}
                onClick={() => choose({ font: font.value })}
              >
                {font.label}
              </button>
            ))}
          </div>
        )}
        {menu === "highlight" && (
          <div
            ref={menuRef}
            className="prescription-format-options prescription-format-colors"
            role="group"
            aria-label={ar ? "تظليل" : "Highlight"}
          >
            {highlights.map((highlight) => (
              <button
                key={highlight.value || "none"}
                type="button"
                className="prescription-format-color"
                data-color={highlight.value || "none"}
                aria-label={highlight.label}
                data-tooltip={highlight.label}
                aria-pressed={(format.highlight || "") === highlight.value}
                onClick={() =>
                  choose({
                    highlight: (highlight.value ||
                      undefined) as PrescriptionTextFormat["highlight"],
                  })
                }
              >
                <span aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

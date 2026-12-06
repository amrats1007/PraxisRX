import { IdCard } from "lucide-react";
import type { Row } from "../shared/api";
import { fieldPlaceholder } from "../shared/field-placeholder";
import { useApp } from "../shared/ui";
import {
  fontWeightOptions,
  prescriptionFontOptions,
} from "./prescription-text-format";

export const prescriptionPatientFieldKeys = [
  "patientFileNumber",
  "patientName",
  "printDate",
  "patientAge",
  "patientWeight",
] as const;
type PatientFieldKey = (typeof prescriptionPatientFieldKeys)[number];

const names: Record<PatientFieldKey, [string, string]> = {
  patientFileNumber: ["رقم الملف", "File Number"],
  patientName: ["الاسم", "Name"],
  printDate: ["تاريخ الطباعة", "Print Date"],
  patientAge: ["السن", "Age"],
  patientWeight: ["الوزن", "Weight"],
};

const MM_PER_PT = 0.3528;

/** A line box tall enough for Arabic marks at the chosen size. */
export function patientFieldHeight(fontSize: number) {
  return Math.round((fontSize * MM_PER_PT * 2.2 + 1) * 10) / 10;
}

function defaultPatientField(layout: Row, key: PatientFieldKey): Row {
  const index = prescriptionPatientFieldKeys.indexOf(key);
  const margins = layout.margins || { top: 8, right: 8, bottom: 8, left: 8 };
  const available = layout.widthMm - margins.left - margins.right;
  const width = Math.max(10, Math.floor((available - 4) / 2));
  const fontSize = 11;
  return {
    id: crypto.randomUUID(),
    key,
    text: "",
    label: "",
    x: margins.left + (index % 2) * (width + 4),
    y: margins.top + Math.floor(index / 2) * (patientFieldHeight(fontSize) + 1),
    width,
    height: patientFieldHeight(fontSize),
    font: "Amiri",
    fontSize,
    fontWeight: "normal",
    alignment: "right",
    rtl: true,
    visible: false,
  };
}

/** Sample values for the administration preview. */
export function samplePatientFieldValues(layout: Row, ar: boolean): Row {
  const visible = new Set(
    (layout.fields || [])
      .filter((f: Row) => f.visible)
      .map((f: Row) => f.key),
  );
  const today = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = ar
    ? `${today.getFullYear()}/${pad(today.getMonth() + 1)}/${pad(today.getDate())}`
    : `${pad(today.getDate())}/${pad(today.getMonth() + 1)}/${today.getFullYear()}`;
  const samples: Record<PatientFieldKey, string> = {
    patientFileNumber: "1024",
    patientName: ar ? "اسم المريض التجريبي" : "Sample Patient",
    printDate: date,
    patientAge: ar ? "سنتان و3 أشهر" : "2 years 3 months",
    patientWeight: ar ? "12.5 كجم" : "12.5 kg",
  };
  return Object.fromEntries(
    prescriptionPatientFieldKeys
      .filter((key) => visible.has(key))
      .map((key) => [key, samples[key]]),
  );
}

export function PrintPatientFieldsControls({
  layout,
  onChange,
}: {
  layout: Row;
  onChange: (layout: Row) => void;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const margins = layout.margins || { top: 8, right: 8, bottom: 8, left: 8 };
  const flowStartY = layout.prescriptionStyle?.flow?.startY;
  const fieldFor = (key: PatientFieldKey) =>
    (layout.fields || []).find((f: Row) => f.key === key) ||
    defaultPatientField(layout, key);
  const update = (key: PatientFieldKey, change: Row) => {
    const fields = layout.fields || [];
    const current = fieldFor(key);
    const next = { ...current, ...change };
    if ("fontSize" in change) next.height = patientFieldHeight(next.fontSize);
    onChange({
      ...layout,
      fields: fields.some((f: Row) => f.key === key)
        ? fields.map((f: Row) => (f.key === key ? next : f))
        : [...fields, next],
    });
  };
  const number = (
    label: string,
    value: number,
    min: number,
    max: number,
    change: (value: number) => void,
  ) => (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        lang="en"
        placeholder={fieldPlaceholder(label, "number")}
        min={min}
        max={max}
        step="0.5"
        value={value ?? 0}
        onChange={(e) => change(Number(e.target.value))}
      />
    </label>
  );
  const select = (
    label: string,
    value: string,
    options: string[][],
    change: (value: string) => void,
  ) => (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(e) => change(e.target.value)}>
        {options.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <section className="print-format-section print-patient-fields">
      <header className="print-format-section-head">
        <h3>
          <IdCard size={19} aria-hidden="true" />
          {ar
            ? "بيانات المريض على الروشتة"
            : "Patient Details on the Prescription"}
        </h3>
        <p className="muted">
        {ar
          ? "حدد البيانات التي تُطبع ومكان كل منها بالمليمتر من أعلى ويسار الورقة. البيانات أعلى بداية الأدوية لا يجب أن تتقاطع معها، والبيانات أسفلها تقلل المساحة المتاحة للأدوية."
          : "Choose which details print and where, in millimeters from the paper's top-left corner. Details above the medicine start must not cross it; details below it reduce the space for medicines."}
        </p>
      </header>
      {prescriptionPatientFieldKeys.map((key) => {
        const field = fieldFor(key);
        const [nameAr, nameEn] = names[key];
        const name = ar ? nameAr : nameEn;
        const crossesFlow =
          field.visible &&
          typeof flowStartY === "number" &&
          field.y <= flowStartY &&
          field.y + field.height > flowStartY;
        return (
          <div className="print-patient-field" key={key}>
            <label className="check system-toggle">
              <input
                type="checkbox"
                checked={!!field.visible}
                onChange={(e) => update(key, { visible: e.target.checked })}
              />
              {ar ? `إظهار ${name}` : `Show ${name.toLowerCase()}`}
            </label>
            <fieldset disabled={!field.visible}>
              <div className="print-format-grid">
                <label className="field">
                  <span>
                    {ar ? `تسمية ${name} المطبوعة` : `Printed ${name.toLowerCase()} Label`}
                  </span>
                  <input
                    type="text"
                    maxLength={200}
                    value={field.label || ""}
                    placeholder={ar ? `مثل: ${name}:` : `e.g. ${name}:`}
                    onChange={(e) => update(key, { label: e.target.value })}
                  />
                </label>
                {number(
                  ar ? "من اليسار (مم)" : "From Left (mm)",
                  field.x,
                  margins.left,
                  layout.widthMm - margins.right - field.width,
                  (x) => update(key, { x }),
                )}
                {number(
                  ar ? "من أعلى (مم)" : "From Top (mm)",
                  field.y,
                  margins.top,
                  layout.heightMm - margins.bottom - field.height,
                  (y) => update(key, { y }),
                )}
                {number(
                  ar ? "العرض (مم)" : "Width (mm)",
                  field.width,
                  10,
                  layout.widthMm - margins.left - margins.right,
                  (width) => update(key, { width }),
                )}
                {select(
                  ar ? "الخط" : "Font",
                  field.font,
                  prescriptionFontOptions.map((font): [string, string] => [
                    font.value,
                    ar ? font.ar : font.en,
                  ]),
                  (font) => update(key, { font }),
                )}
                {number(
                  ar ? "حجم الخط" : "Font Size",
                  field.fontSize,
                  6,
                  40,
                  (fontSize) => update(key, { fontSize }),
                )}
                {select(
                  ar ? "ثقل الخط" : "Font Weight",
                  field.fontWeight || "normal",
                  fontWeightOptions(ar),
                  (fontWeight) => update(key, { fontWeight }),
                )}
                {select(
                  ar ? "المحاذاة" : "Alignment",
                  field.alignment,
                  [
                    ["right", ar ? "يمين" : "Right"],
                    ["left", ar ? "يسار" : "Left"],
                    ["center", ar ? "وسط" : "Center"],
                  ],
                  (alignment) =>
                    update(key, { alignment, rtl: alignment !== "left" }),
                )}
              </div>
              {crossesFlow && (
                <p className="print-patient-field-warning" role="status">
                  {ar
                    ? "هذا الحقل يتقاطع مع بداية طباعة الأدوية. حرّكه لأعلى أو لأسفل."
                    : "This field crosses the medicine print start. Move it up or down."}
                </p>
              )}
            </fieldset>
          </div>
        );
      })}
    </section>
  );
}

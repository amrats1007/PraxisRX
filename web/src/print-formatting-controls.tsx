import { fieldPlaceholder } from "./field-placeholder";
import { type Row } from "./api";
import { useApp } from "./ui";
import { FileText, Move, Pill, Ruler } from "lucide-react";
import { PrintTestControls } from "./print-test-controls";
import { PrintPatientFieldsControls } from "./print-patient-fields-controls";
import {
  fontWeightOptions,
  prescriptionFontOptions,
} from "./prescription-text-format";

export function newPrescriptionLayout(): Row {
  return {
    widthMm: 148,
    heightMm: 210,
    orientation: "portrait",
    margins: { top: 8, right: 8, bottom: 8, left: 8 },
    preprinted: true,
    referenceAssetId: "",
    prescriptionStyle: {
      medicineSpacing: 4,
      detailsOnNewLine: true,
      marker: "none",
      separator: "none",
      flow: {
        startX: 15,
        startY: 50,
        medicinesPerRow: 1,
        instructionSeparator: "none",
      },
    },
    fields: [
      {
        id: crypto.randomUUID(),
        key: "medicines",
        text: "",
        x: 15,
        y: 50,
        width: 118,
        height: 125,
        font: "Amiri",
        fontSize: 12,
        alignment: "left",
        rtl: false,
        visible: true,
      },
      {
        id: crypto.randomUUID(),
        key: "instructions",
        text: "",
        x: 15,
        y: 178,
        width: 118,
        height: 24,
        font: "Amiri",
        fontSize: 12,
        alignment: "right",
        rtl: true,
        visible: true,
      },
    ],
  };
}

// Only the administration draft is normalized. Published revisions keep their
// stored body so their clinical preview and issued output remain unchanged.
export function prescriptionFlowDraft(layout: Row): Row {
  if (layout.prescriptionStyle?.flow) return layout;
  const medicines = (layout.fields || []).find(
    (f: Row) => f.key === "medicines",
  );
  return {
    ...layout,
    prescriptionStyle: {
      ...layout.prescriptionStyle,
      flow: {
        startX: medicines?.x ?? 15,
        startY: medicines?.y ?? 50,
        medicinesPerRow: 1,
        instructionSeparator: "none",
      },
    },
  };
}

export function PrintFormattingControls({
  layout,
  onChange,
}: {
  layout: Row;
  onChange: (layout: Row) => void;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const style = {
    medicineSpacing: 0,
    detailsOnNewLine: false,
    marker: "none",
    separator: "none",
    ...layout.prescriptionStyle,
  };
  const flow = prescriptionFlowDraft(layout).prescriptionStyle.flow;
  const updateStyle = (key: string, value: any) =>
    onChange({ ...layout, prescriptionStyle: { ...style, [key]: value } });
  const updateFlow = (change: Row) =>
    updateStyle("flow", { ...flow, ...change });
  const defaults = newPrescriptionLayout;
  const content = (key: string) =>
    (layout.fields || []).find((f: Row) => f.key === key) ||
    defaults().fields.find((f: Row) => f.key === key);
  const updateField = (key: string, change: Row) => {
    const fields = layout.fields || [];
    const exists = fields.some((f: Row) => f.key === key);
    onChange({
      ...layout,
      fields: exists
        ? fields.map((f: Row) => (f.key === key ? { ...f, ...change } : f))
        : [...fields, { ...content(key), ...change }],
    });
  };
  const number = (
    label: string,
    value: number,
    min: number,
    max: number,
    change: (v: number) => void,
  ) => (
    <label className="field">
      <span>{label}</span>
      <input
        placeholder={fieldPlaceholder(label, "number")}
        type="number"
        lang="en"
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
    change: (v: string) => void,
  ) => (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(e) => change(e.target.value)}>
        {options.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="wide print-formatting">
      <section className="print-format-section">
        <header className="print-format-section-head">
          <h3>
            <Pill size={19} aria-hidden="true" />
            {ar ? "تنسيق الأدوية" : "Medicine formatting"}
          </h3>
          <p className="muted">
            {ar
              ? "تُستخدم الأسماء المسجلة للدواء والجرعة باللغة المختارة. تبقى المقادير والتعليمات كما تم تسجيلها."
              : "Uses the saved medicine and dose names in the selected languages. Amounts and instructions remain as recorded."}
          </p>
        </header>
        <div className="print-format-grid">
          {select(
            ar ? "لغة اسم الدواء" : "Medicine name language",
            style.medicineLanguage || "",
            [
              ["", ar ? "لغة العرض" : "Display language"],
              ["ar", ar ? "العربية" : "Arabic"],
              ["en", ar ? "الإنجليزية" : "English"],
            ],
            (v) => updateStyle("medicineLanguage", v),
          )}
          {select(
            ar ? "لغة الجرعة" : "Dose language",
            style.doseLanguage || "",
            [
              ["", ar ? "لغة العرض" : "Display language"],
              ["ar", ar ? "العربية" : "Arabic"],
              ["en", ar ? "الإنجليزية" : "English"],
            ],
            (v) => updateStyle("doseLanguage", v),
          )}
          {select(
            ar ? "عدد الأدوية في الصف" : "Medicines per row",
            String(flow.medicinesPerRow),
            [
              ["1", ar ? "دواء واحد" : "One medicine"],
              ["2", ar ? "دواءان" : "Two medicines"],
            ],
            (v) => updateFlow({ medicinesPerRow: Number(v) }),
          )}
          {number(
            ar ? "حجم خط الأدوية" : "Medicine font size",
            content("medicines").fontSize,
            6,
            40,
            (v) => updateField("medicines", { fontSize: v }),
          )}
          {number(
            ar ? "تباعد سطور الأدوية (مم)" : "Medicine line spacing (mm)",
            content("medicines").lineSpacing || 0,
            0,
            12,
            (v) => updateField("medicines", { lineSpacing: v }),
          )}
          {number(
            ar ? "المسافة بين الأدوية (مم)" : "Space between medicines (mm)",
            style.medicineSpacing,
            style.separator && style.separator !== "none" ? 1 : 0,
            25,
            (v) => updateStyle("medicineSpacing", v),
          )}
          {select(
            ar ? "علامة بداية الدواء" : "Medicine marker",
            style.marker || "none",
            [
              ["none", ar ? "بدون علامة" : "None"],
              ["bullet", ar ? "نقطة •" : "Bullet •"],
              ["dash", ar ? "شرطة -" : "Dash -"],
              ["number", ar ? "ترقيم 1، 2، 3" : "Numbers 1, 2, 3"],
              ["rx", "Rx"],
            ],
            (v) => updateStyle("marker", v),
          )}
          {select(
            ar ? "الفاصل بين الأدوية" : "Medicine separator",
            style.separator || "none",
            [
              ["none", ar ? "بدون فاصل" : "None"],
              ["solid", ar ? "خط متصل" : "Solid line"],
              ["dashed", ar ? "خط متقطع" : "Dashed line"],
            ],
            (v) =>
              onChange({
                ...layout,
                prescriptionStyle: {
                  ...style,
                  separator: v,
                  medicineSpacing:
                    v !== "none"
                      ? Math.max(1, style.medicineSpacing)
                      : style.medicineSpacing,
                },
              }),
          )}
          {select(
            ar ? "خط الأدوية" : "Medicine font",
            content("medicines").font,
            prescriptionFontOptions.map((font): [string, string] => [
              font.value,
              ar ? font.ar : font.en,
            ]),
            (v) => updateField("medicines", { font: v }),
          )}
          {select(
            ar ? "ثقل خط الأدوية" : "Medicine font weight",
            content("medicines").fontWeight || "normal",
            fontWeightOptions(ar),
            (v) => updateField("medicines", { fontWeight: v }),
          )}
          {select(
            ar ? "محاذاة الأدوية" : "Medicine alignment",
            content("medicines").alignment,
            [
              ["left", ar ? "يسار" : "Left"],
              ["right", ar ? "يمين" : "Right"],
              ["center", ar ? "وسط" : "Center"],
            ],
            (v) => updateField("medicines", { alignment: v }),
          )}
        </div>
        <div className="print-format-switches print-format-switch-row">
          <label className="check system-toggle">
            <input
              type="checkbox"
              checked={!!style.detailsOnNewLine}
              onChange={(e) =>
                updateStyle("detailsOnNewLine", e.target.checked)
              }
            />
            {ar ? "الجرعة في سطر مستقل" : "Dose on a separate line"}
          </label>
          <label className="check system-toggle">
            <input
              type="checkbox"
              checked={!!content("medicines").rtl}
              onChange={(e) =>
                updateField("medicines", { rtl: e.target.checked })
              }
            />
            {ar
              ? "اتجاه الأدوية من اليمين إلى اليسار"
              : "Right-to-left medicine text"}
          </label>
        </div>
      </section>
      <PrintTestControls layout={layout} onChange={onChange} />
      <PrintPatientFieldsControls layout={layout} onChange={onChange} />
      <section className="print-format-section">
        <header className="print-format-section-head">
          <h3>
            <FileText size={19} aria-hidden="true" />
            {ar ? "تنسيق التعليمات" : "Instruction formatting"}
          </h3>
          <p className="muted">
            {ar
              ? "تبدأ التعليمات بعد آخر دواء مباشرة. عند امتلاء الورقة، تكمل الروشتة في ورقة جديدة بنفس الإعدادات."
              : "Instructions follow the last medicine. When the paper fills, the prescription continues on another sheet with the same settings."}
          </p>
        </header>
        <div className="print-format-grid">
          {select(
            ar ? "الفاصل قبل التعليمات" : "Divider before instructions",
            flow.instructionSeparator,
            [
              ["none", ar ? "بدون فاصل" : "None"],
              ["solid", ar ? "خط متصل" : "Solid line"],
              ["dashed", ar ? "خط متقطع" : "Dashed line"],
            ],
            (v) => updateFlow({ instructionSeparator: v }),
          )}
          {number(
            ar ? "حجم خط التعليمات" : "Instruction font size",
            content("instructions").fontSize,
            6,
            40,
            (v) => updateField("instructions", { fontSize: v }),
          )}
          {select(
            ar ? "ثقل خط التعليمات" : "Instruction font weight",
            content("instructions").fontWeight || "normal",
            fontWeightOptions(ar),
            (v) => updateField("instructions", { fontWeight: v }),
          )}
          {number(
            ar ? "تباعد سطور التعليمات (مم)" : "Instruction line spacing (mm)",
            content("instructions").lineSpacing || 0,
            0,
            12,
            (v) => updateField("instructions", { lineSpacing: v }),
          )}
          {select(
            ar ? "محاذاة التعليمات" : "Instruction alignment",
            content("instructions").alignment,
            [
              ["right", ar ? "يمين" : "Right"],
              ["left", ar ? "يسار" : "Left"],
              ["center", ar ? "وسط" : "Center"],
            ],
            (v) => updateField("instructions", { alignment: v }),
          )}
        </div>
      </section>
      <div className="print-paper-settings">
        <details>
          <summary>
            <Move size={18} aria-hidden="true" />
            {ar
              ? "بداية الطباعة وهوامش الورق"
              : "Print start and paper margins"}
          </summary>
          <div className="print-format-grid">
            {number(
              ar
                ? "بداية الطباعة من اليسار (مم)"
                : "Print start from left (mm)",
              flow.startX,
              layout.margins.left,
              layout.widthMm - layout.margins.right,
              (v) => updateFlow({ startX: v }),
            )}
            {number(
              ar ? "بداية الطباعة من أعلى (مم)" : "Print start from top (mm)",
              flow.startY,
              layout.margins.top,
              layout.heightMm - layout.margins.bottom,
              (v) => updateFlow({ startY: v }),
            )}
            {(
              [
                [
                  "top",
                  ar ? "هامش الورق العلوي (مم)" : "Top paper margin (mm)",
                  layout.heightMm,
                ],
                [
                  "right",
                  ar ? "هامش الورق الأيمن (مم)" : "Right paper margin (mm)",
                  layout.widthMm,
                ],
                [
                  "bottom",
                  ar ? "هامش الورق السفلي (مم)" : "Bottom paper margin (mm)",
                  layout.heightMm,
                ],
                [
                  "left",
                  ar ? "هامش الورق الأيسر (مم)" : "Left paper margin (mm)",
                  layout.widthMm,
                ],
              ] as const
            ).map(([key, label, max]) => (
              <div key={key}>
                {number(label, layout.margins[key], 0, max, (v) =>
                  onChange({
                    ...layout,
                    margins: { ...layout.margins, [key]: v },
                  }),
                )}
              </div>
            ))}
          </div>
        </details>
        <details>
          <summary>
            <Ruler size={18} aria-hidden="true" />
            {ar ? "مقاس ورق الروشتة" : "Prescription paper size"}
          </summary>
          <div className="print-format-grid">
            {number(
              ar ? "عرض الورق (مم)" : "Paper width (mm)",
              layout.widthMm,
              50,
              500,
              (v) =>
                onChange({
                  ...layout,
                  widthMm: v,
                  orientation: v > layout.heightMm ? "landscape" : "portrait",
                }),
            )}
            {number(
              ar ? "ارتفاع الورق (مم)" : "Paper height (mm)",
              layout.heightMm,
              50,
              500,
              (v) =>
                onChange({
                  ...layout,
                  heightMm: v,
                  orientation: layout.widthMm > v ? "landscape" : "portrait",
                }),
            )}
          </div>
        </details>
      </div>
    </div>
  );
}

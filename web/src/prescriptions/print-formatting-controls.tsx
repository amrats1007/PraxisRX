import { fieldPlaceholder } from "../shared/field-placeholder";
import { type Row } from "../shared/api";
import {
  isTreatmentPlanLayout,
  treatmentPlanPurpose,
} from "./print-template-purpose";

export { isTreatmentPlanLayout };
import { useApp } from "../shared/ui";
import { FileText, Heading, Move, Pill, Ruler } from "lucide-react";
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

/**
 * A treatment plan sheet: the same paper and flow as a prescription, with a
 * separate title above the plan text and no medicine area. The title repeats
 * on every sheet when a long plan continues on another paper.
 */
export function newTreatmentPlanLayout(): Row {
  const layout = newPrescriptionLayout();
  return {
    ...layout,
    purpose: treatmentPlanPurpose,
    fields: [
      {
        id: crypto.randomUUID(),
        key: "",
        text: "خطة العلاج",
        x: 15,
        y: 30,
        width: 118,
        height: 18,
        font: "Amiri",
        fontSize: 18,
        fontWeight: "bold",
        alignment: "center",
        rtl: true,
        visible: true,
      },
      {
        ...layout.fields.find((f: Row) => f.key === "instructions"),
        id: crypto.randomUUID(),
        y: 50,
        height: 150,
        fontSize: 13,
      },
    ],
  };
}

/** The static title field of a treatment plan layout. */
export function treatmentPlanTitleField(layout: Row): Row | undefined {
  return (layout.fields || []).find(
    (f: Row) => !f.key && typeof f.text === "string",
  );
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
  const treatmentPlan = isTreatmentPlanLayout(layout);
  const title = treatmentPlanTitleField(layout);
  const updateTitle = (change: Row) =>
    onChange({
      ...layout,
      fields: (layout.fields || []).map((f: Row) =>
        f === title ? { ...f, ...change } : f,
      ),
    });
  const alignmentOptions = [
    ["right", ar ? "يمين" : "Right"],
    ["left", ar ? "يسار" : "Left"],
    ["center", ar ? "وسط" : "Center"],
  ];
  return (
    <div className="wide print-formatting">
      {treatmentPlan && title && (
        <section className="print-format-section treatment-plan-title-format">
          <header className="print-format-section-head">
            <h3>
              <Heading size={19} aria-hidden="true" />
              {ar ? "عنوان خطة العلاج" : "Treatment Plan Title"}
            </h3>
            <p className="muted">
              {ar
                ? "يُطبع العنوان أعلى نص الخطة، ويتكرر في كل ورقة إذا طالت الخطة."
                : "The title prints above the plan text and repeats on every sheet of a long plan."}
            </p>
          </header>
          <div className="print-format-grid">
            <label className="field">
              <span>{ar ? "نص العنوان" : "Title Text"}</span>
              <input
                placeholder={fieldPlaceholder(
                  ar ? "نص العنوان" : "Title Text",
                  "text",
                )}
                dir="auto"
                maxLength={200}
                value={title.text}
                onChange={(e) => updateTitle({ text: e.target.value })}
              />
            </label>
            {number(
              ar ? "حجم خط العنوان" : "Title Font Size",
              title.fontSize,
              6,
              40,
              (v) => updateTitle({ fontSize: v }),
            )}
            {select(
              ar ? "خط العنوان" : "Title Font",
              title.font,
              prescriptionFontOptions.map((font): [string, string] => [
                font.value,
                ar ? font.ar : font.en,
              ]),
              (v) => updateTitle({ font: v }),
            )}
            {select(
              ar ? "ثقل خط العنوان" : "Title Font Weight",
              title.fontWeight || "normal",
              fontWeightOptions(ar),
              (v) => updateTitle({ fontWeight: v }),
            )}
            {select(
              ar ? "محاذاة العنوان" : "Title Alignment",
              title.alignment,
              alignmentOptions,
              (v) => updateTitle({ alignment: v }),
            )}
            {number(
              ar ? "موضع العنوان من أعلى (مم)" : "Title Position from Top (mm)",
              title.y,
              layout.margins.top,
              flow.startY - title.height,
              (v) => updateTitle({ y: v }),
            )}
            {number(
              ar ? "ارتفاع مساحة العنوان (مم)" : "Title Area Height (mm)",
              title.height,
              4,
              flow.startY - title.y,
              (v) => updateTitle({ height: v }),
            )}
          </div>
        </section>
      )}
      {!treatmentPlan && (
        <section className="print-format-section">
          <header className="print-format-section-head">
            <h3>
              <Pill size={19} aria-hidden="true" />
              {ar ? "تنسيق الأدوية" : "Medicine Formatting"}
            </h3>
            <p className="muted">
              {ar
                ? "تُستخدم الأسماء المسجلة للدواء والجرعة باللغة المختارة. تبقى المقادير والتعليمات كما تم تسجيلها."
                : "Uses the saved medicine and dose names in the selected languages. Amounts and instructions remain as recorded."}
            </p>
          </header>
          <div className="print-format-grid">
            {select(
              ar ? "لغة اسم الدواء" : "Medicine Name Language",
              style.medicineLanguage || "",
              [
                ["", ar ? "لغة العرض" : "Display Language"],
                ["ar", ar ? "العربية" : "Arabic"],
                ["en", ar ? "الإنجليزية" : "English"],
              ],
              (v) => updateStyle("medicineLanguage", v),
            )}
            {select(
              ar ? "لغة الجرعة" : "Dose Language",
              style.doseLanguage || "",
              [
                ["", ar ? "لغة العرض" : "Display Language"],
                ["ar", ar ? "العربية" : "Arabic"],
                ["en", ar ? "الإنجليزية" : "English"],
              ],
              (v) => updateStyle("doseLanguage", v),
            )}
            {select(
              ar ? "عدد الأدوية في الصف" : "Medicines per Row",
              String(flow.medicinesPerRow),
              [
                ["1", ar ? "دواء واحد" : "One Medicine"],
                ["2", ar ? "دواءان" : "Two Medicines"],
              ],
              (v) => updateFlow({ medicinesPerRow: Number(v) }),
            )}
            {number(
              ar ? "حجم خط الأدوية" : "Medicine Font Size",
              content("medicines").fontSize,
              6,
              40,
              (v) => updateField("medicines", { fontSize: v }),
            )}
            {number(
              ar ? "تباعد سطور الأدوية (مم)" : "Medicine Line Spacing (mm)",
              content("medicines").lineSpacing || 0,
              0,
              12,
              (v) => updateField("medicines", { lineSpacing: v }),
            )}
            {number(
              ar ? "المسافة بين الأدوية (مم)" : "Space Between Medicines (mm)",
              style.medicineSpacing,
              style.separator && style.separator !== "none" ? 1 : 0,
              25,
              (v) => updateStyle("medicineSpacing", v),
            )}
            {select(
              ar ? "علامة بداية الدواء" : "Medicine Marker",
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
              ar ? "الفاصل بين الأدوية" : "Medicine Separator",
              style.separator || "none",
              [
                ["none", ar ? "بدون فاصل" : "None"],
                ["solid", ar ? "خط متصل" : "Solid Line"],
                ["dashed", ar ? "خط متقطع" : "Dashed Line"],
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
              ar ? "خط الأدوية" : "Medicine Font",
              content("medicines").font,
              prescriptionFontOptions.map((font): [string, string] => [
                font.value,
                ar ? font.ar : font.en,
              ]),
              (v) => updateField("medicines", { font: v }),
            )}
            {select(
              ar ? "ثقل خط الأدوية" : "Medicine Font Weight",
              content("medicines").fontWeight || "normal",
              fontWeightOptions(ar),
              (v) => updateField("medicines", { fontWeight: v }),
            )}
            {select(
              ar ? "محاذاة الأدوية" : "Medicine Alignment",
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
              {ar ? "الجرعة في سطر مستقل" : "Dose on a Separate Line"}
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
                : "Right-to-Left Medicine Text"}
            </label>
          </div>
        </section>
      )}
      {!treatmentPlan && (
        <PrintTestControls layout={layout} onChange={onChange} />
      )}
      {!treatmentPlan && (
        <PrintPatientFieldsControls layout={layout} onChange={onChange} />
      )}
      <section className="print-format-section">
        <header className="print-format-section-head">
          <h3>
            <FileText size={19} aria-hidden="true" />
            {treatmentPlan
              ? ar
                ? "تنسيق نص خطة العلاج"
                : "Treatment Plan Text Formatting"
              : ar
                ? "تنسيق التعليمات"
                : "Instruction Formatting"}
          </h3>
          <p className="muted">
            {treatmentPlan
              ? ar
                ? "يبدأ نص الخطة من موضع بداية الطباعة. عند امتلاء الورقة، تكمل الخطة في ورقة جديدة بنفس الإعدادات."
                : "The plan text starts at the print start. When the paper fills, the plan continues on another sheet with the same settings."
              : ar
                ? "تبدأ التعليمات بعد آخر دواء مباشرة. عند امتلاء الورقة، تكمل الروشتة في ورقة جديدة بنفس الإعدادات."
                : "Instructions follow the last medicine. When the paper fills, the prescription continues on another sheet with the same settings."}
          </p>
        </header>
        <div className="print-format-grid">
          {!treatmentPlan &&
            select(
              ar ? "الفاصل قبل التعليمات" : "Divider Before Instructions",
              flow.instructionSeparator,
              [
                ["none", ar ? "بدون فاصل" : "None"],
                ["solid", ar ? "خط متصل" : "Solid Line"],
                ["dashed", ar ? "خط متقطع" : "Dashed Line"],
              ],
              (v) => updateFlow({ instructionSeparator: v }),
            )}
          {number(
            ar ? "حجم خط التعليمات" : "Instruction Font Size",
            content("instructions").fontSize,
            6,
            40,
            (v) => updateField("instructions", { fontSize: v }),
          )}
          {treatmentPlan &&
            select(
              ar ? "خط التعليمات" : "Instruction Font",
              content("instructions").font,
              prescriptionFontOptions.map((font): [string, string] => [
                font.value,
                ar ? font.ar : font.en,
              ]),
              (v) => updateField("instructions", { font: v }),
            )}
          {select(
            ar ? "ثقل خط التعليمات" : "Instruction Font Weight",
            content("instructions").fontWeight || "normal",
            fontWeightOptions(ar),
            (v) => updateField("instructions", { fontWeight: v }),
          )}
          {number(
            ar ? "تباعد سطور التعليمات (مم)" : "Instruction Line Spacing (mm)",
            content("instructions").lineSpacing || 0,
            0,
            12,
            (v) => updateField("instructions", { lineSpacing: v }),
          )}
          {select(
            ar ? "محاذاة التعليمات" : "Instruction Alignment",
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
              : "Print Start and Paper Margins"}
          </summary>
          <div className="print-format-grid">
            {number(
              ar
                ? "بداية الطباعة من اليسار (مم)"
                : "Print Start from Left (mm)",
              flow.startX,
              layout.margins.left,
              layout.widthMm - layout.margins.right,
              (v) => updateFlow({ startX: v }),
            )}
            {number(
              ar ? "بداية الطباعة من أعلى (مم)" : "Print Start from Top (mm)",
              flow.startY,
              layout.margins.top,
              layout.heightMm - layout.margins.bottom,
              (v) => updateFlow({ startY: v }),
            )}
            {(
              [
                [
                  "top",
                  ar ? "هامش الورق العلوي (مم)" : "Top Paper Margin (mm)",
                  layout.heightMm,
                ],
                [
                  "right",
                  ar ? "هامش الورق الأيمن (مم)" : "Right Paper Margin (mm)",
                  layout.widthMm,
                ],
                [
                  "bottom",
                  ar ? "هامش الورق السفلي (مم)" : "Bottom Paper Margin (mm)",
                  layout.heightMm,
                ],
                [
                  "left",
                  ar ? "هامش الورق الأيسر (مم)" : "Left Paper Margin (mm)",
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
            {ar ? "مقاس ورق الروشتة" : "Prescription Paper Size"}
          </summary>
          <div className="print-format-grid">
            {number(
              ar ? "عرض الورق (مم)" : "Paper Width (mm)",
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
              ar ? "ارتفاع الورق (مم)" : "Paper Height (mm)",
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

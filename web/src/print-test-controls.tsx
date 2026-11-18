import { ClipboardList } from "lucide-react";
import type { Row } from "./api";
import { fieldPlaceholder } from "./field-placeholder";
import { useApp } from "./ui";
import {
  fontWeightOptions,
  prescriptionFontOptions,
} from "./prescription-text-format";

export function defaultPrescriptionTests(): Row {
  return {
    position: "after_medicines",
    testsPerRow: 1,
    nameLanguage: "",
    showTitle: true,
    title: "",
    showInstructions: true,
    marker: "bullet",
    separator: "none",
    spacing: 4,
  };
}

export function defaultPrescriptionTestsField(): Row {
  return {
    id: crypto.randomUUID(),
    key: "tests",
    text: "",
    x: 15,
    y: 130,
    width: 118,
    height: 30,
    font: "Amiri",
    fontSize: 12,
    alignment: "right",
    rtl: true,
    visible: false,
  };
}

export function PrintTestControls({
  layout,
  onChange,
}: {
  layout: Row;
  onChange: (layout: Row) => void;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const style = {
    ...defaultPrescriptionTests(),
    ...layout.prescriptionStyle?.tests,
  };
  const field =
    (layout.fields || []).find((f: Row) => f.key === "tests") ||
    defaultPrescriptionTestsField();
  const update = (change: Row = {}, fieldChange: Row = {}) => {
    const exists = (layout.fields || []).some((f: Row) => f.key === "tests");
    onChange({
      ...layout,
      prescriptionStyle: {
        ...layout.prescriptionStyle,
        tests: { ...style, ...change },
      },
      fields: exists
        ? layout.fields.map((f: Row) =>
            f.key === "tests" ? { ...f, ...fieldChange } : f,
          )
        : [...(layout.fields || []), { ...field, ...fieldChange }],
    });
  };
  const toggle = (
    label: string,
    checked: boolean,
    change: (value: boolean) => void,
  ) => (
    <label className="check system-toggle">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => change(e.target.checked)}
      />
      {label}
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
  const number = (
    label: string,
    value: number,
    max: number,
    change: (value: number) => void,
    min = 0,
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
        value={value}
        onChange={(e) => change(Number(e.target.value))}
      />
    </label>
  );
  return (
    <section className="print-format-section print-test-controls">
      <header className="print-format-section-head">
        <h3>
          <ClipboardList size={19} aria-hidden="true" />
          {ar ? "تنسيق الفحوصات" : "Test formatting"}
        </h3>
        <p className="muted">
          {ar
            ? "تُضاف الفحوصات المطلوبة في نفس الزيارة، باستثناء الطلبات الملغاة. لا تُطبع النتائج أو المرفقات."
            : "Includes requested tests from the same visit, excluding cancelled requests. Results and attachments are omitted."}
        </p>
      </header>
      <div className="print-format-switches">
        {toggle(
          ar
            ? "إظهار الفحوصات المطلوبة في الروشتة"
            : "Include requested tests on the prescription",
          !!field.visible,
          (visible) => update({}, { visible }),
        )}
        <fieldset
          className="print-test-dependent-switches"
          disabled={!field.visible}
        >
          {toggle(
            ar ? "إظهار عنوان الفحوصات" : "Show tests heading",
            style.showTitle,
            (showTitle) => update({ showTitle }),
          )}
          {toggle(
            ar ? "إظهار تعليمات الفحوصات" : "Show test instructions",
            style.showInstructions,
            (showInstructions) => update({ showInstructions }),
          )}
          {toggle(
            ar
              ? "اتجاه الفحوصات من اليمين إلى اليسار"
              : "Right-to-left test text",
            !!field.rtl,
            (rtl) => update({}, { rtl }),
          )}
        </fieldset>
      </div>
      <fieldset disabled={!field.visible}>
        <div className="print-format-grid">
          {select(
            ar ? "عدد الفحوصات في الصف" : "Tests per row",
            String(style.testsPerRow || 1),
            [
              ["1", ar ? "فحص واحد" : "One test"],
              ["2", ar ? "فحصان" : "Two tests"],
            ],
            (value) => update({ testsPerRow: Number(value) }),
          )}
          {select(
            ar ? "لغة اسم الفحص" : "Test name language",
            style.nameLanguage || "",
            [
              ["", ar ? "لغة العرض" : "Display language"],
              ["ar", ar ? "العربية" : "Arabic"],
              ["en", ar ? "الإنجليزية" : "English"],
            ],
            (nameLanguage) => update({ nameLanguage }),
          )}
          {select(
            ar ? "موضع الفحوصات" : "Tests position",
            style.position,
            [
              ["before_medicines", ar ? "قبل الأدوية" : "Before medicines"],
              ["after_medicines", ar ? "بعد الأدوية" : "After medicines"],
              [
                "after_instructions",
                ar ? "بعد التعليمات" : "After instructions",
              ],
            ],
            (position) => update({ position }),
          )}
          <label className="field">
            <span>{ar ? "عنوان قسم الفحوصات" : "Tests heading"}</span>
            <input
              type="text"
              maxLength={300}
              value={style.title}
              placeholder={ar ? "الفحوصات المطلوبة" : "Requested tests"}
              onChange={(e) => update({ title: e.target.value })}
            />
          </label>
          {select(
            ar ? "علامة بداية الفحص" : "Test marker",
            style.marker,
            [
              ["none", ar ? "بدون علامة" : "None"],
              ["bullet", ar ? "نقطة •" : "Bullet •"],
              ["dash", ar ? "شرطة -" : "Dash -"],
              ["number", ar ? "ترقيم" : "Numbers"],
            ],
            (marker) => update({ marker }),
          )}
          {select(
            ar ? "الفاصل قبل الفحوصات" : "Divider before tests",
            style.separator,
            [
              ["none", ar ? "بدون فاصل" : "None"],
              ["solid", ar ? "خط متصل" : "Solid line"],
              ["dashed", ar ? "خط متقطع" : "Dashed line"],
            ],
            (separator) => update({ separator }),
          )}
          {number(
            ar ? "المسافة قبل الفحوصات (مم)" : "Space before tests (mm)",
            style.spacing,
            25,
            (spacing) => update({ spacing }),
          )}
          {select(
            ar ? "خط الفحوصات" : "Tests font",
            field.font,
            prescriptionFontOptions.map((font): [string, string] => [
              font.value,
              ar ? font.ar : font.en,
            ]),
            (font) => update({}, { font }),
          )}
          {number(
            ar ? "حجم خط الفحوصات" : "Tests font size",
            field.fontSize,
            40,
            (fontSize) => update({}, { fontSize }),
            6,
          )}
          {select(
            ar ? "ثقل خط الفحوصات" : "Tests font weight",
            field.fontWeight || "normal",
            fontWeightOptions(ar),
            (fontWeight) => update({}, { fontWeight }),
          )}
          {number(
            ar ? "تباعد سطور الفحوصات (مم)" : "Tests line spacing (mm)",
            field.lineSpacing || 0,
            12,
            (lineSpacing) => update({}, { lineSpacing }),
          )}
          {select(
            ar ? "محاذاة الفحوصات" : "Tests alignment",
            field.alignment,
            [
              ["right", ar ? "يمين" : "Right"],
              ["left", ar ? "يسار" : "Left"],
              ["center", ar ? "وسط" : "Center"],
            ],
            (alignment) => update({}, { alignment }),
          )}
        </div>
      </fieldset>
    </section>
  );
}

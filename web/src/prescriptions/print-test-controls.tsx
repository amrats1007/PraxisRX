import { ClipboardList } from "lucide-react";
import type { Row } from "../shared/api";
import { fieldPlaceholder } from "../shared/field-placeholder";
import { useApp } from "../shared/ui";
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
          {ar ? "تنسيق الفحوصات" : "Test Formatting"}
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
            : "Include Requested Tests on the Prescription",
          !!field.visible,
          (visible) => update({}, { visible }),
        )}
        <fieldset
          className="print-test-dependent-switches"
          disabled={!field.visible}
        >
          {toggle(
            ar ? "إظهار عنوان الفحوصات" : "Show Tests Heading",
            style.showTitle,
            (showTitle) => update({ showTitle }),
          )}
          {toggle(
            ar ? "إظهار تعليمات الفحوصات" : "Show Test Instructions",
            style.showInstructions,
            (showInstructions) => update({ showInstructions }),
          )}
          {toggle(
            ar
              ? "اتجاه الفحوصات من اليمين إلى اليسار"
              : "Right-to-Left Test Text",
            !!field.rtl,
            (rtl) => update({}, { rtl }),
          )}
        </fieldset>
      </div>
      <fieldset disabled={!field.visible}>
        <div className="print-format-grid">
          {select(
            ar ? "عدد الفحوصات في الصف" : "Tests per Row",
            String(style.testsPerRow || 1),
            [
              ["1", ar ? "فحص واحد" : "One Test"],
              ["2", ar ? "فحصان" : "Two Tests"],
            ],
            (value) => update({ testsPerRow: Number(value) }),
          )}
          {select(
            ar ? "لغة اسم الفحص" : "Test Name Language",
            style.nameLanguage || "",
            [
              ["", ar ? "لغة العرض" : "Display Language"],
              ["ar", ar ? "العربية" : "Arabic"],
              ["en", ar ? "الإنجليزية" : "English"],
            ],
            (nameLanguage) => update({ nameLanguage }),
          )}
          {select(
            ar ? "موضع الفحوصات" : "Tests Position",
            style.position,
            [
              ["before_medicines", ar ? "قبل الأدوية" : "Before Medicines"],
              ["after_medicines", ar ? "بعد الأدوية" : "After Medicines"],
              [
                "after_instructions",
                ar ? "بعد التعليمات" : "After Instructions",
              ],
            ],
            (position) => update({ position }),
          )}
          <label className="field">
            <span>{ar ? "عنوان قسم الفحوصات" : "Tests Heading"}</span>
            <input
              type="text"
              maxLength={300}
              value={style.title}
              placeholder={ar ? "الفحوصات المطلوبة" : "Requested tests"}
              onChange={(e) => update({ title: e.target.value })}
            />
          </label>
          {select(
            ar ? "علامة بداية الفحص" : "Test Marker",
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
            ar ? "الفاصل قبل الفحوصات" : "Divider Before Tests",
            style.separator,
            [
              ["none", ar ? "بدون فاصل" : "None"],
              ["solid", ar ? "خط متصل" : "Solid Line"],
              ["dashed", ar ? "خط متقطع" : "Dashed Line"],
            ],
            (separator) => update({ separator }),
          )}
          {number(
            ar ? "المسافة قبل الفحوصات (مم)" : "Space Before Tests (mm)",
            style.spacing,
            25,
            (spacing) => update({ spacing }),
          )}
          {select(
            ar ? "خط الفحوصات" : "Tests Font",
            field.font,
            prescriptionFontOptions.map((font): [string, string] => [
              font.value,
              ar ? font.ar : font.en,
            ]),
            (font) => update({}, { font }),
          )}
          {number(
            ar ? "حجم خط الفحوصات" : "Tests Font Size",
            field.fontSize,
            40,
            (fontSize) => update({}, { fontSize }),
            6,
          )}
          {select(
            ar ? "ثقل خط الفحوصات" : "Tests Font Weight",
            field.fontWeight || "normal",
            fontWeightOptions(ar),
            (fontWeight) => update({}, { fontWeight }),
          )}
          {number(
            ar ? "تباعد سطور الفحوصات (مم)" : "Tests Line Spacing (mm)",
            field.lineSpacing || 0,
            12,
            (lineSpacing) => update({}, { lineSpacing }),
          )}
          {select(
            ar ? "محاذاة الفحوصات" : "Tests Alignment",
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

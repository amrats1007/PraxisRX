import { useRef, useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  Plus,
  Save,
  Trash2,
  Stethoscope,
} from "lucide-react";
import { api, type Row } from "./api";
import { Card, useApp } from "./ui";
import { FormEditButton, useFormEditMode } from "./form-edit-mode";
import {
  ExaminationInput,
  examinationLabel,
  examinationTypes,
  hasExaminationOptions,
} from "./examination-fields";
import "./examination-settings.css";
import {
  defaultMedicalHistoryFields,
  medicalHistoryTypes,
  historySection,
} from "./medical-history-fields";

export function ExaminationSettings({
  values,
  medicalHistory = false,
}: {
  values: Row;
  medicalHistory?: boolean;
}) {
  const { lang, actor, accessRevision, online, notify, changed } = useApp(),
    ar = lang === "ar";
  const catalogKey = medicalHistory
    ? "medicalHistoryFields"
    : "examinationFields";
  const original: Row[] =
    values.clinicalMasterData?.[catalogKey] ??
    (medicalHistory ? defaultMedicalHistoryFields : []);
  const types = medicalHistory ? medicalHistoryTypes : examinationTypes;
  const [fields, setFields] = useState<Row[]>(original),
    [selected, setSelected] = useState(original[0]?.id),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const submitting = useRef(false),
    version = values._versions?.clinicalMasterData || 0;
  const edit = useFormEditMode(
    version > 0 || original.length > 0,
    JSON.stringify([actor?.id, accessRevision, version]),
  );
  const disabled = busy || edit.locked || !online;
  const field = fields.find((f) => f.id === selected);
  const update = (key: string, value: any) =>
    setFields((previous) =>
      previous.map((f) => (f.id === selected ? { ...f, [key]: value } : f)),
    );
  const move = (offset: number) => {
    const index = fields.findIndex((f) => f.id === selected),
      next = [...fields];
    if (index + offset < 0 || index + offset >= fields.length) return;
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    setFields(next);
  };
  const add = () => {
    const item = {
      id: crypto.randomUUID(),
      nameAr: "",
      nameEn: "",
      type: "text",
      required: false,
      enabled: true,
      options: [],
    };
    setFields([...fields, item]);
    setSelected(item.id);
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (disabled || submitting.current) return;
    const incomplete = fields.find(
      (f) =>
        !f.nameAr?.trim() ||
        !f.nameEn?.trim() ||
        (hasExaminationOptions(f.type) &&
          (!(f.options || []).length ||
            f.options.some(
              (o: Row) => !o.nameAr?.trim() || !o.nameEn?.trim(),
            ))),
    );
    if (incomplete) {
      setSelected(incomplete.id);
      setError(
        ar
          ? "أكمل اسم كل بند بالعربية والإنجليزية وخيارات البنود التي تحتاج اختيارات."
          : "Complete each field's Arabic/English labels and any required choices.",
      );
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      await api("/staff/settings/clinicalMasterData", "PUT", {
        version,
        value: { ...values.clinicalMasterData, [catalogKey]: fields },
      });
      edit.end();
      notify(
        medicalHistory
          ? ar
            ? "تم حفظ بنود التاريخ المرضى"
            : "Medical history fields saved"
          : ar
            ? "تم حفظ بنود الفحص"
            : "Examination fields saved",
      );
      changed();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  return (
    <Card
      title={
        <>
          <Stethoscope size={22} />
          {medicalHistory
            ? ar
              ? "بنود التاريخ المرضى"
              : "Medical history fields"
            : ar
              ? "بنود الفحص الطبى"
              : "Medical examination fields"}
        </>
      }
      className={
        "examination-settings" +
        (medicalHistory ? " medical-history-settings" : "")
      }
    >
      <p className="muted">
        {medicalHistory
          ? ar
            ? "تحكّم في أقسام الحساسية والأمراض المزمنة وبنود التاريخ المرضى وأسمائها وترتيبها وأنواع الإدخال والإلزام. تبقى البيانات السابقة محفوظة عند تعطيل بند أو تغييره."
            : "Configure allergy and chronic-condition sections and history fields, labels, order, input types and required flags. Previous data is retained when fields change or are disabled."
          : ar
            ? "حدّد البنود التي يجيب عنها الطبيب أثناء الكشف. تظهر البنود المفعّلة بالترتيب التالي، وتحتفظ الزيارات المحفوظة ببنودها الأصلية."
            : "Configure the fields physicians complete during examination. Enabled fields appear in this order; saved visits retain their original definitions."}
      </p>
      {error && (
        <div className="callout" role="alert">
          {error}
        </div>
      )}
      <form onSubmit={submit}>
        <div className="examination-builder">
          <aside
            className="examination-field-list"
            aria-label={
              medicalHistory
                ? ar
                  ? "بنود التاريخ المرضى"
                  : "Medical history fields"
                : ar
                  ? "بنود الفحص"
                  : "Examination fields"
            }
          >
            {fields.map((f, index) => (
              <button
                type="button"
                className={selected === f.id ? "active" : ""}
                key={f.id}
                onClick={() => setSelected(f.id)}
              >
                <span>
                  {index + 1}.{" "}
                  {examinationLabel(f, ar) || (ar ? "بند جديد" : "New field")}
                </span>
                <small>
                  {types[f.type]?.[ar ? 0 : 1]}
                  {!f.enabled ? (ar ? " · غير مفعّل" : " · Disabled") : ""}
                </small>
              </button>
            ))}
            <button type="button" disabled={disabled} onClick={add}>
              <Plus size={17} />
              {ar ? "إضافة بند" : "Add field"}
            </button>
          </aside>
          {field ? (
            <div className="examination-field-editor">
              <fieldset disabled={disabled} className="examination-definition">
                <div className="examination-definition-grid">
                  {[
                    [
                      "nameAr",
                      ar ? "اسم البند بالعربية" : "Arabic field label",
                    ],
                    [
                      "nameEn",
                      ar ? "اسم البند بالإنجليزية" : "English field label",
                    ],
                  ].map(([key, label]) => (
                    <label className="field" key={key}>
                      <span>{label}</span>
                      <input
                        aria-label={label}
                        value={field[key] || ""}
                        required
                        onChange={(e) => update(key, e.target.value)}
                      />
                    </label>
                  ))}
                  <label className="field">
                    <span>{ar ? "نوع الإدخال" : "Input type"}</span>
                    <select
                      aria-label={ar ? "نوع الإدخال" : "Input type"}
                      value={field.type}
                      onChange={(e) => update("type", e.target.value)}
                    >
                      {Object.entries(types).map(([key, names]) => (
                        <option
                          key={key}
                          value={key}
                          disabled={
                            medicalHistory &&
                            ["allergies", "chronic_conditions"].includes(key) &&
                            fields.some(
                              (f) => f.id !== field.id && f.type === key,
                            )
                          }
                        >
                          {names[ar ? 0 : 1]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>{ar ? "الوحدة الاختيارية" : "Optional unit"}</span>
                    <input
                      aria-label={ar ? "الوحدة الاختيارية" : "Optional unit"}
                      disabled={medicalHistory && historySection(field)}
                      value={field.unit || ""}
                      onChange={(e) => update("unit", e.target.value)}
                    />
                  </label>
                  {[
                    ["helpAr", ar ? "نص مساعد بالعربية" : "Arabic help text"],
                    [
                      "helpEn",
                      ar ? "نص مساعد بالإنجليزية" : "English help text",
                    ],
                  ].map(([key, label]) => (
                    <label className="field" key={key}>
                      <span>{label}</span>
                      <input
                        aria-label={label}
                        value={field[key] || ""}
                        onChange={(e) => update(key, e.target.value)}
                      />
                    </label>
                  ))}
                </div>
                <div className="examination-definition-flags">
                  {[
                    ["required", ar ? "مطلوب" : "Required"],
                    ["enabled", ar ? "مفعّل" : "Enabled"],
                  ].map(([key, label]) => (
                    <label className="check" key={key}>
                      <input
                        type="checkbox"
                        checked={!!field[key]}
                        onChange={(e) => update(key, e.target.checked)}
                      />
                      {label}
                    </label>
                  ))}
                </div>
                {hasExaminationOptions(field.type) && (
                  <div className="examination-option-editor">
                    <h3>{ar ? "الاختيارات" : "Choices"}</h3>
                    {(field.options || []).map((option: Row, index: number) => (
                      <div className="examination-option-row" key={option.id}>
                        {[
                          [
                            "nameAr",
                            ar ? "الاختيار بالعربية" : "Arabic choice",
                          ],
                          [
                            "nameEn",
                            ar ? "الاختيار بالإنجليزية" : "English choice",
                          ],
                        ].map(([key, label]) => (
                          <label className="field" key={key}>
                            <span>
                              {label} {index + 1}
                            </span>
                            <input
                              aria-label={label + " " + (index + 1)}
                              value={option[key] || ""}
                              required
                              onChange={(e) =>
                                update(
                                  "options",
                                  field.options.map((o: Row) =>
                                    o.id === option.id
                                      ? { ...o, [key]: e.target.value }
                                      : o,
                                  ),
                                )
                              }
                            />
                          </label>
                        ))}
                        <button
                          type="button"
                          aria-label={
                            (ar ? "حذف الاختيار " : "Remove choice ") +
                            (index + 1)
                          }
                          onClick={() =>
                            update(
                              "options",
                              field.options.filter(
                                (o: Row) => o.id !== option.id,
                              ),
                            )
                          }
                        >
                          <Trash2 size={17} />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        update("options", [
                          ...(field.options || []),
                          { id: crypto.randomUUID(), nameAr: "", nameEn: "" },
                        ])
                      }
                    >
                      <Plus size={17} />
                      {ar ? "إضافة اختيار" : "Add choice"}
                    </button>
                  </div>
                )}
                <div className="examination-definition-tools">
                  <button
                    type="button"
                    disabled={fields[0]?.id === selected}
                    onClick={() => move(-1)}
                  >
                    <ArrowUp size={17} />
                    {ar ? "لأعلى" : "Move up"}
                  </button>
                  <button
                    type="button"
                    disabled={fields.at(-1)?.id === selected}
                    onClick={() => move(1)}
                  >
                    <ArrowDown size={17} />
                    {ar ? "لأسفل" : "Move down"}
                  </button>
                  <button
                    type="button"
                    className="danger"
                    onClick={() => {
                      const next = fields.filter((f) => f.id !== selected);
                      setFields(next);
                      setSelected(next[0]?.id);
                    }}
                  >
                    <Trash2 size={17} />
                    {ar ? "حذف البند" : "Remove field"}
                  </button>
                </div>
              </fieldset>
              <section className="examination-field-preview">
                <h3>{ar ? "معاينة البند" : "Field preview"}</h3>
                {medicalHistory && historySection(field) ? (
                  <p className="muted">
                    {ar
                      ? "قسم منظم للحفاظ على بيانات ملخص المريض. الإلزام يتطلب تسجيل البيانات أو تأكيد عدم وجودها حسب تقييم الطبيب."
                      : "Structured patient-summary section. Required sections need recorded details or an explicit negative physician assessment."}
                  </p>
                ) : (
                  <ExaminationInput
                    key={field.id + field.type}
                    field={field}
                    value={undefined}
                    disabled
                    onChange={() => {}}
                  />
                )}
              </section>
            </div>
          ) : (
            <p className="empty">
              {ar
                ? medicalHistory
                  ? "لا توجد بنود مفعّلة للتاريخ المرضى. أضف بندًا لإعداد النموذج."
                  : "لا توجد بنود فحص. أضف أول بند لبدء إعداد النموذج."
                : "No examination fields. Add the first field to configure the form."}
            </p>
          )}
        </div>
        <div className="form-actions">
          {edit.locked ? (
            <FormEditButton
              lang={lang}
              onClick={edit.begin}
              disabled={busy || !online}
            />
          ) : (
            <>
              <button className="primary" type="submit" disabled={disabled}>
                <Save size={17} />
                {ar ? "حفظ" : "Save"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setFields(original);
                  setSelected(original[0]?.id);
                  setError("");
                  edit.end();
                }}
              >
                {ar ? "إلغاء" : "Cancel"}
              </button>
            </>
          )}
        </div>
      </form>
    </Card>
  );
}

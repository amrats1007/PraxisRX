import { fieldPlaceholder } from "./field-placeholder";
import {
  AdministrationEditorLayout,
  AdministrationSummary,
  AdministrationStatus,
  AdministrationSection,
} from "./administration-design";
import "./administration-catalogs.css";
import { emptyDataText } from "./i18n";
import { FormActionControls } from "./form-action-controls";
import {
  useApplicationMutation,
  useApplicationOperation,
} from "./application-access";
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
import {
  configuredVaccinationFields,
  vaccinationFieldKey,
  type VaccinationMode,
} from "./vaccination-model";

// Replace this application's positions without moving or dropping its siblings.
function mergeHistoryFieldDefinitions(
  original: Row[],
  next: Row[],
  owns: (field: Row) => boolean,
) {
  const remaining = [...next];
  const merged = original.flatMap((field) =>
    owns(field) ? (remaining.length ? [remaining.shift()!] : []) : [field],
  );
  return [...merged, ...remaining];
}

export function ExaminationSettings({
  values,
  medicalHistory = false,
  historyScope = "history",
  vaccinationMode,
}: {
  values: Row;
  medicalHistory?: boolean;
  historyScope?: "history" | "assessments";
  vaccinationMode?: VaccinationMode;
}) {
  const { lang, actor, accessRevision, online, notify, changed } = useApp(),
    ar = lang === "ar";
  const catalogKey = vaccinationMode
    ? vaccinationFieldKey(vaccinationMode)
    : medicalHistory
      ? "medicalHistoryFields"
      : "examinationFields";
  const applicationWritable = useApplicationMutation();
  const canAdd = useApplicationOperation("settings.create"),
    canEdit = useApplicationOperation("settings.manage"),
    canDelete = useApplicationOperation("settings.delete");
  const allOriginal: Row[] =
    values.clinicalMasterData?.[catalogKey] ??
    (vaccinationMode
      ? configuredVaccinationFields(
          values.clinicalMasterData || {},
          vaccinationMode,
        )
      : medicalHistory
        ? defaultMedicalHistoryFields
        : []);
  const ownsHistoryField = (field: Row) =>
    historySection(field) === (historyScope === "assessments");
  const original = medicalHistory
    ? allOriginal.filter(ownsHistoryField)
    : allOriginal;
  const fieldListTitle = vaccinationMode
    ? ar
      ? vaccinationMode !== "recommendation"
        ? "بنود تسجيل التطعيم"
        : "بنود التطعيم القادم"
      : vaccinationMode !== "recommendation"
        ? "Vaccination recording fields"
        : "Next vaccination fields"
    : medicalHistory
      ? historyScope === "assessments"
        ? ar
          ? "الحساسية والأمراض المزمنة"
          : "Allergies & chronic conditions"
        : ar
          ? "بنود التاريخ المرضى"
          : "Medical history fields"
      : ar
        ? "بنود الفحص"
        : "Examination fields";
  const types = medicalHistory
    ? Object.fromEntries(
        Object.entries(medicalHistoryTypes).filter(
          ([type]) =>
            ["allergies", "chronic_conditions"].includes(type) ===
            (historyScope === "assessments"),
        ),
      )
    : examinationTypes;
  const [fields, setFields] = useState<Row[]>(original),
    [selected, setSelected] = useState(original[0]?.id),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const submitting = useRef(false),
    version = values._versions?.clinicalMasterData || 0;
  const edit = useFormEditMode(
    canEdit && (version > 0 || original.length > 0),
    JSON.stringify([actor?.id, accessRevision, version]),
  );
  const disabled = busy || edit.locked || !online || !applicationWritable;
  const field = fields.find((f) => f.id === selected);
  const mayEditField = canEdit || !original.some((f) => f.id === selected);
  const update = (key: string, value: any) =>
    setFields((previous) =>
      previous.map((f) => (f.id === selected ? { ...f, [key]: value } : f)),
    );
  const move = (id: string, offset: number) => {
    if (disabled || !canEdit) return;
    setFields((previous) => {
      const index = previous.findIndex((f) => f.id === id);
      if (index < 0 || index + offset < 0 || index + offset >= previous.length)
        return previous;
      const next = [...previous];
      [next[index], next[index + offset]] = [next[index + offset], next[index]];
      return next;
    });
  };
  const add = () => {
    if (!canAdd) return;
    edit.begin();
    const item = {
      id: crypto.randomUUID(),
      nameAr: "",
      nameEn: "",
      type:
        medicalHistory && historyScope === "assessments"
          ? Object.keys(types).find(
              (type) => !fields.some((f) => f.type === type),
            ) || "allergies"
          : "text",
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
        value: {
          ...values.clinicalMasterData,
          [catalogKey]: medicalHistory
            ? mergeHistoryFieldDefinitions(
                allOriginal,
                fields,
                ownsHistoryField,
              )
            : fields,
        },
      });
      edit.end();
      notify(
        vaccinationMode
          ? ar
            ? "تم حفظ بنود التطعيم"
            : "Vaccination fields saved"
          : medicalHistory
            ? historyScope === "assessments"
              ? ar
                ? "تم حفظ الحساسية والأمراض المزمنة"
                : "Allergy and chronic-condition fields saved"
              : ar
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
        medicalHistory || vaccinationMode ? undefined : (
          <>
            <Stethoscope size={22} />
            {ar ? "الفحص الطبى" : "Medical examination"}
          </>
        )
      }
      className={
        "examination-settings" +
        (medicalHistory ? " medical-history-settings" : "")
      }
    >
      {!medicalHistory && !vaccinationMode && (
        <p className="muted">
          {ar
            ? "حدّد البنود التي يجيب عنها الطبيب أثناء الكشف. تظهر البنود المفعّلة بالترتيب التالي، وتحتفظ الزيارات المحفوظة ببنودها الأصلية."
            : "Configure the fields physicians complete during examination. Enabled fields appear in this order; saved visits retain their original definitions."}
        </p>
      )}
      {error && (
        <div className="callout" role="alert">
          {error}
        </div>
      )}
      <AdministrationSummary>
        <span>
          <strong>{fields.length}</strong> {ar ? "بنود" : "fields"}
        </span>
        <span>
          <strong>{fields.filter((item) => item.enabled).length}</strong>{" "}
          {ar ? "مفعّلة" : "enabled"}
        </span>
        <span>
          <strong>{fields.filter((item) => item.required).length}</strong>{" "}
          {ar ? "مطلوبة" : "required"}
        </span>
      </AdministrationSummary>
      <form className="admin-form" onSubmit={submit}>
        <AdministrationEditorLayout
          className="examination-builder"
          navigation={
            <aside
              className="examination-field-list"
              aria-label={fieldListTitle}
            >
              {fields.map((f, index) => (
                <div
                  className={
                    "examination-field-card" +
                    (selected === f.id ? " active" : "")
                  }
                  key={f.id}
                >
                  <button
                    type="button"
                    className="examination-field-select"
                    aria-pressed={selected === f.id}
                    onClick={() => setSelected(f.id)}
                  >
                    <span>
                      {index + 1}.{" "}
                      {examinationLabel(f, ar) ||
                        (ar ? "بند جديد" : "New field")}
                    </span>
                    <small>
                      {types[f.type]?.[ar ? 0 : 1]}
                      {!f.enabled ? (ar ? " · غير مفعّل" : " · Disabled") : ""}
                    </small>
                  </button>
                  <div className="examination-field-order">
                    <button
                      type="button"
                      disabled={disabled || !canEdit || index === 0}
                      aria-label={
                        (ar ? "لأعلى: " : "Move up: ") +
                        (examinationLabel(f, ar) ||
                          (ar ? "بند جديد" : "New field"))
                      }
                      data-tooltip={ar ? "لأعلى" : "Move up"}
                      aria-description={ar ? "لأعلى" : "Move up"}
                      onClick={() => move(f.id, -1)}
                    >
                      <ArrowUp size={17} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={
                        disabled || !canEdit || index === fields.length - 1
                      }
                      aria-label={
                        (ar ? "لأسفل: " : "Move down: ") +
                        (examinationLabel(f, ar) ||
                          (ar ? "بند جديد" : "New field"))
                      }
                      data-tooltip={ar ? "لأسفل" : "Move down"}
                      aria-description={ar ? "لأسفل" : "Move down"}
                      onClick={() => move(f.id, 1)}
                    >
                      <ArrowDown size={17} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
              <button
                type="button"
                disabled={
                  busy ||
                  !online ||
                  !canAdd ||
                  (medicalHistory &&
                    historyScope === "assessments" &&
                    fields.length >= 2)
                }
                onClick={add}
              >
                <Plus size={17} />
                {ar ? "إضافة بند" : "Add field"}
              </button>
            </aside>
          }
        >
          {field ? (
            <div className="examination-field-editor">
              <AdministrationSection
                className="administration-catalog-selected-heading"
                title={
                  <span dir="auto">
                    {examinationLabel(field, ar) ||
                      (ar ? "بند جديد" : "New field")}
                  </span>
                }
                actions={
                  <AdministrationStatus
                    tone={field.enabled ? "success" : "neutral"}
                  >
                    {field.enabled
                      ? ar
                        ? "مفعّل"
                        : "Enabled"
                      : ar
                        ? "غير مفعّل"
                        : "Disabled"}
                  </AdministrationStatus>
                }
              >
                <span className="muted">{types[field.type]?.[ar ? 0 : 1]}</span>
              </AdministrationSection>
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
                        placeholder={fieldPlaceholder(label, "text")}
                        disabled={disabled || !mayEditField}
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
                      disabled={disabled || !mayEditField}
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
                      placeholder={fieldPlaceholder(
                        ar ? "الوحدة الاختيارية" : "Optional unit",
                        "text",
                      )}
                      disabled={disabled || !mayEditField}
                      aria-label={ar ? "الوحدة الاختيارية" : "Optional unit"}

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
                        placeholder={fieldPlaceholder(label, "text")}
                        disabled={disabled || !mayEditField}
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
                        disabled={disabled || !mayEditField}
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
                              placeholder={fieldPlaceholder(
                                label + " " + (index + 1),
                                "text",
                              )}
                              disabled={
                                disabled ||
                                !(
                                  canEdit ||
                                  !original
                                    .find((f) => f.id === selected)
                                    ?.options?.some(
                                      (o: Row) => o.id === option.id,
                                    )
                                )
                              }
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
                          disabled={
                            disabled ||
                            (!canDelete &&
                              !!original
                                .find((f) => f.id === selected)
                                ?.options?.some((o: Row) => o.id === option.id))
                          }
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
                      disabled={disabled || !canAdd}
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
                    className="danger"
                    disabled={
                      disabled ||
                      (!canDelete && original.some((f) => f.id === selected))
                    }
                    onClick={() => {
                      const next = fields.filter((f) => f.id !== selected);
                      setFields(next);
                      setSelected(next[0]?.id);
                    }}
                  >
                    <Trash2 size={17} />
                    {ar ? "حذف" : "Delete"}
                  </button>
                </div>
              </fieldset>
              <AdministrationSection
                className="examination-field-preview"
                title={ar ? "معاينة البند" : "Field preview"}
              >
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
              </AdministrationSection>
            </div>
          ) : (
            <p data-empty-state="true" className="empty">
              {emptyDataText(
                ar,
                fields.length
                  ? "clinicalSettingsFieldSelection"
                  : vaccinationMode
                    ? vaccinationMode === "recommendation"
                      ? "clinicalVaccinationRecommendationSettings"
                      : "clinicalVaccinationAdministrationSettings"
                    : medicalHistory
                      ? "clinicalHistorySettings"
                      : "clinicalExaminationSettings",
              )}
            </p>
          )}
        </AdministrationEditorLayout>
        <div className="form-actions admin-form-actions">
          <FormActionControls editing={!edit.locked} saved={edit.saved} />
          {edit.closed ? null : edit.locked ? (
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
              {edit.saved && (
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
              )}
            </>
          )}
        </div>
      </form>
    </Card>
  );
}

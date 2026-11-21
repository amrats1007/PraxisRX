import { useOperationFeedback } from "./operation-feedback";
import { ActionButton } from "./action-button";
import { RequiredMark } from "./required-mark";
import { fieldPlaceholder } from "./field-placeholder";
import { toggleStateText } from "./toggle-state-text";
import {
  AdministrationEditorLayout,
  AdministrationSummary,
  AdministrationStatus,
  AdministrationSection,
} from "./administration-design";
import "./administration-catalogs.css";
import {
  AdministrationEnabledFilter,
  AdministrationEnabledStatus,
  AdministrationListSearch,
  AdministrationRecordList,
  AdministrationRecordPrompt,
  useAdministrationCatalogSearch,
} from "./administration-record-list";
import { FormActionControls } from "./form-action-controls";
import {
  useApplicationMutation,
  useApplicationOperation,
} from "./application-access";
import { useRef, useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  FileText,
  Plus,
  Syringe,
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
import { examinationConditionProblem } from "./examination-values";
import {
  ExaminationConditionEditor,
  examinationConditionSummary,
} from "./examination-condition-editor";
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

type ExaminationSettingsProps = {
  values: Row;
  medicalHistory?: boolean;
  vaccinationMode?: VaccinationMode;
};

export function ExaminationSettings(props: ExaminationSettingsProps) {
  const [selected, setSelected] = useState<string>();
  return (
    <ExaminationSettingsEditor
      key={props.values._versions?.clinicalMasterData ?? 0}
      {...props}
      selected={selected}
      setSelected={setSelected}
    />
  );
}

function ExaminationSettingsEditor({
  values,
  medicalHistory = false,
  vaccinationMode,
  selected,
  setSelected,
}: ExaminationSettingsProps & {
  selected: string | undefined;
  setSelected: React.Dispatch<React.SetStateAction<string | undefined>>;
}) {
  const { lang, t, actor, accessRevision, online, notify, changed } = useApp(),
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
  const ownsHistoryField = (field: Row) => !historySection(field);
  const original = medicalHistory
    ? allOriginal.filter(ownsHistoryField)
    : allOriginal;
  const fieldListTitle = vaccinationMode
    ? ar
      ? vaccinationMode !== "recommendation"
        ? "بنود تسجيل التطعيم"
        : "بنود التطعيم القادم"
      : vaccinationMode !== "recommendation"
        ? "Vaccination Recording Fields"
        : "Next Vaccination Fields"
    : medicalHistory
      ? ar
        ? "بنود التاريخ المرضى"
        : "Medical History Fields"
      : ar
        ? "بنود الفحص"
        : "Examination Fields";
  const types = medicalHistory
    ? Object.fromEntries(
        Object.entries(medicalHistoryTypes).filter(
          ([type]) => !["allergies", "chronic_conditions"].includes(type),
        ),
      )
    : examinationTypes;
  const [fields, setFields] = useState<Row[]>(original),
    [busy, setBusy] = useState(false),
    [error, setError, reportError, inlineError] = useOperationFeedback();
  const submitting = useRef(false),
    version = values._versions?.clinicalMasterData || 0;
  const edit = useFormEditMode(
    canEdit && (version > 0 || original.length > 0),
    JSON.stringify([actor?.id, accessRevision, version]),
  );
  const disabled = busy || edit.locked || !online || !applicationWritable;
  const list = useAdministrationCatalogSearch(fields);
  const fieldName = (field: Row) =>
    examinationLabel(field, ar) || (ar ? "بند جديد" : "New Field");
  const emptyContext = vaccinationMode
    ? vaccinationMode === "recommendation"
      ? "clinicalVaccinationRecommendationSettings"
      : "clinicalVaccinationAdministrationSettings"
    : medicalHistory
      ? "clinicalHistorySettings"
      : "clinicalExaminationSettings";
  const field = fields.find((f) => f.id === selected);
  const mayEditField = canEdit || !original.some((f) => f.id === selected);
  const update = (key: string, value: any) =>
    setFields((previous) =>
      previous.map((f) => (f.id === selected ? { ...f, [key]: value } : f)),
    );
  const move = (id: string, offset: number) => {
    if (disabled || !canEdit || list.filtering) return;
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
      type: "text",
      required: false,
      enabled: true,
      options: [],
    };
    list.reset();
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
      list.reset();
      setSelected(incomplete.id);
      setError(
        ar
          ? "أكمل اسم كل بند بالعربية والإنجليزية وخيارات البنود التي تحتاج اختيارات."
          : "Complete each field's Arabic/English labels and any required choices.",
      );
      return;
    }
    const unlinked = fields.find((f) =>
      examinationConditionProblem(fields, f, ar),
    );
    if (unlinked) {
      list.reset();
      setSelected(unlinked.id);
      setError(examinationConditionProblem(fields, unlinked, ar));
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
            ? ar
              ? "تم حفظ بنود التاريخ المرضى"
              : "Medical history fields saved"
            : ar
              ? "تم حفظ بنود الفحص"
              : "Examination fields saved",
      );
      changed();
    } catch (e) {
      reportError(e);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  return (
    <div
      className={
        medicalHistory
          ? "examination-settings medical-history-settings"
          : "examination-settings"
      }
    >
      {inlineError && (
        <div className="callout" role="alert">
          {inlineError}
        </div>
      )}
      <AdministrationSummary>
        <span>
          <strong>{fields.length}</strong> {ar ? "بنود" : "fields"}
        </span>
        <span>
          <strong>{fields.filter((item) => item.enabled).length}</strong>{" "}
          {ar ? "فعّالة" : "enabled"}
        </span>
        <span>
          <strong>{fields.filter((item) => item.required).length}</strong>{" "}
          {ar ? "مطلوبة" : "required"}
        </span>
      </AdministrationSummary>
      <form className="admin-form" onSubmit={submit}>
        <AdministrationEditorLayout
          compact
          className="examination-builder"
          navigation={
            <AdministrationRecordList
              scrollLabel={fieldListTitle}
              rows={list.rows}
              listKey={list.listKey}
              selectedId={selected}
              onSelect={(item) => setSelected(item.id)}
              selectionDisabled={busy}
              rowLabel={fieldName}
              emptyContext={
                list.filtering ? "administrationRecordSearch" : emptyContext
              }
              filters={
                <>
                  <AdministrationListSearch
                    label={ar ? "بحث البنود" : "Search Fields"}
                    value={list.search}
                    onChange={list.setSearch}
                  />
                  <AdministrationEnabledFilter
                    value={list.status}
                    onChange={list.setStatus}
                  />
                </>
              }
              actions={
                <button
                  type="button"
                  className="primary"
                  disabled={
                    busy ||
                    !online ||
                    !applicationWritable ||
                    !canAdd ||
                    edit.closed
                  }
                  onClick={add}
                >
                  <Plus size={17} aria-hidden="true" />
                  {ar ? "إضافة بند" : "Add Field"}
                </button>
              }
              columns={[
                {
                  key: "name",
                  title: t("name"),
                  render: (item) => (
                    <span className="admin-record-name" dir="auto">
                      <strong>{fieldName(item)}</strong>
                      <small>
                        {types[item.type]?.[ar ? 0 : 1]}
                        {item.showWhen && (ar ? " · مرتبط" : " · Linked")}
                      </small>
                    </span>
                  ),
                },
                ...(canEdit && !list.filtering
                  ? [
                      {
                        key: "order",
                        title: ar ? "الترتيب" : "Order",
                        render: (item: Row) => {
                          const index = fields.indexOf(item);
                          return (
                            <div className="admin-record-order">
                              {[-1, 1].map((offset) => {
                                const direction =
                                  offset < 0
                                    ? ar
                                      ? "لأعلى"
                                      : "Move Up"
                                    : ar
                                      ? "لأسفل"
                                      : "Move Down";
                                const label = `${direction}: ${fieldName(item)}`;
                                const Icon = offset < 0 ? ArrowUp : ArrowDown;
                                const target = index + offset;
                                return (
                                  <button
                                    key={offset}
                                    type="button"
                                    disabled={
                                      disabled ||
                                      target < 0 ||
                                      target >= fields.length
                                    }
                                    aria-label={label}
                                    data-tooltip={label}
                                    onClick={() => move(item.id, offset)}
                                  >
                                    <Icon size={16} aria-hidden="true" />
                                  </button>
                                );
                              })}
                            </div>
                          );
                        },
                      },
                    ]
                  : []),
                {
                  key: "enabled",
                  title: t("status"),
                  render: (item) => (
                    <AdministrationEnabledStatus enabled={!!item.enabled} />
                  ),
                },
              ]}
            />
          }
        >
          {field ? (
            <Card className="examination-field-editor">
              <AdministrationSection
                className="administration-catalog-selected-heading"
                title={
                  <span dir="auto">
                    {examinationLabel(field, ar) ||
                      (ar ? "بند جديد" : "New Field")}
                  </span>
                }
                actions={
                  <AdministrationStatus
                    tone={field.enabled ? "success" : "neutral"}
                  >
                    {toggleStateText(ar, !!field.enabled)}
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
                      ar ? "اسم البند بالعربية" : "Arabic Field Label",
                    ],
                    [
                      "nameEn",
                      ar ? "اسم البند بالإنجليزية" : "English Field Label",
                    ],
                  ].map(([key, label]) => (
                    <label className="field" key={key}>
                      <span>
                        {label}
                        <RequiredMark />
                      </span>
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
                    <span>{ar ? "نوع الإدخال" : "Input Type"}</span>
                    <select
                      disabled={disabled || !mayEditField}
                      aria-label={ar ? "نوع الإدخال" : "Input Type"}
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
                    <span>{ar ? "الوحدة الاختيارية" : "Optional Unit"}</span>
                    <input
                      placeholder={fieldPlaceholder(
                        ar ? "الوحدة الاختيارية" : "Optional unit",
                        "text",
                      )}
                      disabled={disabled || !mayEditField}
                      aria-label={ar ? "الوحدة الاختيارية" : "Optional Unit"}

                      value={field.unit || ""}
                      onChange={(e) => update("unit", e.target.value)}
                    />
                  </label>
                  {[
                    ["helpAr", ar ? "نص مساعد بالعربية" : "Arabic Help Text"],
                    [
                      "helpEn",
                      ar ? "نص مساعد بالإنجليزية" : "English Help Text",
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
                    ["enabled", toggleStateText(ar, !!field.enabled)],
                  ].map(([key, label]) => (
                    <label className="check system-toggle" key={key}>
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
                            ar ? "الاختيار بالعربية" : "Arabic Choice",
                          ],
                          [
                            "nameEn",
                            ar ? "الاختيار بالإنجليزية" : "English Choice",
                          ],
                        ].map(([key, label]) => (
                          <label className="field" key={key}>
                            <span>
                              {label} {index + 1}
                              <RequiredMark />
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
                          data-action="delete"
                          type="button"
                          disabled={
                            disabled ||
                            (!canDelete &&
                              !!original
                                .find((f) => f.id === selected)
                                ?.options?.some((o: Row) => o.id === option.id))
                          }
                          aria-label={
                            (ar ? "حذف الاختيار " : "Remove Choice ") +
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
                      {ar ? "إضافة اختيار" : "Add Choice"}
                    </button>
                  </div>
                )}
                {!(medicalHistory && historySection(field)) && (
                  <ExaminationConditionEditor
                    fields={fields}
                    field={field}
                    ar={ar}
                    disabled={disabled || !mayEditField}
                    onChange={(showWhen) => update("showWhen", showWhen)}
                  />
                )}
                <div className="examination-definition-tools">
                  <button
                    data-action="delete"
                    type="button"
                    className="danger"
                    disabled={
                      disabled ||
                      (!canDelete && original.some((f) => f.id === selected))
                    }
                    onClick={() => {
                      const next = fields.filter((f) => f.id !== selected);
                      setFields(next);
                      setSelected(undefined);
                    }}
                  >
                    <Trash2 size={17} />
                    {ar ? "حذف" : "Delete"}
                  </button>
                </div>
              </fieldset>
              <AdministrationSection
                className="examination-field-preview"
                title={ar ? "معاينة البند" : "Field Preview"}
              >
                {medicalHistory && historySection(field) ? (
                  <p className="muted">
                    {ar
                      ? "قسم منظم للحفاظ على بيانات ملخص المريض. الإلزام يتطلب تسجيل البيانات أو تأكيد عدم وجودها حسب تقييم الطبيب."
                      : "Structured patient-summary section. Required sections need recorded details or an explicit negative physician assessment."}
                  </p>
                ) : (
                  <>
                    <ExaminationInput
                      key={field.id + field.type}
                      field={field}
                      value={undefined}
                      disabled
                      onChange={() => {}}
                    />
                    {field.showWhen && (
                      <small className="examination-condition-note">
                        {examinationConditionSummary(fields, field, ar)}
                      </small>
                    )}
                  </>
                )}
              </AdministrationSection>
            </Card>
          ) : (
            <AdministrationRecordPrompt
              heading={ar ? "بيانات البند" : "Field Details"}
              title={ar ? "اختر بندًا من القائمة" : "Select a Field"}
              icon={
                medicalHistory
                  ? FileText
                  : vaccinationMode
                    ? Syringe
                    : Stethoscope
              }
            >
              {ar
                ? "تظهر إعدادات البند ومعاينته هنا."
                : "The field settings and preview appear here."}
            </AdministrationRecordPrompt>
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
              <ActionButton
                action="save"
                className="primary"
                type="submit"
                disabled={disabled}
              >
                {ar ? "حفظ" : "Save"}
              </ActionButton>
              {edit.saved && (
                <ActionButton
                  action="cancel"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setFields(original);
                    setSelected((id) =>
                      original.some((item) => item.id === id) ? id : undefined,
                    );
                    setError("");
                    edit.end();
                  }}
                >
                  {ar ? "إلغاء" : "Cancel"}
                </ActionButton>
              )}
            </>
          )}
        </div>
      </form>
    </div>
  );
}

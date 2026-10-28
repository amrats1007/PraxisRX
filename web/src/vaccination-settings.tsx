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
import { useRef, useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, Syringe, Save } from "lucide-react";
import { api, type Row } from "./api";
import { Card, useApp } from "./ui";
import { useApplicationOperation } from "./application-access";
import { useApplicationMutation } from "./application-access";
import { FormEditButton, useFormEditMode } from "./form-edit-mode";
import { ExaminationSettings } from "./examination-settings";
import { vaccinationAgeUnits } from "./vaccination-model";
import {
  FormRecordStateProvider,
  useFormRecordState,
} from "./form-record-state";
import "./vaccination.css";

export function VaccinationSettings({
  values,
  section,
}: {
  values: Row;
  section?: string;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const tab =
    section === "schedule" || section === "recommendation"
      ? section
      : "administration";
  const version = values._versions?.clinicalMasterData || 0;
  const parentRecord = useFormRecordState();
  const tabKey =
    tab === "schedule"
      ? "vaccinationSchedule"
      : tab === "administration"
        ? "vaccinationAdministrationFields"
        : "vaccinationRecommendationFields";
  const saved =
    version > 0 && values.clinicalMasterData?.[tabKey] !== undefined;
  return (
    <div className="vaccination-settings">
      <p className="muted">
        {ar
          ? "تحكّم في حقول النموذجين وأسماء التطعيمات والجرعات والأعمار في الجدول الذي يتبعه الطبيب. تحتفظ السجلات المحفوظة ببنودها الأصلية."
          : "Configure both forms and the vaccines, doses and ages in the doctor's schedule. Saved records retain their original definitions."}
      </p>
      <FormRecordStateProvider
        value={{
          saved,
          closed: parentRecord?.closed || false,
          cancel: parentRecord?.cancel || (() => {}),
        }}
      >
        {tab === "schedule" ? (
          <VaccinationScheduleSettings
            key={"schedule:" + version}
            values={values}
          />
        ) : (
          <ExaminationSettings
            key={tab + ":" + version}
            values={values}
            vaccinationMode={
              tab === "administration" ? "administration" : "recommendation"
            }
          />
        )}
      </FormRecordStateProvider>
    </div>
  );
}

function VaccinationScheduleSettings({ values }: { values: Row }) {
  const { lang, actor, accessRevision, online, notify, changed } = useApp(),
    ar = lang === "ar";
  const writable = useApplicationMutation();
  const canAdd = useApplicationOperation("settings.create"),
    canEdit = useApplicationOperation("settings.manage"),
    canDelete = useApplicationOperation("settings.delete");
  const original = values.clinicalMasterData?.vaccinationSchedule || {
    nameAr: "",
    nameEn: "",
    notes: "",
    rows: [],
  };
  const [schedule, setSchedule] = useState<Row>(original),
    [selected, setSelected] = useState(original.rows?.[0]?.id),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const submitting = useRef(false),
    version = values._versions?.clinicalMasterData || 0;
  const edit = useFormEditMode(
    canEdit && version > 0,
    JSON.stringify([actor?.id, accessRevision, version]),
  );
  const disabled = !writable || !online || busy || edit.locked;
  const rows: Row[] = schedule.rows || [],
    row = rows.find((r) => r.id === selected);
  const existing = !!original.rows?.some((r: Row) => r.id === selected);
  const update = (key: string, value: any) =>
    setSchedule((s) => ({
      ...s,
      rows: s.rows.map((r: Row) =>
        r.id === selected ? { ...r, [key]: value } : r,
      ),
    }));
  const add = () => {
    if (!canAdd || busy || !online) return;
    edit.begin();
    const next = {
      id: crypto.randomUUID(),
      nameAr: "",
      nameEn: "",
      doseAr: "",
      doseEn: "",
      age: 0,
      ageUnit: "months",
      doseAmount: "",
      doseUnit: "",
      notes: "",
      enabled: true,
    };
    setSchedule((s) => ({ ...s, rows: [...s.rows, next] }));
    setSelected(next.id);
  };
  const move = (offset: number) => {
    const index = rows.findIndex((r) => r.id === selected);
    if (
      disabled ||
      !canEdit ||
      index < 0 ||
      index + offset < 0 ||
      index + offset >= rows.length
    )
      return;
    const next = [...rows];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    setSchedule((s) => ({ ...s, rows: next }));
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (disabled || submitting.current) return;
    const invalid = rows.find(
      (r) =>
        !r.nameAr?.trim() ||
        !r.nameEn?.trim() ||
        !r.doseAr?.trim() ||
        !r.doseEn?.trim() ||
        !Number.isInteger(Number(r.age)) ||
        Number(r.age) < 0 ||
        Number(r.age) > 50000 ||
        !vaccinationAgeUnits[r.ageUnit] ||
        (r.doseAmount !== "" &&
          r.doseAmount != null &&
          (!(Number(r.doseAmount) > 0) || !r.doseUnit?.trim())) ||
        ((r.doseAmount === "" || r.doseAmount == null) && r.doseUnit?.trim()),
    );
    if (invalid) {
      setSelected(invalid.id);
      setError(
        ar
          ? "أكمل أسماء التطعيم والجرعة والعمر. عند إدخال مقدار الجرعة، أدخل مقدارًا موجبًا ووحدته."
          : "Complete vaccine, dose and age fields. A dose amount must be positive and include its unit.",
      );
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const next = {
        ...schedule,
        rows: rows.map((r) => ({
          ...r,
          age: Number(r.age),
          doseAmount:
            r.doseAmount === "" || r.doseAmount == null
              ? undefined
              : Number(r.doseAmount),
          doseUnit: r.doseUnit?.trim() || undefined,
        })),
      };
      await api("/staff/settings/clinicalMasterData", "PUT", {
        version,
        value: { ...values.clinicalMasterData, vaccinationSchedule: next },
      });
      edit.end();
      notify(ar ? "تم حفظ جدول التطعيمات" : "Vaccination schedule saved");
      changed();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  const text = (
    key: string,
    arLabel: string,
    enLabel: string,
    required = false,
    root = false,
  ) => {
    const label = ar ? arLabel : enLabel;
    return (
      <label className="field" key={key}>
        <span>
          {label}
          {required && <b className="required"> *</b>}
        </span>
        <input
          placeholder={fieldPlaceholder(label, "text")}
          aria-label={label}
          value={(root ? schedule : row)?.[key] || ""}
          required={required}
          maxLength={300}
          disabled={
            disabled ||
            (!canEdit &&
              (root
                ? !!values.clinicalMasterData?.vaccinationSchedule
                : existing))
          }
          onChange={(e) =>
            root
              ? setSchedule((s) => ({ ...s, [key]: e.target.value }))
              : update(key, e.target.value)
          }
        />
      </label>
    );
  };
  return (
    <Card
      className="vaccination-schedule-settings"
      title={
        <>
          <Syringe size={22} />
          {ar ? "جدول التطعيمات" : "Vaccination schedule"}
        </>
      }
    >
      <p className="muted">
        {ar
          ? "أدخل الجدول الذي يعتمد عليه الطبيب. كل بند يمثل تطعيمًا وجرعة أو مرحلة في عمر محدد، ويمكن اختياره أثناء تسجيل التطعيم أو تحديد التطعيم القادم."
          : "Enter the doctor's adopted schedule. Each entry defines a vaccine, dose or stage and target age, and can be selected in either vaccination form."}
      </p>
      {error && (
        <div className="callout" role="alert">
          {error}
        </div>
      )}
      <AdministrationSummary>
        <span>
          <strong>{rows.length}</strong>{" "}
          {ar ? "جرعات بالجدول" : "schedule doses"}
        </span>
        <span>
          <strong>{rows.filter((item) => item.enabled).length}</strong>{" "}
          {ar ? "مفعّلة" : "enabled"}
        </span>
      </AdministrationSummary>
      <form className="admin-form" onSubmit={save}>
        <div className="examination-definition-grid">
          {text(
            "nameAr",
            "اسم الجدول بالعربية",
            "Arabic schedule name",
            false,
            true,
          )}
          {text(
            "nameEn",
            "اسم الجدول بالإنجليزية",
            "English schedule name",
            false,
            true,
          )}
        </div>
        <label className="field">
          <span>{ar ? "ملاحظات الجدول" : "Schedule notes"}</span>
          <textarea
            placeholder={fieldPlaceholder(
              ar ? "ملاحظات الجدول" : "Schedule notes",
              "textarea",
            )}
            aria-label={ar ? "ملاحظات الجدول" : "Schedule notes"}
            value={schedule.notes || ""}
            maxLength={20000}
            disabled={
              disabled ||
              (!canEdit && !!values.clinicalMasterData?.vaccinationSchedule)
            }
            onChange={(e) =>
              setSchedule((s) => ({ ...s, notes: e.target.value }))
            }
          />
        </label>
        <AdministrationEditorLayout
          className="examination-builder"
          navigation={
            <aside
              className="examination-field-list"
              aria-label={ar ? "جرعات الجدول" : "Schedule doses"}
            >
              {rows.map((r) => (
                <button
                  type="button"
                  key={r.id}
                  className={
                    "vaccination-dose-choice" +
                    (selected === r.id ? " active" : "")
                  }
                  aria-pressed={selected === r.id}
                  onClick={() => setSelected(r.id)}
                >
                  <strong>
                    {r[ar ? "nameAr" : "nameEn"] ||
                      (ar ? "تطعيم جديد" : "New vaccine")}
                  </strong>
                  <span>
                    {r[ar ? "doseAr" : "doseEn"] || "—"} · {r.age}{" "}
                    {vaccinationAgeUnits[r.ageUnit]?.[ar ? 0 : 1]}
                    {!r.enabled ? (ar ? " · غير مفعّل" : " · Disabled") : ""}
                  </span>
                </button>
              ))}
              <button
                type="button"
                onClick={add}
                disabled={!canAdd || busy || !online}
              >
                <Plus size={17} />
                {ar ? "إضافة جرعة" : "Add dose"}
              </button>
            </aside>
          }
        >
          <div className="examination-definition">
            {row ? (
              <>
                <AdministrationSection
                  className="administration-catalog-selected-heading"
                  title={
                    <span dir="auto">
                      {row[ar ? "nameAr" : "nameEn"] ||
                        (ar ? "تطعيم جديد" : "New vaccine")}
                    </span>
                  }
                  actions={
                    <AdministrationStatus
                      tone={row.enabled ? "success" : "neutral"}
                    >
                      {row.enabled
                        ? ar
                          ? "مفعّل"
                          : "Enabled"
                        : ar
                          ? "غير مفعّل"
                          : "Disabled"}
                    </AdministrationStatus>
                  }
                >
                  <span className="muted">
                    {row[ar ? "doseAr" : "doseEn"] || "—"} · {row.age}{" "}
                    {vaccinationAgeUnits[row.ageUnit]?.[ar ? 0 : 1]}
                  </span>
                </AdministrationSection>
                <div className="examination-definition-grid">
                  {text(
                    "nameAr",
                    "اسم التطعيم بالعربية",
                    "Arabic vaccine name",
                    true,
                  )}
                  {text(
                    "nameEn",
                    "اسم التطعيم بالإنجليزية",
                    "English vaccine name",
                    true,
                  )}
                  {text(
                    "doseAr",
                    "الجرعة / المرحلة بالعربية",
                    "Arabic dose / stage",
                    true,
                  )}
                  {text(
                    "doseEn",
                    "الجرعة / المرحلة بالإنجليزية",
                    "English dose / stage",
                    true,
                  )}
                  <label className="field">
                    <span>{ar ? "العمر المستهدف" : "Target age"}</span>
                    <input
                      placeholder={fieldPlaceholder(
                        ar ? "العمر المستهدف" : "Target age",
                        "number",
                      )}
                      aria-label={ar ? "العمر المستهدف" : "Target age"}
                      type="number"
                      min="0"
                      max="50000"
                      step="1"
                      value={row.age}
                      required
                      disabled={disabled || (!canEdit && existing)}
                      onChange={(e) => update("age", e.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span>{ar ? "وحدة العمر" : "Age unit"}</span>
                    <select
                      aria-label={ar ? "وحدة العمر" : "Age unit"}
                      value={row.ageUnit}
                      disabled={disabled || (!canEdit && existing)}
                      onChange={(e) => update("ageUnit", e.target.value)}
                    >
                      {Object.entries(vaccinationAgeUnits).map(
                        ([id, names]) => (
                          <option key={id} value={id}>
                            {names[ar ? 0 : 1]}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  <label className="field">
                    <span>{ar ? "مقدار الجرعة" : "Dose amount"}</span>
                    <input
                      placeholder={fieldPlaceholder(
                        ar ? "مقدار الجرعة" : "Dose amount",
                        "number",
                      )}
                      aria-label={ar ? "مقدار الجرعة" : "Dose amount"}
                      type="number"
                      min="0.0001"
                      step="any"
                      value={row.doseAmount ?? ""}
                      disabled={disabled || (!canEdit && existing)}
                      onChange={(e) => update("doseAmount", e.target.value)}
                    />
                  </label>
                  {text("doseUnit", "وحدة الجرعة", "Dose unit")}
                </div>
                <label className="field">
                  <span>{ar ? "ملاحظات الجرعة" : "Dose notes"}</span>
                  <textarea
                    placeholder={fieldPlaceholder(
                      ar ? "ملاحظات الجرعة" : "Dose notes",
                      "textarea",
                    )}
                    aria-label={ar ? "ملاحظات الجرعة" : "Dose notes"}
                    value={row.notes || ""}
                    maxLength={20000}
                    disabled={disabled || (!canEdit && existing)}
                    onChange={(e) => update("notes", e.target.value)}
                  />
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={!!row.enabled}
                    disabled={disabled || (!canEdit && existing)}
                    onChange={(e) => update("enabled", e.target.checked)}
                  />
                  {ar ? "مفعّل" : "Enabled"}
                </label>
                <div className="row-actions">
                  <button
                    type="button"
                    disabled={disabled || !canEdit || rows[0]?.id === selected}
                    onClick={() => move(-1)}
                  >
                    <ArrowUp size={17} />
                    {ar ? "لأعلى" : "Move up"}
                  </button>
                  <button
                    type="button"
                    disabled={
                      disabled ||
                      !canEdit ||
                      rows[rows.length - 1]?.id === selected
                    }
                    onClick={() => move(1)}
                  >
                    <ArrowDown size={17} />
                    {ar ? "لأسفل" : "Move down"}
                  </button>
                  <button
                    type="button"
                    disabled={disabled || (!canDelete && existing)}
                    onClick={() => {
                      const next = rows.filter((r) => r.id !== selected);
                      setSchedule((s) => ({ ...s, rows: next }));
                      setSelected(next[0]?.id);
                    }}
                  >
                    <Trash2 size={17} />
                    {ar ? "حذف الجرعة" : "Delete dose"}
                  </button>
                </div>
              </>
            ) : (
              <p data-empty-state="true" className="empty">
                {emptyDataText(
                  ar,
                  rows.length
                    ? "clinicalVaccinationDoseSelection"
                    : "clinicalVaccinationSchedule",
                )}
              </p>
            )}
          </div>
        </AdministrationEditorLayout>
        <div className="form-actions admin-form-actions">
          <FormActionControls editing={!edit.locked} saved={edit.saved} />
          {edit.closed ? null : edit.locked ? (
            <FormEditButton
              lang={lang}
              onClick={edit.begin}
              disabled={!canEdit || busy || !online}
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
                    setSchedule(original);
                    setSelected(original.rows?.[0]?.id);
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

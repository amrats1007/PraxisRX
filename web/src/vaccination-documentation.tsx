import { fieldPlaceholder } from "./field-placeholder";
import { emptyDataText } from "./i18n";
import { useState } from "react";
import { api, parse, type Row } from "./api";
import { CommandForm, State, useApp, useResource } from "./ui";
import { hasPermission } from "./workspace-model";
import { ExaminationInput, examinationLabel } from "./examination-fields";
import {
  activeExaminationFields,
  visibleExaminationFields,
} from "./examination-values";
import {
  vaccinationAgeLabel,
  vaccinationFieldKey,
  vaccinationKind,
  defaultVaccinationFields,
  vaccinationTargetDate,
  vaccinationTemplateAnswer,
  type VaccinationMode,
} from "./vaccination-model";
import "./vaccination.css";

export function ConfiguredVaccination({
  patientId,
  visitId,
  mode,
  birthDate,
  source,
}: {
  patientId: string;
  visitId?: string;
  mode: VaccinationMode;
  birthDate?: string;
  source?: Row;
}) {
  const { actor, lang, t } = useApp(),
    ar = lang === "ar";
  const catalog = useResource<Row>("/staff/clinical-master-data");
  const records = useResource<Row[]>(
    !source && hasPermission(actor, "clinical.read")
      ? `/staff/records?patientId=${encodeURIComponent(patientId)}&visitId=${encodeURIComponent(visitId || "")}&kind=${vaccinationKind(mode)}&limit=25`
      : null,
  );
  const [saved, setSaved] = useState<Row | null>(null),
    [selected, setSelected] = useState<string | null>();
  const all = [...(source ? [source] : records.data || [])].filter(
    (r) =>
      r.status !== "superseded" &&
      (source || (r.visitId || "") === (visitId || "")),
  );
  if (saved) {
    const index = all.findIndex((r) => r.id === saved.id);
    if (index < 0) all.unshift(saved);
    else if (Number(all[index].version) <= Number(saved.version))
      all[index] = saved;
  }
  const replaced = new Set(all.map((r) => r.sourceId).filter(Boolean));
  const currentRows = all.filter((r) => !replaced.has(r.id));
  const current =
    selected === null
      ? undefined
      : currentRows.find((r) => r.id === selected) ||
        (selected === undefined ? currentRows[0] : undefined);
  const next = (record: Row) => {
    setSaved(record);
    setSelected(record.id);
  };
  return (
    <div className="vaccination-documentation">
      <State resource={records}>
        <State resource={catalog}>
          {!source && currentRows.length > 0 && (
            <div
              className="vaccination-current-list"
              aria-label={
                ar
                  ? "التطعيمات المسجلة لهذه الزيارة"
                  : "Vaccinations Recorded for This Visit"
              }
            >
              {currentRows.map((r) => {
                const body = parse(r.body) || {};
                return (
                  <button
                    key={r.id}
                    type="button"
                    aria-pressed={current?.id === r.id}
                    onClick={() => setSelected(r.id)}
                  >
                    {body.vaccineName ||
                      body.answers?.vaccineName ||
                      (ar ? "تطعيم مسجل" : "Recorded Vaccination")}{" "}
                    ·{" "}
                    {body.administeredDate ||
                      body.targetDate ||
                      body.answers?.administeredDate ||
                      body.answers?.targetDate ||
                      "—"}
                  </button>
                );
              })}
              <button type="button" onClick={() => setSelected(null)}>
                {ar
                  ? mode === "history"
                    ? "تسجيل تطعيم آخر"
                    : "إضافة تطعيم قادم"
                  : mode === "history"
                    ? "Record Another Vaccination"
                    : "Add Next Vaccination"}
              </button>
            </div>
          )}
          <VaccinationEditor
            key={`${current?.id || "new"}:${current?.version || 0}`}
            patientId={patientId}
            visitId={visitId}
            mode={mode}
            birthDate={birthDate}
            current={current}
            catalog={catalog.data || {}}
            onSaved={next}
          />
        </State>
      </State>
    </div>
  );
}

function VaccinationEditor({
  patientId,
  visitId,
  mode,
  birthDate,
  current,
  catalog,
  onSaved,
}: {
  patientId: string;
  visitId?: string;
  mode: VaccinationMode;
  birthDate?: string;
  current?: Row;
  catalog: Row;
  onSaved: (record: Row) => void;
}) {
  const { lang, drafts } = useApp(),
    ar = lang === "ar",
    body = parse(current?.body) || {};
  const draftKey = `${patientId}|${visitId || "history"}|${vaccinationKind(mode)}|${current?.id || "new"}`;
  const configured = Array.isArray(body.fields);
  const fields: Row[] = configured
    ? body.fields
    : activeExaminationFields(
        catalog.value?.[vaccinationFieldKey(mode)] ??
          defaultVaccinationFields(mode),
      );
  const prior = drafts.current[draftKey]?.fields;
  const [answers, setAnswers] = useState<Row>(
    () =>
      parse(prior?.vaccinationAnswers) ||
      (configured
        ? body.answers
        : Object.fromEntries(fields.map((f) => [f.id, body[f.id]]))) ||
      {},
  );
  const [scheduleDoseId, setScheduleDose] = useState(
    prior?.scheduleDoseId || body.scheduleDoseId || "",
  );
  const retain = (next: Row, id = scheduleDoseId) => {
    setAnswers(next);
    drafts.current[draftKey] = {
      fields: { vaccinationAnswers: JSON.stringify(next), scheduleDoseId: id },
      medicines: [],
    };
  };
  if (!fields.length)
    return (
      <p data-empty-state="true" className="empty">
        {emptyDataText(
          ar,
          mode === "recommendation"
            ? "clinicalVaccinationRecommendationFieldsUnavailable"
            : "clinicalVaccinationAdministrationFieldsUnavailable",
        )}
      </p>
    );
  return (
    <CommandForm
      reset={false}
      editFirst={!!current}
      editKey={`${draftKey}:${current?.version}`}
      onCancel={() => {
        delete drafts.current[draftKey];
        setAnswers(
          (configured
            ? body.answers
            : Object.fromEntries(fields.map((f) => [f.id, body[f.id]]))) || {},
        );
        setScheduleDose(body.scheduleDoseId || "");
      }}
      onSubmit={async (v) => {
        const clean: Row = {};
        for (const field of visibleExaminationFields(fields, answers)) {
          let value = answers[field.id];
          const empty =
            value === undefined ||
            value === null ||
            value === "" ||
            (typeof value === "string" && !value.trim()) ||
            (Array.isArray(value) && !value.length);
          if (
            field.required &&
            (empty || (field.type === "checkbox" && value !== true))
          )
            throw Error(
              (ar ? "أكمل البند المطلوب: " : "Complete required field: ") +
                examinationLabel(field, ar),
            );
          if (!empty) {
            if (field.type === "number") value = Number(value);
            clean[field.id] = value;
          }
        }
        if (!Object.keys(clean).length)
          throw Error(
            ar
              ? "أدخل بيانات التطعيم أولًا"
              : "Enter vaccination details first",
          );
        const nextBody: Row = {
          answers: clean,
          ...(!current || !configured
            ? { vaccinationSettingsVersion: catalog.version || 0 }
            : {}),
          ...(scheduleDoseId ? { scheduleDoseId } : {}),
        };
        const result = current
          ? await api(`/staff/records/${current.id}`, "PUT", {
              version: current.version,
              body: nextBody,
              reason:
                v.reason ||
                (ar ? "تحديث بيانات التطعيم" : "Update vaccination details"),
            })
          : await api(
              mode === "history"
                ? "/staff/vaccination-history"
                : "/staff/vaccination-recommendations",
              "POST",
              { patientId, visitId: visitId || undefined, ...nextBody },
            );
        delete drafts.current[draftKey];
        onSaved(result);
      }}
    >
      <VaccinationFields
        fields={fields}
        body={body}
        catalog={catalog}
        mode={mode}
        birthDate={birthDate}
        answers={answers}
        scheduleDoseId={scheduleDoseId}
        onChange={(next, id) => {
          setScheduleDose(id);
          retain(next, id);
        }}
      />
    </CommandForm>
  );
}

export function VaccinationFields({
  fields,
  body,
  catalog,
  mode,
  birthDate,
  answers,
  scheduleDoseId,
  onChange,
  inputPrefix = "",
}: {
  fields: Row[];
  body: Row;
  catalog: Row;
  mode: VaccinationMode;
  birthDate?: string;
  answers: Row;
  scheduleDoseId: string;
  onChange: (answers: Row, id: string) => void;
  inputPrefix?: string;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const rows: Row[] = (catalog.value?.vaccinationSchedule?.rows || []).filter(
    (r: Row) => r.enabled,
  );
  if (body.scheduleDose) {
    const index = rows.findIndex((r) => r.id === body.scheduleDoseId);
    if (index < 0) rows.unshift(body.scheduleDose);
    else rows[index] = body.scheduleDose;
  }
  const template = (id: string) => {
    const row = rows.find((r) => r.id === id);
    if (!row) {
      onChange(answers, id);
      return;
    }
    const values: Row = {
      vaccineName: row[ar ? "nameAr" : "nameEn"] || row.nameAr || row.nameEn,
      doseLabel: row[ar ? "doseAr" : "doseEn"] || row.doseAr || row.doseEn,
      doseAmount: row.doseAmount,
      doseUnit: row.doseUnit,
      [mode !== "recommendation" ? "notes" : "instructions"]: row.notes,
    };
    if (mode === "recommendation") {
      values.targetDate = vaccinationTargetDate(birthDate, row);
    }
    const next = { ...answers };
    for (const field of fields) {
      if (!Object.prototype.hasOwnProperty.call(values, field.id)) continue;
      next[field.id] = vaccinationTemplateAnswer(
        field,
        values[field.id],
        field.id === "vaccineName"
          ? [row.nameAr, row.nameEn]
          : field.id === "doseLabel"
            ? [row.doseAr, row.doseEn]
            : [],
      );
    }
    onChange(next, id);
  };
  const selectedRow = rows.find((r) => r.id === scheduleDoseId);
  return (
    <>
      {rows.length > 0 && (
        <div className="wide">
          <label className="field">
            <span>
              {ar
                ? "اختر من جدول التطعيمات"
                : "Choose from Vaccination Schedule"}
            </span>
            <select
              aria-label={
                ar
                  ? "اختر من جدول التطعيمات"
                  : "Choose from Vaccination Schedule"
              }
              value={scheduleDoseId}
              disabled={body.scheduleConfirmation === true}
              onChange={(e) => template(e.target.value)}
            >
              <option value="" data-field-placeholder="true">
                {fieldPlaceholder(
                  ar
                    ? "اختر من جدول التطعيمات"
                    : "Choose from vaccination schedule",
                  "select",
                )}
              </option>
              {rows.map((r) => (
                <option key={r.id} value={r.id}>
                  {r[ar ? "nameAr" : "nameEn"] || r.nameAr} ·{" "}
                  {r[ar ? "doseAr" : "doseEn"] || r.doseAr} ·{" "}
                  {vaccinationAgeLabel(r, ar)}
                </option>
              ))}
            </select>
          </label>
          {selectedRow && (
            <p className="vaccination-template-note">
              {selectedRow.notes}
              {selectedRow.notes ? " · " : ""}
              {ar
                ? "راجع البيانات قبل الحفظ."
                : "Review the details before saving."}
              {mode === "recommendation" && !birthDate
                ? ar
                  ? " أدخل التاريخ يدويًا لعدم توفر تاريخ الميلاد."
                  : " Enter the date manually because the date of birth is unavailable."
                : ""}
            </p>
          )}
        </div>
      )}
      <div className="wide examination-fields-grid">
        {visibleExaminationFields(fields, answers).map((field) => (
          <ExaminationInput
            key={field.id}
            field={field}
            name={inputPrefix + field.id}
            value={answers[field.id]}
            disabled={
              (mode === "administration" && field.id === "administeredDate") ||
              (body.scheduleConfirmation === true &&
                ["vaccineName", "doseLabel", "doseAmount", "doseUnit"].includes(
                  field.id,
                ))
            }
            onChange={(value) =>
              onChange({ ...answers, [field.id]: value }, scheduleDoseId)
            }
          />
        ))}
      </div>
    </>
  );
}

import { emptyDataText } from "./i18n";
import { useState } from "react";
import { Syringe, CalendarDays, Eye } from "lucide-react";
import { api, parse, type Row } from "./api";
import { CommandForm, Field, State, useApp, useResource } from "./ui";
import { hasPermission } from "./workspace-model";
import {
  ConfiguredVaccination,
  VaccinationFields,
} from "./vaccination-documentation";
import { configuredVaccinationFields } from "./vaccination-model";
import {
  activeExaminationFields,
  visibleExaminationFields,
} from "./examination-values";
import { requestBookingDay } from "./reception-model";
import { PatientRecordBody } from "./patient-record-card";
type VaccinationMode = "history" | "recommendation";
import { examinationLabel } from "./examination-fields";
import Modal from "./modal";
import "./clinical-details-modal.css";

export function VaccinationEncounter({
  patientId,
  visitId,
  birthDate,
}: {
  patientId: string;
  visitId?: string;
  birthDate?: string;
}) {
  const { actor, lang } = useApp(),
    ar = lang === "ar";
  const catalog = useResource<Row>("/staff/clinical-master-data");
  const records = useResource<Row[]>(
    visitId && hasPermission(actor, "clinical.read")
      ? `/staff/records?patientId=${encodeURIComponent(patientId)}&visitId=${encodeURIComponent(visitId)}&kind=vaccination_administration,vaccination_history,vaccination_recommendation&limit=100`
      : null,
  );
  const [saved, setSaved] = useState<Row | null>(null),
    [selected, setSelected] = useState<string | null>(),
    [legacy, setLegacy] = useState<Row | null>(null);
  const rows = [...(records.data || [])].filter(
    (r) => (r.visitId || "") === (visitId || ""),
  );
  for (const record of [saved?.history, saved?.next, saved?.removedNext].filter(
    Boolean,
  )) {
    const index = rows.findIndex((r) => r.id === record.id);
    if (index < 0) rows.unshift(record);
    else if (Number(rows[index].version) <= Number(record.version))
      rows[index] = record;
  }
  const replaced = new Set(rows.map((r) => r.sourceId).filter(Boolean));
  const currentRows = rows.filter(
    (r) => r.status !== "superseded" && !replaced.has(r.id),
  );
  const histories = currentRows.filter(
    (r) => r.kind === "vaccination_administration",
  );
  const historical = currentRows.filter(
    (r) => r.kind === "vaccination_history",
  );
  const descendsFromSelection = (record: Row) => {
    let source = record.sourceId;
    const seen = new Set<string>();
    while (source && !seen.has(source)) {
      if (source === selected) return true;
      seen.add(source);
      source = rows.find((r) => r.id === source)?.sourceId;
    }
    return false;
  };
  const current =
    selected === null
      ? undefined
      : histories.find((r) => r.id === selected) ||
        histories.find(descendsFromSelection) ||
        (selected === undefined ? histories[0] : undefined);
  const group = parse(current?.body)?.vaccinationEncounterId;
  const next = group
    ? currentRows.find(
        (r) =>
          r.kind === "vaccination_recommendation" &&
          parse(r.body)?.vaccinationEncounterId === group,
      )
    : undefined;
  const standalone = currentRows.filter(
    (r) =>
      r.kind === "vaccination_recommendation" &&
      !histories.some(
        (given) =>
          parse(given.body)?.vaccinationEncounterId &&
          parse(given.body).vaccinationEncounterId ===
            parse(r.body)?.vaccinationEncounterId,
      ),
  );
  const onSaved = (result: Row) => {
    setSaved((previous) => ({
      ...result,
      removedNext:
        !result.next && next
          ? { ...next, status: "superseded", version: Number(next.version) + 1 }
          : previous?.removedNext,
    }));
    setSelected(result.history.id);
  };
  if (!visitId)
    return (
      <p className="muted">
        {ar
          ? "اختر الزيارة الحالية لتسجيل إعطاء التطعيم."
          : "Select the current visit to record vaccine administration."}
      </p>
    );
  return (
    <div className="vaccination-documentation vaccination-encounter">
      <State resource={records}>
        <State resource={catalog}>
          {histories.length > 0 && (
            <div
              className="vaccination-current-list"
              aria-label={
                ar
                  ? "التطعيمات المسجلة لهذه الزيارة"
                  : "Vaccinations Recorded for This Visit"
              }
            >
              {histories.map((record) => (
                <button
                  key={record.id}
                  type="button"
                  aria-pressed={current?.id === record.id}
                  onClick={() => setSelected(record.id)}
                >
                  {parse(record.body)?.vaccineName ||
                    (ar ? "تطعيم مسجل" : "Recorded Vaccination")}
                </button>
              ))}
              <button type="button" onClick={() => setSelected(null)}>
                {ar ? "تسجيل تطعيم آخر" : "Record Another Vaccination"}
              </button>
            </div>
          )}
          <VaccinationEncounterEditor
            key={`${current?.id || "new"}:${current?.version || 0}:${next?.id || "none"}:${next?.version || 0}`}
            patientId={patientId}
            visitId={visitId}
            birthDate={birthDate}
            history={current}
            next={next}
            catalog={catalog.data || {}}
            onSaved={onSaved}
          />
          {historical.length > 0 && (
            <section className="vaccination-legacy-recommendations">
              <h3>
                {ar
                  ? "سجلات تطعيمات سابقة محفوظة"
                  : "Saved Historical Vaccinations"}
              </h3>
              {historical.map((record) => (
                <button
                  type="button"
                  key={record.id}
                  onClick={() => setLegacy(record)}
                >
                  <Eye size={16} aria-hidden="true" />
                  {parse(record.body)?.vaccineName ||
                    (ar ? "تطعيم سابق" : "Historical Vaccination")}{" "}
                  · {ar ? "عرض التفاصيل" : "View Details"}
                </button>
              ))}
            </section>
          )}
          {standalone.length > 0 && (
            <section
              className="vaccination-legacy-recommendations"
              aria-label={
                ar
                  ? "تطعيمات قادمة مسجلة سابقًا"
                  : "Previously Recorded Next Vaccinations"
              }
            >
              <h3>
                {ar
                  ? "تطعيمات قادمة مسجلة سابقًا"
                  : "Previously Recorded Next Vaccinations"}
              </h3>
              {standalone.map((record) => (
                <button
                  key={record.id}
                  type="button"
                  onClick={() => setLegacy(record)}
                >
                  <Eye size={16} aria-hidden="true" />
                  {parse(record.body)?.vaccineName || "—"} ·{" "}
                  {ar ? "عرض التفاصيل" : "View Details"}
                </button>
              ))}
            </section>
          )}
        </State>
      </State>
      {legacy && (
        <Modal
          title={
            legacy.kind === "vaccination_history"
              ? ar
                ? "تفاصيل تطعيم سابق"
                : "Historical Vaccination Details"
              : ar
                ? "التطعيم القادم المسجل سابقًا"
                : "Previously Recorded Next Vaccination"
          }
          titleIcon={<Syringe size={22} aria-hidden="true" />}
          className="clinical-details-dialog"
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={() => setLegacy(null)}
        >
          {legacy.kind === "vaccination_history" ? (
            <PatientRecordBody record={legacy} />
          ) : (
            <ConfiguredVaccination
              source={legacy}
              patientId={patientId}
              visitId={visitId}
              birthDate={birthDate}
              mode="recommendation"
            />
          )}
        </Modal>
      )}
    </div>
  );
}

function VaccinationEncounterEditor({
  patientId,
  visitId,
  birthDate,
  history,
  next,
  catalog,
  onSaved,
}: {
  patientId: string;
  visitId?: string;
  birthDate?: string;
  history?: Row;
  next?: Row;
  catalog: Row;
  onSaved: (result: Row) => void;
}) {
  const { actor, lang, drafts, t } = useApp(),
    ar = lang === "ar";
  const key = `${patientId}|${visitId || "history"}|vaccination-encounter|${parse(history?.body)?.vaccinationEncounterId || history?.id || "new"}`;
  const prior = drafts.current[key]?.fields;
  const source = JSON.stringify(
    [history, next].map((record) =>
      record ? [record.id, record.version, record.status] : null,
    ),
  );
  const [conflict, setConflict] = useState(!!prior && prior.source !== source);
  const [dirty, setDirty] = useState(!!prior);
  const parts: Record<VaccinationMode, Row | undefined> = {
    history,
    recommendation: next,
  };
  const body = (mode: VaccinationMode): Row => parse(parts[mode]?.body) || {};
  const fields = (mode: VaccinationMode): Row[] =>
    (Array.isArray(body(mode).fields)
      ? body(mode).fields
      : activeExaminationFields(
          configuredVaccinationFields(
            catalog.value || {},
            mode === "history" ? "administration" : mode,
          ),
        )
    ).map((f: Row) =>
      mode === "recommendation" ? { ...f, required: false } : f,
    );
  const today = requestBookingDay(new Date().toISOString());
  const savedAnswers = (mode: VaccinationMode) => ({
    ...(mode === "history" &&
    fields(mode).some((field) => field.id === "administeredDate")
      ? { administeredDate: body(mode).administeredDate || today }
      : {}),
    ...(body(mode).answers ||
      Object.fromEntries(
        fields(mode)
          .filter((f) => body(mode)[f.id] !== undefined)
          .map((f) => [f.id, body(mode)[f.id]]),
      )),
  });
  const [answers, setAnswers] = useState<Record<VaccinationMode, Row>>(
    () =>
      Object.fromEntries(
        (["history", "recommendation"] as const).map((mode) => [
          mode,
          parse(prior?.[mode + "Answers"]) || savedAnswers(mode),
        ]),
      ) as Record<VaccinationMode, Row>,
  );
  const [schedules, setSchedules] = useState<Record<VaccinationMode, string>>({
    history: prior?.historySchedule || body("history").scheduleDoseId || "",
    recommendation:
      prior?.recommendationSchedule ||
      body("recommendation").scheduleDoseId ||
      "",
  });
  const retain = (mode: VaccinationMode, values: Row, id: string) => {
    const newAnswers = { ...answers, [mode]: values },
      newSchedules = { ...schedules, [mode]: id };
    setAnswers(newAnswers);
    setSchedules(newSchedules);
    setDirty(true);
    drafts.current[key] = {
      fields: {
        source,
        historyAnswers: JSON.stringify(newAnswers.history),
        recommendationAnswers: JSON.stringify(newAnswers.recommendation),
        historySchedule: newSchedules.history,
        recommendationSchedule: newSchedules.recommendation,
      },
      medicines: [],
    };
  };
  const displayedAnswers = (mode: VaccinationMode): Row =>
    mode === "history" &&
    !history &&
    fields(mode).some((field) => field.id === "administeredDate")
      ? {
          ...answers[mode],
          administeredDate: requestBookingDay(new Date().toISOString()),
        }
      : answers[mode];
  const clean = (mode: VaccinationMode) => {
    const result: Row = {};
    const shown = displayedAnswers(mode);
    for (const field of visibleExaminationFields(fields(mode), shown)) {
      const value = shown[field.id];
      const empty =
        value == null ||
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
      if (!empty)
        result[field.id] = field.type === "number" ? Number(value) : value;
    }
    return result;
  };
  return (
    <>
      {conflict && (
        <div className="notice" role="alert">
          <p>
            {ar
              ? "تغيرت بيانات التطعيم المحفوظة أثناء التعديل. مسودتك ظاهرة أدناه؛ راجعها ثم حمّل أحدث البيانات قبل الحفظ."
              : "Saved vaccination details changed while you were editing. Your draft is shown below; review it, then load the latest details before saving."}
          </p>
          <button
            type="button"
            onClick={() => {
              delete drafts.current[key];
              setAnswers({
                history: savedAnswers("history"),
                recommendation: savedAnswers("recommendation"),
              });
              setSchedules({
                history: body("history").scheduleDoseId || "",
                recommendation: body("recommendation").scheduleDoseId || "",
              });
              setConflict(false);
              setDirty(false);
            }}
          >
            {ar
              ? "تحميل أحدث بيانات التطعيم"
              : "Load Latest Vaccination Details"}
          </button>
        </div>
      )}
      <CommandForm
        reset={false}
        editFirst={!!history}
        editKey={key + ":" + history?.version + ":" + next?.id}
        onCancel={() => {
          delete drafts.current[key];
          setAnswers({
            history: savedAnswers("history"),
            recommendation: savedAnswers("recommendation"),
          });
          setSchedules({
            history: body("history").scheduleDoseId || "",
            recommendation: body("recommendation").scheduleDoseId || "",
          });
          setDirty(false);
          setConflict(false);
        }}
        disabled={
          conflict ||
          !hasPermission(
            actor,
            history ? "clinical.write" : "clinical.create",
          ) ||
          !fields("history").length
        }
        onSubmit={async (values) => {
          if (conflict) return;
          const given = clean("history"),
            upcoming = clean("recommendation");
          if (
            !history &&
            fields("history").some((field) => field.id === "administeredDate")
          )
            given.administeredDate = requestBookingDay(
              new Date().toISOString(),
            );
          if (!Object.keys(given).length)
            throw Error(
              ar
                ? "أدخل بيانات التطعيم المعطى أولًا"
                : "Enter the given vaccination first",
            );
          const part = (mode: VaccinationMode, values: Row) => ({
            ...(parts[mode]
              ? { id: parts[mode]!.id, version: parts[mode]!.version }
              : {}),
            body: {
              answers: values,
              ...(!parts[mode] || !Array.isArray(body(mode).fields)
                ? { vaccinationSettingsVersion: catalog.version || 0 }
                : {}),
              ...(schedules[mode] ? { scheduleDoseId: schedules[mode] } : {}),
            },
          });
          const result = await api<Row>(
            "/staff/vaccination-encounters",
            "POST",
            {
              patientId,
              visitId: visitId || "",
              mode: "administration",
              reason:
                values.reason ||
                (ar
                  ? "تحديث بيانات التطعيم والتطعيم القادم"
                  : "Update vaccination and next dose"),
              history: part("history", given),
              next:
                Object.keys(upcoming).length || next
                  ? part("recommendation", upcoming)
                  : null,
            },
          );
          delete drafts.current[key];
          onSaved(result);
        }}
      >
        {(["history", "recommendation"] as const).map((mode) => {
          const Icon = mode === "history" ? Syringe : CalendarDays;
          const title =
            mode === "history"
              ? ar
                ? "التطعيم المعطى"
                : "Given Vaccination"
              : ar
                ? "التطعيم القادم"
                : "Next Vaccination";
          return (
            <section
              className="wide vaccination-form-section"
              aria-label={title}
              key={mode}
            >
              <header>
                <h3>
                  <Icon size={19} aria-hidden="true" />
                  {title}
                </h3>
                {mode === "recommendation" && (
                  <span>{ar ? "اختياري" : "Optional"}</span>
                )}
              </header>
              {fields(mode).length ? (
                <VaccinationFields
                  fields={fields(mode)}
                  body={body(mode)}
                  catalog={catalog}
                  mode={mode === "history" ? "administration" : mode}
                  birthDate={birthDate}
                  answers={displayedAnswers(mode)}
                  scheduleDoseId={schedules[mode]}
                  onChange={(values, id) => retain(mode, values, id)}
                  inputPrefix={mode === "history" ? "history-" : "next-"}
                />
              ) : (
                <p data-empty-state="true" className="muted">
                  {emptyDataText(
                    ar,
                    mode === "recommendation"
                      ? "clinicalVaccinationRecommendationFieldsUnavailable"
                      : "clinicalVaccinationAdministrationFieldsUnavailable",
                  )}
                </p>
              )}
            </section>
          );
        })}
      </CommandForm>
    </>
  );
}

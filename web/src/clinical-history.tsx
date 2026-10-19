import { hasOperation, resourceAccess } from "./permissions";
import { useEffect, useState } from "react";
import {
  CirclePlus,
  HeartPulse,
  Pencil,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import "./medical-history.css";
import {
  ExaminationInput,
  examinationLabel,
  examinationAnswer,
} from "./examination-fields";
import {
  defaultMedicalHistoryFields,
  historySection,
  historyAnswers,
  compatibleHistoryAnswer,
  HistoryArchive,
} from "./medical-history-fields";
import { api, parse, type Row } from "./api";
import {
  Action,
  Card,
  CommandForm,
  Field,
  Rows,
  State,
  useApp,
  useResource,
} from "./ui";
export function ClinicalProfile({
  patientId,
  guardian = false,
  revision,
}: {
  patientId: string;
  guardian?: boolean;
  revision?: Row;
}) {
  const { actor } = useApp();
  const allowed = resourceAccess(actor, "clinical.write");
  const r = useResource<Row>(
    (guardian ? "/guardian" : "/staff") +
      "/clinical-profiles?patientId=" +
      patientId,
  );
  const catalog = useResource<Row>(
    !guardian && allowed ? "/staff/clinical-master-data" : null,
  );
  const savedDrafts = useResource<Row[]>(
    !guardian && hasOperation(actor, "clinical.read") && !revision
      ? "/staff/records?patientId=" +
          encodeURIComponent(patientId) +
          "&kind=longitudinal_history&status=draft&limit=25"
      : null,
  );
  const candidate = savedDrafts.data?.find((row) => row.status === "draft");
  const current =
    revision ||
    (candidate &&
    (!r.data ||
      candidate.sourceId === r.data.id ||
      String(candidate.createdAt || "") >= String(r.data.createdAt || ""))
      ? candidate
      : r.data);
  const p = parse(current?.body)?.profile || parse(current?.body) || {};
  return (
    <Card className="medical-history-card">
      <State resource={r}>
        {!guardian &&
        hasOperation(actor, current ? "clinical.write" : "clinical.create") ? (
          <State resource={catalog}>
            <State resource={savedDrafts}>
              <ProfileForm
                key={patientId + "|" + (current?.id || "new")}
                patientId={patientId}
                current={current}
                profile={p}
                definitions={
                  catalog.data?.value?.medicalHistoryFields ??
                  defaultMedicalHistoryFields
                }
                settingsVersion={Number(catalog.data?.version || 0)}
                onReloadSettings={catalog.reload}
              />
            </State>
          </State>
        ) : (
          <ProfileSummary profile={p} />
        )}
      </State>
    </Card>
  );
}
export function ProfileSummary({ profile: p }: { profile: Row }) {
  const { lang, t } = useApp();
  const status = (s: string) =>
    s === "none"
      ? lang === "ar"
        ? "لا يوجد حسب تقييم الطبيب"
        : "None assessed"
      : s === "recorded"
        ? lang === "ar"
          ? "مسجل"
          : "Recorded"
        : lang === "ar"
          ? "غير معلوم"
          : "Unknown";
  return (
    <>
      <p>
        {examinationLabel(
          (p.historyFields || defaultMedicalHistoryFields).find(
            (f: Row) => f.type === "allergies",
          ) || { nameAr: "الحساسية", nameEn: "Allergies" },
          lang === "ar",
        )}
        : {status(p.allergyAssessment)}
      </p>
      <Rows
        rows={p.allergies || []}
        columns={[
          { key: "name", title: t("name") },
          { key: "reaction", title: lang === "ar" ? "التفاعل" : "Reaction" },
          { key: "severity", title: lang === "ar" ? "الشدة" : "Severity" },
        ]}
      />
      <p>
        {examinationLabel(
          (p.historyFields || defaultMedicalHistoryFields).find(
            (f: Row) => f.type === "chronic_conditions",
          ) || { nameAr: "الأمراض المزمنة", nameEn: "Chronic conditions" },
          lang === "ar",
        )}
        : {status(p.conditionAssessment)}
      </p>
      <Rows
        rows={p.chronicConditions || []}
        columns={[
          { key: "name", title: t("name") },
          { key: "status", title: t("status") },
          { key: "sinceDate", title: t("date") },
          { key: "notes", title: t("notes") },
        ]}
      />
      {(p.historyFields || defaultMedicalHistoryFields)
        .filter((field: Row) => !historySection(field))
        .map((field: Row) => (
          <p key={field.id}>
            <strong>{examinationLabel(field, lang === "ar")}: </strong>
            {examinationAnswer(
              field,
              historyAnswers(p)[field.id],
              lang === "ar",
            )}
          </p>
        ))}
      <HistoryArchive entries={p.historyArchive || []} ar={lang === "ar"} />
      <HistoryArchive
        entries={p.retainedHistoryEntries || []}
        ar={lang === "ar"}
        title={
          lang === "ar"
            ? "مدخلات من بنود سابقة"
            : "Entries from previous fields"
        }
      />
    </>
  );
}
function ProfileForm({
  patientId,
  current,
  profile: p,
  definitions,
  settingsVersion,
  onReloadSettings,
}: {
  patientId: string;
  current: Row | null;
  profile: Row;
  definitions: Row[];
  settingsVersion: number;
  onReloadSettings: () => void;
}) {
  const { lang, t, drafts, actor } = useApp();
  const key = patientId + "|profile";
  const prior = drafts.current[key];
  const extra = (prior as any)?.extra;
  const [hasEdits, setHasEdits] = useState(
    () => !!Object.keys(prior?.fields || {}).length,
  );
  const markDirty = () => {
    setHasEdits(true);
    drafts.current[key] = {
      ...(drafts.current[key] || { medicines: [], task: false }),
      fields: {
        ...(drafts.current[key]?.fields || {}),
        historyChanged: "true",
      },
    } as any;
  };
  const [allergy, assignAllergy] = useState(
    extra?.allergy || p.allergyAssessment || "unknown",
  );
  const [condition, assignCondition] = useState(
    extra?.condition || p.conditionAssessment || "unknown",
  );
  const [allergies, assignAllergies] = useState<Row[]>(
    (extra?.allergies || p.allergies || []).length
      ? extra?.allergies || p.allergies
      : [{ name: "", reaction: "", severity: "" }],
  );
  const [conditions, assignConditions] = useState<Row[]>(
    (extra?.conditions || p.chronicConditions || []).length
      ? extra?.conditions || p.chronicConditions
      : [{ name: "", status: "unknown", sinceDate: "", notes: "" }],
  );
  const setAllergy = (value: string) => {
    markDirty();
    assignAllergy(value);
  };
  const setCondition = (value: string) => {
    markDirty();
    assignCondition(value);
  };
  const setAllergies = (rows: Row[]) => {
    markDirty();
    assignAllergies(rows);
  };
  const setConditions = (rows: Row[]) => {
    markDirty();
    assignConditions(rows);
  };
  const [fields, setFields] = useState<Row[]>(
    () => extra?.historyFields || definitions.filter((f) => f.enabled),
  );
  const [configurationVersion, setConfigurationVersion] = useState<number>(
    () => extra?.historySettingsVersion ?? settingsVersion,
  );
  const [retainedEntries, setRetainedEntries] = useState<Row[]>(
    () => extra?.retainedHistoryEntries || p.retainedHistoryEntries || [],
  );
  const [answers, setAnswers] = useState<Row>(() => {
    const values = extra?.historyAnswers || historyAnswers(p);
    return Object.fromEntries(
      fields
        .filter(
          (f) => !historySection(f) && compatibleHistoryAnswer(f, values[f.id]),
        )
        .map((f) => [f.id, values[f.id]]),
    );
  });
  const updateAnswer = (id: string, value: any) => {
    markDirty();
    setAnswers((previous) => {
      const next = { ...previous, [id]: value };
      drafts.current[key] = {
        ...(drafts.current[key] || { medicines: [], task: false }),
        fields: {
          ...(drafts.current[key]?.fields || {}),
          historyAnswers: JSON.stringify(next),
        },
      } as any;
      return next;
    });
  };
  const [draft, setDraft] = useState<Row | null>(null);
  const savedProfile =
    draft &&
    (!current ||
      current.id !== draft.id ||
      Number(draft.version) > Number(current.version))
      ? draft
      : current;
  useEffect(() => {
    drafts.current[key] = {
      fields: drafts.current[key]?.fields || {},
      medicines: [],
      task: false,
      extra: {
        allergy,
        condition,
        allergies,
        conditions,
        historyFields: fields,
        historyAnswers: answers,
        historySettingsVersion: configurationVersion,
        retainedHistoryEntries: retainedEntries,
      },
    } as any;
  }, [
    allergy,
    condition,
    allergies,
    conditions,
    fields,
    answers,
    configurationVersion,
    retainedEntries,
  ]);
  const meaningful = (row: Row) =>
    Object.entries(row).some(
      ([key, value]) => key !== "status" && String(value || "").trim() !== "",
    );
  const savedBody = parse(savedProfile?.body)?.profile || {};
  const columnTitle = (k: string) =>
    k === "name"
      ? t("name")
      : k === "reaction"
        ? lang === "ar"
          ? "التفاعل"
          : "Reaction"
        : k === "severity"
          ? lang === "ar"
            ? "الشدة"
            : "Severity"
          : k === "sinceDate"
            ? lang === "ar"
              ? "تاريخ البداية"
              : "Onset date"
            : t(k);
  const edit = (rows: Row[], set: (v: Row[]) => void, keys: string[]) => (
    <div
      className="medical-history-entry-table"
      data-kind={keys.includes("reaction") ? "allergy" : "condition"}
    >
      <div className="medical-history-column-headings" aria-hidden="true">
        {keys.map((k) => (
          <span key={k}>{columnTitle(k)}</span>
        ))}
        <span />
      </div>
      {rows.length === 0 && (
        <p className="medical-history-empty">
          {lang === "ar" ? "لم تُضف تفاصيل بعد" : "No details added yet"}
        </p>
      )}
      {rows.map((row, i) => (
        <div className="clinical-history-row medical-history-entry-row" key={i}>
          {keys.map((k) => (
            <label className="field" key={k}>
              <span className="medical-history-column-label">
                {columnTitle(k)}
              </span>
              <span className="medical-history-read-value">
                {k === "status" ? t(row[k] || "unknown") : row[k] || "—"}
              </span>
              {k === "status" ? (
                <select
                  aria-label={columnTitle(k)}
                  value={row[k] || "unknown"}
                  onChange={(e) =>
                    set(
                      rows.map((r, j) =>
                        i === j ? { ...r, [k]: e.target.value } : r,
                      ),
                    )
                  }
                >
                  {["unknown", "active", "resolved", "suspected"].map((s) => (
                    <option key={s} value={s}>
                      {t(s)}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  aria-label={columnTitle(k)}
                  list={
                    k === "name"
                      ? "praxisrx-" +
                        (keys.includes("reaction") ? "allergens" : "diagnoses")
                      : undefined
                  }
                  type={k === "sinceDate" ? "date" : "text"}
                  value={row[k] || ""}
                  required={
                    meaningful(row) && (k === "name" || k === "reaction")
                  }
                  onChange={(e) =>
                    set(
                      rows.map((r, j) =>
                        i === j ? { ...r, [k]: e.target.value } : r,
                      ),
                    )
                  }
                />
              )}
            </label>
          ))}
          <button
            type="button"
            className="medical-history-remove"
            aria-label={`${lang === "ar" ? "حذف" : "Remove"}: ${row.name || i + 1}`}
            title={lang === "ar" ? "حذف" : "Remove"}
            onClick={() => {
              const remaining = rows.filter((_, j) => j !== i);
              set(
                remaining.length
                  ? remaining
                  : [
                      keys.includes("reaction")
                        ? { name: "", reaction: "", severity: "" }
                        : {
                            name: "",
                            status: "unknown",
                            sinceDate: "",
                            notes: "",
                          },
                    ],
              );
            }}
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
  return (
    <>
      <CommandForm
        className="medical-history-form"
        editFirst={!!savedProfile}
        editKey={key + ":" + savedProfile?.id + ":" + savedProfile?.version}
        draft={prior?.fields}
        reset={false}
        onDraft={(fields) => {
          markDirty();
          drafts.current[key] = {
            ...(drafts.current[key] || {}),
            fields: { ...(drafts.current[key]?.fields || {}), ...fields },
          } as any;
        }}
        onSubmit={async (v) => {
          const allergyRows = allergies.filter(meaningful),
            conditionRows = conditions.filter(meaningful);
          const clean: Row = {};
          for (const field of fields.filter((f) => !historySection(f))) {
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
                (lang === "ar"
                  ? "أكمل البند المطلوب: "
                  : "Complete required field: ") +
                  examinationLabel(field, lang === "ar"),
              );
            if (!empty) {
              if (field.type === "number") value = Number(value);
              clean[field.id] = value;
            }
          }
          if (configurationVersion !== settingsVersion)
            throw Error(
              lang === "ar"
                ? "تغيرت إعدادات التاريخ المرضى. راجع البنود الحالية قبل الحفظ؛ بياناتك غير المحفوظة ما زالت موجودة."
                : "Medical history settings changed. Review the current fields before saving; your unsaved data is retained.",
            );
          const profile: Row = {
            ...savedBody,
            allergyAssessment: allergyRows.length
              ? "recorded"
              : allergy === "none"
                ? "none"
                : "unknown",
            allergies: allergyRows,
            conditionAssessment: conditionRows.length
              ? "recorded"
              : condition === "none"
                ? "none"
                : "unknown",
            chronicConditions: conditionRows,
            historyAnswers: clean,
            historySettingsVersion: configurationVersion,
            retainedHistoryEntries: retainedEntries,
          };
          for (const id of [
            "birthHistory",
            "medicalHistory",
            "surgicalHistory",
            "familyHistory",
          ]) {
            delete profile[id];
            if (typeof clean[id] === "string") profile[id] = clean[id];
          }
          try {
            setDraft(
              savedProfile?.status === "draft"
                ? await api("/staff/records/" + savedProfile.id, "PUT", {
                    version: savedProfile.version,
                    body: { profile },
                    reason:
                      lang === "ar"
                        ? "تحديث التاريخ المرضى"
                        : "Update medical history",
                  })
                : await api("/staff/clinical-profiles", "POST", {
                    patientId: savedProfile?.patientId || patientId,
                    sourceId: savedProfile?.id,
                    version: savedProfile?.version,
                    reason: savedProfile
                      ? lang === "ar"
                        ? "تحديث التاريخ المرضى"
                        : "Update medical history"
                      : undefined,
                    profile,
                  }),
            );
          } catch (error) {
            onReloadSettings();
            throw error;
          }
          delete drafts.current[key];
          setHasEdits(false);
        }}
      >
        {configurationVersion !== settingsVersion && (
          <p className="callout" role="alert">
            {lang === "ar"
              ? "تغيرت إعدادات العيادة. احتفظنا بالبيانات المدخلة."
              : "Clinic settings changed. Entered data has been retained."}
            <button
              type="button"
              onClick={() => {
                markDirty();
                const nextFields = definitions.filter((f) => f.enabled);
                const retired = fields.filter(
                  (old) =>
                    !historySection(old) &&
                    answers[old.id] !== undefined &&
                    answers[old.id] !== null &&
                    !(
                      typeof answers[old.id] === "string" &&
                      !answers[old.id].trim()
                    ) &&
                    !(
                      Array.isArray(answers[old.id]) && !answers[old.id].length
                    ) &&
                    !nextFields.some(
                      (f) =>
                        f.id === old.id &&
                        f.type === old.type &&
                        compatibleHistoryAnswer(f, answers[old.id]),
                    ),
                );
                setRetainedEntries((entries) => [
                  ...entries,
                  ...retired.map((field) => ({
                    field,
                    value:
                      field.type === "number"
                        ? Number(answers[field.id])
                        : answers[field.id],
                  })),
                ]);
                setAnswers((previous) =>
                  Object.fromEntries(
                    nextFields
                      .filter(
                        (f) =>
                          !historySection(f) &&
                          !retired.some((old) => old.id === f.id) &&
                          compatibleHistoryAnswer(f, previous[f.id]),
                      )
                      .map((f) => [f.id, previous[f.id]]),
                  ),
                );
                setFields(nextFields);
                setConfigurationVersion(settingsVersion);
              }}
            >
              {lang === "ar"
                ? "مراجعة البنود الحالية"
                : "Review current fields"}
            </button>
          </p>
        )}
        <div className="medical-history-body">
          <div className="medical-history-configured-grid">
            {fields.map((field) =>
              historySection(field) ? (
                <section
                  key={field.id}
                  className="medical-history-assessment"
                  aria-label={examinationLabel(field, lang === "ar")}
                >
                  <h3>
                    {field.type === "allergies" ? (
                      <ShieldAlert size={22} />
                    ) : (
                      <HeartPulse size={22} />
                    )}{" "}
                    {examinationLabel(field, lang === "ar")}
                    {field.required && <b className="required">*</b>}
                  </h3>
                  {field.type === "allergies" ? (
                    <>
                      {edit(allergies, setAllergies, [
                        "name",
                        "reaction",
                        "severity",
                      ])}
                      {!!savedBody.allergies?.length && (
                        <button
                          type="button"
                          className="medical-history-add"
                          onClick={() =>
                            setAllergies([
                              ...allergies,
                              { name: "", reaction: "", severity: "" },
                            ])
                          }
                        >
                          <CirclePlus size={17} />
                          {lang === "ar" ? "إضافة" : "Add"}
                        </button>
                      )}
                      {field.required && !allergies.some(meaningful) && (
                        <label className="check">
                          <input
                            type="checkbox"
                            checked={allergy === "none"}
                            onChange={(e) =>
                              setAllergy(e.target.checked ? "none" : "unknown")
                            }
                          />
                          {lang === "ar"
                            ? "لا توجد حساسية حسب تقييم الطبيب"
                            : "No allergies according to physician assessment"}
                        </label>
                      )}
                    </>
                  ) : (
                    <>
                      {edit(conditions, setConditions, [
                        "name",
                        "status",
                        "sinceDate",
                        "notes",
                      ])}
                      {!!savedBody.chronicConditions?.length && (
                        <button
                          type="button"
                          className="medical-history-add"
                          onClick={() =>
                            setConditions([
                              ...conditions,
                              {
                                name: "",
                                status: "unknown",
                                sinceDate: "",
                                notes: "",
                              },
                            ])
                          }
                        >
                          <CirclePlus size={17} />
                          {lang === "ar" ? "إضافة" : "Add"}
                        </button>
                      )}
                      {field.required && !conditions.some(meaningful) && (
                        <label className="check">
                          <input
                            type="checkbox"
                            checked={condition === "none"}
                            onChange={(e) =>
                              setCondition(
                                e.target.checked ? "none" : "unknown",
                              )
                            }
                          />
                          {lang === "ar"
                            ? "لا توجد أمراض مزمنة حسب تقييم الطبيب"
                            : "No chronic conditions according to physician assessment"}
                        </label>
                      )}
                    </>
                  )}
                  {field[lang === "ar" ? "helpAr" : "helpEn"] && (
                    <small className="muted">
                      {field[lang === "ar" ? "helpAr" : "helpEn"]}
                    </small>
                  )}
                </section>
              ) : (
                <section className="medical-history-narrative" key={field.id}>
                  <ExaminationInput
                    field={field}
                    name={field.id}
                    value={answers[field.id]}
                    onChange={(value) => updateAnswer(field.id, value)}
                  />
                </section>
              ),
            )}
          </div>
          {!fields.length && (
            <p className="muted">
              {lang === "ar"
                ? "لا توجد بنود مفعّلة للتاريخ المرضى في إعدادات العيادة."
                : "No medical history fields are enabled in clinic settings."}
            </p>
          )}
          <HistoryArchive
            entries={retainedEntries}
            ar={lang === "ar"}
            title={
              lang === "ar"
                ? "مدخلات سابقة للمراجعة مع البنود الحالية"
                : "Previous entries to review with the current fields"
            }
          />
          <HistoryArchive
            entries={[
              ...(p.historyArchive || []),
              ...(p.historyFields || defaultMedicalHistoryFields)
                .filter(
                  (old: Row) =>
                    !historySection(old) &&
                    historyAnswers(p)[old.id] !== undefined &&
                    !fields.some(
                      (f) =>
                        f.id === old.id &&
                        f.type === old.type &&
                        compatibleHistoryAnswer(f, historyAnswers(p)[old.id]),
                    ),
                )
                .map((field: Row) => ({
                  field,
                  value: historyAnswers(p)[field.id],
                })),
            ]}
            ar={lang === "ar"}
          />
          {!!p.allergies?.length &&
            !fields.some((f) => f.type === "allergies") && (
              <p className="muted">
                {lang === "ar"
                  ? "بيانات الحساسية المسجلة محفوظة وتظهر في ملخص المريض."
                  : "Recorded allergies are preserved and remain in the patient summary."}
              </p>
            )}
          {!!p.chronicConditions?.length &&
            !fields.some((f) => f.type === "chronic_conditions") && (
              <p className="muted">
                {lang === "ar"
                  ? "بيانات الأمراض المزمنة المسجلة محفوظة وتظهر في ملخص المريض."
                  : "Recorded chronic conditions are preserved and remain in the patient summary."}
              </p>
            )}
        </div>
      </CommandForm>
      {savedProfile?.status === "draft" && (
        <div className="callout">
          {lang === "ar"
            ? "حُفظت مسودة، وتحتاج توقيع الطبيب لإتاحتها."
            : "Draft saved. Physician signature is required for publication."}
          {actor?.permissions.some((p) => p === "*" || p === "clinical.sign") &&
            !hasEdits && (
              <Action
                path={"/staff/records/" + savedProfile.id + "/sign"}
                body={{ version: savedProfile.version }}
              >
                {t("sign")}
              </Action>
            )}
        </div>
      )}
    </>
  );
}
export function VaccineDocumentation({
  patientId,
  visitId,
  showTitle = true,
}: {
  patientId: string;
  visitId: string;
  showTitle?: boolean;
}) {
  const { lang, t, drafts } = useApp();
  const [mode, setMode] = useState("history");
  const [doseStatus, setDoseStatus] = useState(
    drafts.current[patientId + "|" + visitId + "|vaccine-history"]?.fields
      ?.doseStatus || "unknown",
  );
  const [saved, setSaved] = useState<Row | null>(null);
  const key = patientId + "|" + visitId + "|vaccine-" + mode;
  return (
    <Card
      title={
        showTitle
          ? lang === "ar"
            ? "توثيق تطعيم سابق أو توصية"
            : "Historical vaccination or recommendation"
          : undefined
      }
    >
      <div className="tabs">
        {["history", "recommendation"].map((m) => (
          <button
            key={m}
            className={mode === m ? "active" : ""}
            onClick={() => {
              setMode(m);
              setSaved(null);
            }}
          >
            {m === "history"
              ? lang === "ar"
                ? "تطعيم سابق"
                : "Historical dose"
              : lang === "ar"
                ? "توصية الطبيب"
                : "Physician recommendation"}
          </button>
        ))}
      </div>
      <p className="callout">
        {lang === "ar"
          ? "التوثيق السابق والتوصية لا يخصمان من المخزون ولا يسجلان حقنة جديدة في العيادة."
          : "Historical entries and recommendations do not debit stock or record a new clinic administration."}
      </p>
      <CommandForm
        key={key}
        draft={drafts.current[key]?.fields}
        onDraft={(fields) => {
          drafts.current[key] = { fields, medicines: [], task: false };
        }}
        onSubmit={async (v) => {
          setSaved(
            await api(
              "/staff/vaccination-" +
                (mode === "history" ? "history" : "recommendations"),
              "POST",
              mode === "history"
                ? {
                    patientId,
                    vaccineName: v.vaccineName,
                    administeredDate: v.administeredDate,
                    doseStatus,
                    ...(doseStatus === "known"
                      ? {
                          doseAmount: Number(v.doseAmount),
                          doseUnit: v.doseUnit,
                        }
                      : {}),
                    source: v.source,
                    evidenceNote: v.evidenceNote,
                    site: v.site || undefined,
                    lotNumber: v.lotNumber || undefined,
                  }
                : {
                    patientId,
                    visitId: visitId || undefined,
                    vaccineName: v.vaccineName,
                    doseAmount: Number(v.doseAmount),
                    doseUnit: v.doseUnit,
                    targetDate: v.targetDate || undefined,
                    timeframe: v.timeframe || undefined,
                    instructions: v.instructions,
                  },
            ),
          );
          delete drafts.current[key];
        }}
      >
        <Field
          name="vaccineName"
          label={lang === "ar" ? "اسم التطعيم" : "Vaccine name"}
          required
        />
        {mode === "history" ? (
          <>
            <Field
              name="administeredDate"
              label={
                lang === "ar"
                  ? "تاريخ التطعيم السابق"
                  : "Historical administration date"
              }
              type="date"
              required
            />
            <Field
              name="doseStatus"
              label={lang === "ar" ? "معرفة الجرعة" : "Dose documentation"}
              defaultValue="unknown"
              options={[
                {
                  value: "unknown",
                  label: lang === "ar" ? "غير معلومة" : "Unknown",
                },
                {
                  value: "known",
                  label:
                    lang === "ar" ? "معلومة من المصدر" : "Known from source",
                },
              ]}
              onValue={setDoseStatus}
            />
            <Field
              name="source"
              label={lang === "ar" ? "مصدر المعلومة" : "Source"}
              required
              options={[
                {
                  value: "guardian_report",
                  label: lang === "ar" ? "إفادة ولي الأمر" : "Guardian report",
                },
                {
                  value: "document",
                  label: lang === "ar" ? "وثيقة" : "Document",
                },
                {
                  value: "other_clinic",
                  label: lang === "ar" ? "عيادة أخرى" : "Other clinic",
                },
              ]}
            />
            <Field
              name="evidenceNote"
              label={
                lang === "ar"
                  ? "تفاصيل المصدر والتحقق"
                  : "Source and verification note"
              }
              type="textarea"
              required
            />
            <Field
              name="site"
              label={lang === "ar" ? "موضع التطعيم إن عُرف" : "Site if known"}
            />
            <Field
              name="lotNumber"
              label={lang === "ar" ? "رقم التشغيلة إن عُرف" : "Lot if known"}
            />
          </>
        ) : (
          <>
            <Field name="targetDate" label={t("date")} type="date" />
            <Field
              name="timeframe"
              label={lang === "ar" ? "الفترة المطلوبة" : "Target timeframe"}
            />
            <Field
              name="instructions"
              label={t("treatment")}
              type="textarea"
              required
            />
          </>
        )}
        {(mode !== "history" || doseStatus === "known") && (
          <>
            <Field
              name="doseAmount"
              label={
                lang === "ar"
                  ? "مقدار الجرعة اليدوية"
                  : "Manually entered dose amount"
              }
              type="number"
              step="any"
              min={0.0001}
              required
            />
            <Field
              name="doseUnit"
              label={lang === "ar" ? "وحدة الجرعة" : "Dose unit"}
              required
            />
          </>
        )}
      </CommandForm>
      {saved && (
        <Action
          path={"/staff/records/" + saved.id + "/sign"}
          body={{ version: saved.version }}
        >
          {t("sign")}
        </Action>
      )}
    </Card>
  );
}
export function VaccineRevision({ record }: { record: Row }) {
  const { lang, t } = useApp();
  const b = parse(record.body) || {};
  const [doseStatus, setDoseStatus] = useState(b.doseStatus || "known");
  const historical = record.kind === "vaccination_history";
  const recommendation = record.kind === "vaccination_recommendation";
  return (
    <CommandForm
      editFirst
      editKey={record.id + ":" + record.version}
      reset={false}
      onSubmit={(v) => {
        const body: Row = {
          ...b,
          site: v.site || undefined,
          notes: v.notes || undefined,
        };
        if (historical) {
          Object.assign(body, {
            vaccineName: v.vaccineName,
            administeredDate: v.administeredDate,
            doseStatus,
            source: v.source,
            evidenceNote: v.evidenceNote,
            lotNumber: v.lotNumber || undefined,
          });
        }
        if (recommendation) {
          Object.assign(body, {
            vaccineName: v.vaccineName,
            targetDate: v.targetDate || undefined,
            timeframe: v.timeframe || undefined,
            instructions: v.instructions,
          });
        }
        if (!historical || doseStatus === "known") {
          body.doseAmount = Number(v.doseAmount);
          body.doseUnit = v.doseUnit;
        } else {
          delete body.doseAmount;
          delete body.doseUnit;
        }
        return api(
          "/staff/records/" +
            record.id +
            (record.status === "draft" ? "" : "/amend"),
          record.status === "draft" ? "PUT" : "POST",
          { version: record.version, body, reason: v.reason },
        );
      }}
    >
      <p className="wide callout">
        {lang === "ar"
          ? "هذا تعديل موثق للبيانات السريرية. تبقى حركة المخزون الأصلية محفوظة؛ لا يتم تسجيل حقنة جديدة."
          : "This revises clinical documentation. The original stock movement is preserved; no new administration is recorded."}
      </p>
      {(historical || recommendation) && (
        <Field
          name="vaccineName"
          label={t("vaccineName")}
          defaultValue={b.vaccineName}
          required
        />
      )}
      {historical && (
        <>
          <Field
            name="administeredDate"
            label={t("administeredDate")}
            type="date"
            defaultValue={b.administeredDate}
            required
          />
          <Field
            name="doseStatus"
            label={t("doseStatus")}
            defaultValue={doseStatus}
            options={[
              { value: "known", label: lang === "ar" ? "معلومة" : "Known" },
              {
                value: "unknown",
                label: lang === "ar" ? "غير معلومة" : "Unknown",
              },
            ]}
            onValue={setDoseStatus}
          />
          <Field
            name="source"
            label={lang === "ar" ? "مصدر المعلومة" : "Source"}
            defaultValue={b.source}
            required
            options={["guardian_report", "document", "other_clinic"].map(
              (value) => ({ value, label: t(value) }),
            )}
          />
          <Field
            name="evidenceNote"
            label={t("evidenceNote")}
            type="textarea"
            required
            defaultValue={b.evidenceNote}
          />
          <Field
            name="lotNumber"
            label={lang === "ar" ? "رقم التشغيلة" : "Lot number"}
            defaultValue={b.lotNumber}
          />
        </>
      )}
      {recommendation && (
        <>
          <Field
            name="targetDate"
            label={t("targetDate")}
            type="date"
            defaultValue={b.targetDate}
          />
          <Field
            name="timeframe"
            label={t("timeframe")}
            defaultValue={b.timeframe}
          />
          <Field
            name="instructions"
            label={t("treatment")}
            type="textarea"
            required
            defaultValue={b.instructions}
          />
        </>
      )}
      {(!historical || doseStatus === "known") && (
        <>
          <Field
            name="doseAmount"
            label={t("doseAmount")}
            type="number"
            min={0.0001}
            step="any"
            defaultValue={b.doseAmount}
            required
          />
          <Field
            name="doseUnit"
            label={t("doseUnit")}
            defaultValue={b.doseUnit}
            required
          />
        </>
      )}
      <Field
        name="site"
        label={lang === "ar" ? "موضع التطعيم" : "Site"}
        defaultValue={b.site}
        required={record.kind === "vaccination"}
      />
      <Field
        name="notes"
        label={t("notes")}
        type="textarea"
        defaultValue={b.notes}
      />
      <Field name="reason" label={t("reason")} type="textarea" required />
    </CommandForm>
  );
}

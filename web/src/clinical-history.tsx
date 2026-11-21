import { fieldPlaceholder } from "./field-placeholder";
import { emptyDataText } from "./i18n";
import { emptyValueProps } from "./empty-value";
import { hasOperation, resourceAccess } from "./permissions";
import { useEffect, useRef, useState } from "react";
import { ConfiguredVaccination } from "./vaccination-documentation";
import { VaccinationScheduleEncounter } from "./vaccination-schedule-encounter";
import {
  CirclePlus,
  ClipboardList,
  HeartPulse,
  Info,
  ListChecks,
  Pencil,
  ShieldAlert,
  ShieldPlus,
  Trash2,
} from "lucide-react";
import "./medical-history.css";
import {
  ExaminationInput,
  examinationLabel,
  examinationAnswer,
} from "./examination-fields";
import {
  activeExaminationFields,
  visibleExaminationFields,
} from "./examination-values";
import {
  defaultMedicalHistoryFields,
  historySection,
  historyAnswers,
  compatibleHistoryAnswer,
  HistoryArchive,
} from "./medical-history-fields";
import { api, parse, type Row } from "./api";
import {
  Card,
  CommandForm,
  Field,
  Rows,
  State,
  useApp,
  useResource,
} from "./ui";
const emptyHistoryRow = (allergy: boolean): Row =>
  allergy
    ? { name: "", reaction: "", severity: "" }
    : { name: "", status: "unknown", sinceDate: "", notes: "" };
type HistoryEditSection = "allergies" | "chronic_conditions" | "history";
type HistoryDraftSource = { id: string | null; version: number };
const historyDraftSource = (record: Row | null): HistoryDraftSource => ({
  id: record?.id || null,
  version: Number(record?.version || 0),
});
const sameHistoryDraftSource = (
  source: HistoryDraftSource | undefined,
  record: Row | null,
) =>
  !!source &&
  source.id === (record?.id || null) &&
  source.version === Number(record?.version || 0);

export function ClinicalProfile({
  patientId,
  visitId: selectedVisitId,
  guardian = false,
  revision,
}: {
  patientId: string;
  visitId?: string;
  guardian?: boolean;
  revision?: Row;
}) {
  const visitId = selectedVisitId || revision?.visitId;
  const { actor, lang } = useApp();
  const allowed = resourceAccess(actor, "clinical.write");
  const r = useResource<Row>(
    (guardian ? "/guardian" : "/staff") +
      "/clinical-profiles?patientId=" +
      patientId,
  );
  const catalog = useResource<Row>(
    !guardian && allowed ? "/staff/clinical-master-data" : null,
  );
  const visitProfiles = useResource<Row[]>(
    !guardian && hasOperation(actor, "clinical.read") && !revision && visitId
      ? `/staff/records?patientId=${encodeURIComponent(patientId)}&visitId=${encodeURIComponent(visitId)}&kind=longitudinal_history&status=saved&limit=25`
      : null,
  );
  const current =
    revision ||
    visitProfiles.data?.find(
      (row) => row.status === "saved" && row.visitId === visitId,
    ) ||
    (!visitId || guardian ? r.data : null);
  const p = parse(current?.body)?.profile || parse(current?.body) || {};
  const belongsToAnotherPatient =
    !!current?.patientId && current.patientId !== patientId;
  const needsCreation =
    !current ||
    (!!current.patientId && current.patientId !== patientId) ||
    (!revision && !!visitId && current.visitId !== visitId);
  const unfinishedSections = Object.values(p.historySections || {}).some(
    (complete) => complete === false,
  );
  return (
    <Card className="medical-history-card">
      <State resource={r}>
        {!guardian &&
        (hasOperation(
          actor,
          needsCreation ? "clinical.create" : "clinical.write",
        ) ||
          (unfinishedSections && hasOperation(actor, "clinical.create"))) ? (
          <State resource={catalog}>
            <State resource={visitProfiles}>
              {belongsToAnotherPatient && (
                <p className="muted">
                  {lang === "ar"
                    ? "التاريخ المرضي السابق يخص ملفًا آخر مرتبطًا بالمريض. سجّل تاريخًا مرضيًا مستقلًا للملف الحالي."
                    : "The earlier history belongs to a linked patient file. Enter an independent history for the current patient file."}
                </p>
              )}
              <ProfileForm
                key={
                  patientId +
                  "|" +
                  (visitId || "") +
                  "|" +
                  (revision?.id || "live")
                }
                patientId={patientId}
                visitId={visitId}
                current={belongsToAnotherPatient ? null : current}
                profile={belongsToAnotherPatient ? {} : p}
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
          <>
            {!guardian &&
              needsCreation &&
              hasOperation(actor, "clinical.write") && (
                <p className="muted">
                  {lang === "ar"
                    ? "تسجيل تاريخ مرضي جديد يتطلب صلاحية إنشاء سجل طبي."
                    : "Recording a new medical history requires permission to create a clinical record."}
                </p>
              )}
            <ProfileSummary profile={p} />
          </>
        )}
      </State>
    </Card>
  );
}
export function ProfileSummary({
  profile: p,
  separateHistoryLabels = false,
}: {
  profile: Row;
  separateHistoryLabels?: boolean;
}) {
  const { lang, t } = useApp();
  const sectionLabel = (type: "allergies" | "chronic_conditions") =>
    examinationLabel(
      (p.historyFields || defaultMedicalHistoryFields).find(
        (field: Row) => field.type === type,
      ) || {
        nameAr: type === "allergies" ? "الحساسية" : "الأمراض المزمنة",
        nameEn: type === "allergies" ? "Allergies" : "Chronic Conditions",
      },
      lang === "ar",
    );
  const status = (s: string) =>
    s === "none"
      ? lang === "ar"
        ? "لا يوجد حسب تقييم الطبيب"
        : "None Assessed"
      : s === "recorded"
        ? lang === "ar"
          ? "مسجل"
          : "Recorded"
        : lang === "ar"
          ? "غير معلوم"
          : "Unknown";
  const historyFields = visibleExaminationFields(
    p.historyFields || defaultMedicalHistoryFields,
    historyAnswers(p),
  )
    .filter((field: Row) => !historySection(field))
    .map((field: Row) => {
      const label = examinationLabel(field, lang === "ar");
      const answer = examinationAnswer(
        field,
        historyAnswers(p)[field.id],
        lang === "ar",
      );
      return separateHistoryLabels ? (
        <div className="medical-history-summary-field" key={field.id}>
          <strong>{label}</strong>
          <p dir="auto" {...emptyValueProps(answer, lang)}>
            {answer}
          </p>
        </div>
      ) : (
        <p key={field.id}>
          <strong>{label}: </strong>
          {answer}
        </p>
      );
    });
  return (
    <>
      <h3 className="medical-history-assessment-heading">
        <ShieldPlus size={22} aria-hidden="true" />
        {lang === "ar"
          ? "الحساسية والأمراض المزمنة"
          : "Allergies and Chronic Conditions"}
      </h3>
      <h4 className="medical-history-assessment-subheading">
        <ShieldAlert
          className="medical-history-allergy-icon"
          size={22}
          aria-hidden="true"
        />
        {sectionLabel("allergies")}
      </h4>
      {p.allergyAssessment === "none" && (
        <p>
          {sectionLabel("allergies")}: {status(p.allergyAssessment)}
        </p>
      )}
      <Rows
        emptyContext="clinicalAllergyEntries"
        rows={p.allergies || []}
        columns={[
          { key: "name", title: lang === "ar" ? "المسبب" : "Allergen" },
          { key: "reaction", title: lang === "ar" ? "التفاعل" : "Reaction" },
          { key: "severity", title: lang === "ar" ? "الشدة" : "Severity" },
        ]}
      />
      <h4 className="medical-history-assessment-subheading">
        <HeartPulse size={22} aria-hidden="true" />
        {sectionLabel("chronic_conditions")}
      </h4>
      {p.conditionAssessment === "none" && (
        <p>
          {sectionLabel("chronic_conditions")}: {status(p.conditionAssessment)}
        </p>
      )}
      <Rows
        emptyContext="clinicalChronicConditionEntries"
        rows={p.chronicConditions || []}
        columns={[
          { key: "name", title: lang === "ar" ? "المرض" : "Condition" },
          { key: "status", title: t("status") },
          { key: "sinceDate", title: t("date") },
          { key: "notes", title: t("notes") },
        ]}
      />
      <hr className="medical-history-section-divider" />
      <h3 className="medical-history-general-heading">
        <ClipboardList size={22} aria-hidden="true" />
        {lang === "ar" ? "التاريخ المرضي" : "Medical History"}
      </h3>
      {separateHistoryLabels ? (
        <div className="medical-history-summary-fields">{historyFields}</div>
      ) : (
        historyFields
      )}
      <HistoryArchive entries={p.historyArchive || []} ar={lang === "ar"} />
      <HistoryArchive
        entries={p.retainedHistoryEntries || []}
        ar={lang === "ar"}
        title={
          lang === "ar"
            ? "مدخلات من بنود سابقة"
            : "Entries from Previous Fields"
        }
      />
    </>
  );
}
function ProfileForm({
  patientId,
  visitId,
  current,
  profile: p,
  definitions,
  settingsVersion,
  onReloadSettings,
}: {
  patientId: string;
  visitId?: string;
  current: Row | null;
  profile: Row;
  definitions: Row[];
  settingsVersion: number;
  onReloadSettings: () => void;
}) {
  const { lang, t, drafts, actor } = useApp();
  const canCreate = hasOperation(actor, "clinical.create");
  const canEdit = hasOperation(actor, "clinical.write");
  const key = patientId + "|" + (visitId ? visitId + "|" : "") + "profile";
  const prior = drafts.current[key];
  const extra = (prior as any)?.extra;
  const dirtySections = useRef<Row>(
    extra?.dirtySections ||
      (prior?.fields?.historyChanged
        ? { allergies: true, chronic_conditions: true, history: true }
        : {}),
  );
  const sourceVersions = useRef<
    Partial<Record<HistoryEditSection, HistoryDraftSource>>
  >(extra?.sourceVersions || {});
  const [reviewedSources, setReviewedSources] = useState<
    Partial<Record<HistoryEditSection, HistoryDraftSource>>
  >({});
  const markDirty = (section: HistoryEditSection = "history") => {
    if (!dirtySections.current[section])
      sourceVersions.current[section] = historyDraftSource(savedProfile);
    dirtySections.current[section] = true;
    drafts.current[key] = {
      ...(drafts.current[key] || { medicines: [] }),
      fields: {
        ...(drafts.current[key]?.fields || {}),
        historyChanged: "true",
      },
      extra: {
        ...(drafts.current[key] as any)?.extra,
        dirtySections: { ...dirtySections.current },
        sourceVersions: { ...sourceVersions.current },
      },
    } as any;
  };
  const clearSectionDraft = (section: HistoryEditSection) => {
    delete dirtySections.current[section];
    delete sourceVersions.current[section];
    setReviewedSources((previous) => {
      const next = { ...previous };
      delete next[section];
      return next;
    });
    if (!Object.values(dirtySections.current).some(Boolean))
      delete drafts.current[key];
    else if (drafts.current[key])
      (drafts.current[key] as any).extra = {
        ...(drafts.current[key] as any).extra,
        dirtySections: { ...dirtySections.current },
        sourceVersions: { ...sourceVersions.current },
      };
  };
  const [allergy, assignAllergy] = useState(
    (dirtySections.current.allergies && extra?.allergy) ||
      p.allergyAssessment ||
      "unknown",
  );
  const [condition, assignCondition] = useState(
    (dirtySections.current.chronic_conditions && extra?.condition) ||
      p.conditionAssessment ||
      "unknown",
  );
  const [allergies, assignAllergies] = useState<Row[]>(
    ((dirtySections.current.allergies && extra?.allergies) || p.allergies || [])
      .length
      ? (dirtySections.current.allergies && extra?.allergies) || p.allergies
      : [emptyHistoryRow(true)],
  );
  const [conditions, assignConditions] = useState<Row[]>(
    (
      (dirtySections.current.chronic_conditions && extra?.conditions) ||
      p.chronicConditions ||
      []
    ).length
      ? (dirtySections.current.chronic_conditions && extra?.conditions) ||
          p.chronicConditions
      : [emptyHistoryRow(false)],
  );
  const setAllergy = (value: string) => {
    markDirty("allergies");
    assignAllergy(value);
  };
  const setCondition = (value: string) => {
    markDirty("chronic_conditions");
    assignCondition(value);
  };
  const setAllergies = (rows: Row[]) => {
    markDirty("allergies");
    assignAllergies(rows);
  };
  const setConditions = (rows: Row[]) => {
    markDirty("chronic_conditions");
    assignConditions(rows);
  };
  const [fields, setFields] = useState<Row[]>(
    () =>
      (dirtySections.current.history && extra?.historyFields) ||
      activeExaminationFields(definitions),
  );
  const [configurationVersion, setConfigurationVersion] = useState<number>(
    () =>
      (Object.values(dirtySections.current).some(Boolean)
        ? extra?.historySettingsVersion
        : undefined) ?? settingsVersion,
  );
  const [retainedEntries, setRetainedEntries] = useState<Row[]>(
    () =>
      (dirtySections.current.history && extra?.retainedHistoryEntries) ||
      p.retainedHistoryEntries ||
      [],
  );
  const [answers, setAnswers] = useState<Row>(() => {
    const values =
      (dirtySections.current.history && extra?.historyAnswers) ||
      historyAnswers(p);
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
        ...(drafts.current[key] || { medicines: [] }),
        fields: {
          ...(drafts.current[key]?.fields || {}),
          historyAnswers: JSON.stringify(next),
        },
      } as any;
      return next;
    });
  };
  const [draft, setDraft] = useState<Row | null>(null);
  const [saving, setSaving] = useState(false);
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
      extra: {
        allergy,
        condition,
        allergies,
        conditions,
        historyFields: fields,
        historyAnswers: answers,
        historySettingsVersion: configurationVersion,
        retainedHistoryEntries: retainedEntries,
        dirtySections: { ...dirtySections.current },
        sourceVersions: { ...sourceVersions.current },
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
      ([key, value]) =>
        (key !== "status" || value !== "unknown") &&
        String(value || "").trim() !== "",
    );
  const completeHistoryRow = (row: Row) => !!String(row.name || "").trim();
  const savedBody = parse(savedProfile?.body)?.profile || {};
  const draftNeedsReview = (section: HistoryEditSection) =>
    !!dirtySections.current[section] &&
    !sameHistoryDraftSource(sourceVersions.current[section], savedProfile) &&
    !sameHistoryDraftSource(reviewedSources[section], savedProfile);
  useEffect(() => {
    // Clean sections follow a newer saved record; a sibling's dirty values stay
    // intact and keep the source version captured when editing began.
    if (!dirtySections.current.allergies) {
      assignAllergy(savedBody.allergyAssessment || "unknown");
      assignAllergies(
        savedBody.allergies?.length
          ? structuredClone(savedBody.allergies)
          : [emptyHistoryRow(true)],
      );
    }
    if (!dirtySections.current.chronic_conditions) {
      assignCondition(savedBody.conditionAssessment || "unknown");
      assignConditions(
        savedBody.chronicConditions?.length
          ? structuredClone(savedBody.chronicConditions)
          : [emptyHistoryRow(false)],
      );
    }
    if (!dirtySections.current.history) {
      const values = historyAnswers(savedBody);
      setAnswers(
        Object.fromEntries(
          fields
            .filter(
              (field) =>
                !historySection(field) &&
                compatibleHistoryAnswer(field, values[field.id]),
            )
            .map((field) => [field.id, values[field.id]]),
        ),
      );
      setRetainedEntries(savedBody.retainedHistoryEntries || []);
    }
  }, [savedProfile?.id, savedProfile?.version]);
  const sectionSaved = (section: HistoryEditSection) =>
    !!savedProfile && savedBody.historySections?.[section] !== false;
  const samePatient =
    !savedProfile?.patientId || savedProfile.patientId === patientId;
  const columnTitle = (k: string, allergy = false) =>
    k === "name"
      ? allergy
        ? lang === "ar"
          ? "المسبب"
          : "Allergen"
        : lang === "ar"
          ? "المرض"
          : "Condition"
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
              : "Onset Date"
            : t(k);
  const edit = (rows: Row[], set: (v: Row[]) => void, keys: string[]) => (
    <div
      className="medical-history-entry-table"
      data-kind={keys.includes("reaction") ? "allergy" : "condition"}
    >
      <div className="medical-history-column-headings" aria-hidden="true">
        {keys.map((k) => (
          <span key={k}>
            {columnTitle(k, keys.includes("reaction"))}
            {k === "name" && (
              <b className="required" aria-hidden="true">
                {" "}
                *
              </b>
            )}
          </span>
        ))}
        <span />
      </div>
      {rows.length === 0 && (
        <p data-empty-state="true" className="medical-history-empty">
          {emptyDataText(
            lang === "ar",
            keys.includes("reaction")
              ? "clinicalAllergyEntries"
              : "clinicalChronicConditionEntries",
          )}
        </p>
      )}
      {rows.map((row, i) => (
        <div className="clinical-history-row medical-history-entry-row" key={i}>
          {keys.map((k) => (
            <label className="field" key={k}>
              <span className="medical-history-column-label">
                {columnTitle(k, keys.includes("reaction"))}
                {k === "name" && (
                  <b className="required" aria-hidden="true">
                    {" "}
                    *
                  </b>
                )}
              </span>
              <span className="medical-history-read-value">
                {k === "status" ? t(row[k] || "unknown") : row[k] || "—"}
              </span>
              {k === "status" ? (
                <select
                  aria-label={columnTitle(k, keys.includes("reaction"))}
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
                  placeholder={fieldPlaceholder(
                    columnTitle(k, keys.includes("reaction")),
                    k === "sinceDate" ? "date" : "text",
                  )}
                  aria-label={columnTitle(k, keys.includes("reaction"))}
                  type={k === "sinceDate" ? "date" : "text"}
                  value={row[k] || ""}
                  required={
                    (rows.length > 1 || meaningful(row)) && k === "name"
                  }
                  pattern={k === "name" ? ".*\\S.*" : undefined}
                  data-tooltip={
                    k === "name"
                      ? lang === "ar"
                        ? "هذا الحقل مطلوب ولا يقبل المسافات فقط."
                        : "This field is required and cannot contain only spaces."
                      : undefined
                  }
                  aria-description={
                    k === "name"
                      ? lang === "ar"
                        ? "هذا الحقل مطلوب ولا يقبل المسافات فقط."
                        : "This field is required and cannot contain only spaces."
                      : undefined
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
          <div className="medical-history-row-actions">
            {i === rows.length - 1 && (
              <button
                type="button"
                className="medical-history-add"
                disabled={!rows.every(completeHistoryRow)}
                aria-label={
                  keys.includes("reaction")
                    ? lang === "ar"
                      ? "إضافة حساسية جديدة"
                      : "Add New Allergy"
                    : lang === "ar"
                      ? "إضافة مرض مزمن جديد"
                      : "Add New Chronic Condition"
                }
                data-tooltip={
                  keys.includes("reaction")
                    ? lang === "ar"
                      ? "إضافة حساسية جديدة"
                      : "Add New Allergy"
                    : lang === "ar"
                      ? "إضافة مرض مزمن جديد"
                      : "Add New Chronic Condition"
                }
                onClick={() =>
                  set([
                    ...rows.slice(0, i + 1),
                    emptyHistoryRow(keys.includes("reaction")),
                    ...rows.slice(i + 1),
                  ])
                }
              >
                <CirclePlus size={16} aria-hidden="true" />
              </button>
            )}
            {i > 0 && (
              <button
                data-action="delete"
                type="button"
                className="medical-history-remove"
                aria-label={`${lang === "ar" ? "حذف" : "Remove"}: ${row.name || i + 1}`}
                data-tooltip={lang === "ar" ? "حذف" : "Remove"}
                aria-description={lang === "ar" ? "حذف" : "Remove"}
                onClick={() => {
                  const remaining = rows.filter((_, j) => j !== i);
                  set(
                    remaining.length
                      ? remaining
                      : [emptyHistoryRow(keys.includes("reaction"))],
                  );
                }}
              >
                <Trash2 size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
  // Linked history fields appear only after the answer that opens them.
  const sectionFields = (section: HistoryEditSection) =>
    visibleExaminationFields(fields, answers).filter((field) =>
      section === "history" ? !historySection(field) : field.type === section,
    );
  const renderForm = (section: HistoryEditSection) => (
    <CommandForm
      className={`medical-history-form medical-history-section-${section}`}
      ariaLabel={
        section === "history"
          ? lang === "ar"
            ? "التاريخ المرضي"
            : "Medical History"
          : examinationLabel(sectionFields(section)[0], lang === "ar")
      }
      editFirst={sectionSaved(section)}
      editKey={key + ":" + section}
      draft={dirtySections.current[section] ? prior?.fields : undefined}
      reset={false}
      submitDisabled={saving || draftNeedsReview(section)}
      disabled={
        sectionSaved(section)
          ? !canEdit
          : !(canCreate || (!!savedProfile && canEdit))
      }
      onCancel={() => {
        clearSectionDraft(section);
        if (section === "allergies") {
          assignAllergy(savedBody.allergyAssessment || "unknown");
          assignAllergies(
            savedBody.allergies?.length
              ? structuredClone(savedBody.allergies)
              : [emptyHistoryRow(true)],
          );
        } else if (section === "chronic_conditions") {
          assignCondition(savedBody.conditionAssessment || "unknown");
          assignConditions(
            savedBody.chronicConditions?.length
              ? structuredClone(savedBody.chronicConditions)
              : [emptyHistoryRow(false)],
          );
        } else {
          setAnswers(historyAnswers(savedBody));
          setFields(
            savedBody.historyFields || activeExaminationFields(definitions),
          );
          setConfigurationVersion(
            savedBody.historySettingsVersion ?? settingsVersion,
          );
          setRetainedEntries(savedBody.retainedHistoryEntries || []);
        }
      }}
      onDraft={(fields) => {
        markDirty(section);
        drafts.current[key] = {
          ...(drafts.current[key] || {}),
          fields: { ...(drafts.current[key]?.fields || {}), ...fields },
        } as any;
      }}
      onSubmit={async (v) => {
        if (draftNeedsReview(section))
          throw Error(
            lang === "ar"
              ? "تغير التاريخ المرضي المحفوظ. راجع البيانات الحالية ومسودتك قبل الحفظ."
              : "The saved medical history changed. Review the current data and your draft before saving.",
          );
        const allergyRows = allergies.filter(meaningful),
          conditionRows = conditions.filter(meaningful);
        const clean: Row = {};
        for (const field of sectionFields(section).filter(
          (f) => !historySection(f),
        )) {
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
          allergyAssessment: "unknown",
          allergies: [],
          conditionAssessment: "unknown",
          chronicConditions: [],
          historyAnswers: {},
          ...savedBody,
          historySettingsVersion: configurationVersion,
        };
        if (section === "allergies")
          Object.assign(profile, {
            allergyAssessment: allergyRows.length
              ? "recorded"
              : allergy === "none"
                ? "none"
                : "unknown",
            allergies: allergyRows,
          });
        if (section === "chronic_conditions")
          Object.assign(profile, {
            conditionAssessment: conditionRows.length
              ? "recorded"
              : condition === "none"
                ? "none"
                : "unknown",
            chronicConditions: conditionRows,
          });
        if (section === "history")
          Object.assign(profile, {
            historyAnswers: clean,
            retainedHistoryEntries: retainedEntries,
          });
        if (section === "history")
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
          setSaving(true);
          const result: Row =
            savedProfile &&
            samePatient &&
            (!visitId || savedProfile.visitId === visitId) &&
            (sectionSaved(section) || !canCreate)
              ? await api("/staff/records/" + savedProfile.id, "PUT", {
                  version: savedProfile.version,
                  body: { profile, historySection: section },
                })
              : await api("/staff/clinical-profiles", "POST", {
                  patientId,
                  section,
                  visitId: visitId || undefined,
                  ...(savedProfile && samePatient
                    ? {
                        sourceId: savedProfile.id,
                        version: savedProfile.version,
                      }
                    : {}),
                  profile,
                });
          // This command changes only its selected section. A dirty sibling
          // based on the same submitted record can follow our own new version.
          for (const sibling of [
            "allergies",
            "chronic_conditions",
            "history",
          ] as const)
            if (
              sibling !== section &&
              sameHistoryDraftSource(
                sourceVersions.current[sibling],
                savedProfile,
              )
            )
              sourceVersions.current[sibling] = historyDraftSource(result);
          setDraft(result);
        } catch (error) {
          onReloadSettings();
          throw error;
        } finally {
          setSaving(false);
        }
        clearSectionDraft(section);
      }}
    >
      {draftNeedsReview(section) && (
        <div className="medical-history-settings-notice" role="alert">
          <div className="medical-history-settings-copy">
            <strong>
              {lang === "ar"
                ? "راجع المسودة مع التاريخ المرضي الحالي"
                : "Review your draft against the current medical history"}
            </strong>
            <p>
              {lang === "ar"
                ? "احتفظنا بمسودتك في الحقول أدناه. تغير السجل المحفوظ أو تعذر التأكد من النسخة التي بدأت منها؛ راجع البيانات الحالية قبل الحفظ."
                : "Your draft is retained in the fields below. The saved record changed, or its original version is unknown. Review the current data before saving."}
            </p>
            <details>
              <summary>
                {lang === "ar"
                  ? "البيانات المحفوظة حاليًا"
                  : "Currently Saved Data"}
              </summary>
              {section === "history" ? (
                <HistoryArchive
                  ar={lang === "ar"}
                  title={
                    lang === "ar"
                      ? "التاريخ المرضي الحالي"
                      : "Current Medical History"
                  }
                  entries={(savedBody.historyFields || definitions)
                    .filter((field: Row) => !historySection(field))
                    .map((field: Row) => ({
                      field,
                      value: historyAnswers(savedBody)[field.id],
                    }))}
                />
              ) : (
                <>
                  <p>
                    {(section === "allergies"
                      ? savedBody.allergyAssessment
                      : savedBody.conditionAssessment) === "none"
                      ? lang === "ar"
                        ? "لا يوجد حسب تقييم الطبيب"
                        : "None Assessed"
                      : lang === "ar"
                        ? "المدخلات المسجلة حاليًا"
                        : "Currently Recorded Entries"}
                  </p>
                  <Rows
                    emptyContext={
                      section === "allergies"
                        ? "clinicalAllergyEntries"
                        : "clinicalChronicConditionEntries"
                    }
                    rows={
                      (section === "allergies"
                        ? savedBody.allergies
                        : savedBody.chronicConditions) || []
                    }
                    columns={(section === "allergies"
                      ? ["name", "reaction", "severity"]
                      : ["name", "status", "sinceDate", "notes"]
                    ).map((key) => ({
                      key,
                      title: columnTitle(key, section === "allergies"),
                    }))}
                  />
                </>
              )}
            </details>
            <button
              type="button"
              onClick={() =>
                setReviewedSources((previous) => ({
                  ...previous,
                  [section]: historyDraftSource(savedProfile),
                }))
              }
            >
              {lang === "ar"
                ? "راجعت البيانات الحالية ومسودتي"
                : "I reviewed the current data and my draft"}
            </button>
          </div>
        </div>
      )}
      {configurationVersion !== settingsVersion && (
        <div className="medical-history-settings-notice" role="alert">
          <span className="medical-history-settings-icon" aria-hidden="true">
            <Info size={20} />
          </span>
          <div className="medical-history-settings-copy">
            <strong>
              {lang === "ar"
                ? "تغيرت إعدادات العيادة"
                : "Clinic Settings Changed"}
            </strong>
            <p>
              {lang === "ar"
                ? "احتفظنا بالبيانات المدخلة. راجع البنود الحالية قبل الحفظ."
                : "Your entered data has been retained. Review the current fields before saving."}
            </p>
          </div>
          <button
            type="button"
            className="medical-history-settings-review"
            onClick={() => {
              markDirty(section);
              const nextFields = activeExaminationFields(definitions);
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
            <ListChecks size={18} aria-hidden="true" />
            {lang === "ar" ? "مراجعة البنود الحالية" : "Review Current Fields"}
          </button>
        </div>
      )}
      <div className="medical-history-body">
        <div className="medical-history-configured-grid">
          {sectionFields(section).map((field) =>
            historySection(field) ? (
              <section
                key={field.id}
                className="medical-history-assessment"
                aria-label={examinationLabel(field, lang === "ar")}
              >
                <h3>
                  {field.type === "allergies" ? (
                    <ShieldAlert
                      className="medical-history-allergy-icon"
                      size={22}
                    />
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
                    {field.required && !allergies.some(meaningful) && (
                      <label className="check system-toggle">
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
                    {field.required && !conditions.some(meaningful) && (
                      <label className="check system-toggle">
                        <input
                          type="checkbox"
                          checked={condition === "none"}
                          onChange={(e) =>
                            setCondition(e.target.checked ? "none" : "unknown")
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
        {!sectionFields(section).length && (
          <p data-empty-state="true" className="muted">
            {emptyDataText(lang === "ar", "clinicalHistoryFieldsUnavailable")}
          </p>
        )}
        {section === "history" && (
          <>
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
          </>
        )}
      </div>
    </CommandForm>
  );
  return (
    <>
      {(sectionFields("allergies").length > 0 ||
        sectionFields("chronic_conditions").length > 0) && (
        <h3 className="medical-history-assessment-heading">
          <ShieldPlus size={22} aria-hidden="true" />
          {lang === "ar"
            ? "الحساسية والأمراض المزمنة"
            : "Allergies and Chronic Conditions"}
        </h3>
      )}
      <div className="medical-history-assessment-forms">
        {sectionFields("allergies").length > 0 && renderForm("allergies")}
        {sectionFields("chronic_conditions").length > 0 &&
          renderForm("chronic_conditions")}
      </div>
      <hr className="medical-history-section-divider" />
      <h3 className="medical-history-general-heading">
        <ClipboardList size={22} aria-hidden="true" />
        {lang === "ar" ? "التاريخ المرضي" : "Medical History"}
      </h3>
      {renderForm("history")}
    </>
  );
}
export function VaccineDocumentation({
  patientId,
  visitId,
  birthDate,
  patientName,
  patientNumber,
  showTitle = true,
}: {
  patientId: string;
  visitId: string;
  birthDate?: string;
  patientName?: string;
  patientNumber?: string | number;
  showTitle?: boolean;
}) {
  const { lang } = useApp();
  return (
    <Card
      title={
        showTitle ? (lang === "ar" ? "التطعيمات" : "Vaccinations") : undefined
      }
    >
      <VaccinationScheduleEncounter
        key={patientId + "|" + visitId}
        patientId={patientId}
        visitId={visitId}
        birthDate={birthDate}
        patientName={patientName}
        patientNumber={patientNumber}
        showStatus={false}
      />
    </Card>
  );
}
export function VaccineRevision({ record }: { record: Row }) {
  const { lang, t } = useApp();
  const b = parse(record.body) || {};
  const [doseStatus, setDoseStatus] = useState(b.doseStatus || "known");
  const historical = record.kind === "vaccination_history";
  const administration = record.kind === "vaccination_administration";
  const recommendation = record.kind === "vaccination_recommendation";
  if (
    (historical || administration || recommendation) &&
    Array.isArray(b.fields)
  )
    return (
      <ConfiguredVaccination
        source={record}
        patientId={record.patientId}
        visitId={record.visitId}
        mode={
          administration
            ? "administration"
            : historical
              ? "history"
              : "recommendation"
        }
      />
    );
  return (
    <CommandForm
      editFirst
      editKey={record.id + ":" + record.version}
      reset={false}
      onCancel={() => setDoseStatus(b.doseStatus || "known")}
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
        return api("/staff/records/" + record.id, "PUT", {
          version: record.version,
          body,
          reason: v.reason,
        });
      }}
    >
      <p className="wide callout">
        {lang === "ar"
          ? "تعديل بيانات التطعيم يحفظ بيانات الإعطاء الأصلية؛ لا يتم تسجيل تطعيم جديد."
          : "Editing vaccination details preserves the original administration details; no new administration is recorded."}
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
            label={lang === "ar" ? "رقم التشغيلة" : "Lot Number"}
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
    </CommandForm>
  );
}

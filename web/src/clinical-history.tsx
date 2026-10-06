import { useEffect, useState } from "react";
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
  const { lang, t, actor } = useApp();
  const allowed = actor?.permissions.some(
    (p) => p === "*" || p === "clinical.write",
  );
  const r = useResource<Row>(
    (guardian ? "/guardian" : "/staff") +
      "/clinical-profiles?patientId=" +
      patientId,
  );
  const p = parse(r.data?.body)?.profile || parse(r.data?.body) || {};
  return (
    <Card
      title={
        lang === "ar"
          ? "الحساسية والتاريخ المرضي المستمر"
          : "Allergies and longitudinal history"
      }
    >
      <State resource={r}>
        {r.data ? (
          <>
            <p className="callout">
              {lang === "ar"
                ? "آخر ملف مستمر موقع"
                : "Latest signed longitudinal profile"}
            </p>
            <ProfileSummary profile={p} />
          </>
        ) : (
          <p className="callout">
            {lang === "ar"
              ? "لم تُسجل مراجعة موقعة للحساسية أو الأمراض المزمنة. الحالة غير معلومة؛ غياب البيانات لا يعني عدم وجودها."
              : "No signed allergy or chronic-condition assessment is recorded. Status is unknown; absent documentation does not mean none."}
          </p>
        )}
        {!guardian && allowed && (
          <ProfileForm
            key={patientId + "|" + (r.data?.id || "new")}
            patientId={patientId}
            current={revision || r.data}
            profile={revision ? parse(revision.body)?.profile || {} : p}
          />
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
        {lang === "ar" ? "الحساسية" : "Allergies"}:{" "}
        {status(p.allergyAssessment)}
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
        {lang === "ar" ? "الأمراض المزمنة" : "Chronic conditions"}:{" "}
        {status(p.conditionAssessment)}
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
      {["birthHistory", "medicalHistory", "surgicalHistory", "familyHistory"]
        .filter((key) => p[key])
        .map((key) => (
          <p key={key}>
            <strong>{historyTitle(key, lang)}: </strong>
            {p[key]}
          </p>
        ))}
    </>
  );
}
function historyTitle(key: string, lang: string) {
  const labels: Row = {
    birthHistory: ["تاريخ الولادة", "Birth history"],
    medicalHistory: ["التاريخ المرضي", "Medical history"],
    surgicalHistory: ["التاريخ الجراحي", "Surgical history"],
    familyHistory: ["التاريخ العائلي", "Family history"],
  };
  return labels[key][lang === "ar" ? 0 : 1];
}
function ProfileForm({
  patientId,
  current,
  profile: p,
}: {
  patientId: string;
  current: Row | null;
  profile: Row;
}) {
  const { lang, t, drafts } = useApp();
  const key = patientId + "|profile";
  const prior = drafts.current[key];
  const extra = (prior as any)?.extra;
  const [allergy, setAllergy] = useState(
    extra?.allergy || p.allergyAssessment || "unknown",
  );
  const [condition, setCondition] = useState(
    extra?.condition || p.conditionAssessment || "unknown",
  );
  const [allergies, setAllergies] = useState<Row[]>(
    extra?.allergies || p.allergies || [],
  );
  const [conditions, setConditions] = useState<Row[]>(
    extra?.conditions || p.chronicConditions || [],
  );
  const [draft, setDraft] = useState<Row | null>(null);
  useEffect(() => {
    drafts.current[key] = {
      fields: prior?.fields || {},
      medicines: [],
      task: false,
      extra: { allergy, condition, allergies, conditions },
    } as any;
  }, [allergy, condition, allergies, conditions]);
  const options = ["unknown", "none", "recorded"].map((value) => ({
    value,
    label:
      value === "unknown"
        ? lang === "ar"
          ? "غير معلوم"
          : "Unknown"
        : value === "none"
          ? lang === "ar"
            ? "لا يوجد حسب تقييم الطبيب"
            : "None assessed"
          : lang === "ar"
            ? "مسجل"
            : "Recorded",
  }));
  const edit = (rows: Row[], set: (v: Row[]) => void, keys: string[]) =>
    rows.map((row, i) => (
      <div className="clinical-history-row" key={i}>
        {keys.map((k) => (
          <label className="field" key={k}>
            <span>
              {k === "name"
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
                      ? t("date")
                      : k === "notes"
                        ? t("notes")
                        : t("status")}
            </span>
            {k === "status" ? (
              <select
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
                list={
                  k === "name"
                    ? "praxisrx-" +
                      (keys.includes("reaction") ? "allergens" : "diagnoses")
                    : undefined
                }
                type={k === "sinceDate" ? "date" : "text"}
                value={row[k] || ""}
                required={k === "name" || k === "reaction"}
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
          onClick={() => set(rows.filter((_, j) => j !== i))}
        >
          {lang === "ar" ? "حذف" : "Remove"}
        </button>
      </div>
    ));
  return (
    <>
      <CommandForm
        draft={prior?.fields}
        reset={false}
        onDraft={(fields) => {
          drafts.current[key] = {
            ...(drafts.current[key] || {}),
            fields,
          } as any;
        }}
        onSubmit={async (v) => {
          if (
            (allergy === "recorded" && !allergies.length) ||
            (condition === "recorded" && !conditions.length)
          )
            throw Error(
              lang === "ar"
                ? "أضف التفاصيل للحالة المسجلة"
                : "Add details for a recorded assessment",
            );
          const profile = {
            allergyAssessment: allergy,
            allergies: allergy === "recorded" ? allergies : [],
            conditionAssessment: condition,
            chronicConditions: condition === "recorded" ? conditions : [],
            ...Object.fromEntries(
              [
                "birthHistory",
                "medicalHistory",
                "surgicalHistory",
                "familyHistory",
              ].map((key) => [key, v[key] || undefined]),
            ),
          };
          setDraft(
            current?.status === "draft"
              ? await api("/staff/records/" + current.id, "PUT", {
                  version: current.version,
                  body: { profile },
                  reason: v.reason,
                })
              : await api("/staff/clinical-profiles", "POST", {
                  patientId: current?.patientId || patientId,
                  sourceId: current?.id,
                  version: current?.version,
                  reason: v.reason || undefined,
                  profile,
                }),
          );
          delete drafts.current[key];
        }}
      >
        <Field
          name="allergyAssessment"
          label={lang === "ar" ? "تقييم الحساسية" : "Allergy assessment"}
          defaultValue={allergy}
          options={options}
          onValue={setAllergy}
        />
        <Field
          name="conditionAssessment"
          label={
            lang === "ar"
              ? "تقييم الأمراض المزمنة"
              : "Chronic-condition assessment"
          }
          defaultValue={condition}
          options={options}
          onValue={setCondition}
        />
        {allergy === "recorded" && (
          <div className="wide">
            {edit(allergies, setAllergies, ["name", "reaction", "severity"])}
            <button
              type="button"
              onClick={() =>
                setAllergies([
                  ...allergies,
                  { name: "", reaction: "", severity: "" },
                ])
              }
            >
              {lang === "ar" ? "إضافة حساسية" : "Add allergy"}
            </button>
          </div>
        )}
        {condition === "recorded" && (
          <div className="wide">
            {edit(conditions, setConditions, [
              "name",
              "status",
              "sinceDate",
              "notes",
            ])}
            <button
              type="button"
              onClick={() =>
                setConditions([...conditions, { name: "", status: "unknown" }])
              }
            >
              {lang === "ar" ? "إضافة حالة مزمنة" : "Add chronic condition"}
            </button>
          </div>
        )}
        {[
          "birthHistory",
          "medicalHistory",
          "surgicalHistory",
          "familyHistory",
        ].map((k) => (
          <Field
            key={k}
            name={k}
            label={historyTitle(k, lang)}
            type="textarea"
            defaultValue={p[k]}
          />
        ))}
        {current && <Field name="reason" label={t("reason")} required />}
      </CommandForm>
      {draft && (
        <div className="callout">
          {lang === "ar"
            ? "حُفظت مسودة، وتحتاج توقيع الطبيب لإتاحتها."
            : "Draft saved. Physician signature is required for publication."}
          <Action
            path={"/staff/records/" + draft.id + "/sign"}
            body={{ version: draft.version }}
          >
            {t("sign")}
          </Action>
        </div>
      )}
    </>
  );
}
export function VaccineDocumentation({
  patientId,
  visitId,
}: {
  patientId: string;
  visitId: string;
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
        lang === "ar"
          ? "توثيق تطعيم سابق أو توصية"
          : "Historical vaccination or recommendation"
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

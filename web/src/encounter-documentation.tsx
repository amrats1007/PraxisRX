import { useRef, useState } from "react";
import { CirclePlus, Stethoscope, ClipboardList, Trash2 } from "lucide-react";
import { api, parse, type Row } from "./api";
import { Card, CommandForm, Field, State, useApp, useResource } from "./ui";
import { hasPermission } from "./workspace-model";
import { EncounterRecordBody } from "./encounter-record-body";
import "./encounter-documentation.css";
import { ConfiguredExamination } from "./configured-examination";
import "./examination-settings.css";

export type EncounterKind = "medical_examination" | "diagnosis";
function freshest(listed: Row | undefined, saved: Row | null) {
  if (!saved) return listed;
  if (!listed) return saved;
  if (listed.id === saved.id)
    return Number(listed.version) > Number(saved.version) ? listed : saved;
  if (listed.sourceId === saved.id) return listed;
  if (saved.sourceId === listed.id) return saved;
  return String(listed.createdAt || "") > String(saved.createdAt || "")
    ? listed
    : saved;
}
export function EncounterDocumentation({
  kind,
  patientId,
  visitId,
  source,
  showTitle = true,
}: {
  kind: EncounterKind;
  patientId: string;
  visitId?: string;
  source?: Row;
  showTitle?: boolean;
}) {
  const { lang, actor } = useApp(),
    ar = lang === "ar";
  const mayRead = hasPermission(actor, "clinical.read"),
    mayWrite = hasPermission(actor, "clinical.write"),
    mayCreate = hasPermission(actor, "clinical.create");
  const records = useResource<Row[]>(
    !source && mayRead
      ? `/staff/records?patientId=${encodeURIComponent(patientId)}&visitId=${encodeURIComponent(visitId || "")}&kind=${kind}&limit=25`
      : null,
  );
  const [saved, setSaved] = useState<Row | null>(null);
  const current = freshest(
    source || records.data?.find((r) => r.status !== "superseded"),
    saved,
  );
  const title =
    kind === "diagnosis"
      ? ar
        ? "التشخيص"
        : "Diagnosis"
      : ar
        ? "الفحص الطبى"
        : "Medical examination";
  const Icon = kind === "diagnosis" ? ClipboardList : Stethoscope;
  const key = `${patientId}|${visitId || "history"}|${kind}|${source?.id || "encounter"}`;
  return (
    <Card
      className="encounter-card"
      title={
        showTitle && (
          <>
            <Icon size={23} aria-hidden="true" />
            {title}
          </>
        )
      }
    >
      <p className="muted">
        {kind === "diagnosis"
          ? ar
            ? "حدّد نوع التشخيص، ثم اختر التشخيص المسجل وأضف وصف الطبيب التفصيلي."
            : "Choose the diagnosis type and configured diagnosis, then document the physician’s detailed description."
          : ar
            ? "سجّل نتائج الكشف في بنود الفحص المحددة من إعدادات النظام."
            : "Document the findings in the examination fields configured in system settings."}
      </p>
      <State resource={records}>
        {(current ? mayWrite : mayCreate) &&
        kind === "medical_examination" &&
        !Array.isArray(parse(current?.body)?.findings) ? (
          <ConfiguredExamination
            key={`${current?.id || "new"}:${current?.version || 0}`}
            patientId={patientId}
            visitId={visitId}
            current={current}
            draftKey={key}
            onSaved={setSaved}
            onReload={records.reload}
          />
        ) : (current ? mayWrite : mayCreate) ? (
          <EncounterEditor
            key={`${current?.id || "new"}:${current?.version || 0}`}
            kind={kind}
            patientId={patientId}
            visitId={visitId}
            current={current}
            draftKey={key}
            onSaved={setSaved}
            onReload={records.reload}
          />
        ) : current ? (
          <EncounterRecordBody record={current} />
        ) : (
          <p className="empty">
            {ar
              ? "لا توجد بيانات مسجلة لهذه الزيارة"
              : "No documentation recorded for this visit"}
          </p>
        )}
      </State>
    </Card>
  );
}
function EncounterEditor({
  kind,
  patientId,
  visitId,
  current,
  draftKey,
  onSaved,
  onReload,
}: {
  kind: EncounterKind;
  patientId: string;
  visitId?: string;
  current?: Row;
  draftKey: string;
  onSaved: (r: Row) => void;
  onReload: () => void;
}) {
  const { lang, drafts } = useApp(),
    ar = lang === "ar",
    body = parse(current?.body) || {};
  const prior = drafts.current[draftKey]?.fields;
  const initialFindings = parse(prior?.findings) || body.findings;
  const [findings, setFindings] = useState<Row[]>(
    Array.isArray(initialFindings)
      ? initialFindings
      : [{ item: "", finding: "" }],
  );
  const findingsRef = useRef(findings);
  const [saveError, setSaveError] = useState("");
  const catalog = useResource<Row>(
    kind === "diagnosis" ? "/staff/clinical-master-data" : null,
  );
  const fields = prior || {
    diagnosisType: body.diagnosisType || "provisional",
    diagnosisId: body.diagnosisId || "",
    description: body.description || "",
  };
  const retain = (values: Record<string, string>) => {
    drafts.current[draftKey] = {
      fields: {
        ...values,
        ...(kind === "medical_examination"
          ? { findings: JSON.stringify(findingsRef.current) }
          : {}),
      },
      medicines: [],
      task: false,
    };
  };
  const updateFindings = (next: Row[]) => {
    findingsRef.current = next;
    setFindings(next);
    retain(drafts.current[draftKey]?.fields || {});
  };
  const catalogItems: Row[] = Array.isArray(catalog.data?.value?.diagnoses)
    ? catalog.data!.value.diagnoses.filter((x: Row) => x.enabled)
    : [];
  const choices = [...catalogItems];
  if (body.diagnosisId) {
    const savedChoice = {
      id: body.diagnosisId,
      nameAr: body.diagnosisNameAr,
      nameEn: body.diagnosisNameEn,
      code: body.diagnosisCode,
    };
    const index = choices.findIndex((x) => x.id === savedChoice.id);
    if (index >= 0) choices[index] = savedChoice;
    else choices.unshift(savedChoice);
  }
  return (
    <>
      {saveError && (
        <div className="callout" role="alert">
          {saveError}
          <button type="button" onClick={onReload}>
            {ar ? "تحديث السجل" : "Refresh record"}
          </button>
        </div>
      )}
      {kind === "diagnosis" && <State resource={catalog}>{null}</State>}
      <CommandForm
        className="encounter-form"
        editFirst={!!current}
        editKey={`${draftKey}:${current?.id}:${current?.version}`}
        reset={false}
        draft={fields}
        disabled={
          kind === "diagnosis" &&
          (catalog.loading || !!catalog.error || !catalog.data)
        }
        onDraft={retain}
        onSubmit={async (v) => {
          setSaveError("");
          const nextBody: Row =
            kind === "medical_examination"
              ? {
                  findings: findingsRef.current.map((x) => ({
                    item: String(x.item || "").trim(),
                    finding: String(x.finding || "").trim(),
                  })),
                }
              : {
                  diagnosisType: v.diagnosisType,
                  diagnosisId: v.diagnosisId,
                  description: v.description,
                };
          if (
            kind === "diagnosis" &&
            current &&
            v.diagnosisId === body.diagnosisId
          )
            Object.assign(nextBody, {
              diagnosisNameAr: body.diagnosisNameAr,
              diagnosisNameEn: body.diagnosisNameEn,
              diagnosisCode: body.diagnosisCode,
            });
          if (
            kind === "medical_examination" &&
            (!findingsRef.current.length ||
              nextBody.findings.some((x: Row) => !x.item || !x.finding))
          )
            throw Error(
              ar
                ? "أدخل عنوان كل بند ونتيجة الفحص"
                : "Enter each examination item and finding",
            );
          try {
            const result = await (current
              ? api(
                  `/staff/records/${current.id}${current.status === "draft" ? "" : "/amend"}`,
                  current.status === "draft" ? "PUT" : "POST",
                  {
                    version: current.version,
                    body: nextBody,
                    reason: ar
                      ? "تحديث " +
                        (kind === "diagnosis" ? "التشخيص" : "الفحص الطبى")
                      : "Update " +
                        (kind === "diagnosis"
                          ? "diagnosis"
                          : "medical examination"),
                  },
                )
              : api("/staff/records", "POST", {
                  patientId,
                  visitId: visitId || undefined,
                  kind,
                  body: nextBody,
                }));
            delete drafts.current[draftKey];
            onSaved(result);
          } catch (error) {
            setSaveError((error as Error).message);
            throw error;
          }
        }}
      >
        {kind === "medical_examination" ? (
          <div className="wide encounter-findings">
            {findings.map((finding, index) => (
              <div className="encounter-finding" key={index}>
                <label className="field">
                  <span>{ar ? "البند" : "Item"}</span>
                  <input
                    name={`item-${index}`}
                    aria-label={ar ? "البند" : "Item"}
                    value={finding.item || ""}
                    required
                    onChange={(e) =>
                      updateFindings(
                        findingsRef.current.map((x, i) =>
                          i === index ? { ...x, item: e.target.value } : x,
                        ),
                      )
                    }
                  />
                </label>
                <label className="field">
                  <span>{ar ? "نتيجة الفحص" : "Examination finding"}</span>
                  <textarea
                    name={`finding-${index}`}
                    aria-label={ar ? "نتيجة الفحص" : "Examination finding"}
                    value={finding.finding || ""}
                    required
                    rows={3}
                    onChange={(e) =>
                      updateFindings(
                        findingsRef.current.map((x, i) =>
                          i === index ? { ...x, finding: e.target.value } : x,
                        ),
                      )
                    }
                  />
                </label>
                <button
                  type="button"
                  className="encounter-remove"
                  aria-label={`${ar ? "حذف البند" : "Remove item"} ${index + 1}`}
                  onClick={() =>
                    updateFindings(
                      findingsRef.current.filter((_, i) => i !== index),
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
                updateFindings([
                  ...findingsRef.current,
                  { item: "", finding: "" },
                ])
              }
            >
              <CirclePlus size={17} />
              {ar ? "إضافة بند" : "Add item"}
            </button>
          </div>
        ) : (
          <>
            <Field
              name="diagnosisType"
              label={ar ? "نوع التشخيص" : "Diagnosis type"}
              defaultValue={fields.diagnosisType}
              required
              options={[
                { value: "provisional", label: ar ? "مبدئى" : "Provisional" },
                { value: "final", label: ar ? "نهائى" : "Final" },
              ]}
            />
            <Field
              name="diagnosisId"
              label={ar ? "التشخيص المسجل" : "Configured diagnosis"}
              defaultValue={fields.diagnosisId}
              required
              options={choices.map((x) => ({
                value: x.id,
                label: `${(ar ? x.nameAr : x.nameEn) || x.nameAr || x.nameEn}${x.code ? " · " + x.code : ""}`,
              }))}
            />
            {!choices.length && !catalog.loading && !catalog.error && (
              <p className="wide muted">
                {ar
                  ? "أضف التشخيصات وفعّلها من إعدادات النظام ← التشخيصات."
                  : "Add and enable diagnoses in system settings → Diagnoses."}
              </p>
            )}
            <Field
              name="description"
              label={ar ? "الوصف التفصيلي" : "Detailed description"}
              type="textarea"
              defaultValue={fields.description}
              required
            />
          </>
        )}
      </CommandForm>
    </>
  );
}

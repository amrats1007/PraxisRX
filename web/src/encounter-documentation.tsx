import { RequiredMark } from "./required-mark";
import { fieldPlaceholder } from "./field-placeholder";
import { emptyDataText } from "./i18n";
import { useRef, useState } from "react";
import { CirclePlus, Stethoscope, ClipboardList, Trash2 } from "lucide-react";
import { api, parse, type Row } from "./api";
import { Card, CommandForm, Field, State, useApp, useResource } from "./ui";
import { hasPermission } from "./workspace-model";
import { EncounterRecordBody } from "./encounter-record-body";
import "./encounter-documentation.css";
import { ConfiguredExamination } from "./configured-examination";
import { useDataLock, DataLockControl } from "./data-lock";
import { FormActionControlsProvider } from "./form-action-controls";
import { FormRecordStateProvider } from "./form-record-state";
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
  sectionHeading = false,
}: {
  kind: EncounterKind;
  patientId: string;
  visitId?: string;
  source?: Row;
  showTitle?: boolean;
  sectionHeading?: boolean;
}) {
  const { lang, actor, drafts } = useApp(),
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
  const [editorEpoch, setEditorEpoch] = useState(0);
  const [actionsTarget, setActionsTarget] = useState<HTMLDivElement | null>(
    null,
  );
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
  const lock = useDataLock(
    current
      ? {
          applicationId: "clinical",
          resourceType: "record",
          resourceId: current.id,
        }
      : null,
  );
  const Icon = kind === "diagnosis" ? ClipboardList : Stethoscope;
  const key = `${patientId}|${visitId || "history"}|${kind}|${source?.id || "encounter"}`;
  return (
    <Card
      className="encounter-card"
      title={
        showTitle &&
        !sectionHeading && (
          <>
            <Icon size={23} aria-hidden="true" />
            {title}
          </>
        )
      }
    >
      {showTitle && sectionHeading && (
        <h3 className="clinical-intake-section-title">
          <Icon size={18} aria-hidden="true" />
          {title}
        </h3>
      )}
      <FormRecordStateProvider
        value={{
          saved: !!current,
          closed: !!lock.state?.closed,
          cancel: () => {
            delete drafts.current[key];
            setEditorEpoch((value) => value + 1);
          },
        }}
      >
        <FormActionControlsProvider
          value={current && <DataLockControl lock={lock} />}
        >
          <State resource={records}>
            <fieldset className="data-lock-fields" disabled={!lock.writable}>
              {(current ? mayWrite : mayCreate) &&
              kind === "medical_examination" &&
              !Array.isArray(parse(current?.body)?.findings) ? (
                <ConfiguredExamination
                  actionsTarget={actionsTarget}
                  disabled={!lock.writable}
                  key={`${current?.id || "new"}:${current?.version || 0}:${editorEpoch}`}
                  patientId={patientId}
                  visitId={visitId}
                  current={current}
                  draftKey={key}
                  onSaved={setSaved}
                />
              ) : (current ? mayWrite : mayCreate) ? (
                <EncounterEditor
                  actionsTarget={actionsTarget}
                  disabled={!lock.writable}
                  key={`${current?.id || "new"}:${current?.version || 0}:${editorEpoch}`}
                  kind={kind}
                  patientId={patientId}
                  visitId={visitId}
                  current={current}
                  draftKey={key}
                  onSaved={setSaved}
                />
              ) : current ? (
                <EncounterRecordBody record={current} />
              ) : (
                <p data-empty-state="true" className="empty">
                  {emptyDataText(
                    ar,
                    kind === "diagnosis"
                      ? "clinicalCurrentDiagnosis"
                      : "clinicalCurrentExamination",
                  )}
                </p>
              )}
            </fieldset>
            <div className="record-action-row" ref={setActionsTarget} />
          </State>
        </FormActionControlsProvider>
      </FormRecordStateProvider>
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
  actionsTarget,
  disabled,
}: {
  kind: EncounterKind;
  patientId: string;
  visitId?: string;
  current?: Row;
  draftKey: string;
  onSaved: (r: Row) => void;
  actionsTarget: HTMLElement | null;
  disabled: boolean;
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
  const catalog = useResource<Row>(
    kind === "diagnosis"
      ? `/staff/clinical-master-data${body.diagnosisId ? "?includeInactiveDiagnoses=true" : ""}`
      : null,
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
    };
  };
  const updateFindings = (next: Row[]) => {
    findingsRef.current = next;
    setFindings(next);
    retain(drafts.current[draftKey]?.fields || {});
  };
  const catalogItems: Row[] = Array.isArray(catalog.data?.value?.diagnoses)
    ? catalog.data!.value.diagnoses
    : [];
  const choices = catalogItems.filter((x) => x.enabled);
  if (body.diagnosisId) {
    const savedChoice = {
      id: body.diagnosisId,
      nameAr: body.diagnosisNameAr,
      nameEn: body.diagnosisNameEn,
      code: body.diagnosisCode,
      category:
        body.diagnosisCategory ??
        catalogItems.find((x) => x.id === body.diagnosisId)?.category,
    };
    const index = choices.findIndex((x) => x.id === savedChoice.id);
    if (index >= 0) choices[index] = savedChoice;
    else choices.unshift(savedChoice);
  }
  return (
    <>
      {kind === "diagnosis" && <State resource={catalog}>{null}</State>}
      <CommandForm
        actionsTarget={actionsTarget}
        className="encounter-form"
        editFirst={!!current}
        editKey={`${draftKey}:${current?.id}:${current?.version}`}
        reset={false}
        draft={fields}
        disabled={
          disabled ||
          (kind === "diagnosis" &&
            (catalog.loading || !!catalog.error || !catalog.data))
        }
        onDraft={retain}
        onSubmit={async (v) => {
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
          const result = await (current
            ? api(`/staff/records/${current.id}`, "PUT", {
                version: current.version,
                body: nextBody,
                reason: ar
                  ? "تحديث " +
                    (kind === "diagnosis" ? "التشخيص" : "الفحص الطبى")
                  : "Update " +
                    (kind === "diagnosis"
                      ? "diagnosis"
                      : "medical examination"),
              })
            : api("/staff/records", "POST", {
                patientId,
                visitId: visitId || undefined,
                kind,
                body: nextBody,
              }));
          delete drafts.current[draftKey];
          onSaved(result);
        }}
      >
        {kind === "medical_examination" ? (
          <div className="wide encounter-findings">
            {findings.map((finding, index) => (
              <div className="encounter-finding" key={index}>
                <label className="field">
                  <span>
                    {ar ? "البند" : "Item"}
                    <RequiredMark />
                  </span>
                  <input
                    placeholder={fieldPlaceholder(
                      ar ? "البند" : "Item",
                      "text",
                    )}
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
                  <span>
                    {ar ? "نتيجة الفحص" : "Examination finding"}
                    <RequiredMark />
                  </span>
                  <textarea
                    placeholder={fieldPlaceholder(
                      ar ? "نتيجة الفحص" : "Examination finding",
                      "textarea",
                    )}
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
                  data-action="delete"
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
              label={ar ? "التشخيص" : "Configured diagnosis"}
              defaultValue={fields.diagnosisId}
              hidePlaceholderOption
              required
              options={choices.map((x) => ({
                value: x.id,
                label: [
                  (ar ? x.nameAr : x.nameEn) || x.nameAr || x.nameEn,
                  x.code,
                  String(x.category || "").trim(),
                ]
                  .filter(Boolean)
                  .join(" · "),
              }))}
            />
            {!choices.length && !catalog.loading && !catalog.error && (
              <p data-empty-state="true" className="wide muted">
                {emptyDataText(ar, "clinicalDiagnosisCatalogue")}
              </p>
            )}
            <Field
              name="description"
              label={ar ? "الوصف التفصيلي" : "Detailed description"}
              type="textarea"
              defaultValue={fields.description}
            />
          </>
        )}
      </CommandForm>
    </>
  );
}

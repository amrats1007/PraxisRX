import { RequiredMark } from "./required-mark";
import { fieldPlaceholder } from "./field-placeholder";
import { emptyDataText } from "./i18n";
import { useLayoutEffect, useRef, useState } from "react";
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
import "./medical-examination.css";
import Modal from "./modal";
import { ActionButton } from "./action-button";
import { notifyOperationError } from "./operation-errors";
import {
  diagnosisName,
  diagnosisOptionLabel,
  diagnosisTree,
} from "./diagnosis-tree";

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
        : "Medical Examination";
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
  const currentExamination = kind === "medical_examination" && sectionHeading;
  const key = `${patientId}|${visitId || "history"}|${kind}|${source?.id || "encounter"}`;
  return (
    <Card
      className={`encounter-card${currentExamination ? " medical-examination-card" : ""}`}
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
                  showRequiredProgress={currentExamination}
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
  const { lang, drafts, actor, notify } = useApp(),
    ar = lang === "ar",
    body = parse(current?.body) || {};
  const mayAddDiagnosis =
    kind === "diagnosis" && hasPermission(actor, "clinical.create");
  // Diagnoses added from this editor show at once, before the catalog reloads.
  const [addedDiagnoses, setAddedDiagnoses] = useState<Row[]>([]);
  const [pendingDiagnosisId, setPendingDiagnosisId] = useState("");
  const [addingDiagnosis, setAddingDiagnosis] = useState(false);
  const addDiagnosisButton = useRef<HTMLButtonElement>(null);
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
  const enabledCatalog = catalogItems.filter((x) => x.enabled);
  for (const added of addedDiagnoses)
    if (!enabledCatalog.some((x) => x.id === added.id))
      enabledCatalog.push(added);
  const choices = [...enabledCatalog];
  if (body.diagnosisId) {
    const savedChoice = {
      id: body.diagnosisId,
      nameAr: body.diagnosisNameAr,
      nameEn: body.diagnosisNameEn,
      code: body.diagnosisCode,
      category:
        body.diagnosisCategory ??
        catalogItems.find((x) => x.id === body.diagnosisId)?.category,
      parentId: catalogItems.find((x) => x.id === body.diagnosisId)?.parentId,
    };
    const index = choices.findIndex((x) => x.id === savedChoice.id);
    if (index >= 0) choices[index] = savedChoice;
    else choices.unshift(savedChoice);
  }
  // Catalog levels: sub-diagnoses follow, indented, under their parent.
  const choiceTree = diagnosisTree(choices);
  // Select a newly added diagnosis once its option exists, and record it in the
  // form draft exactly as a manual choice would be.
  useLayoutEffect(() => {
    if (!pendingDiagnosisId) return;
    const select =
      addDiagnosisButton.current?.form?.elements.namedItem("diagnosisId");
    if (
      !(select instanceof HTMLSelectElement) ||
      !Array.from(select.options).some((o) => o.value === pendingDiagnosisId)
    )
      return;
    select.value = pendingDiagnosisId;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    setPendingDiagnosisId("");
  });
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
                    {ar ? "نتيجة الفحص" : "Examination Finding"}
                    <RequiredMark />
                  </span>
                  <textarea
                    placeholder={fieldPlaceholder(
                      ar ? "نتيجة الفحص" : "Examination finding",
                      "textarea",
                    )}
                    name={`finding-${index}`}
                    aria-label={ar ? "نتيجة الفحص" : "Examination Finding"}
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
                  aria-label={`${ar ? "حذف البند" : "Remove Item"} ${index + 1}`}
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
              {ar ? "إضافة بند" : "Add Item"}
            </button>
          </div>
        ) : (
          <>
            <Field
              name="diagnosisType"
              label={ar ? "نوع التشخيص" : "Diagnosis Type"}
              defaultValue={fields.diagnosisType}
              required
              options={[
                { value: "provisional", label: ar ? "مبدئى" : "Provisional" },
                { value: "final", label: ar ? "نهائى" : "Final" },
              ]}
            />
            <Field
              name="diagnosisId"
              label={ar ? "التشخيص" : "Configured Diagnosis"}
              defaultValue={fields.diagnosisId}
              hidePlaceholderOption
              required
              options={choiceTree.map((entry) => ({
                value: entry.item.id,
                label: diagnosisOptionLabel(
                  entry,
                  [
                    diagnosisName(entry.item, ar),
                    entry.item.code,
                    String(entry.item.category || "").trim(),
                  ]
                    .filter(Boolean)
                    .join(" · "),
                ),
              }))}
            />
            {mayAddDiagnosis && (
              <div className="encounter-diagnosis-add">
                <button
                  ref={addDiagnosisButton}
                  type="button"
                  disabled={catalog.loading || !!catalog.error}
                  onClick={() => setAddingDiagnosis(true)}
                >
                  <CirclePlus size={17} aria-hidden="true" />
                  {ar ? "إضافة تشخيص جديد للدليل" : "Add New Diagnosis"}
                </button>
              </div>
            )}
            {!choices.length && !catalog.loading && !catalog.error && (
              <p data-empty-state="true" className="wide muted">
                {emptyDataText(ar, "clinicalDiagnosisCatalogue")}
              </p>
            )}
            <Field
              name="description"
              label={ar ? "الوصف التفصيلي" : "Detailed Description"}
              type="textarea"
              defaultValue={fields.description}
            />
          </>
        )}
      </CommandForm>
      {addingDiagnosis && (
        <AddDiagnosisDialog
          ar={ar}
          parents={diagnosisTree(enabledCatalog)}
          onClose={() => setAddingDiagnosis(false)}
          onAdded={(diagnosis, created) => {
            setAddedDiagnoses((current) => [
              ...current.filter((x) => x.id !== diagnosis.id),
              diagnosis,
            ]);
            setPendingDiagnosisId(diagnosis.id);
            setAddingDiagnosis(false);
            catalog.reload();
            notify(
              created
                ? ar
                  ? "تمت إضافة التشخيص إلى دليل التشخيصات واختياره"
                  : "Diagnosis added to the catalog and selected"
                : ar
                  ? "التشخيص مسجل بالفعل فى الدليل وتم اختياره"
                  : "This diagnosis is already in the catalog and is now selected",
            );
          }}
        />
      )}
    </>
  );
}

function AddDiagnosisDialog({
  ar,
  parents,
  onClose,
  onAdded,
}: {
  ar: boolean;
  parents: ReturnType<typeof diagnosisTree>;
  onClose: () => void;
  onAdded: (diagnosis: Row, created: boolean) => void;
}) {
  const { notify, online } = useApp();
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState("");
  const [busy, setBusy] = useState(false);
  const commandKey = useRef(crypto.randomUUID());
  const nameLabel = ar ? "اسم التشخيص" : "Diagnosis Name";
  const parentLabel = ar ? "يندرج تحت التشخيص" : "Parent Diagnosis";
  return (
    <Modal
      title={ar ? "إضافة تشخيص جديد" : "Add New Diagnosis"}
      closeLabel={ar ? "إغلاق" : "Close"}
      onClose={() => !busy && onClose()}
    >
      <form
        className="form-grid"
        onSubmit={async (event) => {
          event.preventDefault();
          event.stopPropagation();
          const typed = name.trim();
          if (!typed || busy) return;
          setBusy(true);
          try {
            const result = await api<Row>(
              "/staff/clinical-master-data/diagnoses",
              "POST",
              {
                [ar ? "nameAr" : "nameEn"]: typed,
                ...(parentId ? { parentId } : {}),
              },
              { "Idempotency-Key": commandKey.current },
            );
            onAdded(result.diagnosis, !!result.created);
          } catch (failure) {
            // A corrected retry is a different command.
            commandKey.current = crypto.randomUUID();
            notifyOperationError(notify, failure);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="field wide">
          <span>
            {nameLabel}
            <RequiredMark />
          </span>
          <input
            aria-label={nameLabel}
            placeholder={fieldPlaceholder(nameLabel, "text")}
            dir="auto"
            maxLength={300}
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="field wide">
          <span>{parentLabel}</span>
          <select
            aria-label={parentLabel}
            value={parentId}
            onChange={(event) => setParentId(event.target.value)}
          >
            <option value="">
              {ar
                ? "تشخيص رئيسى (المستوى الأول)"
                : "Main Diagnosis (Top Level)"}
            </option>
            {parents.map((entry) => (
              <option key={entry.item.id} value={entry.item.id}>
                {diagnosisOptionLabel(entry, diagnosisName(entry.item, ar))}
              </option>
            ))}
          </select>
        </label>
        <p className="muted wide">
          {ar
            ? "يُضاف التشخيص إلى دليل التشخيصات فورًا ويُختار فى حقل التشخيص. يمكن للإدارة استكمال الاسم بالإنجليزية والرمز لاحقًا."
            : "The diagnosis is added to the catalog immediately and selected in the diagnosis field. Administration can complete its other-language name and code later."}
        </p>
        <div className="form-actions wide">
          <ActionButton
            action="save"
            type="submit"
            busy={busy}
            disabled={busy || !online || !name.trim()}
          >
            {ar ? "إضافة واختيار" : "Add and Select"}
          </ActionButton>
          <ActionButton
            action="cancel"
            type="button"
            disabled={busy}
            onClick={onClose}
          >
            {ar ? "إلغاء" : "Cancel"}
          </ActionButton>
        </div>
      </form>
    </Modal>
  );
}

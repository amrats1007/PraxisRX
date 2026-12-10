import { emptyDataText } from "../shared/i18n";
import { useEffect, useRef, useState } from "react";
import { Printer } from "lucide-react";
import { api, fileBlob, parse, type Row } from "../shared/api";
import { Card, CommandForm, Field, State, useApp, useResource } from "../shared/ui";
import { hasPermission } from "../workspaces/workspace-model";
import { useApplicationGate } from "../access/application-access";
import { withDataLoading } from "../shared/data-loading";
import "../prescriptions/prescription.css";
import "./treatment-plan.css";
import { isTreatmentPlanLayout } from "../prescriptions/print-template-purpose";
import {
  parsePlanDocument,
  planDocumentText,
  textPlanDocument,
} from "./plan-document";
import { PlanDocumentEditor, PlanDocumentView } from "./plan-document-editor";

/** Put a ready plan's text into the plan field as if the doctor typed it. */
function insertReadyPlan(form: HTMLFormElement | null, text: string) {
  const field = form?.querySelector<HTMLTextAreaElement>(
    'textarea[name="instructions"]',
  );
  if (!field || !text) return;
  const existing = field.value.trimEnd();
  const next = existing ? `${existing}\n\n${text}` : text;
  Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )?.set?.call(field, next);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
  field.focus();
}

type InsertPlan = (form: HTMLFormElement | null, plan: Row) => void;

/**
 * The plan text. Typed plans use a plain text field; once a formatted ready
 * plan is added, the plan is edited with its formatting. Both forms live in
 * named controls so drafts, cancel and save treat them like any other field.
 */
function PlanTextField({
  text,
  formatted,
  editing,
  insertPlan,
}: {
  text: string;
  formatted: string;
  editing: boolean;
  /** Set to the action that adds a chosen ready plan to this field. */
  insertPlan: { current: InsertPlan | null };
}) {
  const { lang } = useApp(),
    ar = lang === "ar",
    label = ar ? "خطة العلاج" : "Treatment Plan";
  const store = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState(formatted);
  // Cancelling an edit restores the named controls; follow them.
  useEffect(() => {
    if (!editing && store.current) setValue(store.current.value);
  }, [editing]);
  const write = (next: string, plain: string) => {
    const instructions =
      store.current?.form?.querySelector<HTMLTextAreaElement>(
        'textarea[name="instructions"]',
      );
    if (!store.current || !instructions) return;
    instructions.value = plain;
    const set = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )?.set;
    set?.call(store.current, next);
    store.current.dispatchEvent(new Event("input", { bubbles: true }));
    setValue(next);
  };
  insertPlan.current = (form, plan) => {
    const added = parsePlanDocument(plan.document);
    if (!value && !added) return insertReadyPlan(form, plan.instructions || "");
    const typed =
      form
        ?.querySelector<HTMLTextAreaElement>('textarea[name="instructions"]')
        ?.value.trimEnd() || "";
    const current =
      value && typed
        ? parsePlanDocument(value)
        : typed
          ? textPlanDocument(typed)
          : null;
    const next = {
      blocks: [
        ...(current ? [...current.blocks, ...textPlanDocument("").blocks] : []),
        ...(added || textPlanDocument(plan.instructions || "")).blocks,
      ],
    };
    write(JSON.stringify(next), planDocumentText(next));
  };
  return (
    <>
      {value && (
        <div className="field wide">
          <span>{label}</span>
          <PlanDocumentEditor
            value={value}
            label={label}
            disabled={!editing}
            onChange={write}
          />
        </div>
      )}
      <div className="wide" hidden={!!value}>
        <Field
          name="instructions"
          label={label}
          type="textarea"
          required={!value}
          rows={8}
          defaultValue={text}
        />
      </div>
      <textarea
        ref={store}
        name="document"
        hidden
        aria-hidden="true"
        defaultValue={formatted}
      />
    </>
  );
}

export function TreatmentPlan({
  patientId,
  visitId,
  source,
  showTitle = true,
}: {
  patientId: string;
  visitId?: string;
  source?: Row;
  showTitle?: boolean;
}) {
  const { actor, lang, drafts, changed, notify, online } = useApp(),
    ar = lang === "ar";
  const applicationWritable = useApplicationGate();
  const read = hasPermission(actor, "clinical.read"),
    write = hasPermission(actor, "clinical.write"),
    mayPrint = hasPermission(actor, "records.print");
  const records = useResource<Row[]>(
    !source && read
      ? `/staff/records?patientId=${encodeURIComponent(patientId)}&visitId=${encodeURIComponent(visitId || "")}&kind=treatment_plan&limit=25`
      : null,
  );
  const [saved, setSaved] = useState<Row | null>(null),
    listed = source || records.data?.find((r) => r.status !== "superseded");
  const current = !saved
    ? listed
    : !listed
      ? saved
      : listed.id === saved.id
        ? Number(listed.version) > Number(saved.version)
          ? listed
          : saved
        : listed.sourceId === saved.id
          ? listed
          : saved.sourceId === listed.id
            ? saved
            : String(listed.createdAt || "") > String(saved.createdAt || "")
              ? listed
              : saved;
  const body = parse(current?.body) || {},
    key = `${patientId}|${visitId || "history"}|treatment_plan|${current?.id || "new"}`;
  const mayCompose = current ? write : hasPermission(actor, "clinical.create");
  const showPrint = mayPrint && current?.status === "saved";
  const printBesideEdit = !source && mayCompose;
  const catalog = useResource<Row>(
    mayCompose && read ? "/staff/clinical-master-data" : null,
  );
  const readyPlans: Row[] = (catalog.data?.value?.treatmentPlans || []).filter(
    (plan: Row) => plan.enabled !== false,
  );
  const [editing, setEditing] = useState(false);
  const insertPlan = useRef<InsertPlan | null>(null);
  // Printing uses the clinic's published print layout (the same paper as the
  // prescription); the plan text fills its instructions area.
  const templates = useResource<Row[]>(
    mayPrint ? "/staff/print-templates" : null,
  );
  // Prefer the clinic's treatment plan templates (with their own title);
  // fall back to prescription paper until one is published.
  const publishedAll = (templates.data || []).filter(
    (template) => template.status === "published",
  );
  const planTemplates = publishedAll.filter((template) =>
    isTreatmentPlanLayout(parse(template.body)),
  );
  const published = planTemplates.length ? planTemplates : publishedAll;
  const [templateId, setTemplateId] = useState("");
  const selectedTemplate =
    published.find((template) => template.id === templateId) || published[0];
  const [printing, setPrinting] = useState(false),
    [printURL, setPrintURL] = useState("");
  useEffect(
    () => () => {
      if (printURL) URL.revokeObjectURL(printURL);
    },
    [printURL],
  );
  const canPrint =
    mayPrint &&
    !!current &&
    current.status === "saved" &&
    !editing &&
    !!selectedTemplate &&
    online &&
    !printing &&
    applicationWritable("documents");
  async function print() {
    if (!canPrint || !current || !selectedTemplate) return;
    setPrinting(true);
    try {
      const artifact = await api<Row>(
        `/staff/records/${current.id}/print`,
        "POST",
        { templateId: selectedTemplate.id, version: current.version },
      );
      const url = await withDataLoading(async () =>
        URL.createObjectURL(
          await fileBlob(`/staff/print-artifacts/${artifact.id}`),
        ),
      );
      setPrintURL(url);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), true);
    } finally {
      setPrinting(false);
    }
  }
  const printButton = showPrint && (
    <button
      type="button"
      className="primary"
      disabled={!canPrint}
      onClick={print}
    >
      <Printer size={18} aria-hidden="true" />
      {ar ? "طباعة خطة العلاج" : "Print Treatment Plan"}
    </button>
  );
  const showTemplateNotice = templates.data && published.length === 0;
  const printTemplateField = mayPrint && selectedTemplate && (
    <label className="field">
      <span>{ar ? "قالب خطة العلاج" : "Treatment Plan Template"}</span>
      <select
        value={selectedTemplate.id}
        disabled={printing || !online}
        onChange={(event) => setTemplateId(event.target.value)}
      >
        {published.map((template) => (
          <option key={template.id} value={template.id}>
            {template.name} · {ar ? "الإصدار" : "Version"}{" "}
            {template.revision ?? 1}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <Card
      title={showTitle ? (ar ? "خطة العلاج" : "Treatment Plan") : undefined}
      className="clinical-treatment-plan"
    >
      <State resource={records}>
        {mayCompose ? (
          <div className="treatment-plan-form">
            <CommandForm
              key={`${current?.id || "new"}:${current?.version || 0}`}
              editFirst={!!current}
              editKey={`${key}:${current?.version}`}
              reset={false}
              onEditingChange={setEditing}
              actionControls={printBesideEdit ? printButton : undefined}
              draft={
                drafts.current[key]?.fields || {
                  instructions: body.instructions || "",
                  document: body.document || "",
                }
              }
              onDraft={(fields) => {
                drafts.current[key] = { fields, medicines: [] };
              }}
              onSubmit={async (v) => {
                if (!v.instructions?.trim())
                  throw new Error(
                    ar ? "أدخل خطة العلاج" : "Enter the treatment plan",
                  );
                const record = await api(
                  current ? `/staff/records/${current.id}` : "/staff/records",
                  current ? "PUT" : "POST",
                  current
                    ? {
                        version: current.version,
                        body: {
                          ...body,
                          instructions: v.instructions,
                          ...((v.document || body.document) && {
                            document: v.document || "",
                          }),
                        },
                        reason: ar
                          ? "تحديث خطة العلاج"
                          : "Update treatment plan",
                      }
                    : {
                        patientId,
                        visitId: visitId || undefined,
                        kind: "treatment_plan",
                        body: {
                          instructions: v.instructions,
                          ...(v.document && { document: v.document }),
                        },
                      },
                );
                delete drafts.current[key];
                setSaved(record);
                changed();
              }}
              beforeFields={(fieldsDisabled) =>
                (readyPlans.length > 0 || printTemplateField) && (
                  <div className="treatment-plan-options">
                    {readyPlans.length > 0 && (
                      <label className="field treatment-plan-ready">
                        <span>
                          {ar ? "خطة علاج جاهزة" : "Ready Treatment Plan"}
                        </span>
                        <select
                          aria-label={
                            ar ? "خطة علاج جاهزة" : "Ready Treatment Plan"
                          }
                          disabled={fieldsDisabled}
                          value=""
                          onChange={(event) => {
                            const plan = readyPlans.find(
                              (item) => item.id === event.target.value,
                            );
                            if (plan)
                              insertPlan.current?.(
                                event.currentTarget.form,
                                plan,
                              );
                          }}
                        >
                          <option value="">
                            {ar
                              ? "اختر خطة جاهزة لإضافتها، أو اكتب خطة جديدة"
                              : "Pick a ready plan to insert, or write a new one"}
                          </option>
                          {readyPlans.map((plan) => (
                            <option key={plan.id} value={plan.id}>
                              {plan[ar ? "nameAr" : "nameEn"] ||
                                plan[ar ? "nameEn" : "nameAr"]}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {printTemplateField}
                  </div>
                )
              }
            >
              <PlanTextField
                text={body.instructions || ""}
                formatted={
                  drafts.current[key]?.fields?.document ?? body.document ?? ""
                }
                editing={editing}
                insertPlan={insertPlan}
              />
            </CommandForm>
          </div>
        ) : body.document ? (
          <PlanDocumentView value={body.document} />
        ) : (
          <p
            className="preserve-lines"
            data-empty-state={!body.instructions || undefined}
          >
            {body.instructions ||
              emptyDataText(ar, "clinicalVisitTreatmentPlan")}
          </p>
        )}
        {showPrint && (!printBesideEdit || showTemplateNotice) && (
          <div className="row-actions treatment-plan-print">
            {!mayCompose && printTemplateField}
            {!printBesideEdit && printButton}
            {showTemplateNotice && (
              <p className="muted">
                {ar
                  ? "انشر قالب طباعة من الإدارة لتتمكن من الطباعة."
                  : "Publish a print template in administration to print."}
              </p>
            )}
            {source && printURL && (
              <a
                className="button"
                href={printURL}
                target="_blank"
                rel="noopener"
              >
                {ar ? "فتح ملف الطباعة" : "Open Print Output"}
              </a>
            )}
          </div>
        )}
        {showPrint && printURL && (
          <iframe
            // A fresh frame per print: Chrome ignores repeated scripted
            // print() calls from one frame, so reusing it blocks reprints.
            key={printURL}
            title={ar ? "ملف طباعة خطة العلاج" : "Treatment Plan Print Output"}
            className="prescription-print-frame"
            src={printURL}
            onLoad={(event) => {
              try {
                event.currentTarget.contentWindow?.print();
              } catch {
                notify(
                  source
                    ? ar
                      ? "افتح ملف الطباعة من الرابط للطباعة."
                      : "Open the print output to print."
                    : ar
                      ? "تعذرت طباعة خطة العلاج."
                      : "Could not print the treatment plan.",
                  !source,
                );
              }
            }}
          />
        )}
      </State>
    </Card>
  );
}

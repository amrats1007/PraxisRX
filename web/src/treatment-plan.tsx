import { emptyDataText } from "./i18n";
import { useEffect, useState } from "react";
import { Printer } from "lucide-react";
import { api, fileBlob, parse, type Row } from "./api";
import { Card, CommandForm, Field, State, useApp, useResource } from "./ui";
import { hasPermission } from "./workspace-model";
import { useApplicationGate } from "./application-access";
import { withDataLoading } from "./data-loading";
import "./prescription.css";
import { isTreatmentPlanLayout } from "./print-template-purpose";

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
                        body: { ...body, instructions: v.instructions },
                        reason: ar
                          ? "تحديث خطة العلاج"
                          : "Update treatment plan",
                      }
                    : {
                        patientId,
                        visitId: visitId || undefined,
                        kind: "treatment_plan",
                        body: { instructions: v.instructions },
                      },
                );
                delete drafts.current[key];
                setSaved(record);
                changed();
              }}
            >
              {readyPlans.length > 0 && (
                <label className="field wide treatment-plan-ready">
                  <span>{ar ? "خطة علاج جاهزة" : "Ready Treatment Plan"}</span>
                  <select
                    aria-label={ar ? "خطة علاج جاهزة" : "Ready Treatment Plan"}
                    value=""
                    onChange={(event) => {
                      const plan = readyPlans.find(
                        (item) => item.id === event.target.value,
                      );
                      if (plan)
                        insertReadyPlan(
                          event.currentTarget.form,
                          plan.instructions || "",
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
              <Field
                name="instructions"
                label={ar ? "خطة العلاج" : "Treatment Plan"}
                type="textarea"
                required
                rows={8}
                defaultValue={body.instructions || ""}
              />
            </CommandForm>
          </div>
        ) : (
          <p
            className="preserve-lines"
            data-empty-state={!body.instructions || undefined}
          >
            {body.instructions ||
              emptyDataText(ar, "clinicalVisitTreatmentPlan")}
          </p>
        )}
        {showPrint &&
          (!printBesideEdit || published.length > 1 || showTemplateNotice) && (
            <div className="row-actions treatment-plan-print">
              {published.length > 1 && (
                <label className="field">
                  <span>{ar ? "قالب الطباعة" : "Print Template"}</span>
                  <select
                    aria-label={ar ? "قالب الطباعة" : "Print Template"}
                    value={selectedTemplate?.id || ""}
                    disabled={printing}
                    onChange={(event) => setTemplateId(event.target.value)}
                  >
                    {published.map((template) => (
                      <option key={template.id} value={template.id}>
                        {template.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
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

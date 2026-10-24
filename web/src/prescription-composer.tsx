import { useEffect, useId, useRef, useState } from "react";
import { Printer } from "lucide-react";
import { api, parse, download, type Row } from "./api";
import { Card, CommandForm, Field, State, useApp, useResource } from "./ui";
import { hasPermission } from "./workspace-model";
import { useApplicationGate } from "./application-access";
import { PrescriptionPreview, prescriptionText } from "./prescription-paper";
import { MedicineDosePicker } from "./prescription-inputs";
import "./prescription.css";
import { withDataLoading } from "./data-loading";
import { useDataLock, DataLockControl } from "./data-lock";

export function PrescriptionComposer({
  patientId,
  visitId,
  source,
}: {
  patientId: string;
  visitId?: string;
  source?: Row;
}) {
  const { actor, lang } = useApp(),
    ar = lang === "ar",
    read = hasPermission(actor, "clinical.read");
  const records = useResource<Row[]>(
    !source && read
      ? `/staff/records?patientId=${encodeURIComponent(patientId)}&visitId=${encodeURIComponent(visitId || "")}&kind=prescription&limit=25`
      : null,
  );
  const [saved, setSaved] = useState<Row | null>(null);
  const listed = source || records.data?.find((r) => r.status !== "superseded");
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
  return (
    <Card className="prescription-card">
      <State resource={records}>
        <PrescriptionEditor
          key={`${current?.id || "new"}:${current?.version || 0}`}
          patientId={patientId}
          visitId={visitId}
          current={current}
          onSaved={setSaved}
        />
      </State>
    </Card>
  );
}
function PrescriptionEditor({
  patientId,
  visitId,
  current,
  onSaved,
}: {
  patientId: string;
  visitId?: string;
  current?: Row;
  onSaved: (r: Row) => void;
}) {
  const { actor, lang, online, drafts, changed, notify } = useApp(),
    ar = lang === "ar";
  const applicationWritable = useApplicationGate();
  const lock = useDataLock(
    current
      ? {
          applicationId: "clinical",
          resourceType: "record",
          resourceId: current.id,
        }
      : null,
  );
  const formId = `prescription-form-${useId()}`;
  const [actionsTarget, setActionsTarget] = useState<HTMLDivElement | null>(
    null,
  );
  const mayPrint = hasPermission(actor, "records.print"),
    mayRead =
      hasPermission(actor, "clinical.read") ||
      hasPermission(actor, "records.read");
  const catalog = useResource<Row>("/staff/clinical-master-data");
  const templates = useResource<Row[]>(
    mayPrint ? "/staff/print-templates" : null,
  );
  const body = parse(current?.body) || {},
    key = `${patientId}|${visitId || "history"}|prescription|${current?.id || "new"}`;
  const cached = drafts.current[key];
  const [medicines, setMedicines] = useState<Row[]>(
      (cached?.medicines || body.medicines || []).filter(
        (m: Row) => m.medicineId || String(m.name || "").trim(),
      ),
    ),
    medicineRef = useRef(medicines);
  const [instructions, setInstructions] = useState(
    cached?.fields?.instructions ?? body.instructions ?? "",
  );
  const [templateId, setTemplateId] = useState(body.templateId || ""),
    [ready, setReady] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [artifact, setArtifact] = useState<Row | null>(null),
    [printURL, setPrintURL] = useState("");
  const [editing, setEditing] = useState<boolean>(!current || !!cached),
    printing = useRef(false);
  useEffect(
    () => () => {
      if (printURL) URL.revokeObjectURL(printURL);
    },
    [printURL],
  );
  const published = (templates.data || []).filter(
    (t) => t.status === "published" && parse(t.body)?.preprinted,
  );
  const choseTemplate = useRef(!!body.templateId);
  useEffect(() => {
    if (!choseTemplate.current && published.length) {
      choseTemplate.current = true;
      setTemplateId(published[0].id);
    }
  }, [templates.data]);
  const template = published.find((t) => t.id === templateId);
  const values = {
    medicines: prescriptionText(
      medicines,
      lang,
      parse(template?.body)?.prescriptionStyle,
    ),
    ...(instructions.trim() ? { instructions } : {}),
    ...(body.diagnosis ? { diagnosis: body.diagnosis } : {}),
  };
  const previewKey = JSON.stringify([
    template?.id,
    template?.version,
    values,
    lang,
  ]);
  const retain = (
    next: Row[],
    fields: Row = drafts.current[key]?.fields || { instructions },
  ) => {
    drafts.current[key] = { fields, medicines: next };
    setArtifact(null);
    setPrintURL("");
  };
  const update = (next: Row[]) => {
    setEditing(true);
    medicineRef.current = next;
    setMedicines(next);
    retain(next);
  };
  const canIssue =
    !!current &&
    current.status === "saved" &&
    !editing &&
    !!medicines.length &&
    !!template &&
    ready === previewKey &&
    mayPrint &&
    mayRead &&
    applicationWritable("documents") &&
    online &&
    !busy;
  async function issue() {
    if (!canIssue || !applicationWritable("documents") || printing.current)
      return;
    printing.current = true;
    setBusy(true);
    setError("");
    try {
      const item = await api(`/staff/records/${current!.id}/print`, "POST", {
        templateId,
        version: current!.version,
      });
      setArtifact(item);
      const printURL = await withDataLoading(async () => {
        const response = await fetch(
          `/api/v1/staff/print-artifacts/${item.id}`,
          {
            credentials: "include",
            cache: "no-store",
          },
        );
        if (!response.ok)
          throw new Error(
            ar ? "تعذر تحميل ملف الطباعة" : "Could not load print output",
          );
        return URL.createObjectURL(await response.blob());
      });
      setPrintURL(printURL);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      printing.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="prescription-workspace">
      <div className="prescription-editor">
        {error && (
          <p role="alert" className="callout">
            {error}
          </p>
        )}
        <State resource={catalog}>{null}</State>
        <CommandForm
          actionControls={current && <DataLockControl lock={lock} />}
          recordClosed={lock.state?.closed}
          onCancel={() => {
            delete drafts.current[key];
            const savedMedicines = (body.medicines || []).filter(
              (m: Row) => m.medicineId || String(m.name || "").trim(),
            );
            medicineRef.current = savedMedicines;
            setMedicines(savedMedicines);
            setInstructions(body.instructions || "");
            setTemplateId(body.templateId || "");
          }}
          formId={formId}
          actionsTarget={actionsTarget}
          editFirst={!!current}
          editKey={`${key}:${current?.version}`}
          reset={false}
          draft={{ instructions, ...(cached?.fields || {}) }}
          disabled={
            !lock.writable ||
            !hasPermission(
              actor,
              current ? "clinical.write" : "clinical.create",
            ) ||
            catalog.loading ||
            !!catalog.error ||
            !online ||
            busy
          }
          onDraft={(v) => {
            setEditing(true);
            retain(medicineRef.current, v);
          }}
          onSubmit={async (v) => {
            if (!medicineRef.current.length)
              throw new Error(
                ar
                  ? "اختر دواء وجرعته أولًا"
                  : "Choose a medicine and dose first",
              );
            const next: Row = {
              ...body,
              medicines: medicineRef.current,
              instructions: v.instructions,
              templateId,
            };
            const result = await api(
              current ? `/staff/records/${current.id}` : "/staff/records",
              current ? "PUT" : "POST",
              current
                ? {
                    version: current.version,
                    body: next,
                  }
                : {
                    patientId,
                    visitId: visitId || undefined,
                    kind: "prescription",
                    body: next,
                  },
            );
            delete drafts.current[key];
            setEditing(false);
            onSaved(result);
            changed();
          }}
        >
          <MedicineDosePicker
            all={catalog.data?.value?.medications || []}
            medicines={medicines}
            onChange={update}
          />
          <Field
            name="instructions"
            label={
              ar
                ? "تعليمات إضافية للروشتة"
                : "Additional prescription instructions"
            }
            type="textarea"
            defaultValue={instructions}
            onValue={(value) => {
              setInstructions(value);
              retain(medicineRef.current, { instructions: value });
            }}
          />
        </CommandForm>
        <div className="prescription-actions">
          <div ref={setActionsTarget} className="prescription-save-actions" />
          {mayPrint && (
            <>
              <button
                type="button"
                className="primary"
                disabled={!canIssue}
                onClick={issue}
              >
                <Printer size={18} />
                {ar ? "طباعة" : "Print"}
              </button>
              {artifact && (
                <button
                  type="button"
                  onClick={() =>
                    download(
                      `/staff/print-artifacts/${artifact.id}`,
                      "PraxisRX-prescription.pdf",
                    ).catch((e) => notify(e.message, true))
                  }
                >
                  {ar ? "تنزيل نسخة الطباعة" : "Download print copy"}
                </button>
              )}
              {printURL && (
                <a href={printURL} target="_blank" rel="noopener">
                  {ar ? "فتح ملف الطباعة" : "Open print output"}
                </a>
              )}
            </>
          )}
        </div>
      </div>
      <aside
        className="prescription-preview-panel"
        data-ready={ready === previewKey}
      >
        <State resource={templates}>{null}</State>
        {mayPrint ? (
          <>
            <div className="field">
              <select
                aria-label={
                  ar
                    ? "قالب ورق الروشتة الجاهز"
                    : "Published preprinted prescription layout"
                }
                value={templateId}
                disabled={busy || !online}
                onChange={(e) => {
                  choseTemplate.current = true;
                  setTemplateId(e.target.value);
                  setReady("");
                  setArtifact(null);
                  setPrintURL("");
                }}
              >
                <option value="">{ar ? "اختر القالب" : "Choose layout"}</option>
                {published.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            {!templates.loading && !published.length && (
              <p className="muted">
                {ar
                  ? "أضف صورة الروشتة واضبط موضع الأدوية من إعدادات قوالب الطباعة، ثم اختبر القالب وانشره."
                  : "Upload the paper and position the medicines in print settings, then test and publish the layout."}
              </p>
            )}
            <PrescriptionPreview
              template={template}
              values={values}
              medicines={medicines}
              previewKey={previewKey}
              onReady={setReady}
            />
            <p className="muted">
              {ar
                ? "صورة الروشتة للمعاينة فقط. تُطبع الأدوية والجرعات على ورق الروشتة الجاهز."
                : "The paper image is a preview reference. Only medicine content is printed on the preprinted paper."}
            </p>
            {printURL && (
              <iframe
                title={ar ? "ملف طباعة الروشتة" : "Prescription print output"}
                className="prescription-print-frame"
                src={printURL}
                onLoad={(e) => {
                  try {
                    e.currentTarget.contentWindow?.print();
                  } catch {
                    notify(
                      ar
                        ? "افتح نسخة الطباعة من الرابط للطباعة."
                        : "Open the print copy to print.",
                    );
                  }
                }}
              />
            )}
          </>
        ) : (
          <p className="muted">
            {ar
              ? "معاينة الطباعة متاحة لمن لديه صلاحية طباعة السجلات."
              : "Print preview requires record printing permission."}
          </p>
        )}
      </aside>
    </div>
  );
}

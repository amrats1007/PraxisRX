import { useEffect, useRef, useState } from "react";
import { Printer } from "lucide-react";
import { api, parse, download, type Row } from "./api";
import { Card, CommandForm, Field, State, useApp, useResource } from "./ui";
import { hasPermission } from "./workspace-model";
import { useApplicationGate } from "./application-access";
import { PrescriptionPreview, prescriptionText } from "./prescription-paper";
import { MedicineDosePicker } from "./prescription-inputs";
import "./prescription.css";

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
    medicines: prescriptionText(medicines),
    ...(instructions.trim() ? { instructions } : {}),
    ...(body.diagnosis ? { diagnosis: body.diagnosis } : {}),
  };
  const previewKey = JSON.stringify([template?.id, template?.version, values]);
  const retain = (
    next: Row[],
    fields: Row = drafts.current[key]?.fields || { instructions },
  ) => {
    drafts.current[key] = { fields, medicines: next, task: !!body.postTask };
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
    current.status === "signed" &&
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
      });
      setArtifact(item);
      const response = await fetch(`/api/v1/staff/print-artifacts/${item.id}`, {
        credentials: "include",
        cache: "no-store",
      });
      if (!response.ok)
        throw new Error(
          ar ? "تعذر تحميل ملف الطباعة" : "Could not load print output",
        );
      setPrintURL(URL.createObjectURL(await response.blob()));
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
          editFirst={!!current}
          editKey={`${key}:${current?.version}`}
          reset={false}
          draft={{ instructions, ...(cached?.fields || {}) }}
          disabled={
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
            const signed = current?.status === "signed";
            const result = await api(
              current
                ? `/staff/records/${current.id}${signed ? "/amend" : ""}`
                : "/staff/records",
              current && !signed ? "PUT" : "POST",
              current
                ? {
                    version: current.version,
                    body: next,
                    ...(signed ? { reason: v.reason } : {}),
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
          {current?.status === "signed" && (
            <Field
              name="reason"
              label={ar ? "سبب تعديل الروشتة" : "Prescription amendment reason"}
              required
            />
          )}
        </CommandForm>
        {current?.status === "draft" &&
          !editing &&
          hasPermission(actor, "clinical.sign") && (
            <button
              className="primary"
              disabled={!online || busy || !applicationWritable("clinical")}
              onClick={async () => {
                if (!applicationWritable("clinical") || !online || busy) return;
                setBusy(true);
                try {
                  onSaved(
                    await api(`/staff/records/${current.id}/sign`, "POST", {
                      version: current.version,
                    }),
                  );
                  changed();
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {ar ? "توقيع الروشتة" : "Sign prescription"}
            </button>
          )}
      </div>
      <aside
        className="prescription-preview-panel"
        data-ready={ready === previewKey}
      >
        <h3>{ar ? "معاينة الروشتة" : "Prescription preview"}</h3>
        <State resource={templates}>{null}</State>
        {mayPrint ? (
          <>
            <label className="field">
              <span>
                {ar
                  ? "قالب ورق الروشتة الجاهز"
                  : "Published preprinted prescription layout"}
              </span>
              <select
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
            </label>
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
            <div className="prescription-actions">
              <button className="primary" disabled={!canIssue} onClick={issue}>
                <Printer size={18} />
                {ar ? "طباعة" : "Print"}
              </button>
              {artifact && (
                <button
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
            </div>
            {printURL && (
              <>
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
                <a href={printURL} target="_blank" rel="noopener">
                  {ar ? "فتح ملف الطباعة" : "Open print output"}
                </a>
              </>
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

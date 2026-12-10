import { useOperationFeedback } from "../shared/operation-feedback";
import { prescriptionPatientFieldKeys } from "./print-patient-fields-controls";
import { useEffect, useId, useRef, useState } from "react";
import { Printer } from "lucide-react";
import { api, parse, download, applicationScopeHeaders, type Row } from "../shared/api";
import { Card, CommandForm, Field, State, useApp, useResource } from "../shared/ui";
import { hasPermission } from "../workspaces/workspace-model";
import { useApplicationGate } from "../access/application-access";
import { PrescriptionPreview, prescriptionText } from "./prescription-paper";
import { MedicineDosePicker } from "./prescription-inputs";
import { PrescriptionTestPicker } from "./prescription-test-picker";
import type { PrescriptionTestPrintOverrides } from "./prescription-print-options";
import "./prescription.css";
import { isTreatmentPlanLayout } from "./print-template-purpose";
import { withDataLoading } from "../shared/data-loading";
import { ActionButton } from "../shared/action-button";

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
  // "Save and print" names the exact saved version to print once the
  // re-mounted editor has its preview ready.
  const [printRequest, setPrintRequest] = useState("");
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
          onSaved={(record, print) => {
            setSaved(record);
            setPrintRequest(print ? `${record.id}:${record.version}` : "");
          }}
          printRequested={
            !!current && printRequest === `${current.id}:${current.version}`
          }
          onPrintRequestHandled={() => setPrintRequest("")}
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
  printRequested = false,
  onPrintRequestHandled,
}: {
  patientId: string;
  visitId?: string;
  current?: Row;
  onSaved: (r: Row, print: boolean) => void;
  printRequested?: boolean;
  onPrintRequestHandled?: () => void;
}) {
  const { actor, lang, online, drafts, changed, notify } = useApp(),
    ar = lang === "ar";
  const applicationWritable = useApplicationGate();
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
  const prescriptionVisitId = current ? current.visitId : visitId;
  const prescriptionPatientId = current?.patientId || patientId;
  const mayReadOrders =
    hasPermission(actor, "clinical.read") ||
    hasPermission(actor, "clinical.create") ||
    hasPermission(actor, "clinical.write") ||
    hasPermission(actor, "results.capture");
  const orders = useResource<Row[]>(
    mayReadOrders && prescriptionVisitId
      ? `/staff/test-orders?patientId=${encodeURIComponent(prescriptionPatientId)}&visitId=${encodeURIComponent(prescriptionVisitId)}`
      : null,
    "all",
  );
  const visitTests = (orders.data || [])
    .filter(
      (test) =>
        test.visitId === prescriptionVisitId &&
        (test.status === "ordered" || test.status === "resulted") &&
        !test.restricted,
    )
    .sort((a, b) => {
      for (const key of ["createdAt", "id"]) {
        const left = String(a[key] || ""),
          right = String(b[key] || "");
        if (left !== right) return left < right ? -1 : 1;
      }
      return 0;
    });
  const cached = drafts.current[key];
  const [reviewedVersion, setReviewedVersion] = useState<number | null>(null);
  const draftConflict =
    !!current &&
    cached?.baseVersion !== undefined &&
    cached.baseVersion !== Number(current.version) &&
    reviewedVersion !== Number(current.version);
  const [medicines, setMedicines] = useState<Row[]>(
      (cached?.medicines || body.medicines || []).filter(
        (m: Row) => m.medicineId || String(m.name || "").trim(),
      ),
    ),
    medicineRef = useRef(medicines);
  const [instructions, setInstructions] = useState(
    cached?.fields?.instructions ?? body.instructions ?? "",
  );
  const [selectedTestOrderIds, setSelectedTestOrderIds] = useState<
    string[] | undefined
  >(
    cached?.selectedTestOrderIds ??
      body.selectedTestOrderIds ??
      (current ? undefined : []),
  );
  const selectedTestsRef = useRef(selectedTestOrderIds);
  const [testPrintOverrides, setTestPrintOverrides] =
    useState<PrescriptionTestPrintOverrides>(
      cached?.testPrintOverrides ?? body.testPrintOverrides ?? {},
    );
  const testPrintOverridesRef = useRef(testPrintOverrides);
  const [preferredTemplateId, setPreferredTemplateId] = useState(
    body.templateId || "",
  );
  const [ready, setReady] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError, reportError, inlineError] = useOperationFeedback();
  const [artifact, setArtifact] = useState<Row | null>(null),
    [printURL, setPrintURL] = useState("");
  const [editing, setEditing] = useState<boolean>(!current || !!cached),
    printing = useRef(false);
  const [formEditable, setFormEditable] = useState(false);
  // Which button submitted the form: only "Save and print" prints afterwards.
  const printAfterSave = useRef(false);
  useEffect(() => {
    const form = document.getElementById(formId);
    if (!form) return;
    const remember = (event: Event) => {
      const submitter = (event as SubmitEvent).submitter;
      printAfterSave.current = submitter?.dataset.printAfterSave === "true";
    };
    form.addEventListener("submit", remember, true);
    return () => form.removeEventListener("submit", remember, true);
  }, [formId]);
  useEffect(
    () => () => {
      if (printURL) URL.revokeObjectURL(printURL);
    },
    [printURL],
  );
  const published = (templates.data || []).filter(
    (t) =>
      t.status === "published" &&
      parse(t.body)?.preprinted &&
      !isTreatmentPlanLayout(parse(t.body)),
  );
  const template =
    published.find((t) => t.id === preferredTemplateId) ?? published[0];
  const templateId = template?.id ?? preferredTemplateId;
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
    medicines,
    selectedTestOrderIds,
    testPrintOverrides,
    lang,
  ]);
  const retain = (
    next: Row[],
    fields: Row = drafts.current[key]?.fields || { instructions },
  ) => {
    drafts.current[key] = {
      baseVersion:
        drafts.current[key]?.baseVersion ??
        (current ? Number(current.version) : undefined),
      fields,
      medicines: next,
      selectedTestOrderIds: selectedTestsRef.current,
      testPrintOverrides: testPrintOverridesRef.current,
    };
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
    const scopeHeaders = applicationScopeHeaders();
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
            headers: scopeHeaders,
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
      reportError(e);
    } finally {
      printing.current = false;
      setBusy(false);
    }
  }
  // Print the version "Save and print" just stored once its preview is ready.
  // If it never becomes printable, stop waiting rather than print later.
  useEffect(() => {
    if (!printRequested) return;
    if (canIssue) {
      onPrintRequestHandled?.();
      void issue();
      return;
    }
    const timer = window.setTimeout(() => {
      onPrintRequestHandled?.();
      notify(
        ar
          ? "حُفظت الروشتة، لكن تعذر تجهيز الطباعة؛ راجع المعاينة ثم اضغط «طباعة»."
          : "The prescription was saved, but printing could not be prepared; review the preview, then press Print.",
        true,
      );
    }, 20000);
    return () => window.clearTimeout(timer);
  }, [printRequested, canIssue]);
  return (
    <div className="prescription-workspace">
      <div className="prescription-editor">
        {inlineError && (
          <p role="alert" className="callout">
            {inlineError}
          </p>
        )}
        <State resource={catalog}>{null}</State>
        <State resource={orders}>{null}</State>
        <CommandForm
          errorMode="toast"
          submitDisabled={draftConflict}
          onCancel={() => {
            delete drafts.current[key];
            const savedMedicines = (body.medicines || []).filter(
              (m: Row) => m.medicineId || String(m.name || "").trim(),
            );
            medicineRef.current = savedMedicines;
            setMedicines(savedMedicines);
            setInstructions(body.instructions || "");
            selectedTestsRef.current = body.selectedTestOrderIds;
            setSelectedTestOrderIds(body.selectedTestOrderIds);
            testPrintOverridesRef.current = body.testPrintOverrides ?? {};
            setTestPrintOverrides(testPrintOverridesRef.current);
            setEditing(false);
            setArtifact(null);
            setPrintURL("");
            setPreferredTemplateId(body.templateId || "");
          }}
          formId={formId}
          actionsTarget={actionsTarget}
          onEditingChange={setFormEditable}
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
            orders.loading ||
            !!orders.error ||
            !online ||
            busy
          }
          onDraft={(v) => {
            setEditing(true);
            retain(medicineRef.current, v);
          }}
          onSubmit={async (v) => {
            const printAfter = printAfterSave.current;
            printAfterSave.current = false;
            if (draftConflict)
              throw new Error(
                ar
                  ? "راجع الفروق مع الروشتة الحالية أولًا"
                  : "Review the current prescription differences first",
              );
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
              ...(mayReadOrders
                ? {
                    selectedTestOrderIds:
                      selectedTestsRef.current ??
                      visitTests.map((test) => test.id),
                    testPrintOverrides: testPrintOverridesRef.current,
                  }
                : {}),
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
            onSaved(result, printAfter);
            changed();
          }}
        >
          {draftConflict && (
            <section className="draft-conflict" role="alert">
              <p>
                {ar
                  ? "تغيرت الروشتة منذ إنشاء المسودة؛ راجع الفروق قبل الحفظ."
                  : "The prescription changed after this draft was created. Review the differences before saving."}
              </p>
              <details>
                <summary>
                  {ar
                    ? "مقارنة الروشتة والمسودة"
                    : "Compare Prescription and Draft"}
                </summary>
                <div
                  className="draft-comparison-scroll"
                  tabIndex={0}
                  role="region"
                  aria-label={ar ? "فروق الروشتة" : "Prescription Differences"}
                >
                  <table>
                    <thead>
                      <tr>
                        <th>{ar ? "البند" : "Field"}</th>
                        <th>
                          {ar ? "الروشتة الحالية" : "Current Prescription"}
                        </th>
                        <th>{ar ? "مسودتك" : "Your Draft"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <th scope="row">{ar ? "التعليمات" : "Instructions"}</th>
                        <td dir="auto">{body.instructions || "—"}</td>
                        <td dir="auto">{instructions || "—"}</td>
                      </tr>
                      <tr>
                        <th scope="row">{ar ? "الأدوية" : "Medicines"}</th>
                        <td dir="auto">
                          {prescriptionDraftMedicines(body.medicines || [])}
                        </td>
                        <td dir="auto">
                          {prescriptionDraftMedicines(medicines)}
                        </td>
                      </tr>
                      <tr>
                        <th scope="row">
                          {ar ? "الفحوص المختارة" : "Selected Tests"}
                        </th>
                        <td dir="auto">
                          {visitTests
                            .filter((test) =>
                              (body.selectedTestOrderIds || []).includes(
                                test.id,
                              ),
                            )
                            .map((test) => test.name)
                            .join(ar ? "، " : ", ") || "—"}
                        </td>
                        <td dir="auto">
                          {visitTests
                            .filter((test) =>
                              (selectedTestOrderIds || []).includes(test.id),
                            )
                            .map((test) => test.name)
                            .join(ar ? "، " : ", ") || "—"}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </details>
              <button
                type="button"
                onClick={() => {
                  setReviewedVersion(Number(current?.version));
                  if (drafts.current[key])
                    drafts.current[key].baseVersion = Number(current?.version);
                }}
              >
                {ar
                  ? "راجعت الفروق؛ السماح بالحفظ"
                  : "I reviewed the differences; allow saving"}
              </button>
            </section>
          )}
          <MedicineDosePicker
            showPrintOptions
            all={catalog.data?.value?.medications || []}
            medicines={medicines}
            onChange={update}
          />
          {mayReadOrders && !orders.loading && !orders.error && (
            <PrescriptionTestPicker
              tests={visitTests}
              selectedTestOrderIds={selectedTestOrderIds}
              printOverrides={testPrintOverrides}
              onPrintOverridesChange={(overrides) => {
                testPrintOverridesRef.current = overrides;
                setTestPrintOverrides(overrides);
                setEditing(true);
                retain(medicineRef.current);
              }}
              onChange={(ids) => {
                selectedTestsRef.current = ids;
                setSelectedTestOrderIds(ids);
                setEditing(true);
                retain(medicineRef.current);
              }}
            />
          )}
          <Field
            name="instructions"
            label={
              ar
                ? "تعليمات إضافية للروشتة"
                : "Additional Prescription Instructions"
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
          {mayPrint && formEditable && (
            <ActionButton
              action="print"
              primary
              type="submit"
              form={formId}
              data-print-after-save="true"
              disabled={
                !template ||
                draftConflict ||
                !mayRead ||
                !applicationWritable("documents")
              }
            >
              {ar ? "حفظ وطباعة" : "Save and Print"}
            </ActionButton>
          )}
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
                  {ar ? "تنزيل نسخة الطباعة" : "Download Print Copy"}
                </button>
              )}
              {printURL && (
                <a
                  className="button"
                  href={printURL}
                  target="_blank"
                  rel="noopener"
                >
                  {ar ? "فتح ملف الطباعة" : "Open Print Output"}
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
        <State resource={templates}>
          {mayPrint && published.length === 0 && (
            <div className="prescription-preview-empty" data-empty-state="true">
              <Printer size={20} aria-hidden="true" />
              <div>
                <strong>
                  {ar
                    ? "لا يوجد قالب طباعة معتمد"
                    : "No published print template"}
                </strong>
                <p>
                  {ar
                    ? "تتوفر المعاينة والطباعة بعد اعتماد قالب من «قوالب الطباعة» في مساحة الإدارة."
                    : "To preview or print a prescription, publish a template in Print Templates in Administration."}
                </p>
              </div>
            </div>
          )}
        </State>
        {mayPrint && published.length > 0 && (
          <>
            <div className="field">
              <select
                aria-label={
                  ar
                    ? "قالب ورق الروشتة الجاهز"
                    : "Published Preprinted Prescription Template"
                }
                value={templateId}
                disabled={busy || !online}
                onChange={(e) => {
                  setPreferredTemplateId(e.target.value);
                  setReady("");
                  setArtifact(null);
                  setPrintURL("");
                }}
              >
                {published.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} · {ar ? "الإصدار" : "Version"} {t.revision ?? 1}
                  </option>
                ))}
              </select>
            </div>
            <PrescriptionPreview
              template={template}
              values={values}
              medicines={medicines}
              testContext={
                parse(template?.body)?.prescriptionStyle?.tests
                  ? current
                    ? {
                        recordId: current.id,
                        selectedTestOrderIds,
                        testPrintOverrides,
                      }
                    : {
                        patientId,
                        visitId,
                        selectedTestOrderIds,
                        testPrintOverrides,
                      }
                  : undefined
              }
              patientContext={
                (parse(template?.body)?.fields || []).some(
                  (field: Row) =>
                    field.visible &&
                    (prescriptionPatientFieldKeys as readonly string[]).includes(
                      field.key,
                    ),
                )
                  ? current
                    ? { recordId: current.id }
                    : { patientId, visitId }
                  : undefined
              }
              previewKey={previewKey}
              onReady={setReady}
            />
            {printURL && (
              <iframe
                // A fresh frame per print: Chrome ignores repeated scripted
                // print() calls from one frame, so reusing it blocks reprints.
                key={printURL}
                title={ar ? "ملف طباعة الروشتة" : "Prescription Print Output"}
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
        )}
        {!mayPrint && (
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

function prescriptionDraftMedicines(medicines: Row[]) {
  return (
    medicines
      .map((m) =>
        [m.name, m.amount, m.unit, m.schedule, m.duration, m.instructions]
          .filter(
            (value) => value !== undefined && value !== null && value !== "",
          )
          .join(" "),
      )
      .join("\n") || "—"
  );
}

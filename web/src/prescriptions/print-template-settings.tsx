import { RequiredMark } from "../shared/required-mark";
import Modal from "../shared/modal";
import { ActionButton } from "../shared/action-button";
import { hasOperation } from "../access/permissions";
import {
  useApplicationMinimum,
  useApplicationMutation,
} from "../access/application-access";
import { useState } from "react";
import {
  AdministrationStatus,
  AdministrationSummary,
  useAdministrationDesign,
} from "../administration/administration-design";
import {
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  FileImage,
  FileText,
  LayoutTemplate,
  ClipboardList,
  Plus,
  Printer,
  Trash2,
} from "lucide-react";
import { api, downloadCommand, field, parse, type Row } from "../shared/api";
import {
  Card,
  CommandForm,
  date,
  Field,
  Rows,
  State,
  useApp,
  useResource,
} from "../shared/ui";
import { MedicineDosePicker } from "./prescription-inputs";
import { PrescriptionTestPicker } from "./prescription-test-picker";
import { prescriptionDisplayLayout } from "./prescription-labels";
import { PrescriptionPreview, prescriptionText } from "./prescription-paper";
import {
  isTreatmentPlanLayout,
  newPrescriptionLayout,
  newTreatmentPlanLayout,
  prescriptionFlowDraft,
  PrintFormattingControls,
} from "./print-formatting-controls";
import { samplePatientFieldValues } from "./print-patient-fields-controls";
import "./prescription.css";
import "./print-template-settings.css";

export function PrintLayouts() {
  const { t, lang, notify, changed, online, actor } = useApp(),
    ar = lang === "ar";
  const administrationDesign = useAdministrationDesign();
  const Summary = administrationDesign ? AdministrationSummary : "div";
  const applicationWritable = useApplicationMutation("print-templates");
  const templates = useResource<Row[]>("/staff/print-templates");
  const [selected, setSelected] = useState<Row | null>(null);
  const [layout, setLayout] = useState<Row | null>(null);
  const [name, setName] = useState("");
  const [uploading, setUploading] = useState(false);
  // The chosen paper image's name stays visible after the upload finishes.
  const [paperFileName, setPaperFileName] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [medicines, setMedicines] = useState<Row[]>([]);
  const [instructions, setInstructions] = useState("");
  const [selectedTestOrderIds, setSelectedTestOrderIds] = useState<string[]>();
  const testExamples = [
    ["preview-cbc", "صورة دم كاملة (CBC)", "Complete Blood Count (CBC)"],
    ["preview-crp", "بروتين سي التفاعلي (CRP)", "C-Reactive Protein (CRP)"],
    ["preview-urine", "تحليل بول", "Urinalysis"],
  ].map(([id, nameAr, nameEn]) => ({
    id,
    name: ar ? nameAr : nameEn,
    nameAr,
    nameEn,
    instructions: ar ? "تعليمات تجريبية للفحص" : "Sample test instructions",
  }));
  const treatmentPlan = isTreatmentPlanLayout(layout);
  const testsVisible =
    !treatmentPlan &&
    layout?.prescriptionStyle?.tests &&
    layout.fields?.some((field: Row) => field.key === "tests" && field.visible);
  const tests = testsVisible
    ? testExamples
        .filter(
          (test) =>
            selectedTestOrderIds === undefined ||
            selectedTestOrderIds.includes(test.id),
        )
        .map(({ name, nameAr, nameEn, instructions }) => ({
          name,
          nameAr,
          nameEn,
          instructions,
        }))
    : [];
  const [ready, setReady] = useState("");
  const [actionsTarget, setActionsTarget] = useState<HTMLDivElement | null>(
    null,
  );
  const catalog = useResource<Row>(
    layout ? "/staff/clinical-master-data" : null,
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const deleteLevel = useApplicationMinimum(5, "print-templates");
  const canDelete = deleteLevel && hasOperation(actor, "printing.delete");
  const values = {
    ...(layout ? samplePatientFieldValues(layout, ar) : {}),
    medicines: prescriptionText(medicines, lang, layout?.prescriptionStyle),
    ...(instructions.trim() ? { instructions } : {}),
  };
  const previewKey = JSON.stringify([
    layout,
    medicines,
    instructions,
    tests,
    lang,
  ]);
  const dirty =
    !!selected &&
    (JSON.stringify(layout) !== JSON.stringify(parse(selected.body)) ||
      name !== selected.name);
  const choose = (row: Row) => {
    if (row.id !== selected?.id) setPaperFileName("");
    setSelected(row);
    setLayout(prescriptionFlowDraft(parse(row.body)));
    setName(row.name);
    setReady("");
    setConfirmDelete(false);
    setPublishing(false);
  };
  const deleteSelected = async () => {
    if (!selected) return;
    setDeleting(true);
    try {
      await api(`/staff/print-templates/${selected.id}/delete`, "POST", {
        version: selected.version,
      });
      setSelected(null);
      setLayout(null);
      setName("");
      setConfirmDelete(false);
      notify(ar ? "تم حذف القالب" : "Template deleted");
      changed();
    } catch (error) {
      notify((error as Error).message, true);
    } finally {
      setDeleting(false);
    }
  };
  const status = (value: string) =>
    value === "published"
      ? ar
        ? "متاح للطبيب"
        : "Published"
      : value === "draft"
        ? ar
          ? "مسودة"
          : "Draft"
        : value;
  const statusContent = (value: string) => (
    <>
      {value === "published" ? (
        <CheckCircle2 size={14} aria-hidden="true" />
      ) : (
        <FileText size={14} aria-hidden="true" />
      )}
      {status(value)}
    </>
  );
  const statusBadge = (value: string) =>
    administrationDesign ? (
      <AdministrationStatus
        tone={value === "published" ? "success" : "neutral"}
        showDot={false}
      >
        {statusContent(value)}
      </AdministrationStatus>
    ) : (
      <span className="print-template-status" data-status={value}>
        {statusContent(value)}
      </span>
    );
  return (
    <div
      className={`print-template-settings${administrationDesign ? " administration-print-templates" : ""}`}
    >
      <Card
        className="print-template-library"
        title={ar ? "قوالب الطباعة" : "Print Templates"}
      >
        {templates.data && templates.data.length > 0 && (
          <Summary className="print-template-library-summary">
            <span>
              <LayoutTemplate size={16} aria-hidden="true" />
              <strong>{templates.data.length}</strong>
              {ar ? "قالب" : "templates"}
            </span>
            <span>
              <span className="print-template-dot" />
              <strong>
                {
                  templates.data.filter((row) => row.status === "published")
                    .length
                }
              </strong>
              {ar ? "متاح للطبيب" : "published"}
            </span>
            <span>
              <FileText size={16} aria-hidden="true" />
              <strong>
                {templates.data.filter((row) => row.status === "draft").length}
              </strong>
              {ar ? "مسودة" : "drafts"}
            </span>
          </Summary>
        )}
        <State resource={templates}>
          <Rows
            emptyContext="printLayouts"
            rows={templates.data || []}
            onSelect={choose}
            selectedId={selected?.id || ""}
            scrollLabel={ar ? "قائمة قوالب الطباعة" : "Print Template List"}
            columns={[
              {
                key: "name",
                title: t("name"),
                render: (row) => (
                  <span className="print-template-name">
                    {isTreatmentPlanLayout(parse(row.body)) ? (
                      <ClipboardList size={18} aria-hidden="true" />
                    ) : (
                      <FileText size={18} aria-hidden="true" />
                    )}
                    <strong>{row.name}</strong>
                    <small className="print-template-purpose">
                      {isTreatmentPlanLayout(parse(row.body))
                        ? ar
                          ? "خطة علاج"
                          : "Treatment Plan"
                        : ar
                          ? "روشتة"
                          : "Prescription"}
                    </small>
                  </span>
                ),
              },
              {
                key: "status",
                title: t("status"),
                render: (row) => statusBadge(row.status),
              },
              {
                key: "revision",
                title: t("version"),
                render: (row) => row.revision ?? 1,
              },
              {
                key: "testedAt",
                title: ar ? "اختبار الطباعة" : "Print Test",
                render: (row) =>
                  row.testedAt ? (
                    <bdi>{date(field(row, "testedAt"), lang)}</bdi>
                  ) : (
                    <span className="muted">
                      {ar ? "لم يُختبر بعد" : "Not Tested Yet"}
                    </span>
                  ),
              },
              {
                key: "testReason",
                title: ar ? "ملاحظات اختبار الطباعة" : "Print-Test Notes",
                render: (row) => {
                  const notes = field(row, "testReason").trim();
                  return notes ? (
                    <span className="print-template-test-notes" dir="auto">
                      {notes}
                    </span>
                  ) : (
                    <span className="muted">—</span>
                  );
                },
              },
            ]}
          />
        </State>
        <div className="print-template-library-actions">
          <button
            type="button"
            className="primary print-template-new"
            disabled={
              !applicationWritable || !hasOperation(actor, "printing.create")
            }
            onClick={() => {
              setSelected(null);
              setLayout(newPrescriptionLayout());
              setName("");
              setReady("");
              setPaperFileName("");
            }}
          >
            <Plus size={18} aria-hidden="true" />
            {ar ? "قالب روشتة جديد" : "New Prescription Template"}
          </button>
          <button
            type="button"
            className="print-template-new-treatment-plan"
            disabled={
              !applicationWritable || !hasOperation(actor, "printing.create")
            }
            onClick={() => {
              setSelected(null);
              setLayout(newTreatmentPlanLayout());
              setName(ar ? "خطة العلاج" : "Treatment Plan");
              setReady("");
              setPaperFileName("");
              setMedicines([]);
            }}
          >
            <ClipboardList size={18} aria-hidden="true" />
            {ar ? "قالب خطة علاج جديد" : "New Treatment Plan Template"}
          </button>
        </div>
      </Card>
      {!layout && (templates.data?.length || 0) > 0 && (
        <div className="print-template-selection-prompt">
          <span className="print-template-prompt-icon">
            <FileText size={24} aria-hidden="true" />
          </span>
          <h2>
            {ar ? "اختر قالبًا للبدء" : "Choose a Template to Get Started"}
          </h2>
          <p>
            {hasOperation(actor, "printing.create")
              ? ar
                ? "افتح أحد القوالب لمراجعة تنسيقه ومعاينته، أو أضف قالبًا جديدًا من أسفل القائمة."
                : "Open a template to review its formatting and preview, or add a new template below the list."
              : ar
                ? "افتح أحد القوالب لمراجعة تنسيقه ومعاينته."
                : "Open a template to review its formatting and preview."}
          </p>
        </div>
      )}
      {layout && (
        <div className="print-layout">
          <Card className="print-template-editor">
            <div className="print-template-editor-header">
              <div className="print-template-editor-heading">
                <span className="print-template-heading-icon">
                  <Printer size={23} aria-hidden="true" />
                </span>
                <div>
                  <div className="print-template-editor-title">
                    <h2>
                      {selected?.name ||
                        (treatmentPlan
                          ? ar
                            ? "قالب خطة علاج جديد"
                            : "New Treatment Plan Template"
                          : ar
                            ? "قالب طباعة جديد"
                            : "New Print Template")}
                    </h2>
                    {selected && (
                      <span className="print-template-editor-revision">
                        {t("version")} <bdi>{selected.revision ?? 1}</bdi>
                      </span>
                    )}
                  </div>
                  <div className="print-template-editor-meta">
                    {statusBadge(selected?.status || "draft")}
                    {dirty && (
                      <span className="print-template-unsaved">
                        {ar ? "تعديلات غير محفوظة" : "Unsaved Changes"}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="print-template-header-tools">
                <div
                  className="print-template-header-actions"
                  ref={setActionsTarget}
                />
                {selected?.status === "draft" &&
                  hasOperation(actor, "printing.manage") && (
                    <ActionButton
                      action="publish"
                      type="button"
                      className="print-template-approve"
                      icon={<ClipboardCheck size={17} aria-hidden="true" />}
                      disabled={!online || !applicationWritable || dirty}
                      title={
                        dirty
                          ? ar
                            ? "احفظ التعديلات قبل اعتماد القالب"
                            : "Save the Changes Before Publishing"
                          : undefined
                      }
                      onClick={() => setPublishing(true)}
                    >
                      {ar ? "اعتماد" : "Publish"}
                    </ActionButton>
                  )}
                {selected && canDelete && (
                  <button
                    type="button"
                    data-action="delete"
                    className="print-template-delete"
                    disabled={!online || deleting}
                    aria-expanded={confirmDelete}
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                    {ar ? "حذف القالب" : "Delete Template"}
                  </button>
                )}
              </div>
            </div>
            {selected && confirmDelete && (
              <div
                className="print-template-delete-confirm"
                role="alertdialog"
                aria-label={
                  ar ? "تأكيد حذف القالب" : "Confirm Template Deletion"
                }
              >
                <p>
                  {selected.status === "published"
                    ? ar
                      ? `سيُحذف القالب "${selected.name}" ولن يظهر للطبيب في الروشتات الجديدة. تبقى الروشتات المطبوعة سابقًا كما هي.`
                      : `"${selected.name}" will be deleted and no longer offered for new prescriptions. Prescriptions already printed are unchanged.`
                    : ar
                      ? `سيُحذف القالب "${selected.name}" من قائمة القوالب.`
                      : `"${selected.name}" will be removed from the template list.`}
                </p>
                <div className="print-template-delete-actions">
                  <button
                    type="button"
                    data-action="delete"
                    className="danger"
                    disabled={!online || deleting}
                    onClick={deleteSelected}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                    {ar ? "تأكيد الحذف" : "Delete"}
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    disabled={deleting}
                    onClick={() => setConfirmDelete(false)}
                  >
                    {ar ? "إلغاء" : "Cancel"}
                  </button>
                </div>
              </div>
            )}
            <div className="print-template-designer">
              <div className="print-template-editor-column">
                <CommandForm
                  key={
                    selected?.id ||
                    (treatmentPlan ? "new-treatment-plan" : "new-preprinted")
                  }
                  editFirst={!!selected}
                  editKey={`${selected?.id}:${selected?.version}`}
                  reset={false}
                  className="print-template-editor-form"
                  actionsTarget={actionsTarget}
                  onCancel={() => {
                    if (selected) choose(selected);
                  }}
                  disabled={
                    uploading ||
                    !hasOperation(
                      actor,
                      selected ? "printing.manage" : "printing.create",
                    )
                  }
                  onSubmit={async (v) => {
                    const result = await api(
                      selected
                        ? `/staff/print-templates/${selected.id}/draft`
                        : "/staff/print-templates",
                      "POST",
                      {
                        name: v.name,
                        body: layout,
                        ...(selected ? { version: selected.version } : {}),
                      },
                    );
                    choose(result);
                    changed();
                  }}
                >
                  <div className="print-template-identity">
                    <h3>
                      <FileText size={19} aria-hidden="true" />
                      {ar ? "بيانات القالب" : "Template Details"}
                    </h3>
                    <Field
                      name="name"
                      label={t("name")}
                      required
                      defaultValue={name}
                      onValue={setName}
                    />
                  </div>
                  {/* Treatment plan templates need no paper reference image. */}
                  {!treatmentPlan && (
                    <div className="wide print-reference-upload">
                      <h3>
                        <FileImage size={19} aria-hidden="true" />
                        {ar ? "ورق الروشتة" : "Prescription Paper"}
                      </h3>
                      <label className="field">
                        <span>
                          {ar
                            ? "صورة روشتة الطبيب (PNG أو JPEG)"
                            : "Physician paper image (PNG or JPEG)"}
                        </span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg"
                          disabled={uploading || !online}
                          onChange={async (e) => {
                            const control = e.currentTarget,
                              file = control.files?.[0];
                            if (!file) return;
                            setUploading(true);
                            try {
                              const data = new FormData();
                              data.append("file", file);
                              const result = await api(
                                "/staff/print-paper-assets",
                                "POST",
                                data,
                              );
                              setLayout((previous) => ({
                                ...previous,
                                preprinted: true,
                                referenceAssetId: result.id,
                              }));
                              setPaperFileName(file.name);
                            } catch (error) {
                              control.value = "";
                              notify((error as Error).message, true);
                            } finally {
                              setUploading(false);
                            }
                          }}
                        />
                      </label>
                      {(paperFileName || layout.referenceAssetId) && (
                        <p className="print-reference-file" dir="auto">
                          <FileImage size={16} aria-hidden="true" />
                          {paperFileName ? (
                            <>
                              {ar ? "الصورة المرفوعة: " : "Uploaded Image: "}
                              <bdi>{paperFileName}</bdi>
                            </>
                          ) : ar ? (
                            "تم رفع صورة ورق الروشتة"
                          ) : (
                            "A paper image is uploaded"
                          )}
                        </p>
                      )}
                      <p className="muted">
                        {ar
                          ? "الصورة مرجع لورق الروشتة ولا تُطبع. تظهر تعديلات التنسيق مباشرة في المعاينة."
                          : "The image is a paper reference and is not printed. Formatting changes appear live in the preview."}
                      </p>
                    </div>
                  )}
                  <PrintFormattingControls
                    layout={layout}
                    onChange={setLayout}
                  />
                </CommandForm>
                <section className="print-preview-inputs">
                  <h3>
                    <Eye size={19} aria-hidden="true" />
                    {ar ? "بيانات المعاينة" : "Preview Examples"}
                  </h3>
                  <p className="muted">
                    {treatmentPlan
                      ? ar
                        ? "اكتب نص خطة علاج تجريبيًا لتجربة التنسيق. النص مؤقت ولا يُحفظ في القالب أو ملف مريض."
                        : "Type a sample treatment plan to try the formatting. The text is temporary and is not saved in the template or a patient record."
                      : ar
                        ? "اختر أدوية وجرعات وفحوصات وتعليمات لتجربة التنسيق. الفحوصات أمثلة وهمية، وهذه البيانات مؤقتة ولا تُحفظ في القالب أو ملف مريض."
                        : "Choose medicines, doses, requested tests and instructions to try the template. The tests are sample data. Examples are temporary and are not saved in the template or a patient record."}
                  </p>
                  <State resource={catalog}>{null}</State>
                  <fieldset
                    disabled={!online || catalog.loading || !!catalog.error}
                  >
                    {!treatmentPlan && (
                      <MedicineDosePicker
                        all={catalog.data?.value?.medications || []}
                        medicines={medicines}
                        onChange={setMedicines}
                      />
                    )}
                    {testsVisible && (
                      <PrescriptionTestPicker
                        tests={testExamples}
                        selectedTestOrderIds={selectedTestOrderIds}
                        onChange={setSelectedTestOrderIds}
                      />
                    )}
                    <Field
                      name="previewInstructions"
                      label={
                        treatmentPlan
                          ? ar
                            ? "نص خطة علاج للمعاينة"
                            : "Sample Treatment Plan Text"
                          : ar
                            ? "تعليمات إضافية للروشتة"
                            : "Additional Prescription Instructions"
                      }
                      type="textarea"
                      defaultValue={instructions}
                      onValue={setInstructions}
                    />
                  </fieldset>
                </section>
              </div>
              <aside
                className="prescription-preview-panel print-template-preview"
                data-ready={ready === previewKey}
              >
                <div className="print-template-preview-heading">
                  <h3>
                    <Eye size={19} aria-hidden="true" />
                    {treatmentPlan
                      ? ar
                        ? "معاينة خطة العلاج"
                        : "Treatment Plan Preview"
                      : ar
                        ? "معاينة الروشتة"
                        : "Prescription Preview"}
                  </h3>
                  <span>{ar ? "معاينة مباشرة" : "Live Preview"}</span>
                </div>
                <div
                  className="print-template-preview-stage"
                  role="region"
                  aria-label={
                    ar ? "صفحات معاينة الروشتة" : "Prescription Preview Pages"
                  }
                  tabIndex={0}
                >
                  <PrescriptionPreview
                    template={{
                      ...selected,
                      id: selected?.id || "",
                      body: layout,
                    }}
                    values={values}
                    medicines={medicines}
                    tests={tests}
                    showFeedback={false}
                    previewKey={previewKey}
                    onReady={setReady}
                  />
                </div>
                <button
                  className="print-template-download"
                  disabled={
                    !online ||
                    ready !== previewKey ||
                    (!medicines.length &&
                      !instructions.trim() &&
                      !(
                        tests.length &&
                        layout.fields?.some(
                          (f: Row) => f.key === "tests" && f.visible,
                        )
                      ))
                  }
                  onClick={() =>
                    downloadCommand(
                      selected
                        ? `/staff/print-templates/${selected.id}/preview`
                        : "/staff/print-templates/preview",
                      {
                        body: prescriptionDisplayLayout(layout, lang),
                        values,
                        medicines,
                        tests,
                        format: "pdf",
                      },
                      treatmentPlan
                        ? "PraxisRX-treatment-plan-test.pdf"
                        : "PraxisRX-prescription-test.pdf",
                    ).catch((e) => notify(e.message, true))
                  }
                >
                  <Download size={18} aria-hidden="true" />
                  {ar
                    ? "تنزيل نسخة اختبار الطباعة"
                    : "Download a Print-Test Copy"}
                </button>
              </aside>
            </div>
            {selected?.status === "published" && !dirty && (
              <p className="print-template-published-note">
                <CheckCircle2 size={18} aria-hidden="true" />
                {ar
                  ? "هذا القالب متاح للطبيب. أي تعديل يُحفظ في إصدار جديد."
                  : "This template is available to the doctor. Changes are saved in a new revision."}
              </p>
            )}
            {selected?.status === "draft" && publishing && (
              <PublishTemplateDialog
                template={selected}
                onClose={() => setPublishing(false)}
                onTested={setSelected}
                onPublished={(published) => {
                  choose(published);
                  changed();
                }}
              />
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

function PublishTemplateDialog({
  template,
  onClose,
  onTested,
  onPublished,
}: {
  template: Row;
  onClose: () => void;
  onTested: (template: Row) => void;
  onPublished: (template: Row) => void;
}) {
  const { lang, t } = useApp(),
    ar = lang === "ar";
  const [actionsTarget, setActionsTarget] = useState<HTMLDivElement | null>(
    null,
  );
  return (
    <Modal
      className="print-template-publish-dialog"
      title={ar ? "اعتماد القالب للطبيب" : "Publish Template for the Doctor"}
      subtitle={
        ar
          ? "إتاحة القالب للطبيب عند الطباعة"
          : "Make the template available to the doctor for printing"
      }
      closeLabel={t("close")}
      onClose={onClose}
      footer={
        <div className="print-template-publish-footer" ref={setActionsTarget} />
      }
    >
      <CommandForm
        submitAction="publish"
        key={`${template.id}:${template.version}`}
        className="print-template-publish-form"
        actionsTarget={actionsTarget}
        showCancel
        onCancel={onClose}
        submitIcon={<ClipboardCheck size={17} aria-hidden="true" />}
        submitLabel={ar ? "اعتماد القالب" : "Publish Template"}
        onSubmit={async (v) => {
          let tested = template;
          if (!tested.testedAt) {
            tested = await api(
              `/staff/print-templates/${template.id}/test`,
              "POST",
              {
                version: template.version,
                printed: v.printed === "on",
                reason: v.reason,
              },
            );
            onTested(tested);
          }
          const published = await api(
            `/staff/print-templates/${tested.id}/publish`,
            "POST",
            { version: tested.version },
          );
          onPublished(published);
        }}
      >
        <p className="muted wide">
          {ar
            ? "اطبع نسخة الاختبار بالحجم الفعلي وراجعها على ورق الروشتة، ثم اعتمد القالب. سيظهر تلقائيًا في الروشتات الجديدة."
            : "Print a test at actual size and check it on the prescription paper, then publish the template. It will be selected automatically for new prescriptions."}
        </p>
        {template.testedAt ? (
          <p className="print-template-publish-tested wide">
            <CheckCircle2 size={16} aria-hidden="true" />
            {ar ? "تم اختبار الطباعة في " : "Print Tested on "}
            <bdi>{date(field(template, "testedAt"), lang)}</bdi>
          </p>
        ) : (
          <>
            <label className="check wide">
              <input
                aria-label={
                  ar
                    ? "طبعت نسخة اختبار وراجعت مواضع الأدوية والتعليمات"
                    : "I printed a test and checked medicine and instruction positions"
                }
                name="printed"
                type="checkbox"
                required
              />
              <span>
                {ar
                  ? "طبعت نسخة اختبار وراجعت مواضع الأدوية والتعليمات"
                  : "I printed a test and checked medicine and instruction positions"}
                <RequiredMark />
              </span>
            </label>
            <Field
              name="reason"
              label={ar ? "ملاحظات اختبار الطباعة" : "Print-Test Notes"}
              required
            />
          </>
        )}
      </CommandForm>
    </Modal>
  );
}

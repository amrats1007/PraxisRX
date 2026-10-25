import { hasOperation } from "./permissions";
import { useApplicationMutation } from "./application-access";
import { useState } from "react";
import { api, downloadCommand, field, parse, type Row } from "./api";
import {
  Badge,
  Card,
  CommandForm,
  date,
  Field,
  Rows,
  State,
  useApp,
  useResource,
} from "./ui";
import { MedicineDosePicker } from "./prescription-inputs";
import { prescriptionDisplayLayout } from "./prescription-labels";
import { PrescriptionPreview, prescriptionText } from "./prescription-paper";
import {
  newPrescriptionLayout,
  prescriptionFlowDraft,
  PrintFormattingControls,
} from "./print-formatting-controls";
import "./prescription.css";

export function PrintLayouts() {
  const { t, lang, notify, changed, online, actor } = useApp(),
    ar = lang === "ar";
  const applicationWritable = useApplicationMutation("print-templates");
  const templates = useResource<Row[]>("/staff/print-templates");
  const [selected, setSelected] = useState<Row | null>(null);
  const [layout, setLayout] = useState<Row | null>(null);
  const [name, setName] = useState("");
  const [uploading, setUploading] = useState(false);
  const [medicines, setMedicines] = useState<Row[]>([]);
  const [instructions, setInstructions] = useState("");
  const [ready, setReady] = useState("");
  const catalog = useResource<Row>(
    layout ? "/staff/clinical-master-data" : null,
  );
  const values = {
    medicines: prescriptionText(medicines, lang, layout?.prescriptionStyle),
    ...(instructions.trim() ? { instructions } : {}),
  };
  const previewKey = JSON.stringify([layout, medicines, instructions, lang]);
  const dirty =
    !!selected &&
    (JSON.stringify(layout) !== JSON.stringify(parse(selected.body)) ||
      name !== selected.name);
  const choose = (row: Row) => {
    setSelected(row);
    setLayout(prescriptionFlowDraft(parse(row.body)));
    setName(row.name);
    setReady("");
  };
  return (
    <>
      <Card title={ar ? "قوالب الطباعة" : "Print layouts"}>
        <State resource={templates}>
          <Rows
            emptyContext="printLayouts"
            rows={templates.data || []}
            onSelect={choose}
            columns={[
              { key: "name", title: t("name") },
              {
                key: "status",
                title: t("status"),
                render: (row) => <Badge>{row.status}</Badge>,
              },
              { key: "version", title: t("version") },
              {
                key: "testedAt",
                title: ar ? "اختبار الطباعة" : "Physical test",
                render: (row) => date(field(row, "testedAt"), lang),
              },
            ]}
          />
        </State>
        <button
          disabled={
            !applicationWritable || !hasOperation(actor, "printing.create")
          }
          onClick={() => {
            setSelected(null);
            setLayout(newPrescriptionLayout());
            setName("");
            setReady("");
          }}
        >
          {t("new")}
        </button>
      </Card>
      {layout && (
        <div className="print-layout">
          <Card title={selected?.name || t("new")}>
            <div className="print-template-designer">
              <div className="print-template-editor-column">
                <CommandForm
                  key={selected?.id || "new-preprinted"}
                  editFirst={!!selected}
                  editKey={`${selected?.id}:${selected?.version}`}
                  reset={false}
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
                  <Field
                    name="name"
                    label={t("name")}
                    required
                    defaultValue={name}
                    onValue={setName}
                  />
                  <div className="wide print-reference-upload">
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
                          } catch (error) {
                            notify((error as Error).message, true);
                          } finally {
                            setUploading(false);
                            control.value = "";
                          }
                        }}
                      />
                    </label>
                    <p className="muted">
                      {ar
                        ? "الصورة مرجع لورق الروشتة ولا تُطبع. تظهر تعديلات التنسيق مباشرة في المعاينة."
                        : "The image is a paper reference and is not printed. Formatting changes appear live in the preview."}
                    </p>
                  </div>
                  <PrintFormattingControls
                    layout={layout}
                    onChange={setLayout}
                  />
                </CommandForm>
                {dirty && (
                  <p className="muted">
                    {ar
                      ? "المعاينة تعرض تعديلاتك الحالية. احفظها كإصدار جديد لاعتمادها للطبيب."
                      : "The preview shows your current changes. Save a new revision to make it available to the doctor."}
                  </p>
                )}
                <section className="print-preview-inputs">
                  <h3>{ar ? "بيانات المعاينة" : "Preview examples"}</h3>
                  <p className="muted">
                    {ar
                      ? "اختر أدوية وجرعات وتعليمات لتجربة التنسيق. هذه البيانات مؤقتة ولا تُحفظ في القالب أو ملف مريض."
                      : "Choose medicines, doses and instructions to try the layout. Examples are temporary and are not saved in the template or a patient record."}
                  </p>
                  <State resource={catalog}>{null}</State>
                  <fieldset
                    disabled={!online || catalog.loading || !!catalog.error}
                  >
                    <MedicineDosePicker
                      all={catalog.data?.value?.medications || []}
                      medicines={medicines}
                      onChange={setMedicines}
                    />
                    <Field
                      name="previewInstructions"
                      label={
                        ar
                          ? "تعليمات إضافية للروشتة"
                          : "Additional prescription instructions"
                      }
                      type="textarea"
                      defaultValue={instructions}
                      onValue={setInstructions}
                    />
                  </fieldset>
                </section>
              </div>
              <aside
                className="prescription-preview-panel"
                data-ready={ready === previewKey}
              >
                <h3>{ar ? "معاينة الروشتة" : "Prescription preview"}</h3>
                <PrescriptionPreview
                  template={{
                    ...selected,
                    id: selected?.id || "",
                    body: layout,
                  }}
                  values={values}
                  medicines={medicines}
                  previewKey={previewKey}
                  onReady={setReady}
                />
                <button
                  disabled={
                    !online ||
                    ready !== previewKey ||
                    (!medicines.length && !instructions.trim())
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
                        format: "pdf",
                      },
                      "PraxisRX-prescription-test.pdf",
                    ).catch((e) => notify(e.message, true))
                  }
                >
                  {ar
                    ? "تنزيل نسخة اختبار الطباعة"
                    : "Download a print-test copy"}
                </button>
              </aside>
            </div>
            {selected?.status === "published" && !dirty && (
              <p className="muted">
                {ar
                  ? "هذا القالب متاح للطبيب. أي تعديل يُحفظ في إصدار جديد."
                  : "This layout is available to the doctor. Changes are saved in a new revision."}
              </p>
            )}
            {selected?.status === "draft" && !dirty && (
              <details open className="print-template-publication">
                <summary>
                  {ar
                    ? "إتاحة القالب للطبيب"
                    : "Make layout available to the doctor"}
                </summary>
                <p className="muted">
                  {ar
                    ? "اطبع نسخة الاختبار بالحجم الفعلي وراجعها على ورق الروشتة، ثم اعتمد القالب. سيظهر تلقائيًا في الروشتات الجديدة."
                    : "Print a test at actual size and check it on the prescription paper, then publish the layout. It will be selected automatically for new prescriptions."}
                </p>
                <CommandForm
                  key={`${selected.id}:${selected.version}`}
                  submitLabel={
                    ar
                      ? "اعتماد القالب للطبيب"
                      : "Publish layout for the doctor"
                  }
                  onSubmit={async (v) => {
                    let tested = selected;
                    if (!tested.testedAt) {
                      tested = await api(
                        `/staff/print-templates/${selected.id}/test`,
                        "POST",
                        {
                          version: selected.version,
                          printed: v.printed === "on",
                          reason: v.reason,
                        },
                      );
                      setSelected(tested);
                    }
                    const published = await api(
                      `/staff/print-templates/${tested.id}/publish`,
                      "POST",
                      { version: tested.version },
                    );
                    choose(published);
                    changed();
                  }}
                >
                  {!selected.testedAt && (
                    <>
                      <label className="check wide">
                        <input name="printed" type="checkbox" required />
                        {ar
                          ? "طبعت نسخة اختبار وراجعت مواضع الأدوية والتعليمات"
                          : "I printed a test and checked medicine and instruction positions"}
                      </label>
                      <Field
                        name="reason"
                        label={
                          ar ? "ملاحظات اختبار الطباعة" : "Print-test notes"
                        }
                        required
                      />
                    </>
                  )}
                </CommandForm>
              </details>
            )}
          </Card>
        </div>
      )}
    </>
  );
}

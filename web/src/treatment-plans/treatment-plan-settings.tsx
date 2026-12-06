import { useOperationFeedback } from "../shared/operation-feedback";
import { RequiredMark } from "../shared/required-mark";
import { fieldPlaceholder } from "../shared/field-placeholder";
import {
  AdministrationEditorLayout,
  AdministrationSummary,
  AdministrationStatus,
} from "../administration/administration-design";
import "../administration/administration-catalogs.css";
import {
  AdministrationEnabledFilter,
  AdministrationEnabledStatus,
  AdministrationListSearch,
  AdministrationRecordList,
  AdministrationRecordPrompt,
  useAdministrationCatalogSearch,
} from "../administration/administration-record-list";
import {
  useApplicationMutation,
  useApplicationOperation,
} from "../access/application-access";
import { useRef, useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  ClipboardList,
  FileUp,
  Plus,
  Trash2,
} from "lucide-react";
import { DocxTextError, readDocx } from "../shared/docx-text";
import { maxPlanDocumentBytes } from "./plan-document";
import { PlanDocumentEditor } from "./plan-document-editor";
import { api, type Row } from "../shared/api";
import { Card, useApp } from "../shared/ui";
import { ItemEditActions, useItemEditMode } from "../shared/form-edit-mode";
import "../clinical/examination-settings.css";
import "../clinical/medication-settings.css";
import "./treatment-plan-settings.css";

/** Longest ready plan text the server accepts. */
export const maxTreatmentPlanInstructions = 20000;

export function TreatmentPlanSettings({ values }: { values: Row }) {
  const [selected, setSelected] = useState<string>();
  return (
    <TreatmentPlanSettingsEditor
      key={values._versions?.clinicalMasterData ?? 0}
      values={values}
      selected={selected}
      setSelected={setSelected}
    />
  );
}

function TreatmentPlanSettingsEditor({
  values,
  selected,
  setSelected,
}: {
  values: Row;
  selected: string | undefined;
  setSelected: React.Dispatch<React.SetStateAction<string | undefined>>;
}) {
  const { lang, t, actor, accessRevision, online, notify, changed } = useApp(),
    ar = lang === "ar";
  const applicationWritable = useApplicationMutation();
  const canAdd = useApplicationOperation("settings.create"),
    canEdit = useApplicationOperation("settings.manage"),
    canDelete = useApplicationOperation("settings.delete");
  const [snapshot, setSnapshot] = useState({
    value: values.clinicalMasterData || {},
    version: values._versions?.clinicalMasterData || 0,
  });
  const original: Row[] = snapshot.value.treatmentPlans || [];
  const [plans, setPlans] = useState<Row[]>(original),
    [announcement, setAnnouncement] = useState(""),
    [busy, setBusy] = useState(false),
    [, setError, reportError, inlineError] = useOperationFeedback();
  const saving = useRef(false),
    version = snapshot.version;
  const edit = useItemEditMode(
    canEdit && original.length > 0,
    JSON.stringify([actor?.id, accessRevision, version]),
    selected,
  );
  const disabled = busy || edit.locked || !online || !applicationWritable,
    plan = plans.find((p) => p.id === selected);
  const savedPlan = original.some((p) => p.id === selected);
  const mayEditPlan = canEdit || !savedPlan;
  const planName = (item: Row) =>
    item[ar ? "nameAr" : "nameEn"] ||
    item[ar ? "nameEn" : "nameAr"] ||
    (ar ? "خطة علاج جديدة" : "New Treatment Plan");
  const list = useAdministrationCatalogSearch(plans);
  const dirty = JSON.stringify(plans) !== JSON.stringify(original);
  const update = (key: string, value: any) =>
    setPlans((all) =>
      all.map((p) => (p.id === selected ? { ...p, [key]: value } : p)),
    );
  // Order is not one plan's setting: it saves as soon as it changes, and
  // waits while a plan is being edited.
  const canReorder =
    !busy &&
    online &&
    applicationWritable &&
    canEdit &&
    !edit.active &&
    !list.filtering;
  const persist = async (next: Row[], previous: Row[], message: string) => {
    if (saving.current) return false;
    saving.current = true;
    setBusy(true);
    setError("");
    setPlans(next);
    try {
      const result = await api<Row>(
        "/staff/settings/clinicalMasterData",
        "PUT",
        { version, value: { ...snapshot.value, treatmentPlans: next } },
      );
      setSnapshot({ value: result.value, version: result.version });
      setPlans(result.value.treatmentPlans || []);
      edit.end();
      setAnnouncement("");
      notify(message);
      changed();
      return true;
    } catch (e) {
      setPlans(previous);
      reportError(e);
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  const move = (id: string, offset: number) => {
    if (!canReorder) return;
    const index = plans.findIndex((p) => p.id === id),
      target = index + offset;
    if (index < 0 || target < 0 || target >= plans.length) return;
    const next = [...plans];
    [next[index], next[target]] = [next[target], next[index]];
    void persist(
      next,
      plans,
      ar ? "تم حفظ ترتيب خطط العلاج" : "Treatment plan order saved",
    );
  };
  const cancel = () => {
    setPlans(original);
    setSelected((id) =>
      original.some((item) => item.id === id) ? id : undefined,
    );
    setAnnouncement("");
    setError("");
    edit.end();
  };
  // Deleting a saved plan saves at once; an unsaved one is only dropped.
  const remove = async () => {
    if (!savedPlan) return cancel();
    const next = original.filter((p) => p.id !== selected);
    if (
      await persist(
        next,
        original,
        ar ? "تم حذف خطة العلاج" : "Treatment plan deleted",
      )
    )
      setSelected(undefined);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (disabled || saving.current) return;
    const invalid = plans.find(
      (p) => !p.nameAr?.trim() || !p.nameEn?.trim() || !p.instructions?.trim(),
    );
    if (invalid) {
      setSelected(invalid.id);
      list.reset();
      setError(
        ar
          ? "أكمل اسم خطة العلاج بالعربية والإنجليزية ونص الخطة."
          : "Complete the plan name in Arabic and English and the plan text.",
      );
      return;
    }
    await persist(
      plans,
      plans,
      ar ? "تم حفظ خطة العلاج" : "Treatment plan saved",
    );
  };
  const [importing, setImporting] = useState(false);
  // Copies a Word document's text into the selected plan; names left empty
  // take the file name so the plan can be saved straight away.
  const importWord = async (file: File) => {
    const id = selected;
    if (!id) return;
    setImporting(true);
    setError("");
    try {
      if (!/\.docx$/i.test(file.name)) throw new DocxTextError("not_docx");
      const { text, document, omitted } = await readDocx(file);
      const formatted = JSON.stringify(document);
      if (new Blob([formatted]).size > maxPlanDocumentBytes)
        throw new Error(
          ar
            ? "تنسيق الملف أكبر من المسموح؛ قسّمه إلى أكثر من خطة."
            : "The formatted file is too large; split it into several plans.",
        );
      if (text.length > maxTreatmentPlanInstructions)
        throw new Error(
          ar
            ? `نص الملف أطول من ${maxTreatmentPlanInstructions} حرف؛ اختصره ثم أعد المحاولة.`
            : `The file text is longer than ${maxTreatmentPlanInstructions} characters; shorten it and try again.`,
        );
      const name = file.name
        .replace(/\.docx$/i, "")
        .trim()
        .slice(0, 300);
      setPlans((all) =>
        all.map((p) =>
          p.id === id
            ? {
                ...p,
                instructions: text,
                document: formatted,
                nameAr: p.nameAr?.trim() ? p.nameAr : name,
                nameEn: p.nameEn?.trim() ? p.nameEn : name,
              }
            : p,
        ),
      );
      setAnnouncement(
        (ar
          ? "تم نسخ ملف Word بتنسيقه إلى خطة العلاج. راجعه ثم اضغط حفظ."
          : "The Word file was copied into the treatment plan with its formatting. Review it, then save.") +
          (omitted
            ? ar
              ? " الصور والأشكال لا تُنسخ."
              : " Pictures and shapes are not copied."
            : ""),
      );
    } catch (e) {
      reportError(
        e instanceof DocxTextError
          ? new Error(
              e.code === "empty"
                ? ar
                  ? "ملف Word لا يحتوي على نص."
                  : "The Word file has no text."
                : ar
                  ? "تعذرت قراءة الملف. اختر ملف Word بصيغة ‎.docx (احفظ ملفات ‎.doc القديمة بصيغة ‎.docx أولًا)."
                  : "The file could not be read. Choose a Word .docx file (save older .doc files as .docx first).",
            )
          : e,
      );
    } finally {
      setImporting(false);
    }
  };
  const labels: Record<string, [string, string]> = {
    nameAr: ["الاسم بالعربية", "Arabic Name"],
    nameEn: ["الاسم بالإنجليزية", "English Name"],
    instructions: ["نص خطة العلاج", "Treatment Plan Text"],
  };
  return (
    <div className="medication-settings treatment-plan-settings">
      <AdministrationSummary className="medication-catalog-summary">
        <span>
          <ClipboardList size={18} aria-hidden="true" />
          <strong>{plans.length}</strong>
          {ar ? "خطة علاج" : "treatment plans"}
        </span>
        <span>
          <strong>{plans.filter((p) => p.enabled).length}</strong>
          {ar ? "خطة فعّالة" : "enabled plans"}
        </span>
        {dirty && (
          <AdministrationStatus tone="warning">
            {ar ? "تغييرات غير محفوظة" : "Unsaved Changes"}
          </AdministrationStatus>
        )}
      </AdministrationSummary>
      <p role="status" className="medication-order-announcement">
        {announcement}
      </p>
      {inlineError && (
        <p role="alert" className="callout">
          {inlineError}
        </p>
      )}
      <form className="admin-form" onSubmit={submit}>
        <AdministrationEditorLayout
          compact
          className="medication-builder"
          navigation={
            <AdministrationRecordList
              tableClassName="medication-catalog-list treatment-plan-catalog-list"
              scrollLabel={ar ? "خطط العلاج" : "Treatment Plans"}
              rows={list.rows}
              listKey={list.listKey}
              selectedId={selected}
              rowLabel={planName}
              rowSelectClassName="treatment-plan-select"
              onSelect={(item) => setSelected(item.id)}
              selectionDisabled={busy || edit.active}
              emptyContext={
                list.filtering
                  ? "administrationRecordSearch"
                  : "clinicalTreatmentPlanSettings"
              }
              filters={
                <>
                  <AdministrationListSearch
                    label={
                      ar ? "البحث في خطط العلاج" : "Search Treatment Plans"
                    }
                    value={list.search}
                    onChange={list.setSearch}
                  />
                  <AdministrationEnabledFilter
                    value={list.status}
                    onChange={list.setStatus}
                  />
                </>
              }
              actions={
                <button
                  type="button"
                  className="primary admin-record-add"
                  disabled={
                    busy ||
                    !online ||
                    !canAdd ||
                    !applicationWritable ||
                    edit.active ||
                    plans.length >= 2000
                  }
                  onClick={() => {
                    list.reset();
                    const p = {
                      id: crypto.randomUUID(),
                      nameAr: "",
                      nameEn: "",
                      instructions: "",
                      enabled: true,
                    };
                    setPlans((all) => [...all, p]);
                    setSelected(p.id);
                    edit.begin(p.id);
                  }}
                >
                  <Plus size={17} aria-hidden="true" />
                  {ar ? "إضافة خطة علاج" : "Add Treatment Plan"}
                </button>
              }
              columns={[
                {
                  key: "name",
                  title: t("name"),
                  render: (item) => (
                    <span className="admin-record-name" dir="auto">
                      <strong>{planName(item)}</strong>
                    </span>
                  ),
                },
                {
                  key: "order",
                  title: ar ? "الترتيب" : "Order",
                  render: (item) => {
                    const index = plans.indexOf(item),
                      name = planName(item);
                    return (
                      <div className="medication-order-controls">
                        {[-1, 1].map((offset) => {
                          const label = ar
                            ? `نقل ${name} ${offset < 0 ? "لأعلى" : "لأسفل"}`
                            : `Move ${name} ${offset < 0 ? "up" : "down"}`;
                          return (
                            <button
                              key={offset}
                              type="button"
                              aria-label={label}
                              data-tooltip={label}
                              disabled={
                                !canReorder ||
                                index + offset < 0 ||
                                index + offset >= plans.length
                              }
                              onClick={() => move(item.id, offset)}
                            >
                              {offset < 0 ? (
                                <ArrowUp size={16} />
                              ) : (
                                <ArrowDown size={16} />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    );
                  },
                },
                {
                  key: "enabled",
                  title: t("status"),
                  render: (item) => (
                    <AdministrationEnabledStatus enabled={!!item.enabled} />
                  ),
                },
              ]}
            />
          }
        >
          {plan ? (
            <Card
              className="medication-definition treatment-plan-definition"
              title={<span dir="auto">{planName(plan)}</span>}
              aside={<AdministrationEnabledStatus enabled={!!plan.enabled} />}
            >
              <fieldset
                disabled={disabled}
                className="medication-definition-fields"
              >
                <div className="examination-definition-grid">
                  {["nameAr", "nameEn"].map((key) => (
                    <label className="field" key={key}>
                      <span>
                        {labels[key][ar ? 0 : 1]}
                        <RequiredMark />
                      </span>
                      <input
                        placeholder={fieldPlaceholder(
                          labels[key][ar ? 0 : 1],
                          "text",
                        )}
                        disabled={disabled || !mayEditPlan}
                        aria-label={labels[key][ar ? 0 : 1]}
                        value={plan[key] || ""}
                        dir={key === "nameAr" ? "rtl" : "ltr"}
                        lang={key === "nameAr" ? "ar" : "en"}
                        maxLength={300}
                        required
                        onChange={(e) => update(key, e.target.value)}
                      />
                    </label>
                  ))}
                </div>
                {plan.document ? (
                  <div className="field treatment-plan-text">
                    <span>
                      {labels.instructions[ar ? 0 : 1]}
                      <RequiredMark />
                    </span>
                    <PlanDocumentEditor
                      key={plan.id}
                      value={plan.document}
                      label={labels.instructions[ar ? 0 : 1]}
                      disabled={disabled || !mayEditPlan}
                      onChange={(document, text) => {
                        update("document", document);
                        update("instructions", text);
                      }}
                    />
                  </div>
                ) : (
                  <label className="field treatment-plan-text">
                    <span>
                      {labels.instructions[ar ? 0 : 1]}
                      <RequiredMark />
                    </span>
                    <textarea
                      placeholder={fieldPlaceholder(
                        labels.instructions[ar ? 0 : 1],
                        "textarea",
                      )}
                      disabled={disabled || !mayEditPlan}
                      aria-label={labels.instructions[ar ? 0 : 1]}
                      value={plan.instructions || ""}
                      dir="auto"
                      rows={10}
                      maxLength={maxTreatmentPlanInstructions}
                      required
                      onChange={(e) => update("instructions", e.target.value)}
                    />
                  </label>
                )}
                <label className="field treatment-plan-word-import">
                  <span>
                    <FileUp size={16} aria-hidden="true" />
                    {ar ? "نسخ النص من ملف Word" : "Copy Text from a Word File"}
                  </span>
                  <input
                    type="file"
                    accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    aria-label={
                      ar ? "نسخ النص من ملف Word" : "Copy Text from a Word File"
                    }
                    disabled={disabled || !mayEditPlan || importing}
                    onChange={(e) => {
                      const control = e.currentTarget,
                        file = control.files?.[0];
                      control.value = "";
                      if (file) void importWord(file);
                    }}
                  />
                  <small className="muted">
                    {ar
                      ? "ملف ‎.docx فقط. يُقرأ الملف على جهازك ولا يُرفع، ويحل محتواه بتنسيقه محل نص الخطة الحالي."
                      : ".docx files only. The file is read on this device, not uploaded, and its formatted content replaces the current plan text."}
                  </small>
                </label>
              </fieldset>
              <div className="toolbar">
                <label className="check system-toggle">
                  <input
                    disabled={disabled || !mayEditPlan}
                    type="checkbox"
                    checked={!!plan.enabled}
                    onChange={(e) => update("enabled", e.target.checked)}
                  />
                  <span
                    className="system-toggle-state"
                    data-ghost={ar ? "خطة غير فعّالة" : "Plan Disabled"}
                  >
                    {ar
                      ? plan.enabled
                        ? "خطة فعّالة"
                        : "خطة غير فعّالة"
                      : plan.enabled
                        ? "Plan Enabled"
                        : "Plan Disabled"}
                  </span>
                </label>
                <button
                  data-action="delete"
                  type="button"
                  disabled={disabled || (!canDelete && savedPlan)}
                  onClick={() => void remove()}
                >
                  <Trash2 size={17} />
                  {ar ? "حذف" : "Delete"}
                </button>
              </div>
              <ItemEditActions
                lang={lang}
                edit={edit}
                busy={busy}
                disabled={!online || !applicationWritable}
                canEdit={canEdit}
                onBegin={() => setError("")}
                onCancel={cancel}
              />
            </Card>
          ) : (
            <AdministrationRecordPrompt
              heading={ar ? "بيانات خطة العلاج" : "Treatment Plan Details"}
              title={
                ar ? "اختر خطة علاج من القائمة" : "Select a Treatment Plan"
              }
              icon={ClipboardList}
            >
              {ar
                ? "يظهر اسم الخطة ونصها هنا، ويختار الطبيب منها أثناء الكشف على المريض."
                : "The plan name and text appear here; the doctor picks from them during the examination."}
            </AdministrationRecordPrompt>
          )}
        </AdministrationEditorLayout>
      </form>
    </div>
  );
}

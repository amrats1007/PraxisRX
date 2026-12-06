import { useOperationFeedback } from "../shared/operation-feedback";
import { RequiredMark } from "../shared/required-mark";
import { fieldPlaceholder } from "../shared/field-placeholder";
import {
  AdministrationEditorLayout,
  AdministrationSummary,
  AdministrationStatus,
  AdministrationSection,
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
import { useState, useRef, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, Pill } from "lucide-react";
import { api, type Row } from "../shared/api";
import { Card, useApp } from "../shared/ui";
import { ItemEditActions, useItemEditMode } from "../shared/form-edit-mode";
import "./examination-settings.css";
import "../prescriptions/prescription.css";
import "./medication-settings.css";

function MedicationOrderControls({
  name,
  index,
  count,
  disabled,
  onMove,
  ar,
}: {
  name: string;
  index: number;
  count: number;
  disabled: boolean;
  onMove: (offset: number) => void;
  ar: boolean;
}) {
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
            disabled={disabled || index + offset < 0 || index + offset >= count}
            onClick={() => onMove(offset)}
          >
            {offset < 0 ? <ArrowUp size={16} /> : <ArrowDown size={16} />}
          </button>
        );
      })}
    </div>
  );
}

export function MedicationSettings({ values }: { values: Row }) {
  const [selected, setSelected] = useState<string>();
  return (
    <MedicationSettingsEditor
      key={values._versions?.clinicalMasterData ?? 0}
      values={values}
      selected={selected}
      setSelected={setSelected}
    />
  );
}

function MedicationSettingsEditor({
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
  const original: Row[] = snapshot.value.medications || [];
  const [medicines, setMedicines] = useState<Row[]>(original),
    [announcement, setAnnouncement] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError, reportError, inlineError] = useOperationFeedback();
  const saving = useRef(false),
    version = snapshot.version;
  const edit = useItemEditMode(
    canEdit && (version > 0 || original.length > 0),
    JSON.stringify([actor?.id, accessRevision, version]),
    selected,
  );
  const disabled = busy || edit.locked || !online || !applicationWritable,
    medicine = medicines.find((m) => m.id === selected);
  const mayEditMedicine = canEdit || !original.some((m) => m.id === selected);
  const label = (item: Row, fallback: string) =>
    item[ar ? "nameAr" : "nameEn"] ||
    item[ar ? "nameEn" : "nameAr"] ||
    fallback;
  const list = useAdministrationCatalogSearch(medicines);
  const medicineName = (item: Row) =>
    label(item, ar ? "دواء جديد" : "New Medicine");
  const totalDoses = medicines.reduce(
    (total, m) => total + (m.doses?.length || 0),
    0,
  );
  const dirty = JSON.stringify(medicines) !== JSON.stringify(original);
  // Order is not one medicine's setting: it saves as soon as it changes,
  // and waits while a medicine is being edited.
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
    setMedicines(next);
    try {
      const result = await api<Row>(
        "/staff/settings/clinicalMasterData",
        "PUT",
        { version, value: { ...snapshot.value, medications: next } },
      );
      setSnapshot({ value: result.value, version: result.version });
      setMedicines(result.value.medications || []);
      edit.end();
      notify(message);
      changed();
      return true;
    } catch (e) {
      setMedicines(previous);
      reportError(e);
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  const moveMedicine = (id: string, offset: number) => {
    if (!canReorder) return;
    const index = medicines.findIndex((m) => m.id === id),
      target = index + offset;
    if (index < 0 || target < 0 || target >= medicines.length) return;
    const next = [...medicines];
    [next[index], next[target]] = [next[target], next[index]];
    setAnnouncement(
      ar ? "تم تغيير ترتيب الأدوية." : "Medicine order changed.",
    );
    void persist(
      next,
      medicines,
      ar ? "تم حفظ ترتيب الأدوية" : "Medicine order saved",
    );
  };
  const moveDose = (index: number, offset: number) => {
    if (disabled || !canEdit || !medicine) return;
    const doses: Row[] = [...(medicine.doses || [])],
      target = index + offset;
    if (index < 0 || target < 0 || target >= doses.length) return;
    [doses[index], doses[target]] = [doses[target], doses[index]];
    update("doses", doses);
    setAnnouncement(
      ar
        ? "تم تغيير ترتيب الجرعات. اضغط حفظ لاعتماد الترتيب."
        : "Dose order changed. Save to apply the order.",
    );
  };
  const update = (key: string, value: any) =>
    setMedicines((all) =>
      all.map((m) => (m.id === selected ? { ...m, [key]: value } : m)),
    );
  const updateDose = (index: number, key: string, value: any) =>
    update(
      "doses",
      (medicine?.doses || []).map((d: Row, i: number) =>
        i === index ? { ...d, [key]: value } : d,
      ),
    );
  const cancel = () => {
    setMedicines(original);
    setSelected((id) =>
      original.some((item) => item.id === id) ? id : undefined,
    );
    setAnnouncement("");
    setError("");
    edit.end();
  };
  // Deleting a saved medicine saves at once; an unsaved one is only dropped.
  const remove = async () => {
    if (!original.some((m) => m.id === selected)) return cancel();
    const next = original.filter((m) => m.id !== selected);
    if (
      await persist(
        next,
        original,
        ar ? "تم حذف الدواء" : "Medicine deleted",
      )
    )
      setSelected(undefined);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (disabled || saving.current) return;
    const invalid = medicines.find(
      (m) =>
        !m.nameAr?.trim() ||
        !m.nameEn?.trim() ||
        (m.doses || []).some(
          (d: Row) => !d.nameAr?.trim() || !d.nameEn?.trim(),
        ),
    );
    if (invalid) {
      setSelected(invalid.id);
      list.reset();
      setError(
        ar
          ? "أكمل أسماء الأدوية والجرعات بالعربية والإنجليزية."
          : "Complete medicine and dose names in Arabic and English.",
      );
      return;
    }
    await persist(
      medicines,
      medicines,
      ar ? "تم حفظ الدواء وجرعاته" : "Medicine and doses saved",
    );
  };
  const labels: Record<string, [string, string]> = {
    nameAr: ["الاسم بالعربية", "Arabic Name"],
    nameEn: ["الاسم بالإنجليزية", "English Name"],
  };
  return (
    <div className="medication-settings">
      <AdministrationSummary className="medication-catalog-summary">
        <span>
          <Pill size={18} aria-hidden="true" />
          <strong>{medicines.length}</strong>
          {ar ? "دواء" : "medicines"}
        </span>
        <span>
          <strong>{medicines.filter((m) => m.enabled).length}</strong>
          {ar ? "دواء فعّال" : "enabled medicines"}
        </span>
        <span>
          <strong>{totalDoses}</strong>
          {ar ? "جرعة" : "doses"}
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
              tableClassName="medication-catalog-list"
              scrollLabel={ar ? "الأدوية" : "Medicines"}
              rows={list.rows}
              listKey={list.listKey}
              selectedId={selected}
              rowLabel={medicineName}
              rowSelectClassName="medication-select"
              onSelect={(item) => setSelected(item.id)}
              selectionDisabled={busy || edit.active}
              emptyContext={
                list.filtering
                  ? "administrationRecordSearch"
                  : "clinicalMedicationSettings"
              }
              filters={
                <>
                  <AdministrationListSearch
                    label={ar ? "البحث في الأدوية" : "Search Medicines"}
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
                  className="primary medication-add"
                  disabled={
                    busy ||
                    !online ||
                    !canAdd ||
                    !applicationWritable ||
                    edit.active ||
                    medicines.length >= 2000
                  }
                  onClick={() => {
                    list.reset();
                    const m = {
                      id: crypto.randomUUID(),
                      nameAr: "",
                      nameEn: "",
                      enabled: true,
                      doses: [],
                    };
                    setMedicines((all) => [...all, m]);
                    setSelected(m.id);
                    edit.begin(m.id);
                  }}
                >
                  <Plus size={17} aria-hidden="true" />
                  {ar ? "إضافة دواء" : "Add Medicine"}
                </button>
              }
              columns={[
                {
                  key: "name",
                  title: t("name"),
                  render: (item) => (
                    <span className="admin-record-name" dir="auto">
                      <strong>{medicineName(item)}</strong>
                      <small>
                        {ar ? "الجرعات" : "Doses"} · {item.doses?.length || 0}
                      </small>
                    </span>
                  ),
                },
                {
                  key: "order",
                  title: ar ? "الترتيب" : "Order",
                  render: (item) => (
                    <MedicationOrderControls
                      ar={ar}
                      name={medicineName(item)}
                      index={medicines.indexOf(item)}
                      count={medicines.length}
                      disabled={!canReorder}
                      onMove={(offset) => moveMedicine(item.id, offset)}
                    />
                  ),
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
          {medicine ? (
            <Card
              className="medication-definition"
              title={<span dir="auto">{medicineName(medicine)}</span>}
              aside={
                <AdministrationEnabledStatus enabled={!!medicine.enabled} />
              }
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
                        disabled={disabled || !mayEditMedicine}
                        aria-label={labels[key][ar ? 0 : 1]}
                        value={medicine[key] || ""}
                        dir={key === "nameAr" ? "rtl" : "ltr"}
                        lang={key === "nameAr" ? "ar" : "en"}
                        maxLength={300}
                        required
                        onChange={(e) => update(key, e.target.value)}
                      />
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="toolbar">
                <label className="check system-toggle">
                  <input
                    disabled={disabled || !mayEditMedicine}
                    type="checkbox"
                    checked={!!medicine.enabled}
                    onChange={(e) => update("enabled", e.target.checked)}
                  />
                  <span
                    className="system-toggle-state"
                    data-ghost={ar ? "دواء غير فعّال" : "Medicine Disabled"}
                  >
                    {ar
                      ? medicine.enabled
                        ? "دواء فعّال"
                        : "دواء غير فعّال"
                      : medicine.enabled
                        ? "Medicine Enabled"
                        : "Medicine Disabled"}
                  </span>
                </label>
                <div className="medication-item-actions">
                  <button
                    data-action="delete"
                    type="button"
                    disabled={
                      disabled ||
                      (!canDelete && original.some((m) => m.id === selected))
                    }
                    onClick={() => void remove()}
                  >
                    <Trash2 size={17} />
                    {ar ? "حذف" : "Delete"}
                  </button>
                </div>
              </div>
              <fieldset
                disabled={disabled}
                className="medication-definition-fields"
              >
                <AdministrationSection
                  className="medication-dose-settings"
                  title={ar ? "جرعات الدواء" : "Medicine Doses"}
                  description={
                    <>
                      {ar ? "الجرعات الفعّالة: " : "Enabled Doses: "}
                      {
                        (medicine.doses || []).filter((d: Row) => d.enabled)
                          .length
                      }{" "}
                      / {medicine.doses?.length || 0}
                    </>
                  }
                >
                  {!medicine.doses?.length && (
                    <p className="empty" data-empty-state="true">
                      {ar
                        ? "أضف جرعة ليتمكن الطبيب من اختيار هذا الدواء في الروشتة."
                        : "Add a dose so the physician can select this medicine in a prescription."}
                    </p>
                  )}
                  {(medicine.doses || []).map((dose: Row, index: number) => (
                    <section
                      className="medication-dose-definition"
                      key={dose.id}
                    >
                      <div className="medication-dose-header">
                        <h4>
                          {ar ? "جرعة " : "Dose "}
                          {index + 1}
                        </h4>
                        <MedicationOrderControls
                          ar={ar}
                          name={label(
                            dose,
                            ar ? `جرعة ${index + 1}` : `Dose ${index + 1}`,
                          )}
                          index={index}
                          count={medicine.doses.length}
                          disabled={disabled || !canEdit}
                          onMove={(offset) => moveDose(index, offset)}
                        />
                      </div>
                      <div className="examination-definition-grid">
                        {Object.keys(labels).map((key) => (
                          <label className="field" key={key}>
                            <span>
                              {labels[key][ar ? 0 : 1]}
                              <RequiredMark />
                            </span>
                            <input
                              placeholder={fieldPlaceholder(
                                labels[key][ar ? 0 : 1] + " " + (index + 1),
                                "text",
                              )}
                              disabled={
                                disabled ||
                                !(
                                  canEdit ||
                                  !original
                                    .find((m) => m.id === selected)
                                    ?.doses?.some((d: Row) => d.id === dose.id)
                                )
                              }
                              aria-label={
                                labels[key][ar ? 0 : 1] + " " + (index + 1)
                              }
                              value={dose[key] ?? ""}
                              dir={key === "nameAr" ? "rtl" : "ltr"}
                              lang={key === "nameAr" ? "ar" : "en"}
                              maxLength={300}
                              required
                              onChange={(e) =>
                                updateDose(index, key, e.target.value)
                              }
                            />
                          </label>
                        ))}
                      </div>
                      <div className="toolbar">
                        <label className="check system-toggle">
                          <input
                            disabled={disabled || !mayEditMedicine}
                            type="checkbox"
                            checked={!!dose.enabled}
                            onChange={(e) =>
                              updateDose(index, "enabled", e.target.checked)
                            }
                          />
                          <span
                            className="system-toggle-state"
                            data-ghost={
                              ar ? "جرعة غير فعّالة" : "Dose Disabled"
                            }
                          >
                            {ar
                              ? dose.enabled
                                ? "جرعة فعّالة"
                                : "جرعة غير فعّالة"
                              : dose.enabled
                                ? "Dose Enabled"
                                : "Dose Disabled"}
                          </span>
                        </label>
                        <button
                          data-action="delete"
                          type="button"
                          disabled={
                            disabled ||
                            (!canDelete &&
                              !!original
                                .find((m) => m.id === selected)
                                ?.doses?.some((d: Row) => d.id === dose.id))
                          }
                          onClick={() =>
                            update(
                              "doses",
                              medicine.doses.filter(
                                (_: Row, i: number) => i !== index,
                              ),
                            )
                          }
                        >
                          <Trash2 size={17} />
                          {ar ? "حذف الجرعة" : "Remove Dose"}
                        </button>
                      </div>
                    </section>
                  ))}
                </AdministrationSection>
                <div className="toolbar">
                  <button
                    type="button"
                    disabled={
                      disabled || !canAdd || medicine.doses?.length >= 200
                    }
                    onClick={() =>
                      update("doses", [
                        ...(medicine.doses || []),
                        {
                          id: crypto.randomUUID(),
                          nameAr: "",
                          nameEn: "",
                          enabled: true,
                        },
                      ])
                    }
                  >
                    <Plus size={17} />
                    {ar ? "إضافة جرعة" : "Add Dose"}
                  </button>
                </div>
              </fieldset>
              <ItemEditActions
                lang={lang}
                edit={edit}
                busy={busy}
                disabled={!online || !applicationWritable}
                canEdit={canEdit}
                onBegin={() => setError("")}
                onCancel={cancel}
                labels={
                  ar
                    ? {
                        edit: "تعديل الدواء",
                        save: "حفظ الدواء",
                        cancel: "إلغاء تعديل الدواء",
                      }
                    : {
                        edit: "Edit Medicine",
                        save: "Save Medicine",
                        cancel: "Cancel Medicine Edit",
                      }
                }
              />
            </Card>
          ) : (
            <AdministrationRecordPrompt
              heading={ar ? "بيانات الدواء" : "Medicine Details"}
              title={ar ? "اختر دواءً من القائمة" : "Select a Medicine"}
              icon={Pill}
            >
              {ar
                ? "تظهر بيانات الدواء والجرعات المحددة له هنا."
                : "The medicine details and its dose presets appear here."}
            </AdministrationRecordPrompt>
          )}
        </AdministrationEditorLayout>
      </form>
    </div>
  );
}

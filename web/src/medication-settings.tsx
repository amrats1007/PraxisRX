import { useOperationFeedback } from "./operation-feedback";
import { ActionButton } from "./action-button";
import { RequiredMark } from "./required-mark";
import { fieldPlaceholder } from "./field-placeholder";
import {
  AdministrationEditorLayout,
  AdministrationSummary,
  AdministrationStatus,
  AdministrationSection,
} from "./administration-design";
import "./administration-catalogs.css";
import {
  AdministrationEnabledFilter,
  AdministrationEnabledStatus,
  AdministrationListSearch,
  AdministrationRecordList,
  AdministrationRecordPrompt,
  useAdministrationCatalogSearch,
} from "./administration-record-list";
import { FormActionControls } from "./form-action-controls";
import {
  useApplicationMutation,
  useApplicationOperation,
} from "./application-access";
import { useState, useRef, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, Pill } from "lucide-react";
import { api, type Row } from "./api";
import { Card, useApp } from "./ui";
import { FormEditButton, useFormEditMode } from "./form-edit-mode";
import { DataLockControl, useDataLock } from "./data-lock";
import "./examination-settings.css";
import "./prescription.css";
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
  const [individualDraft, setIndividualDraft] = useState<Row | null>(null);
  const saving = useRef(false),
    version = snapshot.version;
  const savedMedicine = original.find((m) => m.id === selected);
  const dataLock = useDataLock(
    savedMedicine
      ? {
          applicationId: "medications",
          resourceType: "setting-item",
          resourceId: "clinicalMasterData",
          itemKey: `medications/${savedMedicine.id}`,
        }
      : null,
  );
  const edit = useFormEditMode(
    canEdit && (version > 0 || original.length > 0),
    JSON.stringify([
      actor?.id,
      accessRevision,
      version,
      !!dataLock.state?.closed,
    ]),
  );
  const individualEdit = useFormEditMode(
    true,
    JSON.stringify([
      actor?.id,
      accessRevision,
      version,
      selected,
      !!dataLock.state?.closed,
    ]),
    undefined,
    false,
  );
  const individualEditing = individualEdit.editing && edit.locked && canEdit;
  const disabled =
      busy ||
      (edit.locked && !individualEditing) ||
      !online ||
      !applicationWritable ||
      !dataLock.writable,
    medicine = individualEditing
      ? individualDraft
      : medicines.find((m) => m.id === selected);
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
  const dirty =
    JSON.stringify(medicines) !== JSON.stringify(original) ||
    (individualEditing &&
      JSON.stringify(individualDraft) !== JSON.stringify(savedMedicine));
  const moveMedicine = (id: string, offset: number) => {
    if (disabled || individualEditing || !canEdit || list.filtering) return;
    setMedicines((all) => {
      const index = all.findIndex((m) => m.id === id),
        target = index + offset;
      if (index < 0 || target < 0 || target >= all.length) return all;
      const next = [...all];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
    setAnnouncement(
      ar
        ? "تم تغيير ترتيب الأدوية. اضغط حفظ لاعتماد الترتيب."
        : "Medicine order changed. Save to apply the order.",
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
  const update = (key: string, value: any) => {
    if (individualEditing) {
      setIndividualDraft((draft) => draft && { ...draft, [key]: value });
    } else {
      setMedicines((all) =>
        all.map((m) => (m.id === selected ? { ...m, [key]: value } : m)),
      );
    }
  };
  const updateDose = (index: number, key: string, value: any) =>
    update(
      "doses",
      (medicine?.doses || []).map((d: Row, i: number) =>
        i === index ? { ...d, [key]: value } : d,
      ),
    );
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (disabled || saving.current) return;
    const nextMedicines = individualEditing
      ? original.map((item) => (item.id === selected ? medicine! : item))
      : medicines;
    const invalid = (individualEditing ? [medicine!] : nextMedicines).find(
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
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await api<Row>(
        "/staff/settings/clinicalMasterData",
        "PUT",
        {
          version,
          value: { ...snapshot.value, medications: nextMedicines },
        },
      );
      setSnapshot({ value: result.value, version: result.version });
      setMedicines(result.value.medications || []);
      setIndividualDraft(null);
      individualEdit.end();
      edit.end();
      notify(
        individualEditing
          ? ar
            ? "تم حفظ الدواء وجرعاته"
            : "Medicine and doses saved"
          : ar
            ? "تم حفظ الأدوية والجرعات"
            : "Medicines and doses saved",
      );
      changed();
    } catch (e) {
      reportError(e);
    } finally {
      saving.current = false;
      setBusy(false);
    }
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
              selectionDisabled={busy || individualEditing}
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
                    edit.closed ||
                    individualEditing ||
                    medicines.length >= 2000
                  }
                  onClick={() => {
                    edit.begin();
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
                      disabled={
                        disabled ||
                        individualEditing ||
                        !canEdit ||
                        list.filtering
                      }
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
                disabled={disabled || !dataLock.writable}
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
                  {savedMedicine &&
                    canEdit &&
                    edit.locked &&
                    !edit.closed &&
                    !dataLock.state?.closed &&
                    (individualEditing ? (
                      <>
                        <ActionButton
                          action="save"
                          type="submit"
                          className="primary"
                          aria-label={ar ? "حفظ الدواء" : "Save Medicine"}
                          disabled={disabled}
                        >
                          {ar ? "حفظ" : "Save"}
                        </ActionButton>
                        <ActionButton
                          action="cancel"
                          type="button"
                          aria-label={
                            ar ? "إلغاء تعديل الدواء" : "Cancel Medicine Edit"
                          }
                          disabled={busy}
                          onClick={() => {
                            setIndividualDraft(null);
                            setError("");
                            setAnnouncement("");
                            individualEdit.end();
                          }}
                        >
                          {ar ? "إلغاء" : "Cancel"}
                        </ActionButton>
                      </>
                    ) : (
                      <ActionButton
                        action="edit"
                        type="button"
                        aria-label={ar ? "تعديل الدواء" : "Edit Medicine"}
                        disabled={
                          busy ||
                          !online ||
                          !applicationWritable ||
                          !dataLock.writable
                        }
                        onClick={() => {
                          setIndividualDraft(structuredClone(savedMedicine));
                          setError("");
                          individualEdit.begin();
                        }}
                      >
                        {ar ? "تعديل" : "Edit"}
                      </ActionButton>
                    ))}
                  {savedMedicine && dataLock.state?.closed && (
                    <DataLockControl
                      lock={dataLock}
                      editing={!edit.locked || individualEditing}
                      scopeLabel={label(
                        medicine,
                        ar ? "الدواء المحدد" : "Selected Medicine",
                      )}
                    />
                  )}
                  <button
                    data-action="delete"
                    type="button"
                    disabled={
                      disabled ||
                      individualEditing ||
                      (!canDelete && original.some((m) => m.id === selected))
                    }
                    onClick={() => {
                      const all = medicines.filter((m) => m.id !== selected);
                      setMedicines(all);
                      setSelected(undefined);
                    }}
                  >
                    <Trash2 size={17} />
                    {ar ? "حذف" : "Delete"}
                  </button>
                </div>
              </div>
              <fieldset
                disabled={disabled || !dataLock.writable}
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
        {!individualEditing && (
          <div className="form-actions admin-form-actions medication-form-actions">
            <div className="medication-edit-actions">
              {edit.closed || dataLock.state?.closed ? null : edit.locked ? (
                <FormEditButton
                  lang={lang}
                  disabled={busy || !online}
                  onClick={edit.begin}
                />
              ) : (
                <>
                  <ActionButton
                    action="save"
                    className="primary"
                    disabled={disabled}
                    type="submit"
                  >
                    {ar ? "حفظ" : "Save"}
                  </ActionButton>
                  {edit.saved && (
                    <ActionButton
                      action="cancel"
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setMedicines(original);
                        setSelected((id) =>
                          original.some((item) => item.id === id)
                            ? id
                            : undefined,
                        );
                        list.reset();
                        setAnnouncement("");
                        setError("");
                        edit.end();
                      }}
                    >
                      {ar ? "إلغاء" : "Cancel"}
                    </ActionButton>
                  )}
                </>
              )}
            </div>
            <FormActionControls editing={!edit.locked} saved={edit.saved} />
          </div>
        )}
      </form>
    </div>
  );
}

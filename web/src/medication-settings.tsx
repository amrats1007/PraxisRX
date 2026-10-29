import { useOperationFeedback } from "./operation-feedback";
import { ActionButton } from "./action-button";
import { RequiredMark } from "./required-mark";
import { fieldPlaceholder } from "./field-placeholder";
import {
  AdministrationEditorLayout,
  AdministrationSummary,
  AdministrationStatus,
  AdministrationToolbar,
  AdministrationSection,
} from "./administration-design";
import "./administration-catalogs.css";
import { emptyDataText } from "./i18n";
import { FormActionControls } from "./form-action-controls";
import {
  useApplicationMutation,
  useApplicationOperation,
} from "./application-access";
import { useState, useRef, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, Search, Pill } from "lucide-react";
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
  const { lang, actor, accessRevision, online, notify, changed } = useApp(),
    ar = lang === "ar";
  const applicationWritable = useApplicationMutation();
  const canAdd = useApplicationOperation("settings.create"),
    canEdit = useApplicationOperation("settings.manage"),
    canDelete = useApplicationOperation("settings.delete");
  const original: Row[] = values.clinicalMasterData?.medications || [];
  const [medicines, setMedicines] = useState<Row[]>(original),
    [selected, setSelected] = useState(original[0]?.id),
    [search, setSearch] = useState(""),
    [announcement, setAnnouncement] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError, reportError, inlineError] = useOperationFeedback();
  const saving = useRef(false),
    version = values._versions?.clinicalMasterData || 0;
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
  const disabled =
      busy ||
      edit.locked ||
      !online ||
      !applicationWritable ||
      !dataLock.writable,
    medicine = medicines.find((m) => m.id === selected);
  const mayEditMedicine = canEdit || !original.some((m) => m.id === selected);
  const label = (item: Row, fallback: string) =>
    item[ar ? "nameAr" : "nameEn"] ||
    item[ar ? "nameEn" : "nameAr"] ||
    fallback;
  const query = search.trim().toLocaleLowerCase();
  const visibleMedicines = medicines.filter((m) =>
    [m.nameAr, m.nameEn].some((name) =>
      String(name || "")
        .toLocaleLowerCase()
        .includes(query),
    ),
  );
  const totalDoses = medicines.reduce(
    (total, m) => total + (m.doses?.length || 0),
    0,
  );
  const dirty = JSON.stringify(medicines) !== JSON.stringify(original);
  const moveMedicine = (id: string, offset: number) => {
    if (disabled || !canEdit || query) return;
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
      setSearch("");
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
      await api("/staff/settings/clinicalMasterData", "PUT", {
        version,
        value: { ...values.clinicalMasterData, medications: medicines },
      });
      edit.end();
      notify(ar ? "تم حفظ الأدوية والجرعات" : "Medicines and doses saved");
      changed();
    } catch (e) {
      reportError(e);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  const labels: Record<string, [string, string]> = {
    nameAr: ["الاسم بالعربية", "Arabic name"],
    nameEn: ["الاسم بالإنجليزية", "English name"],
  };
  return (
    <Card
      title={ar ? "الأدوية والجرعات" : "Medicines and doses"}
      className="medication-settings"
    >
      <p className="muted medication-catalog-intro">
        {ar
          ? "نظّم الأدوية وجرعاتها بالترتيب الذي يناسب العيادة. يظهر الترتيب المحفوظ لجميع الأطباء في قوائم الروشتة."
          : "Organize medicines and doses in the order that suits your clinic. The saved order appears in every physician’s prescription lists."}
      </p>
      <AdministrationSummary className="medication-catalog-summary">
        <span>
          <Pill size={18} aria-hidden="true" />
          <strong>{medicines.length}</strong>
          {ar ? "دواء" : "medicines"}
        </span>
        <span>
          <strong>{medicines.filter((m) => m.enabled).length}</strong>
          {ar ? "دواء مفعّل" : "enabled medicines"}
        </span>
        <span>
          <strong>{totalDoses}</strong>
          {ar ? "جرعة" : "doses"}
        </span>
        {dirty && (
          <AdministrationStatus tone="warning">
            {ar ? "تغييرات غير محفوظة" : "Unsaved changes"}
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
          className="medication-builder"
          navigation={
            <nav
              className="medication-catalog-nav"
              aria-label={ar ? "الأدوية" : "Medicines"}
            >
              <AdministrationToolbar className="administration-catalog-navigation-toolbar">
                <label className="medication-search">
                  <Search size={18} aria-hidden="true" />
                  <input
                    type="search"
                    aria-label={ar ? "البحث في الأدوية" : "Search medicines"}
                    placeholder={
                      ar ? "ابحث باسم الدواء…" : "Search medicine names…"
                    }
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
              </AdministrationToolbar>
              <p className="muted medication-order-hint">
                {query
                  ? ar
                    ? "امسح البحث لتغيير ترتيب الأدوية في القائمة الكاملة."
                    : "Clear search to reorder the complete medicine list."
                  : ar
                    ? "استخدم الأسهم لتغيير الترتيب ثم اضغط حفظ."
                    : "Use the arrows to change the order, then save."}
              </p>
              <button
                type="button"
                className="medication-add"
                disabled={
                  busy ||
                  !online ||
                  !canAdd ||
                  !applicationWritable ||
                  edit.closed ||
                  medicines.length >= 2000
                }
                onClick={() => {
                  edit.begin();
                  setSearch("");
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
                <Plus size={17} />
                {ar ? "إضافة دواء" : "Add medicine"}
              </button>
              <div className="medication-catalog-list">
                {visibleMedicines.map((m) => {
                  const index = medicines.indexOf(m),
                    name = label(m, ar ? "دواء جديد" : "New medicine");
                  return (
                    <div
                      key={m.id}
                      className={`medication-catalog-item${m.id === selected ? " active" : ""}`}
                    >
                      <button
                        type="button"
                        className="medication-select"
                        aria-label={name}
                        aria-pressed={m.id === selected}
                        onClick={() => setSelected(m.id)}
                      >
                        <span className="medication-item-title">
                          <span className="medication-position">
                            {index + 1}
                          </span>
                          <strong dir="auto">{name}</strong>
                        </span>
                        <span className="medication-item-meta">
                          <AdministrationStatus
                            tone={m.enabled ? "success" : "neutral"}
                          >
                            {m.enabled
                              ? ar
                                ? "مفعّل"
                                : "Enabled"
                              : ar
                                ? "غير مفعّل"
                                : "Disabled"}
                          </AdministrationStatus>
                          <span>
                            {ar ? "الجرعات: " : "Doses: "}
                            {m.doses?.length || 0}
                          </span>
                        </span>
                      </button>
                      <MedicationOrderControls
                        ar={ar}
                        name={name}
                        index={index}
                        count={medicines.length}
                        disabled={disabled || !canEdit || !!query}
                        onMove={(offset) => moveMedicine(m.id, offset)}
                      />
                    </div>
                  );
                })}
                {!visibleMedicines.length && (
                  <p
                    className="empty medication-catalog-empty"
                    data-empty-state="true"
                  >
                    {query
                      ? ar
                        ? "لا توجد أدوية مطابقة للبحث."
                        : "No medicines match your search."
                      : emptyDataText(ar, "clinicalMedicationSettings")}
                  </p>
                )}
              </div>
            </nav>
          }
        >
          {medicine ? (
            <section className="examination-definition medication-definition">
              <div className="medication-definition-header">
                <div>
                  <span className="muted">
                    {ar ? "بيانات الدواء" : "Medicine details"}
                  </span>
                  <h3 dir="auto">
                    {label(medicine, ar ? "دواء جديد" : "New medicine")}
                  </h3>
                </div>
                <div className="medication-item-actions">
                  <AdministrationStatus
                    tone={medicine.enabled ? "success" : "neutral"}
                  >
                    {medicine.enabled
                      ? ar
                        ? "مفعّل"
                        : "Enabled"
                      : ar
                        ? "غير مفعّل"
                        : "Disabled"}
                  </AdministrationStatus>
                  {savedMedicine && (
                    <DataLockControl
                      lock={dataLock}
                      editing={!edit.locked}
                      scopeLabel={label(
                        medicine,
                        ar ? "الدواء المحدد" : "Selected medicine",
                      )}
                    />
                  )}
                </div>
              </div>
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
                <label className="check system-toggle">
                  <input
                    disabled={disabled || !mayEditMedicine}
                    type="checkbox"
                    checked={!!medicine.enabled}
                    onChange={(e) => update("enabled", e.target.checked)}
                  />
                  {ar ? "دواء مفعّل" : "Medicine enabled"}
                </label>
                <AdministrationSection
                  className="medication-dose-settings"
                  title={ar ? "جرعات الدواء" : "Medicine doses"}
                  description={
                    <>
                      {ar ? "الجرعات المفعّلة: " : "Enabled doses: "}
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
                          {ar ? "جرعة مفعّلة" : "Dose enabled"}
                        </label>
                        <button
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
                          {ar ? "حذف الجرعة" : "Remove dose"}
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
                    {ar ? "إضافة جرعة" : "Add dose"}
                  </button>
                  <button
                    type="button"
                    disabled={
                      disabled ||
                      (!canDelete && original.some((m) => m.id === selected))
                    }
                    onClick={() => {
                      const all = medicines.filter((m) => m.id !== selected);
                      setMedicines(all);
                      setSelected(all[0]?.id);
                    }}
                  >
                    <Trash2 size={17} />
                    {ar ? "حذف الدواء" : "Remove medicine"}
                  </button>
                </div>
              </fieldset>
            </section>
          ) : (
            <p data-empty-state="true" className="empty">
              {emptyDataText(
                ar,
                medicines.length
                  ? "clinicalMedicationSelection"
                  : "clinicalMedicationSettings",
              )}
            </p>
          )}
        </AdministrationEditorLayout>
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
                      setSelected(original[0]?.id);
                      setSearch("");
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
      </form>
    </Card>
  );
}

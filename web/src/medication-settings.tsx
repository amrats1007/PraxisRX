import {
  useApplicationMutation,
  useApplicationOperation,
} from "./application-access";
import { useState, useRef, type FormEvent } from "react";
import { Plus, Trash2, Save } from "lucide-react";
import { api, type Row } from "./api";
import { Card, useApp } from "./ui";
import { FormEditButton, useFormEditMode } from "./form-edit-mode";
import { DataLockControl, useDataLock } from "./data-lock";
import "./examination-settings.css";
import "./prescription.css";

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
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const saving = useRef(false),
    version = values._versions?.clinicalMasterData || 0;
  const edit = useFormEditMode(
    canEdit && (version > 0 || original.length > 0),
    JSON.stringify([actor?.id, accessRevision, version]),
  );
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
  const disabled = busy || edit.locked || !online || !applicationWritable,
    medicine = medicines.find((m) => m.id === selected);
  const mayEditMedicine = canEdit || !original.some((m) => m.id === selected);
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
          (d: Row) =>
            !d.nameAr?.trim() ||
            !d.nameEn?.trim() ||
            !(Number(d.amount) > 0) ||
            !d.unit?.trim() ||
            !d.schedule?.trim(),
        ),
    );
    if (invalid) {
      setSelected(invalid.id);
      setError(
        ar
          ? "أكمل أسماء الأدوية والجرعات والكمية والوحدة والتكرار."
          : "Complete medicine/dose labels, amount, unit and frequency.",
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
      setError((e as Error).message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  const labels: Record<string, [string, string]> = {
    nameAr: ["الاسم بالعربية", "Arabic name"],
    nameEn: ["الاسم بالإنجليزية", "English name"],
    amount: ["الكمية", "Amount"],
    unit: ["الوحدة", "Unit"],
    schedule: ["التكرار / المواعيد", "Frequency / schedule"],
    duration: ["المدة", "Duration"],
    instructions: ["تعليمات الجرعة", "Dose instructions"],
  };
  return (
    <Card
      title={ar ? "الأدوية والجرعات" : "Medicines and doses"}
      className="medication-settings"
    >
      <p className="muted">
        {ar
          ? "أدخل الأدوية وجرعاتها ليختار الطبيب منها عند كتابة الروشتة."
          : "Configure medicines and dose presets for the physician to select in the prescription."}
      </p>
      {error && (
        <p role="alert" className="callout">
          {error}
        </p>
      )}
      {savedMedicine && (
        <div className="medication-data-state">
          <strong>{savedMedicine[ar ? "nameAr" : "nameEn"]}</strong>
          <DataLockControl lock={dataLock} />
        </div>
      )}
      <form onSubmit={submit}>
        <div className="examination-builder">
          <nav
            className="examination-field-list"
            aria-label={ar ? "الأدوية" : "Medicines"}
          >
            {medicines.map((m) => (
              <button
                type="button"
                key={m.id}
                className={m.id === selected ? "active" : ""}
                onClick={() => setSelected(m.id)}
              >
                {m[ar ? "nameAr" : "nameEn"] ||
                  (ar ? "دواء جديد" : "New medicine")}
              </button>
            ))}
            <button
              type="button"
              disabled={busy || !online || !canAdd}
              onClick={() => {
                edit.begin();
                const m = {
                  id: crypto.randomUUID(),
                  nameAr: "",
                  nameEn: "",
                  enabled: true,
                  doses: [],
                };
                setMedicines([...medicines, m]);
                setSelected(m.id);
              }}
            >
              <Plus size={17} />
              {ar ? "إضافة دواء" : "Add medicine"}
            </button>
          </nav>
          {medicine ? (
            <fieldset
              disabled={disabled || !dataLock.writable}
              className="examination-definition"
            >
              <div className="examination-definition-grid">
                {["nameAr", "nameEn"].map((key) => (
                  <label className="field" key={key}>
                    <span>{labels[key][ar ? 0 : 1]}</span>
                    <input
                      disabled={disabled || !mayEditMedicine}
                      aria-label={labels[key][ar ? 0 : 1]}
                      value={medicine[key] || ""}
                      required
                      onChange={(e) => update(key, e.target.value)}
                    />
                  </label>
                ))}
              </div>
              <label className="check">
                <input
                  disabled={disabled || !mayEditMedicine}
                  type="checkbox"
                  checked={!!medicine.enabled}
                  onChange={(e) => update("enabled", e.target.checked)}
                />
                {ar ? "دواء مفعّل" : "Medicine enabled"}
              </label>
              <div className="medication-dose-settings">
                {(medicine.doses || []).map((dose: Row, index: number) => (
                  <section className="medication-dose-definition" key={dose.id}>
                    <h3>
                      {ar ? "جرعة " : "Dose "}
                      {index + 1}
                    </h3>
                    <div className="examination-definition-grid">
                      {Object.keys(labels).map((key) => (
                        <label className="field" key={key}>
                          <span>{labels[key][ar ? 0 : 1]}</span>
                          {key === "instructions" ? (
                            <textarea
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
                              value={dose[key] || ""}
                              onChange={(e) =>
                                updateDose(index, key, e.target.value)
                              }
                            />
                          ) : (
                            <input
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
                              type={key === "amount" ? "number" : "text"}
                              min={key === "amount" ? 0.000001 : undefined}
                              step={key === "amount" ? "any" : undefined}
                              value={dose[key] ?? ""}
                              required={
                                !["duration", "instructions"].includes(key)
                              }
                              onChange={(e) =>
                                updateDose(
                                  index,
                                  key,
                                  key === "amount"
                                    ? Number(e.target.value)
                                    : e.target.value,
                                )
                              }
                            />
                          )}
                        </label>
                      ))}
                    </div>
                    <div className="toolbar">
                      <label className="check">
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
              </div>
              <div className="toolbar">
                <button
                  type="button"
                  disabled={disabled || !canAdd}
                  onClick={() =>
                    update("doses", [
                      ...(medicine.doses || []),
                      {
                        id: crypto.randomUUID(),
                        nameAr: "",
                        nameEn: "",
                        amount: "",
                        unit: "",
                        schedule: "",
                        duration: "",
                        instructions: "",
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
          ) : (
            <p className="empty">
              {ar
                ? "أضف أول دواء ثم أضف جرعاته."
                : "Add the first medicine, then its dose presets."}
            </p>
          )}
        </div>
        <div className="form-actions">
          {edit.locked ? (
            <FormEditButton
              lang={lang}
              disabled={busy || !online}
              onClick={edit.begin}
            />
          ) : (
            <>
              <button className="primary" disabled={disabled} type="submit">
                <Save size={17} />
                {ar ? "حفظ" : "Save"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setMedicines(original);
                  setSelected(original[0]?.id);
                  setError("");
                  edit.end();
                }}
              >
                {ar ? "إلغاء" : "Cancel"}
              </button>
            </>
          )}
        </div>
      </form>
    </Card>
  );
}

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { type Row } from "./api";
import { useApp } from "./ui";

export function MedicineDosePicker({
  all,
  medicines,
  onChange,
}: {
  all: Row[];
  medicines: Row[];
  onChange: (next: Row[]) => void;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const [selected, setSelected] = useState("");
  const chosen = all.find((m) => m.id === selected),
    doses: Row[] = chosen?.doses || [];
  const label = (m: Row) =>
    m[ar ? "nameAr" : "nameEn"] || m[ar ? "nameEn" : "nameAr"] || m.name;
  const selectDose = (d: Row) => {
    if (!chosen) return;
    if (medicines.some((m) => m.medicineId === chosen.id && m.doseId === d.id))
      return;
    onChange([
      ...medicines,
      {
        medicineId: chosen.id,
        doseId: d.id,
        name: chosen.nameEn,
        nameAr: chosen.nameAr,
        nameEn: chosen.nameEn,
        doseNameAr: d.nameAr,
        doseNameEn: d.nameEn,
        amount: d.amount,
        unit: d.unit,
        schedule: d.schedule,
        duration: d.duration || "",
        instructions: d.instructions || "",
      },
    ]);
  };
  return (
    <>
      <div className="wide prescription-columns">
        <section className="prescription-list">
          <h3>{ar ? "الأدوية" : "Medicines"}</h3>
          <div className="prescription-options">
            {all.map((m) => (
              <button
                type="button"
                key={m.id}
                aria-pressed={selected === m.id}
                className={selected === m.id ? "active" : ""}
                onClick={() => setSelected(m.id)}
              >
                <strong>{label(m)}</strong>
              </button>
            ))}
            {!all.length && (
              <p className="muted">
                {ar
                  ? "لا توجد أدوية مفعّلة. أضف الأدوية وجرعاتها من إعدادات النظام."
                  : "No enabled medicines. Configure medicines and doses in system settings."}
              </p>
            )}
          </div>
        </section>
        <section className="prescription-list">
          <h3>{ar ? "الجرعات" : "Doses"}</h3>
          <div className="prescription-options">
            {!chosen ? (
              <p className="muted">
                {ar
                  ? "اختر دواء لعرض جرعاته"
                  : "Select a medicine to see its doses"}
              </p>
            ) : !doses.length ? (
              <p className="muted">
                {ar
                  ? "لا توجد جرعات مفعّلة لهذا الدواء"
                  : "No enabled doses for this medicine"}
              </p>
            ) : (
              doses.map((d) => (
                <button
                  type="button"
                  key={d.id}
                  onClick={() => selectDose(d)}
                  disabled={medicines.some(
                    (m) => m.medicineId === chosen.id && m.doseId === d.id,
                  )}
                >
                  <strong>{label(d)}</strong>
                  <span dir="auto">
                    {d.amount} {d.unit} · {d.schedule}
                  </span>
                  {d.duration && <small>{d.duration}</small>}
                  {d.instructions && <small>{d.instructions}</small>}
                </button>
              ))
            )}
          </div>
        </section>
      </div>
      <div
        className="wide prescription-selected"
        aria-label={ar ? "الأدوية المختارة" : "Selected medicines"}
      >
        {medicines.map((m, i) => (
          <div
            className="prescription-selected-row"
            key={`${m.medicineId || i}:${m.doseId || i}`}
          >
            <div>
              <strong>{label(m)}</strong>
              <p dir="auto">
                {[m.amount, m.unit, m.schedule, m.duration, m.instructions]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <button
              type="button"
              aria-label={(ar ? "حذف " : "Remove ") + label(m)}
              onClick={() => onChange(medicines.filter((_, j) => j !== i))}
            >
              <Trash2 size={18} />
            </button>
          </div>
        ))}
      </div>
    </>
  );
}

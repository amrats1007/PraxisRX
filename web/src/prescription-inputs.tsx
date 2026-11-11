import { emptyDataText } from "./i18n";
import { useState } from "react";
import { Pill, Pipette, Trash2 } from "lucide-react";
import { type Row } from "./api";
import { useApp } from "./ui";
import { medicineName, medicineDoseText } from "./prescription-labels";
import { PrescriptionRowChoice } from "./prescription-print-options";
import { PrescriptionMedicineFormatting } from "./prescription-medicine-formatting";
import { prescriptionTextStyle } from "./prescription-text-format";

export function MedicineDosePicker({
  all,
  medicines,
  onChange,
  showPrintOptions = false,
}: {
  all: Row[];
  medicines: Row[];
  onChange: (next: Row[]) => void;
  showPrintOptions?: boolean;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const [selected, setSelected] = useState("");
  const chosen = all.find((m) => m.id === selected),
    doses: Row[] = chosen?.doses || [];
  const label = (m: Row) => medicineName(m, lang);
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
          <h3 className="prescription-list-heading">
            <Pill size={18} aria-hidden="true" />
            <span>{ar ? "الأدوية" : "Medicines"}</span>
          </h3>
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
              <p data-empty-state="true" className="muted">
                {emptyDataText(ar, "clinicalMedicationCatalogue")}
              </p>
            )}
          </div>
        </section>
        <section className="prescription-list">
          <h3 className="prescription-list-heading">
            <Pipette size={18} aria-hidden="true" />
            <span>{ar ? "الجرعات" : "Doses"}</span>
          </h3>
          <div className="prescription-options">
            {!chosen ? (
              <p data-empty-state="true" className="muted">
                {ar
                  ? "اختر دواء لعرض جرعاته"
                  : "Select a medicine to see its doses"}
              </p>
            ) : !doses.length ? (
              <p data-empty-state="true" className="muted">
                {emptyDataText(ar, "clinicalMedicineDoses")}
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
                  <strong>{label(d) || "—"}</strong>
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
            <p tabIndex={0}>
              <strong
                className="prescription-medicine-name"
                style={
                  showPrintOptions
                    ? prescriptionTextStyle(m.nameFormat)
                    : undefined
                }
              >
                {label(m)}
              </strong>
              <span className="prescription-dose-separator" aria-hidden="true">
                |
              </span>
              <bdi
                className="prescription-medicine-dose"
                style={
                  showPrintOptions
                    ? prescriptionTextStyle(m.doseFormat)
                    : undefined
                }
              >
                {medicineDoseText(m, lang)}
              </bdi>
            </p>
            {showPrintOptions && (
              <PrescriptionRowChoice
                itemName={label(m)}
                value={m.rowLayout}
                withPreviousDisabled={
                  i === 0 || medicines[i - 1].rowLayout === "alone"
                }
                onChange={(rowLayout) =>
                  onChange(
                    medicines.map((medicine, index) => {
                      if (index !== i) return medicine;
                      const next = { ...medicine };
                      if (rowLayout) next.rowLayout = rowLayout;
                      else delete next.rowLayout;
                      return next;
                    }),
                  )
                }
              />
            )}
            <button
              data-action="delete"
              type="button"
              aria-label={(ar ? "حذف " : "Remove ") + label(m)}
              onClick={() => onChange(medicines.filter((_, j) => j !== i))}
            >
              <Trash2 size={18} />
            </button>
            {showPrintOptions && (
              <PrescriptionMedicineFormatting
                medicineName={label(m)}
                nameFormat={m.nameFormat}
                doseFormat={m.doseFormat}
                onChange={(target, format) =>
                  onChange(
                    medicines.map((medicine, index) => {
                      if (index !== i) return medicine;
                      const next = { ...medicine };
                      if (format) next[target] = format;
                      else delete next[target];
                      return next;
                    }),
                  )
                }
              />
            )}
          </div>
        ))}
      </div>
    </>
  );
}

import { emptyDataText } from "../shared/i18n";
import { useId, useState } from "react";
import { Pill, Pipette, Trash2 } from "lucide-react";
import { type Row } from "../shared/api";
import { useApp } from "../shared/ui";
import { medicineName, medicineDoseText } from "./prescription-labels";
import { PrescriptionRowChoice } from "./prescription-print-options";
import {
  PrescriptionFormatPanel,
  PrescriptionFormatToggle,
} from "./prescription-medicine-formatting";

function SelectedMedicineRow({
  medicine: m,
  index: i,
  medicines,
  lang,
  ar,
  showPrintOptions,
  onChange,
}: {
  medicine: Row;
  index: number;
  medicines: Row[];
  lang: string;
  ar: boolean;
  showPrintOptions: boolean;
  onChange: (next: Row[]) => void;
}) {
  const [formatOpen, setFormatOpen] = useState(false);
  const formatPanelId = useId();
  const label = medicineName(m, lang);
  const updateMedicine = (change: (next: Row) => void) =>
    onChange(
      medicines.map((medicine, index) => {
        if (index !== i) return medicine;
        const next = { ...medicine };
        change(next);
        return next;
      }),
    );
  return (
    <div className="prescription-selected-row">
      <p tabIndex={0}>
        <strong className="prescription-medicine-name">{label}</strong>
        <span className="prescription-dose-separator" aria-hidden="true">
          |
        </span>
        <bdi className="prescription-medicine-dose">
          {medicineDoseText(m, lang)}
        </bdi>
      </p>
      {showPrintOptions && (
        <PrescriptionFormatToggle
          medicineName={label}
          open={formatOpen}
          panelId={formatPanelId}
          onToggle={() => setFormatOpen((open) => !open)}
        />
      )}
      {showPrintOptions && (
        <PrescriptionRowChoice
          itemName={label}
          value={m.rowLayout}
          hideLabel
          withPreviousDisabled={
            i === 0 || medicines[i - 1].rowLayout === "alone"
          }
          onChange={(rowLayout) =>
            updateMedicine((next) => {
              if (rowLayout) next.rowLayout = rowLayout;
              else delete next.rowLayout;
            })
          }
        />
      )}
      <button
        data-action="delete"
        type="button"
        aria-label={(ar ? "حذف " : "Remove ") + label}
        onClick={() => onChange(medicines.filter((_, j) => j !== i))}
      >
        <Trash2 size={18} />
      </button>
      {showPrintOptions && (
        <PrescriptionFormatPanel
          id={formatPanelId}
          hidden={!formatOpen}
          medicineName={label}
          nameFormat={m.nameFormat}
          doseFormat={m.doseFormat}
          onChange={(target, format) =>
            updateMedicine((next) => {
              if (format) next[target] = format;
              else delete next[target];
            })
          }
        />
      )}
    </div>
  );
}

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
        aria-label={ar ? "الأدوية المختارة" : "Selected Medicines"}
      >
        {medicines.map((m, i) => (
          <SelectedMedicineRow
            key={`${m.medicineId || i}:${m.doseId || i}`}
            medicine={m}
            index={i}
            medicines={medicines}
            lang={lang}
            ar={ar}
            showPrintOptions={showPrintOptions}
            onChange={onChange}
          />
        ))}
      </div>
    </>
  );
}

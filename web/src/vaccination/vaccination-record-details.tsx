import { ClipboardList, MapPin } from "lucide-react";
import { parse, type Row } from "../shared/api";
import { examinationAnswer, examinationLabel } from "../clinical/examination-values";
import { LocalizedDateTime } from "../shared/localized-date-time";
import { fileDate } from "../patients/patient-file-date";
import { PatientRecordBody } from "../patients/patient-record-card";
import { useApp } from "../shared/ui";
import { ClinicalVaccinationDetails } from "../clinical/clinical-vaccination-details";
import "../clinical/clinical-details-modal.css";
import {
  vaccinationAgeLabel,
  vaccinationAgeUnits,
  vaccinationDoseUnitLabel,
  vaccinationLocationLabel,
  vaccinationTargetDate,
} from "./vaccination-model";

export function VaccinationRecordDetails({
  record,
  scheduleDose,
  birthDate = "",
  guardian = false,
}: {
  record: Row;
  scheduleDose?: Row;
  birthDate?: string;
  /** Guardian portal view: a trimmed dose section (vaccine, dose, target age) and administration section (type, lot). */
  guardian?: boolean;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const body = parse(record.body) || {};
  const snapshot = body.scheduleDose || {};
  const doseDetails = body.scheduleDose || scheduleDose || {};
  const answers = body.answers || {};
  const value = (id: string) => answers[id] ?? body[id];
  const name =
    snapshot[ar ? "nameAr" : "nameEn"] ||
    value("vaccineName") ||
    snapshot.nameAr ||
    snapshot.nameEn ||
    "—";
  const location = vaccinationLocationLabel(record, ar);
  const summary = (
    <section
      className="vaccination-record-summary"
      aria-label={ar ? "بيانات التطعيم" : "Vaccination Details"}
    >
      <h3>{name}</h3>
      {location !== "—" && (
        <span className="vaccination-record-location">
          <MapPin size={15} aria-hidden="true" />
          {location}
        </span>
      )}
    </section>
  );
  const dose =
    snapshot[ar ? "doseAr" : "doseEn"] ||
    value("doseLabel") ||
    doseDetails[ar ? "doseAr" : "doseEn"];
  if (guardian) {
    const hasTargetAge =
      !!doseDetails.targetAge ||
      (doseDetails.age != null && !!vaccinationAgeUnits[doseDetails.ageUnit]);
    return (
      <div className="vaccination-record-details clinical-details-content">
        {summary}
        <VaccinationRecordSection
          title={ar ? "بيانات الجرعة" : "Dose Details"}
          fields={[
            {
              id: "dose.vaccineName",
              label: ar ? "التطعيم" : "Vaccine",
              value: String(name),
            },
            {
              id: "dose.doseLabel",
              label: ar ? "الجرعة" : "Dose",
              value: String(dose || "—"),
            },
            {
              id: "dose.targetAge",
              label: ar ? "العمر المستهدف" : "Target Age",
              value: hasTargetAge
                ? vaccinationAgeLabel(doseDetails, ar, true)
                : "—",
            },
          ]}
        />
        <VaccinationRecordSection
          title={ar ? "بيانات الإعطاء" : "Administration Details"}
          fields={[
            {
              id: "vaccineType",
              label: ar ? "نوع التطعيم" : "Vaccine Type",
              value: String(value("vaccineType") || "—"),
            },
            {
              id: "lotNumber",
              label: ar ? "رقم التشغيلة" : "Lot Number",
              value: String(value("lotNumber") || "—"),
            },
          ]}
        />
      </div>
    );
  }

  const amount = value("doseAmount") ?? doseDetails.doseAmount;
  const unit = vaccinationDoseUnitLabel(
    value("doseUnit") ?? doseDetails.doseUnit,
    ar,
  );
  const hasAmount = amount !== undefined && amount !== null && amount !== "";
  const doseFields = (
    <VaccinationDoseDetails
      dose={doseDetails}
      birthDate={birthDate}
      stage={dose}
      amount={hasAmount ? `${amount}${unit ? ` ${unit}` : ""}` : "—"}
    />
  );
  if (!Array.isArray(body.fields)) {
    const legacyBody = { ...body };
    for (const key of [
      "doseLabel",
      "doseAmount",
      "administeredDate",
      "administeredAt",
      ...(hasAmount ? ["doseUnit"] : []),
    ])
      delete legacyBody[key];
    return (
      <div className="vaccination-record-details">
        {Object.keys(legacyBody).length > 0 && (
          <PatientRecordBody record={{ ...record, body: legacyBody }} />
        )}
        {doseFields}
      </div>
    );
  }
  const fields: Row[] = body.fields;
  const summaryFields = new Set([
    "vaccineName",
    "doseLabel",
    "administrationLocation",
    "notes",
    "doseAmount",
    "administeredDate",
    "administeredAt",
    ...(hasAmount ? ["doseUnit"] : []),
  ]);
  const details = fields.filter((field) => !summaryFields.has(field.id));
  const notesField = fields.find((field) => field.id === "notes");
  const notes = notesField
    ? examinationAnswer(notesField, value("notes"), ar)
    : value("notes");
  const detailsLabel = ar ? "بيانات الإعطاء" : "Administration Details";
  const notesLabel = notesField
    ? examinationLabel(notesField, ar)
    : ar
      ? "ملاحظات"
      : "Notes";
  const hasNotes = !!notes && notes !== "—";
  const administrationFields = (
    <ClinicalVaccinationDetails
      fields={details
        .map((field) => ({
          id: field.id,
          label: examinationLabel(field, ar),
          value:
            field.type === "date"
              ? fileDate(value(field.id), lang)
              : field.id === "doseUnit"
                ? vaccinationDoseUnitLabel(
                    examinationAnswer(field, value(field.id), ar),
                    ar,
                  )
                : examinationAnswer(field, value(field.id), ar),
          date: field.type === "date",
        }))
        // Notes read like any other administration field: a label above
        // a boxed value, placed last.
        .concat(
          hasNotes
            ? [
                {
                  id: "notes",
                  label: notesLabel,
                  value: String(notes),
                  date: false,
                },
              ]
            : [],
        )}
    />
  );

  return (
    <div className="vaccination-record-details">
      {summary}
      {doseFields}
      {(details.length > 0 || hasNotes) && (
        <section
          className="vaccination-record-section"
          aria-label={detailsLabel}
        >
          <h3 className="vaccination-record-section-title">
            <ClipboardList size={18} aria-hidden="true" />
            {detailsLabel}
          </h3>
          {administrationFields}
        </section>
      )}
    </div>
  );
}

export function VaccinationRecordFooter({ record }: { record: Row }) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const recorderName =
    (ar ? record.createdByName : record.createdByNameEn) ||
    record.createdByName ||
    record.createdByNameEn ||
    "—";
  return (
    <footer className="vaccination-record-footer">
      <p>
        {ar ? "إضافة/تعديل: " : "Added/Updated: "}
        <span className="vaccination-record-timestamp">
          {record.createdAt && fileDate(record.createdAt, lang) !== "—" ? (
            <LocalizedDateTime value={record.createdAt} lang={lang} />
          ) : (
            "—"
          )}
        </span>
        {ar ? "، " : ", "}
        <span className="vaccination-record-recorder">
          {ar ? "بواسطة: " : "by: "}
          <bdi dir="auto">{recorderName}</bdi>
        </span>
        {"."}
      </p>
    </footer>
  );
}

function VaccinationDoseDetails({
  dose,
  birthDate,
  stage,
  amount,
}: {
  dose: Row;
  birthDate: string;
  stage?: string;
  amount: string;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const hasTargetAge =
    !!dose.targetAge ||
    (dose.age != null && !!vaccinationAgeUnits[dose.ageUnit]);
  const title = ar ? "بيانات الجرعة" : "Dose Details";
  const fields = [
    {
      id: "doseLabel",
      label: ar ? "الجرعة / المرحلة" : "Dose / Stage",
      value: stage || "—",
    },
    {
      id: "doseAmount",
      label: ar ? "مقدار الجرعة" : "Dose Amount",
      value: amount,
    },
    {
      id: "site",
      label: ar ? "مكان الجرعة" : "Dose Site",
      value: dose.site || "—",
    },
    {
      id: "targetAge",
      label: ar ? "العمر المستهدف" : "Target Age",
      value: hasTargetAge ? vaccinationAgeLabel(dose, ar, true) : "—",
    },
    {
      id: "targetDate",
      label: ar ? "التاريخ المستهدف" : "Target Date",
      value: fileDate(vaccinationTargetDate(birthDate, dose), lang),
      date: true,
    },
    {
      id: "notes",
      label: ar ? "ملاحظات الجرعة" : "Dose Notes",
      value: dose.notes || "—",
    },
  ];
  return (
    <section className="vaccination-record-section" aria-label={title}>
      <h3 className="vaccination-record-section-title">
        <ClipboardList size={18} aria-hidden="true" />
        {title}
      </h3>
      <ClinicalVaccinationDetails
        fields={fields.map((field) => ({ ...field, id: "dose." + field.id }))}
      />
    </section>
  );
}

function VaccinationRecordSection({
  title,
  fields,
}: {
  title: string;
  fields: { id: string; label: string; value: string }[];
}) {
  return (
    <section className="vaccination-record-section" aria-label={title}>
      <h3 className="vaccination-record-section-title">
        <ClipboardList size={18} aria-hidden="true" />
        {title}
      </h3>
      <ClinicalVaccinationDetails fields={fields} />
    </section>
  );
}

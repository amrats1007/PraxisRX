import { ClipboardList, FileText, MapPin, Syringe } from "lucide-react";
import { parse, type Row } from "./api";
import { examinationAnswer, examinationLabel } from "./examination-values";
import { fileDate, fileTime } from "./patient-file-date";
import { PatientRecordBody } from "./patient-record-card";
import { useApp } from "./ui";
import { ClinicalVaccinationDetails } from "./clinical-vaccination-details";
import "./clinical-details-modal.css";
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
}: {
  record: Row;
  scheduleDose?: Row;
  birthDate?: string;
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
  const dose =
    snapshot[ar ? "doseAr" : "doseEn"] ||
    value("doseLabel") ||
    doseDetails[ar ? "doseAr" : "doseEn"];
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
        <PatientRecordBody record={{ ...record, body: legacyBody }} />
        {doseFields}
      </div>
    );
  }
  const fields: Row[] = body.fields;
  const location = vaccinationLocationLabel(record, ar);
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
  const detailsLabel = ar ? "بيانات الإعطاء" : "Administration details";
  const notesLabel = notesField
    ? examinationLabel(notesField, ar)
    : ar
      ? "ملاحظات"
      : "Notes";

  return (
    <div className="vaccination-record-details">
      <section
        className="vaccination-record-summary"
        aria-label={ar ? "بيانات التطعيم" : "Vaccination details"}
      >
        <div className="vaccination-record-identity">
          <span className="vaccination-record-icon">
            <Syringe size={18} aria-hidden="true" />
          </span>
          <h3>{name}</h3>
        </div>
        {location !== "—" && (
          <div className="vaccination-record-badges">
            <span className="vaccination-record-location">
              <MapPin size={15} aria-hidden="true" />
              {location}
            </span>
          </div>
        )}
      </section>
      {doseFields}
      {details.length > 0 && (
        <section
          className="vaccination-record-section"
          aria-label={detailsLabel}
        >
          <h3 className="vaccination-record-section-title">
            <ClipboardList size={18} aria-hidden="true" />
            {detailsLabel}
          </h3>
          <ClinicalVaccinationDetails
            fields={details.map((field) => ({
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
            }))}
          />
        </section>
      )}
      {notes && notes !== "—" && (
        <section className="vaccination-record-notes" aria-label={notesLabel}>
          <h3 className="vaccination-record-section-title">
            <FileText size={18} aria-hidden="true" />
            {notesLabel}
          </h3>
          <p className="preserve-lines" dir="auto">
            {notes}
          </p>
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
        {ar ? "إضافة/تعديل: " : "Added/updated: "}
        <span className="vaccination-record-timestamp">
          {record.createdAt && fileDate(record.createdAt, lang) !== "—" ? (
            <time dateTime={record.createdAt}>
              <bdi dir="ltr">{fileDate(record.createdAt, lang)}</bdi>{" "}
              <bdi dir="auto">{fileTime(record.createdAt, lang)}</bdi>
            </time>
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
  const title = ar ? "بيانات الجرعة" : "Dose details";
  const fields = [
    {
      id: "doseLabel",
      label: ar ? "الجرعة / المرحلة" : "Dose / stage",
      value: stage || "—",
    },
    {
      id: "doseAmount",
      label: ar ? "مقدار الجرعة" : "Dose amount",
      value: amount,
    },
    {
      id: "site",
      label: ar ? "مكان الجرعة" : "Dose site",
      value: dose.site || "—",
    },
    {
      id: "targetAge",
      label: ar ? "العمر المستهدف" : "Target age",
      value: hasTargetAge ? vaccinationAgeLabel(dose, ar, true) : "—",
    },
    {
      id: "targetDate",
      label: ar ? "التاريخ المستهدف" : "Target date",
      value: fileDate(vaccinationTargetDate(birthDate, dose), lang),
      date: true,
    },
    {
      id: "notes",
      label: ar ? "ملاحظات الجرعة" : "Dose notes",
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

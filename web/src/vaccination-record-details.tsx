import {
  Check,
  ClipboardList,
  Clock3,
  FileText,
  MapPin,
  Syringe,
} from "lucide-react";
import { parse, type Row } from "./api";
import { examinationAnswer, examinationLabel } from "./examination-values";
import { fileDate, fileDateTime } from "./patient-file-date";
import { PatientRecordBody } from "./patient-record-card";
import { useApp } from "./ui";
import {
  vaccinationDoseUnitLabel,
  vaccinationLocationLabel,
} from "./vaccination-model";

export function VaccinationRecordDetails({ record }: { record: Row }) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const body = parse(record.body) || {};
  if (!Array.isArray(body.fields)) return <PatientRecordBody record={record} />;

  const fields: Row[] = body.fields,
    answers = body.answers || {};
  const value = (id: string) => answers[id] ?? body[id];
  const snapshot = body.scheduleDose || {};
  const name =
    snapshot[ar ? "nameAr" : "nameEn"] ||
    value("vaccineName") ||
    snapshot.nameAr ||
    snapshot.nameEn ||
    "—";
  const dose = snapshot[ar ? "doseAr" : "doseEn"] || value("doseLabel");
  const amount = value("doseAmount") ?? snapshot.doseAmount;
  const unit = vaccinationDoseUnitLabel(
    value("doseUnit") ?? snapshot.doseUnit,
    ar,
  );
  const hasAmount = amount !== undefined && amount !== null && amount !== "";
  const location = vaccinationLocationLabel(record, ar);
  const summaryFields = new Set([
    "vaccineName",
    "doseLabel",
    "administrationLocation",
    "notes",
    "doseAmount",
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
            <Syringe size={24} aria-hidden="true" />
          </span>
          <h3>{name}</h3>
        </div>
        <div className="vaccination-record-badges">
          <span className="vaccination-record-status">
            <Check size={15} aria-hidden="true" />
            {ar ? "مسجّل" : "Recorded"}
          </span>
          {location !== "—" && (
            <span className="vaccination-record-location">
              <MapPin size={15} aria-hidden="true" />
              {location}
            </span>
          )}
        </div>
        {(dose || hasAmount) && (
          <dl className="vaccination-record-facts">
            {dose && (
              <div>
                <dt>{ar ? "الجرعة / المرحلة" : "Dose / stage"}</dt>
                <dd>{dose}</dd>
              </div>
            )}
            {hasAmount && (
              <div>
                <dt>{ar ? "مقدار الجرعة" : "Dose amount"}</dt>
                <dd>
                  <bdi dir="auto">
                    {String(amount)}
                    {unit ? ` ${unit}` : ""}
                  </bdi>
                </dd>
              </div>
            )}
          </dl>
        )}
      </section>
      {details.length > 0 && (
        <section
          className="vaccination-record-section"
          aria-label={detailsLabel}
        >
          <h3 className="vaccination-record-section-title">
            <ClipboardList size={18} aria-hidden="true" />
            {detailsLabel}
          </h3>
          <dl className="vaccination-record-fields">
            {details.map((field) => (
              <div
                key={field.id}
                data-field-id={field.id}
                data-field-type={field.type}
              >
                <dt>{examinationLabel(field, ar)}</dt>
                <dd>
                  <bdi dir="auto">
                    {field.type === "date"
                      ? fileDate(value(field.id))
                      : field.id === "doseUnit"
                        ? vaccinationDoseUnitLabel(
                            examinationAnswer(field, value(field.id), ar),
                            ar,
                          )
                        : examinationAnswer(field, value(field.id), ar)}
                  </bdi>
                </dd>
              </div>
            ))}
          </dl>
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
      {record.createdAt && fileDate(record.createdAt) !== "—" && (
        <p className="vaccination-record-timestamp">
          <Clock3 size={15} aria-hidden="true" />
          <span>{ar ? "تاريخ التسجيل" : "Recorded on"}</span>
          <time dateTime={record.createdAt}>
            {fileDateTime(record.createdAt, lang)}
          </time>
        </p>
      )}
    </div>
  );
}

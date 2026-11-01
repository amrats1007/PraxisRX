import { useId, useState } from "react";
import {
  CalendarDays,
  CheckCheck,
  CircleDot,
  DoorClosed,
  DoorOpen,
  FilePenLine,
  FileText,
  History,
  ListOrdered,
  LockKeyhole,
  LogIn,
  RotateCcw,
  Ruler,
  X,
} from "lucide-react";
import { parse, type Row } from "./api";
import { Attachments } from "./communication";
import { emptyValueProps } from "./empty-value";
import {
  formattedMeasurementResult,
  measurementLinkedDetails,
} from "./intake-measurements";
import { LocalizedDateTime } from "./localized-date-time";
import Modal from "./modal";
import { PatientRecordCard } from "./patient-record-card";
import { fileDate } from "./patient-file-date";
import { receptionLabel } from "./reception-model";
import { RegistrationSourceName } from "./registration-sources";
import { More, State, useApp, useResource } from "./ui";
import {
  visitTimelineActor,
  visitTimelineDetails,
  visitTimelineFieldLabel,
  visitTimelineTitle,
  type VisitTimelineEvent,
} from "./patient-visit-event-timeline-model";
import "./patient-visit-event-timeline.css";

const kindNames: Record<string, [string, string]> = {
  note: ["ملاحظة سريرية", "Clinical note"],
  diagnosis: ["التشخيص", "Diagnosis"],
  medical_examination: ["الفحص الطبي", "Medical examination"],
  treatment_plan: ["خطة العلاج", "Treatment plan"],
  prescription: ["الروشتة", "Prescription"],
  longitudinal_history: ["التاريخ المرضي", "Medical history"],
  followup: ["المتابعة", "Follow-up"],
  test_result: ["نتيجة فحص", "Test result"],
  external_test_result: ["نتيجة فحص خارجي", "External test result"],
  vaccination: ["تطعيم", "Vaccination"],
  vaccination_administration: ["إعطاء تطعيم", "Vaccination administered"],
  vaccination_history: ["تطعيم سابق", "Historical vaccination"],
  vaccination_recommendation: ["توصية بتطعيم", "Vaccination recommendation"],
};

function eventIcon(action: string) {
  if (action.includes("room_entry")) return DoorOpen;
  if (action.includes("room_exit")) return DoorClosed;
  if (action.includes("finish")) return CheckCheck;
  if (action.includes("close") || action === "workday_rollover")
    return LockKeyhole;
  if (action.includes("cancel") || action.includes("no_show")) return X;
  if (action.includes("restore")) return RotateCcw;
  if (action.includes("observations")) return Ruler;
  if (
    action.includes("queue") ||
    action.includes("position") ||
    action.includes("reorder")
  )
    return ListOrdered;
  if (action.startsWith("record.")) return FileText;
  if (action.includes("update") || action.includes("swap")) return FilePenLine;
  if (action.includes("arrive") || action.includes("registration"))
    return LogIn;
  if (
    action.startsWith("appointment.") ||
    action.startsWith("booking_request.")
  )
    return CalendarDays;
  return CircleDot;
}

function EventValue({
  value,
  field,
  clinic,
  intakeFields,
  depth = 0,
}: {
  value: unknown;
  field: string;
  clinic: Row;
  intakeFields: Row[];
  depth?: number;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const props = { clinic, intakeFields };
  if (value == null || (typeof value === "string" && !value.trim()))
    return <span {...emptyValueProps(null, lang)}>—</span>;
  const content =
    ["observations", "requirements", "intake"].includes(field) ||
    field.startsWith("observations.")
      ? parse(value)
      : value;
  if (
    content == null ||
    (typeof content === "object" && Object.keys(content).length === 0)
  )
    return <span {...emptyValueProps(null, lang)}>—</span>;
  if (
    field === "observations" &&
    typeof content === "object" &&
    !Array.isArray(content)
  ) {
    return (
      <dl className="visit-event-value-fields">
        {Object.entries(content).map(([key, raw]) => {
          const observation =
            raw && typeof raw === "object" ? (raw as Row) : { value: raw };
          const definition = intakeFields.find(
            (candidate) => candidate.key === key,
          ) || { key };
          const formatted = formattedMeasurementResult(
            definition,
            observation.value,
            observation.unit,
            lang,
          );
          const details = measurementLinkedDetails(
            definition,
            observation,
            lang,
          );
          return (
            <div key={key}>
              <dt>
                {visitTimelineFieldLabel(
                  `observations.${key}`,
                  lang,
                  intakeFields,
                ) || (ar ? "قياس" : "Measurement")}
              </dt>
              <dd>
                <bdi dir="auto">{[formatted, ...details].join(" · ")}</bdi>
              </dd>
            </div>
          );
        })}
      </dl>
    );
  }
  if (field.startsWith("observations.")) {
    const key = field.slice("observations.".length).split(".")[0];
    const definition = intakeFields.find(
      (candidate) => candidate.key === key,
    ) || { key };
    const observation =
      content && typeof content === "object"
        ? (content as Row)
        : { value: content };
    return (
      <bdi dir="auto">
        {formattedMeasurementResult(
          definition,
          observation.value,
          observation.unit,
          lang,
        )}
      </bdi>
    );
  }
  if (Array.isArray(content))
    return (
      <ul className="visit-event-value-list">
        {content.map((item, index) => (
          <li key={index}>
            <EventValue
              {...props}
              value={item}
              field={field}
              depth={depth + 1}
            />
          </li>
        ))}
      </ul>
    );
  if (typeof content === "object") {
    if (depth > 3)
      return <span>{ar ? "بيانات مسجلة" : "Recorded details"}</span>;
    const entries = Object.entries(content as Row).filter(([key]) =>
      visitTimelineFieldLabel(key, lang, intakeFields),
    );
    if (!entries.length) {
      // Legacy structured values have no guaranteed schema. Keep their readable
      // scalar values without exposing raw JSON or internal field identifiers.
      const values = Object.values(content as Row).filter((item) =>
        ["string", "number", "boolean"].includes(typeof item),
      );
      return (
        <span>
          {values.length
            ? values
                .map((item) =>
                  typeof item === "boolean"
                    ? item
                      ? ar
                        ? "نعم"
                        : "Yes"
                      : ar
                        ? "لا"
                        : "No"
                    : String(item),
                )
                .join(" · ")
            : ar
              ? "بيانات مسجلة"
              : "Recorded details"}
        </span>
      );
    }
    return (
      <dl className="visit-event-value-fields">
        {entries.map(([key, item]) => (
          <div key={key}>
            <dt>{visitTimelineFieldLabel(key, lang, intakeFields)}</dt>
            <dd>
              <EventValue
                {...props}
                field={key}
                value={item}
                depth={depth + 1}
              />
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  if (typeof content === "boolean")
    return <span>{content ? (ar ? "نعم" : "Yes") : ar ? "لا" : "No"}</span>;
  if (field === "source")
    return <RegistrationSourceName value={String(content)} />;
  if (field === "visitType")
    return (
      <span>
        {(clinic.visitTypes || []).find((type: Row) => type.id === content)?.[
          ar ? "nameAr" : "nameEn"
        ] || String(content)}
      </span>
    );
  if (["kind", "recordKind"].includes(field))
    return (
      <span>
        {kindNames[String(content)]?.[ar ? 0 : 1] ||
          (ar ? "سجل سريري" : "Clinical record")}
      </span>
    );
  if (["bookingDay", "operatingDay", "fromDay", "toDay"].includes(field))
    return <bdi dir="ltr">{fileDate(`${content}T12:00:00Z`)}</bdi>;
  if (field.endsWith("At") && Number.isFinite(Date.parse(String(content))))
    return <LocalizedDateTime value={String(content)} lang={lang} />;
  if (["priority", "status"].includes(field))
    return <span>{receptionLabel(String(content), lang)}</span>;
  if (field === "closeReason" && content === "workday_rollover")
    return <span>{ar ? "نهاية يوم العمل" : "End of the operating day"}</span>;
  const terms: Record<string, [string, string]> = {
    open: ["مفتوحة", "Open"],
    closed: ["مغلقة", "Closed"],
    direct: ["تسجيل مباشر", "Direct registration"],
    booking: ["حجز مسبق", "Booked registration"],
    cash: ["نقدي", "Cash"],
    later: ["لاحقًا", "Later"],
    transfer: ["تحويل", "Transfer"],
    wallet: ["محفظة إلكترونية", "Wallet"],
    instapay: ["إنستاباي", "InstaPay"],
    standing: ["واقف", "Standing"],
    recumbent: ["مستلقي", "Recumbent"],
  };
  return (
    <bdi dir="auto">
      {[
        "lifecycle",
        "registrationOrigin",
        "paymentMode",
        "transferType",
        "posture",
      ].includes(field)
        ? terms[String(content)]?.[ar ? 0 : 1] || String(content)
        : String(content)}
    </bdi>
  );
}

export function PatientVisitEventTimeline({
  patientId,
  visitId,
  clinic,
  intakeFields = [],
}: {
  patientId: string;
  visitId: string;
  clinic: Row;
  intakeFields?: Row[];
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const titleId = useId();
  const [recordId, setRecordId] = useState("");
  const events = useResource<VisitTimelineEvent[]>(
    `/staff/visits/${encodeURIComponent(visitId)}/timeline?patientId=${encodeURIComponent(patientId)}&limit=50`,
  );
  const record = useResource<Row>(
    recordId ? `/staff/records/${encodeURIComponent(recordId)}` : null,
  );
  return (
    <section className="visit-event-timeline" aria-labelledby={titleId}>
      <h3 id={titleId}>
        <History size={19} aria-hidden="true" />
        {ar ? "السجل الزمني للزيارة" : "Visit timeline"}
      </h3>
      <State resource={{ ...events, hasMore: false }}>
        {events.data?.length === 0 && (
          <p className="file-muted" data-empty-state="compact">
            {ar
              ? "لا توجد أحداث مسجلة لهذه الزيارة."
              : "No events are recorded for this visit."}
          </p>
        )}
        <ol className="visit-event-list">
          {(events.data || []).map((event) => {
            const Icon = eventIcon(event.action);
            const details = visitTimelineDetails(event.details);
            const kind =
              kindNames[event.details?.kind || event.details?.recordKind]?.[
                ar ? 0 : 1
              ];
            const title =
              kind && event.action.startsWith("record.")
                ? ar
                  ? `${event.action === "record.amend" ? "تعديل" : "حفظ"} ${kind}`
                  : `${kind} ${event.action === "record.amend" ? "amended" : "saved"}`
                : visitTimelineTitle(event.action, lang);
            const changes = (event.changes || []).filter((change) =>
              visitTimelineFieldLabel(change.field, lang, intakeFields),
            );
            return (
              <li
                className="visit-event-item"
                key={event.id}
                data-event-id={event.id}
                data-event-action={event.action}
              >
                <span className="visit-event-icon">
                  <Icon size={17} aria-hidden="true" />
                </span>
                <article className="visit-event-card">
                  <h4>{title}</h4>
                  <div className="visit-event-meta">
                    <LocalizedDateTime value={event.occurredAt} lang={lang} />
                    <span>
                      {ar ? "بواسطة " : "By "}
                      <bdi dir="auto">{visitTimelineActor(event, lang)}</bdi>
                    </span>
                  </div>
                  {details.length > 0 && (
                    <dl className="visit-event-details">
                      {details.map(([field, value]) => (
                        <div key={field}>
                          <dt>
                            {visitTimelineFieldLabel(field, lang, intakeFields)}
                          </dt>
                          <dd>
                            <EventValue
                              value={value}
                              field={field}
                              clinic={clinic}
                              intakeFields={intakeFields}
                            />
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  {changes.length > 0 && (
                    <div className="visit-event-changes">
                      {changes.map((change, index) => (
                        <section
                          className="visit-event-change"
                          data-change-field={change.field}
                          key={`${change.field}-${index}`}
                        >
                          <h5>
                            {visitTimelineFieldLabel(
                              change.field,
                              lang,
                              intakeFields,
                            )}
                          </h5>
                          <dl>
                            {(["before", "after"] as const).map((side) => (
                              <div key={side}>
                                <dt>
                                  {side === "before"
                                    ? ar
                                      ? "قبل التعديل"
                                      : "Before"
                                    : ar
                                      ? "بعد التعديل"
                                      : "After"}
                                </dt>
                                <dd
                                  data-change-value={side}
                                  {...emptyValueProps(change[side], lang)}
                                >
                                  <EventValue
                                    value={change[side]}
                                    field={change.field}
                                    clinic={clinic}
                                    intakeFields={intakeFields}
                                  />
                                </dd>
                              </div>
                            ))}
                          </dl>
                        </section>
                      ))}
                    </div>
                  )}
                  {event.reason && (
                    <p className="visit-event-reason">
                      <strong>{ar ? "السبب: " : "Reason: "}</strong>
                      <bdi dir="auto">{event.reason}</bdi>
                    </p>
                  )}
                  {!event.snapshotAvailable && (
                    <p className="visit-event-legacy">
                      {ar
                        ? "لم تُسجل التفاصيل الأصلية لهذا الحدث."
                        : "Original details were not recorded for this event."}
                    </p>
                  )}
                  {event.recordId && (
                    <button
                      type="button"
                      onClick={() => setRecordId(event.recordId!)}
                    >
                      <FileText size={16} aria-hidden="true" />
                      {ar ? "عرض السجل السريري" : "View clinical record"}
                    </button>
                  )}
                </article>
              </li>
            );
          })}
        </ol>
        <More
          resource={events}
          label={ar ? "تحميل أحداث أخرى" : "Load more events"}
        />
      </State>
      {recordId && (
        <Modal
          title={ar ? "السجل السريري" : "Clinical record"}
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={() => setRecordId("")}
        >
          <State resource={record}>
            {record.data && (
              <>
                <PatientRecordCard
                  record={record.data}
                  presentation="file"
                  readOnly
                />
                <Attachments
                  patientId={record.data.patientId || patientId}
                  recordId={record.data.id}
                  readOnly
                />
              </>
            )}
          </State>
        </Modal>
      )}
    </section>
  );
}

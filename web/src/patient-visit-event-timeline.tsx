import { useId, useState } from "react";
import {
  CalendarDays,
  CheckCheck,
  ChevronDown,
  CircleDot,
  DoorClosed,
  DoorOpen,
  FilePenLine,
  FileText,
  FlaskConical,
  ListOrdered,
  LockKeyhole,
  LogIn,
  Printer,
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
import {
  PatientExternalResult,
  PatientRecordBody,
} from "./patient-record-card";
import { fileDate } from "./patient-file-date";
import { investigationCategoryLabel } from "./investigation-categories";
import { receptionLabel } from "./reception-model";
import { RegistrationSourceName } from "./registration-sources";
import {
  VisitDetailBody,
  hasVisitDetail,
  type VisitDetail,
} from "./visit-detail-body";
import { visitPaymentLabel } from "./visit-payment-choice";
import { More, State, useApp, useResource } from "./ui";
import {
  visitTimelineActor,
  visitTimelineDetails,
  visitTimelineEventTitle,
  visitTimelineFieldLabel,
  visitTimelineSnapshotField,
  visitTimelineSubjectField,
  type VisitTimelineEvent,
} from "./patient-visit-event-timeline-model";
import "./patient-visit-event-timeline.css";
import "./patient-visit-details.css";
import "./clinical-details-modal.css";

const kindNames: Record<string, [string, string]> = {
  note: ["ملاحظة سريرية", "Clinical note"],
  diagnosis: ["التشخيص", "Diagnosis"],
  medical_examination: ["الفحص الطبي", "Medical Examination"],
  treatment_plan: ["خطة العلاج", "Treatment Plan"],
  prescription: ["الروشتة", "Prescription"],
  longitudinal_history: ["التاريخ المرضي", "Medical History"],
  followup: ["المتابعة", "Follow-Up"],
  test_result: ["نتيجة فحص", "Test Result"],
  external_test_result: ["نتيجة فحص خارجي", "External Test Result"],
  vaccination: ["تطعيم", "Vaccination"],
  vaccination_administration: ["إعطاء تطعيم", "Vaccination Administered"],
  vaccination_history: ["تطعيم سابق", "Historical Vaccination"],
  vaccination_recommendation: ["توصية بتطعيم", "Vaccination Recommendation"],
};

const creationActions = new Set([
  "appointment.book",
  "booking_request.approve",
  "visit.arrive",
  "record.create",
  "test.create",
]);

const updateActions = new Set([
  "appointment.update",
  "appointment.reorder",
  "appointment.swap",
  "appointment.position_shift",
  "appointment.position_assigned",
  "visit.registration",
  "visit.payment_choice",
  "visit.observations",
  "visit.queue",
  "visit.queue_reorder",
  "record.amend",
  "test.update",
]);

const testOrderStatuses: Record<string, [string, string]> = {
  ordered: ["مطلوب", "Ordered"],
  resulted: ["تم تسجيل النتيجة", "Result Recorded"],
  cancelled: ["ملغي", "Cancelled"],
};

function EventMeasurementValue({
  definition,
  observation,
}: {
  definition: Row;
  observation: Row;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const formatted = formattedMeasurementResult(
    definition,
    observation.value,
    observation.unit,
    lang,
  );
  const linked = measurementLinkedDetails(definition, observation, lang);
  const posture =
    observation.posture === "standing"
      ? ar
        ? "واقف"
        : "Standing"
      : observation.posture === "recumbent"
        ? ar
          ? "مستلقي"
          : "Recumbent"
        : observation.posture;
  return (
    <span className="visit-event-measurement">
      <bdi dir="auto">{[formatted, ...linked].join(" · ")}</bdi>
      {posture && (
        <span className="visit-event-measurement-meta">
          {ar ? "وضع القياس: " : "Height Posture: "}
          <bdi dir="auto">{posture}</bdi>
        </span>
      )}
      {observation.measuredAt &&
        fileDate(observation.measuredAt, lang) !== "—" && (
          <span className="visit-event-measurement-meta">
            {ar ? "وقت القياس: " : "Measured at: "}
            <LocalizedDateTime value={observation.measuredAt} lang={lang} />
          </span>
        )}
    </span>
  );
}

function eventIcon(action: string) {
  if (action === "record.print") return Printer;
  if (action.startsWith("test.")) return FlaskConical;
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
                <EventMeasurementValue
                  definition={definition}
                  observation={observation}
                />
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
      <EventMeasurementValue
        definition={definition}
        observation={observation}
      />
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
      return <span>{ar ? "بيانات مسجلة" : "Recorded Details"}</span>;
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
              : "Recorded Details"}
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
          (ar ? "سجل سريري" : "Clinical Record")}
      </span>
    );
  if (["bookingDay", "operatingDay", "fromDay", "toDay"].includes(field))
    return <bdi dir="ltr">{fileDate(`${content}T12:00:00Z`, lang)}</bdi>;
  if (field.endsWith("At") && Number.isFinite(Date.parse(String(content))))
    return <LocalizedDateTime value={String(content)} lang={lang} />;
  if (field === "testCategory")
    return <span>{investigationCategoryLabel(String(content), ar)}</span>;
  if (field === "testStatus")
    return (
      <span>
        {testOrderStatuses[String(content)]?.[ar ? 0 : 1] || String(content)}
      </span>
    );
  if (["priority", "status"].includes(field))
    return <span>{receptionLabel(String(content), lang)}</span>;
  if (field === "closeReason" && content === "workday_rollover")
    return <span>{ar ? "نهاية يوم العمل" : "End of the operating day"}</span>;
  const terms: Record<string, [string, string]> = {
    open: ["مفتوحة", "Open"],
    closed: ["مغلقة", "Closed"],
    direct: ["تسجيل مباشر", "Direct Registration"],
    booking: ["حجز مسبق", "Booked Registration"],
    cash: ["كاش", "Cash"],
    later: ["غير مدفوع", "Unpaid"],
    transfer: ["تحويل", "Transfer"],
    wallet: ["محفظة إلكترونية", "Electronic Wallet"],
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

function EventSnapshotTable({
  event,
  details,
  clinic,
  intakeFields,
}: {
  event: VisitTimelineEvent;
  details: [string, unknown][];
  clinic: Row;
  intakeFields: Row[];
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const tableId = useId();
  const values = new Map(details);
  const used = new Set<string>();
  const fields: VisitDetail[] = [];
  const booking =
    event.action.startsWith("appointment.") ||
    event.action === "booking_request.approve";
  const add = (field: string, label?: string) => {
    used.add(field);
    if (!values.has(field)) return;
    const raw = values.get(field);
    const title = label || visitTimelineFieldLabel(field, lang, intakeFields);
    if (!title) return;
    let value = (
      <EventValue
        value={raw}
        field={field}
        clinic={clinic}
        intakeFields={intakeFields}
      />
    );
    if (field === "status" && ar && raw === "scheduled")
      value = <span>حجز</span>;
    if (field === "paymentMode") {
      value = (
        <span>
          {visitPaymentLabel(
            {
              paymentMode: String(raw),
              transferType: String(values.get("transferType") || ""),
              paymentLabelAr: String(values.get("paymentLabelAr") || ""),
              paymentLabelEn: String(values.get("paymentLabelEn") || ""),
            },
            lang,
          )}
        </span>
      );
      used.add("transferType");
      used.add("paymentLabelAr");
      used.add("paymentLabelEn");
    }
    fields.push([title, value]);
  };
  add("visitType", ar ? "نوع الزيارة" : "Visit Type");
  add("status", ar ? "حالة الزيارة" : "Visit Status");
  add("priority", ar ? "أولوية الزيارة" : "Visit Priority");
  add("source", ar ? "المصدر" : "Source");
  if (!booking) {
    // A walk-in's visit time is its registration time, shown below.
    for (const field of ["bookingDay", "slotAt", "startAt", "endAt"])
      used.add(field);
  } else if (values.has("bookingDay")) {
    add("bookingDay", ar ? "موعد الزيارة" : "Visit Date");
    used.add("startAt");
    used.add("endAt");
  } else {
    add(
      values.has("slotAt") ? "slotAt" : "startAt",
      ar ? "موعد الزيارة" : "Visit Date",
    );
  }
  add(booking ? "bookingOrder" : "queueOrder", ar ? "الدور" : "Position");
  add(
    "createdAt",
    booking
      ? ar
        ? "وقت الحجز"
        : "Booking Time"
      : ar
        ? "وقت التسجيل"
        : "Registration Time",
  );
  add("paymentMode", ar ? "طريقة الدفع" : "Payment Method");
  add("chiefComplaint", ar ? "الشكوى" : "Complaint");
  add("notes", ar ? "ملاحظات الزيارة" : "Visit Notes");
  add("doctorNote", ar ? "ملاحظة للطبيب" : "Note to Doctor");
  for (const [field] of details) if (!used.has(field)) add(field);
  return (
    <table
      className="patient-visit-details visit-event-snapshot"
      aria-label={ar ? "بيانات الزيارة" : "Visit Details"}
    >
      <colgroup>
        <col className="visit-detail-label" />
        <col />
        <col className="visit-detail-label" />
        <col />
      </colgroup>
      <VisitDetailBody
        prefix={`${tableId}-${event.id}-snapshot`}
        groups={[fields]}
        singleColumnBelow={560}
      />
    </table>
  );
}

function EventClinicalRecord({
  recordId,
  patientId,
}: {
  recordId: string;
  patientId: string;
}) {
  const record = useResource<Row>(
    `/staff/records/${encodeURIComponent(recordId)}`,
  );
  const tab =
    (
      {
        longitudinal_history: "clinicalProfile",
        medical_examination: "medicalExamination",
        treatment_plan: "treatmentPlan",
      } as Record<string, string>
    )[record.data?.kind] ||
    record.data?.kind ||
    "";
  return (
    <div
      className={`visit-event-record clinical-details-content clinical-history-content clinical-history-details clinical-history-dialog-${tab}`}
    >
      <State resource={record}>
        {record.data && (
          <div className="clinical-history-dialog-body">
            {record.data.kind === "external_test_result" &&
            parse(record.data.body)?.externalResultId ? (
              <PatientExternalResult
                id={parse(record.data.body).externalResultId}
              />
            ) : (
              <PatientRecordBody
                record={record.data}
                compact
                separateHistoryLabels
                fullTextValues
              />
            )}
            <Attachments
              patientId={record.data.patientId || patientId}
              recordId={record.data.id}
              readOnly
              hideWhenEmpty
            />
          </div>
        )}
      </State>
    </div>
  );
}

export function PatientVisitEventTimeline({
  patientId,
  visitId,
  appointmentId,
  clinic,
  intakeFields = [],
}: {
  patientId: string;
  visitId?: string;
  appointmentId?: string;
  clinic: Row;
  intakeFields?: Row[];
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const [openedRecords, setOpenedRecords] = useState<Set<string>>(
    () => new Set(),
  );
  const targetId = appointmentId || visitId;
  const events = useResource<VisitTimelineEvent[]>(
    targetId
      ? `/staff/${appointmentId ? "appointments" : "visits"}/${encodeURIComponent(targetId)}/timeline?patientId=${encodeURIComponent(patientId)}&limit=50`
      : null,
  );
  return (
    <section
      className="visit-event-timeline"
      aria-label={ar ? "السجل الزمني للزيارة" : "Visit Timeline"}
    >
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
            const isRecord = event.action.startsWith("record.");
            const details = visitTimelineDetails(event.details).filter(
              ([field, value]) =>
                (!isRecord || !["kind", "recordKind"].includes(field)) &&
                visitTimelineSnapshotField(event, field) &&
                hasVisitDetail(value) &&
                (typeof value !== "object" ||
                  (value !== null && Object.keys(value).length > 0)),
            );
            const kind =
              kindNames[event.details?.kind || event.details?.recordKind]?.[
                ar ? 0 : 1
              ];
            const verb = (
              {
                "record.amend": ["تعديل", "amended"],
                "record.print": ["طباعة", "printed"],
              } as Record<string, [string, string]>
            )[event.action] || ["حفظ", "saved"];
            const title =
              kind && event.action.startsWith("record.")
                ? ar
                  ? `${verb[0]} ${kind}`
                  : `${kind} ${verb[1]}`
                : visitTimelineEventTitle(event, lang);
            const changes = (event.changes || []).filter(
              (change) =>
                (!isRecord || !["kind", "recordKind"].includes(change.field)) &&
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
                <details
                  className="visit-event-card"
                  onToggle={(toggle) => {
                    if (toggle.currentTarget.open && event.recordId)
                      setOpenedRecords((previous) =>
                        previous.has(event.id)
                          ? previous
                          : new Set([...previous, event.id]),
                      );
                  }}
                >
                  <summary className="visit-event-summary">
                    <span className="visit-event-summary-content">
                      <h4>{title}</h4>
                      <span className="visit-event-meta">
                        {creationActions.has(event.action)
                          ? ar
                            ? "إضافة/تعديل: "
                            : "Added/Updated: "
                          : updateActions.has(event.action)
                            ? ar
                              ? "تعديل: "
                              : "Updated: "
                            : ar
                              ? "الوقت: "
                              : "Time: "}
                        <LocalizedDateTime
                          value={event.occurredAt}
                          lang={lang}
                        />
                        {ar ? "، بواسطة: " : ", by: "}
                        <bdi dir="auto">{visitTimelineActor(event, lang)}</bdi>.
                      </span>
                    </span>
                    <ChevronDown
                      className="visit-event-chevron"
                      size={18}
                      aria-hidden="true"
                    />
                  </summary>
                  <div className="visit-event-content">
                    {details.length > 0 && (
                      <EventSnapshotTable
                        event={event}
                        details={details}
                        clinic={clinic}
                        intakeFields={intakeFields}
                      />
                    )}
                    {changes.length > 0 && (
                      <div className="visit-event-changes">
                        {changes.map((change, index) => (
                          <section
                            className="visit-event-change"
                            data-change-field={change.field}
                            key={`${change.field}-${index}`}
                            aria-label={visitTimelineFieldLabel(
                              change.field,
                              lang,
                              intakeFields,
                            )}
                          >
                            {/* The step title already names its subject. */}
                            {change.field !==
                              visitTimelineSubjectField(event) && (
                              <h5>
                                {visitTimelineFieldLabel(
                                  change.field,
                                  lang,
                                  intakeFields,
                                )}
                              </h5>
                            )}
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
                                    {change[`${side}Payment`] ? (
                                      <bdi dir="auto">
                                        {visitPaymentLabel(
                                          change[`${side}Payment`]!,
                                          lang,
                                        )}
                                      </bdi>
                                    ) : (
                                      <EventValue
                                        value={change[side]}
                                        field={change.field}
                                        clinic={clinic}
                                        intakeFields={intakeFields}
                                      />
                                    )}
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
                    {event.recordId && openedRecords.has(event.id) && (
                      <EventClinicalRecord
                        key={event.recordId}
                        recordId={event.recordId}
                        patientId={patientId}
                      />
                    )}
                    {event.snapshotAvailable &&
                      !details.length &&
                      !changes.length &&
                      !event.reason &&
                      !event.recordId && (
                        <p className="visit-event-legacy">
                          {ar
                            ? "لا توجد تفاصيل إضافية لهذا الحدث."
                            : "No additional details for this event."}
                        </p>
                      )}
                  </div>
                </details>
              </li>
            );
          })}
        </ol>
        <More
          resource={events}
          label={ar ? "تحميل أحداث أخرى" : "Load More Events"}
        />
      </State>
    </section>
  );
}

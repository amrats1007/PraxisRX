import { fileDate } from "../patients/patient-file-date";
import { NumericDateInput } from "../shared/numeric-date-input";
import { useOperationNotice } from "../shared/operation-feedback";
import { emptyDataText } from "../shared/i18n";
import { useState } from "react";
import { PatientName } from "../patients/patient-name";
import type { Row } from "../shared/api";
import { Badge, State, date, useApp, useResource } from "../shared/ui";
import {
  receptionCapabilities,
  receptionLabel,
  type BookingRequest,
} from "../reception/reception-model";
import { RegistrationDialog } from "../registration/registration-dialog";
import "../reception/reception-apps.css";
export function BookingReview({ clinic }: { clinic: Row }) {
  const { actor, lang, receptionAccessPending } = useApp(),
    ar = lang === "ar",
    c = receptionCapabilities(actor),
    canReadRequests = c.review || c.bookingDelete;
  const [status, setStatus] = useState("pending"),
    [selectedDay, setDay] = useState(""),
    [selected, setSelected] = useState<BookingRequest | null>(null),
    setNotice = useOperationNotice();
  const requests = useResource<BookingRequest[]>(
    canReadRequests && !receptionAccessPending
      ? `/staff/booking-requests?status=${status}&limit=25${selectedDay ? "&day=" + selectedDay : ""}`
      : null,
  );
  if (!canReadRequests || actor?.mustChangePassword)
    return (
      <p className="callout" role="status">
        {ar
          ? "يلزم إذن مراجعة طلبات الحجز"
          : "Booking-request review access is required"}
      </p>
    );
  return (
    <section className="booking-review reception-app-panel">
      <div className="toolbar">
        <label className="field">
          <span>{ar ? "حالة الطلب" : "Request Status"}</span>
          <select
            aria-label={ar ? "حالة الطلب" : "Request Status"}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            {[
              "pending",
              "all",
              "approved",
              "rejected",
              "cancelled",
              "expired",
            ].map((value) => (
              <option key={value} value={value}>
                {receptionLabel(value, lang)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{ar ? "تاريخ الوقت المطلوب" : "Requested Date"}</span>
          <NumericDateInput
            aria-label={ar ? "تاريخ الوقت المطلوب" : "Requested Date"}
            value={selectedDay}
            onValue={(value) => setDay(value)}
          />
        </label>
        <button onClick={() => requests.reload()}>
          {ar ? "تحديث الطلبات" : "Refresh Requests"}
        </button>
      </div>

      <p className="callout">
        {ar
          ? "الطلب المنتظر لا يحجز الوقت أو السعة. يتأكد الموعد عند موافقة الاستقبال فقط."
          : "Pending requests reserve neither time nor capacity. Reception approval confirms the appointment."}
      </p>
      <State resource={requests}>
        <div className="reception-app-rows">
          {(requests.data || []).map((request) => (
            <article className="reception-app-row" key={request.id}>
              <strong>
                <PatientName>{request.patientName}</PatientName> ·{" "}
                {ar ? "طلب حجز" : "Booking Request"}
              </strong>
              <small>
                {request.dayOnly ? (
                  <bdi>{fileDate(request.startAt, lang)}</bdi>
                ) : (
                  date(request.startAt, lang)
                )}{" "}
                ·{" "}
                {(clinic.visitTypes || []).find(
                  (type: Row) => type.id === request.visitType,
                )?.[ar ? "nameAr" : "nameEn"] || request.visitType}
              </small>
              <small>
                {ar ? "ولي الأمر: " : "Guardian: "}
                {request.guardianName}
              </small>
              <div
                className="reception-app-status"
                data-status={request.effectiveStatus}
              >
                <Badge status={request.effectiveStatus}>
                  {receptionLabel(request.effectiveStatus, lang)}
                </Badge>
              </div>
              <div className="row-actions">
                <button
                  disabled={receptionAccessPending}
                  onClick={() => {
                    setNotice("");
                    setSelected(request);
                  }}
                >
                  {ar
                    ? c.booking
                      ? "مراجعة واعتماد الحجز"
                      : "مراجعة الطلب"
                    : c.booking
                      ? "Review and Approve Booking"
                      : "Review Request"}
                </button>
              </div>
            </article>
          ))}
          {requests.data?.length === 0 && (
            <p data-empty-state="true" className="reception-app-empty">
              {emptyDataText(
                ar,
                selectedDay || !["pending", "all"].includes(status)
                  ? "receptionBookingRequestMatches"
                  : status === "pending"
                    ? "receptionPendingBookingRequests"
                    : "receptionBookingRequests",
              )}
            </p>
          )}
        </div>
      </State>
      {selected && !receptionAccessPending && (
        <RegistrationDialog
          clinic={clinic}
          bookingRequest={selected}
          initialMode="booking"
          onClose={() => setSelected(null)}
          onSaved={() => {
            setNotice(ar ? "تم تأكيد الحجز" : "Booking confirmed");
            setSelected(null);
            requests.reload();
          }}
        />
      )}
    </section>
  );
}

import { useState } from "react";
import type { Row } from "./api";
import { Card, State, Rows, date, useApp, useResource } from "./ui";
import {
  receptionCapabilities,
  receptionLabel,
  type BookingRequest,
} from "./reception-model";
import { RegistrationDialog } from "./registration-dialog";
export function BookingReview({ clinic }: { clinic: Row }) {
  const { actor, lang, receptionAccessPending } = useApp(),
    ar = lang === "ar",
    c = receptionCapabilities(actor);
  const [status, setStatus] = useState("pending"),
    [selectedDay, setDay] = useState(""),
    [selected, setSelected] = useState<BookingRequest | null>(null),
    [notice, setNotice] = useState("");
  const requests = useResource<BookingRequest[]>(
    c.review && !receptionAccessPending
      ? `/staff/booking-requests?status=${status}&limit=25${selectedDay ? "&day=" + selectedDay : ""}`
      : null,
  );
  if (!c.review || actor?.mustChangePassword)
    return (
      <p role="status">
        {ar
          ? "يلزم إذن مراجعة طلبات الحجز"
          : "Booking-request review access is required"}
      </p>
    );
  return (
    <div className="booking-review">
      <div className="toolbar">
        <label className="field">
          <span>{ar ? "حالة الطلب" : "Request status"}</span>
          <select
            aria-label={ar ? "حالة الطلب" : "Request status"}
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
          <span>{ar ? "تاريخ الوقت المطلوب" : "Requested date"}</span>
          <input
            type="date"
            aria-label={ar ? "تاريخ الوقت المطلوب" : "Requested date"}
            value={selectedDay}
            onChange={(e) => setDay(e.target.value)}
          />
        </label>
        <button onClick={() => requests.reload()}>
          {ar ? "تحديث الطلبات" : "Refresh requests"}
        </button>
      </div>
      {notice && <p role="status">{notice}</p>}
      <Card
        title={ar ? "طلبات بوابة أولياء الأمور" : "Guardian portal requests"}
      >
        <p className="callout">
          {ar
            ? "الطلب المنتظر لا يحجز الوقت أو السعة. يتأكد الموعد عند موافقة الاستقبال فقط."
            : "Pending requests reserve neither time nor capacity. Reception approval confirms the appointment."}
        </p>
        <State resource={requests}>
          <Rows
            rows={requests.data || []}
            columns={[
              { key: "patientName", title: ar ? "الطفل" : "Child" },
              { key: "guardianName", title: ar ? "ولي الأمر" : "Guardian" },
              {
                key: "startAt",
                title: ar ? "الوقت المطلوب" : "Requested time",
                render: (r) => date(r.startAt, lang),
              },
              {
                key: "effectiveStatus",
                title: ar ? "الحالة" : "Status",
                render: (r) => receptionLabel(r.effectiveStatus, lang),
              },
              {
                key: "actions",
                title: ar ? "المراجعة" : "Review",
                render: (r) => (
                  <button
                    disabled={receptionAccessPending}
                    onClick={() => {
                      setNotice("");
                      setSelected(r as BookingRequest);
                    }}
                  >
                    {ar ? "مراجعة الطلب" : "Review request"}
                  </button>
                ),
              },
            ]}
          />
        </State>
      </Card>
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
    </div>
  );
}

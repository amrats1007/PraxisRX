import { useRef } from "react";
import {
  CalendarDays,
  ClipboardList,
  Clock3,
  Folder,
  ListOrdered,
  LockKeyhole,
} from "lucide-react";
import type { Row } from "./api";
import { Badge, More, State, useApp, useResource } from "./ui";
import { emptyDataText } from "./i18n";
import { AppointmentSchedule } from "./appointment-schedule";
import { fileDateTime } from "./patient-file-date";
import { ReceptionPill } from "./reception-record";
import { receptionLabel } from "./reception-model";

export function MergeLinkedVisits({
  sourceId,
  targetId,
  active,
}: {
  sourceId: string;
  targetId: string;
  active: boolean;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const visits = useResource<Row[]>(
    active
      ? `/staff/patients/${encodeURIComponent(sourceId)}/merge-visits?targetId=${encodeURIComponent(targetId)}&limit=25`
      : null,
  );
  const lastRows = useRef<Row[]>([]);
  if (visits.data) lastRows.current = visits.data;
  const rows = visits.data || lastRows.current;
  return (
    <section
      className="merge-linked-visits merge-card"
      aria-labelledby="merge-linked-visits-title"
    >
      <header className="merge-section-heading">
        <div>
          <h2 id="merge-linked-visits-title">
            {ar ? "الزيارات المرتبطة بالملفين" : "Visits linked to both files"}
          </h2>
          <p>
            {ar
              ? "الحجوزات والزيارات المسجلة، مع حفظ مرجع كل ملف أصلي"
              : "Bookings and registered visits, retaining each original file reference"}
          </p>
        </div>
      </header>
      {active && <State resource={{ ...visits, hasMore: false }}>{null}</State>}
      {active && !visits.loading && !visits.error && !rows.length && (
        <div data-empty-state="true" className="merge-visits-empty">
          {emptyDataText(ar, "patientMergeVisits")}
        </div>
      )}
      <div className="merge-visit-list">
        {rows.map((row) => {
          const booking = row.kind === "booking",
            closed = row.lifecycle === "closed";
          return (
            <article
              key={`${row.kind}:${row.id}`}
              className="merge-visit-card"
              data-linked-id={row.id}
              data-kind={row.kind}
              data-side={row.side}
            >
              <header>
                <div className="merge-visit-title">
                  <h3>
                    {row[ar ? "visitTypeNameAr" : "visitTypeNameEn"] ||
                      row[ar ? "visitTypeNameEn" : "visitTypeNameAr"] ||
                      row.visitType ||
                      "—"}
                  </h3>
                  <span className="merge-visit-kind">
                    {booking
                      ? ar
                        ? "حجز زيارة"
                        : "Visit booking"
                      : ar
                        ? "زيارة مسجلة"
                        : "Registered visit"}
                  </span>
                </div>
                <Badge status={row.status}>
                  {receptionLabel(row.status, lang)}
                </Badge>
              </header>
              <div className="merge-visit-badges">
                <ReceptionPill
                  Icon={Folder}
                  tone={row.side === "source" ? "blue" : "teal"}
                  title={ar ? "رقم الملف الأصلي" : "Original file number"}
                >
                  {row.side === "source"
                    ? ar
                      ? "المصدر"
                      : "Source"
                    : ar
                      ? "المرجع"
                      : "Reference"}
                  {" · "}
                  <bdi dir="ltr">{row.patientNumber || "—"}</bdi>
                </ReceptionPill>
                {!booking && (
                  <ReceptionPill
                    Icon={closed ? LockKeyhole : ClipboardList}
                    tone={closed ? "neutral" : "teal"}
                  >
                    {closed
                      ? ar
                        ? "زيارة مغلقة"
                        : "Closed visit"
                      : ar
                        ? "زيارة مفتوحة"
                        : "Open visit"}
                  </ReceptionPill>
                )}
                {row.priority && (
                  <ReceptionPill
                    tone={row.priority === "urgent" ? "warning" : "neutral"}
                  >
                    {receptionLabel(row.priority, lang)}
                  </ReceptionPill>
                )}
              </div>
              <dl className="merge-visit-details">
                {booking || row.bookingDay || row.appointmentStartAt ? (
                  <div>
                    <dt>
                      <CalendarDays size={15} aria-hidden="true" />
                      {ar ? "الحجز" : "Booking"}
                    </dt>
                    <dd>
                      <AppointmentSchedule
                        appointment={{
                          bookingDay: row.bookingDay,
                          bookingOrder: row.bookingOrder,
                          startAt: row.appointmentStartAt || row.slotAt,
                        }}
                        lang={lang}
                      />
                    </dd>
                  </div>
                ) : null}
                {!booking && row.arrivedAt && (
                  <div>
                    <dt>
                      <Clock3 size={15} aria-hidden="true" />
                      {ar ? "الحضور" : "Arrival"}
                    </dt>
                    <dd>
                      <time dateTime={row.arrivedAt}>
                        {fileDateTime(row.arrivedAt, lang)}
                      </time>
                    </dd>
                  </div>
                )}
                {row.queueOrder > 0 && (
                  <div>
                    <dt>
                      <ListOrdered size={15} aria-hidden="true" />
                      {ar ? "دور الزيارة" : "Visit position"}
                    </dt>
                    <dd>
                      <bdi dir="ltr">{row.queueOrder}</bdi>
                    </dd>
                  </div>
                )}
              </dl>
            </article>
          );
        })}
      </div>
      {active && (
        <More
          resource={visits}
          label={ar ? "تحميل زيارات أخرى" : "Load more visits"}
        />
      )}
    </section>
  );
}

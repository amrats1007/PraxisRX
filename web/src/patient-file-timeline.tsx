import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { CalendarDays, ExternalLink } from "lucide-react";
import type { Row } from "./api";
import { State, useApp, useResource } from "./ui";
import { PatientFileEmpty, PatientFilePanel } from "./patient-file-panel";
import { PatientAppointmentDetails } from "./patient-appointment-details";
import { receptionCapabilities } from "./reception-model";
import { hasPermission } from "./workspace-model";
import { ReceptionPagination } from "./reception-pagination";
import {
  PatientVisitDetails,
  usePatientVisitDetails,
} from "./patient-visit-details";

export function PatientFileTimeline({
  patientId,
  clinic,
  onVisit,
  onFilterChange,
}: {
  patientId: string;
  clinic: Row;
  onVisit?: (visit: Row) => void;
  onFilterChange?: () => void;
}) {
  const { actor, lang, receptionAccessPending, accessRevision } = useApp();
  const [filter, setFilter] = useState<"all" | "visit" | "appointment">("all");
  const ar = lang === "ar",
    access = receptionCapabilities(actor);
  const canReadVisits =
    access.clinicalRead || hasPermission(actor, "visits.read");
  const canFilter = canReadVisits && access.booking;
  const activeFilter = canFilter ? filter : "all";
  const pageSize = 10;
  const identity = JSON.stringify([patientId, activeFilter, accessRevision]);
  const countsIdentity = JSON.stringify([patientId, accessRevision]);
  const [position, setPosition] = useState({ identity: "", page: 1 });
  const [lastCounts, setLastCounts] = useState<{
    identity: string;
    value: Row;
  } | null>(null);
  const page = position.identity === identity ? position.page : 1;
  const allowed = !receptionAccessPending && (canReadVisits || access.booking);
  const timeline = useResource<Row>(
    allowed
      ? `/staff/patient-visit-history?patientId=${encodeURIComponent(patientId)}&kind=${activeFilter}&limit=${pageSize}&offset=${(page - 1) * pageSize}`
      : null,
  );
  // Keep the committed, read-only page visible while a filter or page loads.
  // Patient/access changes must never reuse another identity's records.
  const previous = useRef<{
    identity: string;
    data: Row;
    more: boolean;
  } | null>(null);
  const retained =
    allowed &&
    timeline.loading &&
    !timeline.error &&
    previous.current?.identity === countsIdentity
      ? previous.current
      : null;
  const data = timeline.data || retained?.data;
  const displayed: Row[] = data?.items || [];
  // Stable booking props let unchanged detail tables skip layout measurement.
  const linkedBookings = useMemo(
    () =>
      new Map(
        displayed.map((row) => [
          row,
          row.appointmentId
            ? {
                bookingDay: row.bookingDay,
                bookingOrder: row.bookingOrder,
                startAt: row.bookingStartAt,
                status: row.bookingStatus,
              }
            : undefined,
        ]),
      ),
    [data?.items],
  );
  const details = usePatientVisitDetails(
    displayed.filter((row) => row.kind === "visit"),
  );
  const loading = timeline.loading || details.loading;
  useLayoutEffect(() => {
    if (
      !allowed ||
      timeline.error ||
      previous.current?.identity !== countsIdentity
    )
      previous.current = null;
    if (allowed && timeline.data && !loading && !timeline.error)
      previous.current = {
        identity: countsIdentity,
        data: timeline.data,
        more: timeline.hasMore,
      };
  }, [
    allowed,
    countsIdentity,
    timeline.data,
    timeline.hasMore,
    timeline.error,
    loading,
  ]);
  const counts =
    timeline.data?.counts ||
    (lastCounts?.identity === countsIdentity ? lastCounts.value : null);
  const list = useRef<HTMLDivElement>(null);
  const scrollOnLoad = useRef(false);
  useEffect(() => {
    if (timeline.data?.counts)
      setLastCounts({ identity: countsIdentity, value: timeline.data.counts });
    if (!timeline.data || timeline.fetching || timeline.error) return;
    const lastPage = Math.max(
      1,
      Math.ceil(Number(timeline.data.counts?.[activeFilter] || 0) / pageSize),
    );
    if (page > lastPage) {
      setPosition({ identity, page: lastPage });
      return;
    }
    if (scrollOnLoad.current) {
      scrollOnLoad.current = false;
      list.current?.scrollIntoView({ block: "start", behavior: "instant" });
    }
  }, [
    timeline.data,
    timeline.fetching,
    timeline.error,
    countsIdentity,
    identity,
    page,
    activeFilter,
  ]);
  const changePage = (next: number) => {
    if (timeline.fetching || timeline.error || next < 1 || next === page)
      return;
    scrollOnLoad.current = true;
    setPosition({ identity, page: next });
  };
  const filters = [
    { id: "all", label: ar ? "الكل" : "All", count: counts?.all },
    {
      id: "visit",
      label: ar ? "الزيارات المسجلة" : "Registered visits",
      count: counts?.visit,
    },
    {
      id: "appointment",
      label: ar ? "الزيارات المحجوزة" : "Booked visits",
      count: counts?.appointment,
    },
  ] as const;
  return (
    <PatientFilePanel
      className="file-timeline-panel"
      title={ar ? "زيارات المريض" : "Patient visits"}
      icon={CalendarDays}
      aside={
        canFilter && (
          <div
            className="file-timeline-filters"
            role="group"
            aria-label={
              ar ? "تصفية السجلات المعروضة" : "Filter displayed records"
            }
          >
            {filters.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-label={item.label}
                aria-pressed={activeFilter === item.id}
                onClick={() => {
                  if (activeFilter !== item.id) {
                    onFilterChange?.();
                    scrollOnLoad.current = false;
                    setFilter(item.id);
                  }
                }}
              >
                {item.label}
                <span aria-hidden="true">{item.count ?? "—"}</span>
              </button>
            ))}
          </div>
        )
      }
    >
      <div
        className="file-timeline-content"
        aria-busy={loading || timeline.fetching}
      >
        <State
          resource={{
            ...timeline,
            loading: loading && !retained,
            hasMore: false,
          }}
        >
          {!displayed.length && Number(counts?.[activeFilter] || 0) === 0 && (
            <PatientFileEmpty>
              {activeFilter === "visit"
                ? ar
                  ? "لا توجد زيارات مسجلة للمريض"
                  : "No registered visits for this patient"
                : activeFilter === "appointment"
                  ? ar
                    ? "لا توجد زيارات محجوزة للمريض"
                    : "No booked visits for this patient"
                  : ar
                    ? "لا توجد زيارات أو حجوزات مسجلة للمريض"
                    : "No registered visits or bookings for this patient"}
            </PatientFileEmpty>
          )}
          <div className="file-timeline" ref={list}>
            {displayed.map((row, index) => (
              <Fragment key={`${row.kind}:${row.id}`}>
                {index > 0 && <hr className="file-timeline-visit-separator" />}
                <article
                  className="file-timeline-entry"
                  data-kind={row.kind}
                  data-visit-id={row.kind === "visit" ? row.id : undefined}
                  data-appointment-id={
                    row.kind === "appointment" ? row.id : undefined
                  }
                >
                  {row.kind === "visit" ? (
                    <PatientVisitDetails
                      visit={row}
                      clinic={clinic}
                      {...details}
                      booking={linkedBookings.get(row)}
                    />
                  ) : (
                    <PatientAppointmentDetails
                      appointment={row}
                      clinic={clinic}
                    />
                  )}
                  {row.kind === "visit" && onVisit && (
                    <button type="button" onClick={() => onVisit(row)}>
                      <ExternalLink size={16} aria-hidden="true" />
                      {ar ? "تفاصيل الزيارة" : "Visit details"}
                    </button>
                  )}
                </article>
              </Fragment>
            ))}
          </div>
          <ReceptionPagination
            page={page}
            hasPrevious={page > 1}
            hasMore={retained?.more ?? timeline.hasMore}
            loading={loading || timeline.fetching}
            onPrevious={() => changePage(page - 1)}
            onNext={() => timeline.hasMore && changePage(page + 1)}
          />
        </State>
      </div>
    </PatientFilePanel>
  );
}

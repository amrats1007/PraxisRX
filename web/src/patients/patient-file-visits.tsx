import { emptyDataText } from "../shared/i18n";
import { useEffect, useState } from "react";
import {
  Building2,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Stethoscope,
  TriangleAlert,
} from "lucide-react";
import type { Row } from "../shared/api";
import { State, useApp, useResource } from "../shared/ui";
import { useRegistrationSources } from "../registration/registration-sources";
import { ReceptionPagination } from "../reception/reception-pagination";
import { fileDate, fileDateTime } from "./patient-file-date";
import { receptionLabel } from "../reception/reception-model";
import { visitDateValue } from "../visits/visit-date";
import { hasPermission } from "../workspaces/workspace-model";
import { PatientVisitEventTimeline } from "./patient-visit-event-timeline";
import {
  ResourceLoadingBoundary,
  useResourceLoading,
} from "../shared/resource-loading-boundary";

type VisitTarget = {
  patientId: string;
  visitId?: string;
  appointmentId?: string;
  row?: Row;
};
const visitTargetKey = (target: VisitTarget | null) =>
  target
    ? JSON.stringify([
        target.patientId,
        target.visitId || "",
        target.appointmentId || "",
      ])
    : "";

export function fileVisitDate(visit: Row, lang: string) {
  return fileDate(visitDateValue(visit), lang);
}

function fileVisitDescription(visit: Row, clinic: Row, lang: string) {
  const ar = lang === "ar";
  const booking = visit.kind === "appointment";
  const type = (clinic.visitTypes || []).find(
    (row: Row) => row.id === visit.visitType,
  );
  const typeName =
    type?.[ar ? "nameAr" : "nameEn"] || type?.nameAr || type?.nameEn;
  const order = booking
    ? visit.bookingOrder
    : (visit.queueOrder ?? visit.bookingOrder);
  const stamp = booking ? visit.createdAt : visit.arrivedAt || visit.createdAt;
  return [
    booking ? (ar ? "حجز" : "Booking") : ar ? "زيارة" : "Visit",
    typeName,
    visit.status && receptionLabel(visit.status, lang),
    visit.lifecycle === "closed" && (ar ? "مغلقة" : "Closed"),
    order != null && `${ar ? "الدور" : "Position"}: ${order}`,
    fileDate(stamp, lang) !== "—" &&
      `${booking ? (ar ? "وقت الحجز" : "Booked at") : ar ? "وقت الحضور" : "Arrived at"}: ${fileDateTime(stamp, lang)}`,
  ]
    .filter((part) => part !== false && part != null && part !== "")
    .join(" · ");
}

function visitTypeName(visit: Row, clinic: Row, ar: boolean) {
  const type = (clinic.visitTypes || []).find(
    (row: Row) => row.id === visit.visitType,
  );
  return (
    type?.[ar ? "nameAr" : "nameEn"] ||
    type?.nameAr ||
    type?.nameEn ||
    visit[ar ? "visitTypeNameAr" : "visitTypeNameEn"] ||
    visit.visitTypeNameAr ||
    visit.visitTypeNameEn ||
    ""
  );
}

export function PatientFileVisits({
  patientId,
  selectedVisitId,
  selectedAppointmentId,
  clinic,
  onVisit,
}: {
  patientId: string;
  selectedVisitId?: string;
  selectedAppointmentId?: string;
  clinic: Row;
  onVisit: (visit: Row) => void;
}) {
  const { actor, lang, receptionAccessPending, accessRevision, online } =
    useApp();
  const ar = lang === "ar";
  const sources = useRegistrationSources();
  const allowed =
    hasPermission(actor, "clinical.read") && !receptionAccessPending;
  const visits = useResource<Row>(
    allowed
      ? `/staff/patient-visit-history?patientId=${encodeURIComponent(patientId)}&kind=all&context=clinical&limit=10`
      : null,
    "page",
  );
  const items: Row[] = visits.data?.items || [];
  const listed = selectedVisitId
    ? items.find((v) => v.kind === "visit" && v.id === selectedVisitId)
    : selectedAppointmentId
      ? items.find(
          (v) =>
            v.kind === "visit" && v.appointmentId === selectedAppointmentId,
        ) ||
        items.find(
          (v) => v.kind === "appointment" && v.id === selectedAppointmentId,
        )
      : undefined;
  const exact = useResource<Row[]>(
    allowed && selectedVisitId && !listed
      ? `/staff/visits?id=${encodeURIComponent(selectedVisitId)}`
      : null,
  );
  const exactBooking = useResource<Row>(
    allowed && selectedAppointmentId && !listed
      ? `/staff/patient-visit-history?patientId=${encodeURIComponent(patientId)}&kind=all&context=clinical&appointmentId=${encodeURIComponent(selectedAppointmentId)}&limit=1`
      : null,
  );
  const exactVisit = exact.data?.find((v) => v.id === selectedVisitId);
  const selected: Row | undefined =
    listed ||
    (selectedVisitId && exactVisit
      ? { ...exactVisit, kind: "visit" }
      : exactBooking.data?.items?.[0]) ||
    (!selectedVisitId && !selectedAppointmentId ? items[0] : undefined);
  const isBooking = selected
    ? selected.kind === "appointment"
    : !!selectedAppointmentId && !selectedVisitId;
  const intakeFields = useResource<Row>(
    allowed ? "/staff/reception/intake-settings" : null,
  );
  const identity = JSON.stringify([patientId, accessRevision]);
  const target: VisitTarget | null =
    selectedVisitId || selectedAppointmentId || selected
      ? {
          patientId: selected?.patientId || patientId,
          visitId: isBooking ? undefined : selectedVisitId || selected?.id,
          appointmentId: isBooking
            ? selectedAppointmentId || selected?.id
            : undefined,
          row: selected,
        }
      : null;
  const [displayed, setDisplayed] = useState<{
    identity: string;
    target: VisitTarget | null;
  }>({ identity: "", target: null });
  const committed = displayed.identity === identity ? displayed.target : null;
  const current = committed || target;
  const targetKey = visitTargetKey(target);
  const currentKey = visitTargetKey(current);
  const awaitingTarget =
    !!target && (!committed || visitTargetKey(committed) !== targetKey);
  // Report the inner timeline's readiness to the main tab's loading boundary.
  useResourceLoading(allowed && awaitingTarget);
  const panes = target
    ? current && currentKey !== targetKey
      ? [current, target]
      : [target]
    : [];
  const firstPage = visits.page === 1;
  const options =
    selected && !listed && firstPage
      ? [
          selected,
          ...items.filter(
            (row) =>
              !(
                selected.kind === "visit" &&
                row.kind === "appointment" &&
                selected.appointmentId === row.id
              ),
          ),
        ]
      : [...items];
  if (
    firstPage &&
    current?.row &&
    !options.some(
      (row) => row.id === current.row?.id && row.kind === current.row?.kind,
    )
  )
    options.unshift(current.row);
  const descriptions = options.map((visit) =>
    fileVisitDescription(visit, clinic, lang),
  );
  const labelKeys = options.map((visit, index) =>
    JSON.stringify([fileVisitDate(visit, lang), descriptions[index]]),
  );
  const labelCounts = new Map<string, number>();
  for (const key of labelKeys)
    labelCounts.set(key, (labelCounts.get(key) || 0) + 1);
  const optionLabels = descriptions.map((description, index) => {
    const duplicate = labelCounts.get(labelKeys[index])! > 1;
    return (
      description +
      (duplicate ? ` · ${ar ? "البند" : "Item"} ${index + 1}` : "")
    );
  });
  useEffect(() => {
    if (allowed && selectedAppointmentId && selected?.kind === "visit") {
      onVisit(selected);
      return;
    }
    if (
      allowed &&
      !selectedVisitId &&
      !selectedAppointmentId &&
      items.length &&
      !visits.error &&
      !visits.loading
    )
      onVisit(items[0]);
  }, [
    allowed,
    selectedVisitId,
    selectedAppointmentId,
    selected,
    visits.data,
    visits.error,
    visits.loading,
    onVisit,
  ]);
  if (!allowed) return null;
  const Chevron = ar ? ChevronLeft : ChevronRight;
  const pageBusy = visits.loadingMore || visits.fetching;
  return (
    <div className="file-visits-layout" aria-busy={awaitingTarget || undefined}>
      <aside
        className="file-visits-list file-panel"
        aria-label={ar ? "تفاصيل الزيارات" : "Visit Details"}
      >
        {!listed && selected && firstPage && (
          <p className="file-muted">
            {ar ? "الزيارة المختارة" : "Selected Visit"}
          </p>
        )}
        <State resource={{ ...exact, hasMore: false }}>{null}</State>
        <State resource={{ ...exactBooking, hasMore: false }}>{null}</State>
        <State resource={{ ...visits, hasMore: false, loadMore: undefined }}>
          <div className="file-visit-options">
            {options.map((visit, index) => (
              <button
                type="button"
                key={`${visit.kind}:${visit.id}`}
                className="file-visit-option"
                aria-pressed={
                  visit.kind === "appointment"
                    ? visit.id === current?.appointmentId
                    : visit.id === current?.visitId
                }
                aria-label={`${visit.kind === "appointment" ? (ar ? "عرض حجز" : "View Booking") : ar ? "عرض زيارة" : "View Visit"} ${fileVisitDate(visit, lang)}${ar ? "، " : ", "}${optionLabels[index]}`}
                data-history-kind={visit.kind}
                data-history-id={visit.id}
                onClick={() => onVisit(visit)}
              >
                <span className="file-visit-option-main">
                  <strong>
                    <CalendarDays size={16} aria-hidden="true" />
                    <bdi dir="ltr">{fileVisitDate(visit, lang)}</bdi>
                  </strong>
                  <span className="file-visit-badges" aria-hidden="true">
                    {visitTypeName(visit, clinic, ar) && (
                      <span className="file-visit-badge" data-badge="type">
                        <Stethoscope size={13} aria-hidden="true" />
                        {visitTypeName(visit, clinic, ar)}
                      </span>
                    )}
                    {visit.priority === "urgent" && (
                      <span
                        className="file-visit-badge"
                        data-badge="priority"
                        data-priority="urgent"
                      >
                        <TriangleAlert size={13} aria-hidden="true" />
                        {ar ? "عاجلة" : "Urgent"}
                      </span>
                    )}
                    {visit.source && (
                      <span className="file-visit-badge" data-badge="source">
                        <Building2 size={13} aria-hidden="true" />
                        {sources.label(visit.source)}
                      </span>
                    )}
                  </span>
                </span>
                <Chevron
                  className="file-visit-option-chevron"
                  size={18}
                  aria-hidden="true"
                />
              </button>
            ))}
          </div>
          {visits.data && options.length === 0 && (
            <p data-empty-state="true" className="file-muted">
              {emptyDataText(ar, "patientVisits")}
            </p>
          )}
          {(visits.hasPrevious || visits.hasMore) && (
            <ReceptionPagination
              page={visits.page}
              hasPrevious={visits.hasPrevious}
              hasMore={visits.hasMore}
              loading={pageBusy || !online}
              onPrevious={visits.previousPage}
              onNext={visits.loadMore}
            />
          )}
        </State>
      </aside>
      <section
        className="file-visit-records file-panel"
        aria-label={ar ? "سجلات الزيارة المختارة" : "Selected Visit Records"}
      >
        {target ? (
          <>
            <div className="file-visit-record-list">
              {panes.map((pane) => {
                const key = visitTargetKey(pane);
                const visible = key === currentKey;
                return (
                  <div
                    key={key}
                    className={
                      visible
                        ? "file-visit-record-panel"
                        : "file-visit-record-pending"
                    }
                    hidden={!visible}
                    inert={!visible || undefined}
                  >
                    <ResourceLoadingBoundary
                      transitionKey={key}
                      showLoadingText={visible}
                      onReady={() => {
                        if (key === targetKey)
                          setDisplayed((previous) =>
                            previous.identity === identity &&
                            visitTargetKey(previous.target) === targetKey
                              ? previous
                              : { identity, target },
                          );
                      }}
                    >
                      <PatientVisitEventTimeline
                        patientId={pane.patientId}
                        visitId={pane.visitId}
                        appointmentId={pane.appointmentId}
                        clinic={clinic}
                        intakeFields={intakeFields.data?.fields || []}
                      />
                    </ResourceLoadingBoundary>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <p className="file-muted">
            {ar
              ? "اختر زيارة لعرض سجلاتها."
              : "Select a visit to view its records."}
          </p>
        )}
      </section>
    </div>
  );
}

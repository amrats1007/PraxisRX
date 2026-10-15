import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  CalendarDays,
  CircleCheck,
  ClipboardList,
  ListFilter,
  Minus,
  UserPlus,
  X,
} from "lucide-react";
import { PatientSearch } from "./patient-search";
import { VisitPreparation } from "./visit-preparation";
import { VisitPayments } from "./visit-payments";
import Modal from "./modal";
import { RegistrationDialog } from "./registration-dialog";
import { list, type Row } from "./api";
import { useApp, useResource, State } from "./ui";
import { Finance } from "./finance";
import { Results } from "./clinical";
import { AppointmentsPanel } from "./reception-appointments";
import { QueuePanel } from "./reception-queue";
import { ReceptionPagination } from "./reception-pagination";
import { useReceptionToday } from "./reception-day-clock";
import {
  defaultReceptionPreferences,
  projectReceptionFilters,
  projectReceptionPreferences,
  receptionCapabilities,
  receptionLabel,
  receptionFinanceAccess,
  receptionPreferencesAccess,
  requestBookingDay,
  type ReceptionDay,
  type ReceptionFilters,
  type ReceptionPreferences,
  type ReceptionRow,
} from "./reception-model";
export function ReceptionDesk({
  clinic,
  section,
}: {
  clinic: Row;
  section?: "intake" | "payments" | "results";
}) {
  const {
    actor,
    lang,
    t,
    workflowContext,
    updateWorkflowContext,
    navigate,
    receptionAccessPending,
    notify,
  } = useApp();
  const c = receptionCapabilities(actor),
    ar = lang === "ar";
  const canDay = c.queueRead || c.intake;
  const canFilterPayment = !!actor?.permissions.some((permission) =>
    [
      "*",
      "payments.record",
      "payments.verify",
      "refunds.request",
      "refunds.approve",
      "refunds.execute",
      "reports.read",
    ].includes(permission),
  );
  const canFilterPreparation = c.intake || c.clinicalRead;
  const readinessRights = useRef({
    payment: canFilterPayment,
    preparation: canFilterPreparation,
  });
  readinessRights.current = {
    payment: canFilterPayment,
    preparation: canFilterPreparation,
  };
  const safeFilters = (value: ReceptionFilters) =>
    projectReceptionFilters(
      value,
      readinessRights.current.payment,
      readinessRights.current.preparation,
    );
  const safePreferences = (value: ReceptionPreferences) =>
    projectReceptionPreferences(
      value,
      readinessRights.current.payment,
      readinessRights.current.preparation,
    );

  const [prefs, setPrefs] = useState<ReceptionPreferences>(
    defaultReceptionPreferences,
  );
  const [filters, setFilters] = useState<ReceptionFilters>({
    status: "all",
    priority: "all",
    visitType: "all",
    sort: "queue",
  });
  const [appointmentFilters, setAppointmentFilters] =
    useState<ReceptionFilters>({
      status: "all",
      priority: "all",
      visitType: "all",
      sort: "slot",
    });
  const preferences = useResource<ReceptionPreferences>(
    receptionPreferencesAccess(actor) && !receptionAccessPending
      ? "/staff/reception/preferences"
      : null,
  );
  const initialized = useRef(false);
  const localPrefsChanged = useRef(false);
  useEffect(() => {
    if (preferences.data && !initialized.current) {
      const loaded = preferences.data;
      setPrefs((current) =>
        safePreferences(
          localPrefsChanged.current
            ? { ...current, version: loaded.version }
            : loaded,
        ),
      );
      initialized.current = true;
    }
  }, [preferences.data]);
  useEffect(() => {
    setPrefs((current) => safePreferences(current));
    setFilters((current) => safeFilters(current));
    setAppointmentFilters((current) => safeFilters(current));
  }, [canFilterPayment, canFilterPreparation]);
  const authorizedFilters = safeFilters(filters);
  const query = new URLSearchParams({
    ...authorizedFilters,
    ...(filters.source ? { source: filters.source.trim() } : {}),
  }); // Financial/preparation keys are never defaults or speculative reads.
  const day = useResource<ReceptionDay>(
    canDay && !receptionAccessPending
      ? "/staff/reception/day?" + query.toString()
      : null,
    "page",
  );
  const reloadDay = useRef(day.reload);
  const today = useReceptionToday(day.data);
  reloadDay.current = day.reload;
  const clock = useRef({
    receivedAt: 0,
    serverNow: 0,
    nextDayAt: 0,
    lastRefresh: 0,
  });
  useEffect(() => {
    if (!day.data) return;
    const snapshot = {
      receivedAt: Date.now(),
      serverNow: Date.parse(day.data.serverNow),
      nextDayAt: Date.parse(day.data.nextDayAt),
      lastRefresh: 0,
    };
    clock.current = snapshot;
    const refresh = () => {
      if (clock.current !== snapshot || snapshot.lastRefresh) return;
      snapshot.lastRefresh = Date.now();
      reloadDay.current();
    };
    const delay = snapshot.nextDayAt - snapshot.serverNow;
    const timer =
      Number.isFinite(delay) && delay > 0
        ? setTimeout(refresh, Math.min(delay, 2147483647))
        : undefined;
    const wake = () => {
      if (document.visibilityState !== "visible") return;
      const elapsed = Date.now() - snapshot.receivedAt;
      if (
        elapsed >= 30000 ||
        snapshot.serverNow + elapsed >= snapshot.nextDayAt
      )
        refresh();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("pageshow", wake);
    window.addEventListener("focus", wake);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("pageshow", wake);
      window.removeEventListener("focus", wake);
    };
  }, [day.data]);
  const [registration, setRegistration] = useState<{
    mode: "arrival" | "booking";
    appointment?: Row;
    patient?: Row;
    newPatient?: boolean;
    patientOnly?: boolean;
  } | null>(null);
  const [preparation, setPreparation] = useState<ReceptionRow | null>(null);
  const [advance, setAdvance] = useState<Row | null>(null);
  const historicalContext = !!(
    workflowContext?.appointmentId &&
    workflowContext.appointmentDay &&
    workflowContext.appointmentDay < today
  );
  useEffect(() => {
    const appointment = registration?.appointment;
    const historicalEditor = !!(
      appointment?.startAt && requestBookingDay(appointment.startAt) < today
    );
    if (!historicalEditor && !historicalContext) return;
    if (historicalEditor) setRegistration(null);
    if (historicalContext || advance?.appointmentId === appointment?.id)
      setAdvance(null);
    if (historicalContext || workflowContext?.appointmentId === appointment?.id)
      updateWorkflowContext?.({
        ...workflowContext,
        appointmentId: "",
        appointmentDay: "",
      });
    notify(
      ar
        ? "أصبح الحجز من الأيام السابقة، وهو متاح للعرض فقط."
        : "This booking is now historical and can only be viewed.",
    );
  }, [today, registration?.appointment, historicalContext]);
  const [bookingCount, setBookingCount] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState({
    queue: false,
    appointments: false,
  });
  const [mobileTab, setMobileTab] = useState<"queue" | "appointments">(
    canDay ? "queue" : "appointments",
  );
  const [collapsed, setCollapsed] = useState({
    queue: false,
    appointments: false,
  });
  const split = useRef<HTMLDivElement>(null);
  const change = (patch: Partial<ReceptionPreferences>) => {
    localPrefsChanged.current = true;
    setPrefs((current) => safePreferences({ ...current, ...patch }));
  };
  const setFilter = (key: string, value: string) =>
    setFilters((current) => ({ ...current, [key]: value }));
  const select = (row: Row) => {
    if (row.visitId && ["waiting", "in_room"].includes(row.status))
      setPreparation(row as ReceptionRow);
    updateWorkflowContext?.({
      patientId: row.patientId,
      patientName: row.patientName,
      visitId: row.visitId || "",
      appointmentId: row.appointmentId || (row.startAt ? row.id : ""),
      appointmentDay:
        row.startAt || row.slotAt
          ? requestBookingDay(row.startAt || row.slotAt)
          : "",
    });
    if (
      c.queueManage &&
      (row.kind === "expected" || row.status === "scheduled")
    )
      setRegistration({
        mode: "arrival",
        appointment: {
          ...row,
          id: row.appointmentId || row.id,
          startAt: row.startAt || row.slotAt,
        },
      });
  };
  const queueShown =
    canDay &&
    !collapsed.queue &&
    (!c.booking || prefs.layout !== "appointments");
  const bookingShown =
    c.booking &&
    !collapsed.appointments &&
    (!canDay || prefs.layout !== "queue");
  // Legacy overlay preferences retain their data while the desk shows both lists.
  const layout =
    c.booking && canDay
      ? prefs.layout === "bookings-overlay" || prefs.layout === "queue-overlay"
        ? "split"
        : prefs.layout
      : canDay
        ? "queue"
        : "appointments";
  return (
    <div
      className="reception-desk"
      data-layout={layout}
      data-mobile-panel={
        layout === "queue"
          ? "queue"
          : layout === "appointments"
            ? "appointments"
            : mobileTab
      }
      style={{ "--queue-share": `${prefs.queueShare}%` } as CSSProperties}
    >
      {(c.registryWrite || c.queueManage || c.booking) && (
        <section className="reception-patient-search">
          {c.registryRead && (c.queueManage || c.booking) && (
            <PatientSearch
              value=""
              label={ar ? "ابحث عن المريض أولًا" : "Find the patient first"}
              placeholder={
                ar
                  ? "اسم الطفل، رقم المريض، الهاتف أو العنوان"
                  : "Child name, patient number, phone or address"
              }
              newAfterSearch
              newLabel={ar ? "تسجيل مريض جديد" : "Register new patient"}
              onNew={() =>
                setRegistration({
                  mode: c.queueManage ? "arrival" : "booking",
                  newPatient: true,
                })
              }
              onSelect={(patient) =>
                setRegistration({
                  patient,
                  mode: c.queueManage ? "arrival" : "booking",
                })
              }
            />
          )}
          <div className="reception-heading-actions">
            {c.registryWrite && (
              <button
                className="primary"
                disabled={receptionAccessPending}
                onClick={() =>
                  setRegistration({
                    mode: "arrival",
                    newPatient: true,
                    patientOnly: true,
                  })
                }
              >
                <UserPlus size={17} aria-hidden="true" />
                {ar ? "مريض جديد" : "New patient"}
              </button>
            )}
            {(c.queueManage || c.booking) && (
              <button
                disabled={receptionAccessPending}
                onClick={(event) => {
                  event.currentTarget.focus();
                  setRegistration({
                    mode: c.queueManage ? "arrival" : "booking",
                  });
                }}
              >
                {ar ? "تسجيل/حجز زيارة" : "Register / book visit"}
              </button>
            )}
          </div>
        </section>
      )}
      <div className="reception-layout-tools">
        {(c.intake || receptionFinanceAccess(actor) || c.captureResults) && (
          <div className="reception-work-sections">
            {c.intake && (
              <button
                aria-pressed={section === "intake"}
                onClick={() => navigate?.("reception?section=intake")}
              >
                {ar ? "التجهيز" : "Preparation"}
              </button>
            )}
            {receptionFinanceAccess(actor) && (
              <button
                aria-pressed={section === "payments"}
                onClick={() => navigate?.("reception?section=payments")}
              >
                {ar ? "التحصيل" : "Payments"}
              </button>
            )}
            {c.captureResults && (
              <button
                aria-pressed={section === "results"}
                onClick={() => navigate?.("reception?section=results")}
              >
                {ar ? "النتائج" : "Results"}
              </button>
            )}
          </div>
        )}
        {canDay && c.booking && (
          <div
            className="reception-view-buttons"
            aria-label={ar ? "عرض المكتب" : "Desk view"}
          >
            {(
              [
                ["split", "القائمتان", "Both lists"],
                ["queue", "الانتظار فقط", "Queue only"],
                ["appointments", "الحجوزات فقط", "Bookings only"],
              ] as const
            ).map(([value, arabic, english]) => (
              <button
                key={value}
                aria-pressed={layout === value}
                onClick={() => change({ layout: value })}
              >
                {ar ? arabic : english}
              </button>
            ))}
          </div>
        )}
        {prefs.views.map((view) => (
          <span className="reception-saved-view" key={view.id}>
            <button
              onClick={() => {
                setMobileTab(view.panel);
                {
                  const safe = safeFilters(view.filters);
                  (view.panel === "queue" ? setFilters : setAppointmentFilters)(
                    { ...safe, search: "", sort: view.sort },
                  );
                }
                change({ layout: view.panel });
              }}
            >
              {view.name}
            </button>
            <button
              aria-label={(ar ? "حذف العرض " : "Delete view ") + view.name}
              onClick={() =>
                change({
                  views: prefs.views.filter((item) => item.id !== view.id),
                })
              }
            >
              <X size={16} aria-hidden="true" />
            </button>
          </span>
        ))}
        {canDay && collapsed.queue && (
          <button
            onClick={() =>
              setCollapsed((current) => ({ ...current, queue: false }))
            }
          >
            {ar ? "استعادة الدور" : "Restore queue"}
          </button>
        )}
        {c.booking && collapsed.appointments && (
          <button
            onClick={() =>
              setCollapsed((current) => ({ ...current, appointments: false }))
            }
          >
            {ar ? "استعادة المواعيد" : "Restore appointments"}
          </button>
        )}
      </div>
      <div
        className="reception-mobile-tabs"
        role="tablist"
        aria-label={ar ? "لوحات المكتب" : "Desk panels"}
      >
        {canDay && (
          <button
            role="tab"
            aria-selected={
              layout === "queue" ||
              (layout !== "appointments" && mobileTab === "queue")
            }
            onClick={() => {
              setMobileTab("queue");
              setCollapsed((current) => ({ ...current, queue: false }));
              change({ layout: "queue" });
            }}
          >
            {ar ? "الدور" : "Queue"}
          </button>
        )}
        {c.booking && (
          <button
            role="tab"
            aria-selected={
              layout === "appointments" ||
              (layout !== "queue" && mobileTab === "appointments")
            }
            onClick={() => {
              setMobileTab("appointments");
              setCollapsed((current) => ({ ...current, appointments: false }));
              change({ layout: "appointments" });
            }}
          >
            {ar ? "المواعيد" : "Appointments"}
          </button>
        )}
      </div>
      <div className="reception-panels" ref={split}>
        {canDay && (
          <section
            className="reception-panel reception-queue-panel"
            hidden={!queueShown}
            aria-label={ar ? "قائمة الإنتظار" : "Waiting list"}
          >
            <header>
              <h2>
                <ClipboardList size={20} aria-hidden="true" />
                {ar ? "قائمة الإنتظار" : "Waiting list"}
                {day.data && (
                  <span className="reception-panel-count" aria-hidden="true">
                    {day.data.rows.length}
                    {day.data.hasMore || day.hasMore ? "+" : ""}
                  </span>
                )}
              </h2>
              <button
                className="reception-panel-filters-toggle"
                aria-expanded={filtersOpen.queue}
                aria-controls="reception-queue-filters"
                onClick={() =>
                  setFiltersOpen((current) => ({
                    ...current,
                    queue: !current.queue,
                  }))
                }
              >
                <ListFilter size={16} aria-hidden="true" />
                <span>{ar ? "الفلاتر" : "Filters"}</span>
              </button>
              <button
                onClick={() =>
                  setCollapsed((current) => ({ ...current, queue: true }))
                }
                aria-label={ar ? "طي الدور" : "Collapse queue"}
              >
                <Minus size={16} aria-hidden="true" />
              </button>
            </header>
            <div
              className="reception-filters"
              id="reception-queue-filters"
              hidden={!filtersOpen.queue}
            >
              <label>
                {ar ? "فلتر حضور المرضى" : "Patient arrival filter"}
                <select
                  value={
                    filters.preparation === "needs_preparation"
                      ? "incomplete"
                      : filters.status === "arrived"
                        ? "arrived"
                        : filters.status === "expected"
                          ? "expected"
                          : !filters.status || filters.status === "all"
                            ? "all"
                            : "custom"
                  }
                  onChange={(event) => {
                    const value = event.target.value;
                    setFilters((current) => {
                      const next: ReceptionFilters = {
                        ...current,
                        status:
                          value === "arrived"
                            ? "arrived"
                            : value === "expected"
                              ? "expected"
                              : "all",
                      };
                      if (canFilterPreparation)
                        next.preparation =
                          value === "incomplete" ? "needs_preparation" : "all";
                      return safeFilters(next);
                    });
                  }}
                >
                  <option value="all">
                    {ar ? "كل المرضى" : "All patients"}
                  </option>
                  <option value="arrived">{ar ? "حضروا" : "Arrived"}</option>
                  {c.queueRead && (
                    <option value="expected">
                      {ar ? "لم يحضروا بعد" : "Not yet arrived"}
                    </option>
                  )}
                  {canFilterPreparation && (
                    <option value="incomplete">
                      {ar ? "ينقصهم تجهيز" : "Incomplete preparation"}
                    </option>
                  )}
                  <option value="custom" disabled>
                    {ar ? "عرض مخصص" : "Custom view"}
                  </option>
                </select>
              </label>
              <details className="reception-queue-search-filters">
                <summary>
                  {ar
                    ? "البحث والحالة والأولوية"
                    : "Search, status and priority"}
                </summary>
                <label>
                  {ar ? "البحث في الدور" : "Search queue"}
                  <input
                    type="search"
                    maxLength={200}
                    value={filters.search || ""}
                    onChange={(e) => setFilter("search", e.target.value)}
                  />
                </label>
                <label>
                  {ar ? "حالة الدور" : "Queue status"}
                  <select
                    value={filters.status || "all"}
                    onChange={(e) => setFilter("status", e.target.value)}
                  >
                    {(c.queueRead
                      ? [
                          "all",
                          "expected",
                          "arrived",
                          "waiting",
                          "in_room",
                          "post_consultation",
                          "previous",
                        ]
                      : [
                          "all",
                          "waiting",
                          "in_room",
                          "post_consultation",
                          "previous",
                        ]
                    ).map((value) => (
                      <option key={value} value={value}>
                        {receptionLabel(value, lang)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {ar ? "أولوية الدور" : "Queue priority"}
                  <select
                    value={filters.priority || "all"}
                    onChange={(e) => setFilter("priority", e.target.value)}
                  >
                    {["all", "normal", "urgent"].map((value) => (
                      <option key={value} value={value}>
                        {receptionLabel(value, lang)}
                      </option>
                    ))}
                  </select>
                </label>
              </details>
              <label>
                {ar ? "ترتيب عرض الدور" : "Queue sort"}
                <select
                  value={filters.sort || "queue"}
                  onChange={(e) => setFilter("sort", e.target.value)}
                >
                  {[
                    ["queue", "الدور", "Queue order"],
                    ["slot", "الموعد", "Slot time"],
                    ["arrival", "الحضور", "Arrival time"],
                    ["name", "الاسم", "Name"],
                  ].map(([value, a, en]) => (
                    <option value={value} key={value}>
                      {ar ? a : en}
                    </option>
                  ))}
                </select>
              </label>
              <details>
                <summary>{ar ? "مزيد من الفلاتر" : "More filters"}</summary>
                {canFilterPayment && (
                  <label>
                    <span>{ar ? "حالة رسوم الزيارة" : "Visit fee status"}</span>
                    <select
                      aria-label={ar ? "حالة رسوم الزيارة" : "Visit fee status"}
                      value={filters.payment || "all"}
                      onChange={(event) =>
                        setFilter("payment", event.target.value)
                      }
                    >
                      <option value="all">{t("all")}</option>
                      <option value="settled">
                        {ar ? "مسددة" : "Settled"}
                      </option>
                      <option value="outstanding">
                        {ar ? "غير مكتملة" : "Outstanding"}
                      </option>
                      <option value="transfer_pending">
                        {ar
                          ? "تحويل بنكي قيد المراجعة"
                          : "Transfer pending review"}
                      </option>
                    </select>
                  </label>
                )}
                {canFilterPreparation && (
                  <label>
                    <span>{ar ? "حالة التجهيز" : "Preparation status"}</span>
                    <select
                      aria-label={ar ? "حالة التجهيز" : "Preparation status"}
                      value={filters.preparation || "all"}
                      onChange={(event) =>
                        setFilter("preparation", event.target.value)
                      }
                    >
                      <option value="all">{t("all")}</option>
                      <option value="not_started">
                        {ar ? "لم يبدأ" : "Not started"}
                      </option>
                      <option value="needs_preparation">
                        {ar ? "ينقصهم تجهيز" : "Needs preparation"}
                      </option>
                      <option value="incomplete">
                        {ar ? "ناقص" : "Incomplete"}
                      </option>
                      <option value="complete">
                        {ar ? "مكتمل" : "Complete"}
                      </option>
                    </select>
                  </label>
                )}

                <label>
                  {t("visitType")}
                  <select
                    value={filters.visitType || "all"}
                    onChange={(e) => setFilter("visitType", e.target.value)}
                  >
                    <option value="all">{t("all")}</option>
                    {list(clinic.visitTypes).map((type) => (
                      <option key={type.id} value={type.id}>
                        {type[ar ? "nameAr" : "nameEn"] || type.id}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {ar ? "المصدر" : "Source"}
                  <input
                    maxLength={100}
                    value={filters.source || ""}
                    onChange={(e) => setFilter("source", e.target.value)}
                    onBlur={(e) => setFilter("source", e.target.value.trim())}
                  />
                </label>
                <label>
                  {ar ? "من الوقت" : "From time"}
                  <input
                    type="time"
                    value={filters.fromTime || ""}
                    onChange={(e) => setFilter("fromTime", e.target.value)}
                  />
                </label>
                <label>
                  {ar ? "إلى الوقت" : "To time"}
                  <input
                    type="time"
                    value={filters.toTime || ""}
                    onChange={(e) => setFilter("toTime", e.target.value)}
                  />
                </label>
              </details>
            </div>
            <State
              resource={{
                loading: day.loading,
                error: day.error,
                reload: day.reload,
              }}
            >
              {day.data && (
                <QueuePanel
                  clinic={clinic}
                  day={day.data}
                  columns={prefs.columns}
                  density={prefs.density}
                  reorderSort={authorizedFilters.sort || "queue"}
                  reorderScope={`${query.toString()}|page:${day.page}`}
                  reorderFetching={
                    day.fetching || day.loading || day.loadingMore
                  }
                  onReordered={day.reload}
                  reorderError={day.error}
                  onSelect={(row: ReceptionRow) => select(row)}
                  onOpenFile={
                    c.registryRead
                      ? (row) =>
                          navigate?.("patient-file", {
                            patientId: row.patientId,
                            patientName: row.patientName,
                          })
                      : undefined
                  }
                />
              )}
            </State>
            <ReceptionPagination
              page={day.page}
              hasPrevious={day.hasPrevious}
              hasMore={day.hasMore}
              loading={day.loading || day.loadingMore}
              onPrevious={day.previousPage}
              onNext={day.loadMore}
              previousLabel={
                ar ? "الصفحة السابقة للدور" : "Previous queue page"
              }
              nextLabel={ar ? "الصفحة التالية للدور" : "Next queue page"}
            />
          </section>
        )}
        {canDay &&
          c.booking &&
          prefs.layout === "split" &&
          !collapsed.queue &&
          !collapsed.appointments && (
            <div
              className="reception-separator"
              role="separator"
              aria-label={ar ? "عرض الدور" : "Queue width"}
              aria-orientation="vertical"
              aria-valuemin={40}
              aria-valuemax={65}
              aria-valuenow={prefs.queueShare}
              tabIndex={0}
              onKeyDown={(e) => {
                if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
                e.preventDefault();
                const grow = ar
                  ? e.key === "ArrowLeft"
                  : e.key === "ArrowRight";
                change({
                  queueShare: Math.max(
                    40,
                    Math.min(65, prefs.queueShare + (grow ? 1 : -1)),
                  ),
                });
              }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (
                  !e.currentTarget.hasPointerCapture(e.pointerId) ||
                  !split.current
                )
                  return;
                const box = split.current.getBoundingClientRect();
                const x = ar ? box.right - e.clientX : e.clientX - box.left;
                change({
                  queueShare: Math.max(
                    40,
                    Math.min(65, Math.round((x / box.width) * 100)),
                  ),
                });
              }}
              onPointerUp={(e) =>
                e.currentTarget.releasePointerCapture(e.pointerId)
              }
            >
              <span />
            </div>
          )}
        {c.booking && (
          <section
            className="reception-panel reception-booking-panel"
            hidden={!bookingShown}
            aria-label={ar ? "قائمة الحجوزات" : "Booking list"}
          >
            <header>
              <h2>
                <CalendarDays size={20} aria-hidden="true" />
                {ar ? "قائمة الحجوزات" : "Booking list"}
                {bookingCount !== null && (
                  <span className="reception-panel-count" aria-hidden="true">
                    {bookingCount}
                  </span>
                )}
              </h2>
              <button
                className="reception-panel-filters-toggle"
                aria-expanded={filtersOpen.appointments}
                aria-controls="reception-appointment-filters"
                onClick={() =>
                  setFiltersOpen((current) => ({
                    ...current,
                    appointments: !current.appointments,
                  }))
                }
              >
                <ListFilter size={16} aria-hidden="true" />
                <span>{ar ? "الفلاتر" : "Filters"}</span>
              </button>
              <button
                onClick={() =>
                  setCollapsed((current) => ({
                    ...current,
                    appointments: true,
                  }))
                }
                aria-label={ar ? "طي المواعيد" : "Collapse appointments"}
              >
                <Minus size={16} aria-hidden="true" />
              </button>
            </header>
            <AppointmentsPanel
              clinic={clinic}
              today={today}
              filtersOpen={filtersOpen.appointments}
              filterId="reception-appointment-filters"
              onCountChange={setBookingCount}
              onSelect={(appointment) => {
                updateWorkflowContext?.({
                  patientId: appointment.patientId,
                  patientName: appointment.patientName,
                  appointmentId: appointment.id,
                  appointmentDay: requestBookingDay(appointment.startAt),
                  visitId: "",
                });
                setRegistration({ mode: "booking", appointment });
              }}
              filters={appointmentFilters}
              onFiltersChange={setAppointmentFilters}
              columns={prefs.columns}
              density={prefs.density}
            />
          </section>
        )}
      </div>
      <p className="reception-desk-footer">
        <CircleCheck size={16} aria-hidden="true" />
        {ar
          ? "الحجوزات تظهر في يومها تلقائيًا · الدور يبدأ بعد إثبات الحضور"
          : "Bookings appear automatically on their day · Queue order starts after arrival is confirmed"}
      </p>
      {workflowContext?.patientId && (
        <div className="reception-selection">
          <strong>{workflowContext.patientName || t("patient")}</strong>
          {c.registryRead && (
            <button onClick={() => navigate?.("patient-file", workflowContext)}>
              {ar ? "فتح ملف الطفل" : "Open patient file"}
            </button>
          )}
          {c.intake && workflowContext.visitId && (
            <button
              onClick={() => {
                const row =
                  day.data?.rows.find(
                    (row) => row.visitId === workflowContext.visitId,
                  ) ||
                  (day.data?.room?.visitId === workflowContext.visitId
                    ? day.data?.room
                    : undefined);
                if (row) setPreparation(row);
                else
                  notify(
                    ar
                      ? "اختر الزيارة من قائمة الحاضرين الحالية"
                      : "Select the visit from the current present list",
                    true,
                  );
              }}
            >
              {ar ? "استكمال التجهيز" : "Continue preparation"}
            </button>
          )}
          {c.booking && (
            <button onClick={() => navigate?.("reception", workflowContext)}>
              {ar ? "المكتب" : "Desk"}
            </button>
          )}
        </div>
      )}
      {section === "payments" && receptionFinanceAccess(actor) && (
        <Finance clinic={clinic} />
      )}
      {section === "results" && c.captureResults && <Results />}
      {preparation && (
        <VisitPreparation
          clinic={clinic}
          visit={preparation}
          onClose={() => {
            setPreparation(null);
            day.reload();
          }}
        />
      )}
      {advance && !historicalContext && (
        <Modal
          title={ar ? "مقدم الموعد" : "Booking advance"}
          closeLabel={t("close")}
          onClose={() => setAdvance(null)}
        >
          <VisitPayments
            patientId={advance.patientId}
            appointmentId={advance.appointmentId}
            clinic={clinic}
            draftKey={"appointment-payment:" + advance.appointmentId}
          />
        </Modal>
      )}
      {workflowContext?.appointmentId &&
        !historicalContext &&
        !workflowContext.visitId &&
        receptionFinanceAccess(actor) && (
          <button onClick={() => setAdvance(workflowContext)}>
            {ar ? "تحصيل مقدم الموعد" : "Collect booking advance"}
          </button>
        )}
      {registration && (
        <RegistrationDialog
          patient={registration.patient}
          newPatient={registration.newPatient}
          patientOnly={registration.patientOnly}
          clinic={clinic}
          appointment={registration.appointment}
          initialMode={registration.mode}
          onClose={() => setRegistration(null)}
          onSaved={(context) => {
            updateWorkflowContext?.(context);
            setRegistration(null);
            day.reload();
          }}
        />
      )}
      {!canDay && !c.booking && !section && (
        <p>
          {ar
            ? "اختر مهمة مصرحًا بها من شريط التطبيقات"
            : "Choose an authorized task from the application strip"}
        </p>
      )}
    </div>
  );
}

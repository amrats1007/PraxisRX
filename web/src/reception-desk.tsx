import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  CalendarDays,
  ClipboardList,
  Columns2,
  ListFilter,
  Minus,
  PanelsTopLeft,
  Rows2,
  UserPlus,
  X,
} from "lucide-react";
import { PatientSearch } from "./patient-search";
import { VisitPreparation } from "./visit-preparation";
import { RegistrationDialog } from "./registration-dialog";
import { api, list, type Row } from "./api";
import "./reception-list-design.css";
import { useApp, useResource, State } from "./ui";
import { Finance } from "./finance";
import { Results } from "./clinical";
import { AppointmentsPanel } from "./reception-appointments";
import { QueueCounts, QueuePanel } from "./reception-queue";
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
  receptionAppointmentDay,
  type ReceptionDay,
  type ReceptionFilters,
  type ReceptionPreferences,
  type ReceptionRow,
  type ReceptionVisitAction,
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
  const safeQueueFilters = (value: ReceptionFilters) =>
    safeFilters({
      ...value,
      status: value.status === "expected" ? "all" : value.status || "all",
    });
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
    status: "waiting",
    priority: "all",
    visitType: "all",
    sort: "queue",
  });
  const [appointmentFilters, setAppointmentFilters] =
    useState<ReceptionFilters>({
      status: "scheduled",
      priority: "all",
      visitType: "all",
      sort: "queue",
    });
  const preferences = useResource<ReceptionPreferences>(
    receptionPreferencesAccess(actor) && !receptionAccessPending
      ? "/staff/reception/preferences"
      : null,
  );
  const initialized = useRef(false);
  const localPrefsChanged = useRef(false);
  const lastBothLayout = useRef<"split" | "stacked">("split");
  const preferenceVersion = useRef<number | null>(null);
  const preferenceSnapshot = useRef<ReceptionPreferences | null>(null);
  const savingArrangement = useRef(false);
  const [layoutSaving, setLayoutSaving] = useState(false);
  const [layoutSaveError, setLayoutSaveError] = useState(false);
  const arrangementAuthority = useRef({ actor, receptionAccessPending });
  arrangementAuthority.current = { actor, receptionAccessPending };
  const arrangementMounted = useRef(false);
  useEffect(() => {
    arrangementMounted.current = true;
    return () => {
      arrangementMounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (
      preferences.data &&
      preferences.data.version >= (preferenceVersion.current ?? 0)
    ) {
      preferenceVersion.current = preferences.data.version;
      preferenceSnapshot.current = preferences.data;
    }
    if (preferences.data && !initialized.current) {
      const loaded = preferences.data;
      if (!localPrefsChanged.current)
        lastBothLayout.current =
          loaded.layout === "stacked" ? "stacked" : "split";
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
    setFilters((current) => safeQueueFilters(current));
    setAppointmentFilters((current) => safeFilters(current));
  }, [canFilterPayment, canFilterPreparation]);
  const authorizedFilters = safeQueueFilters(filters);
  const query = new URLSearchParams({
    ...authorizedFilters,
    attendedOnly: "true",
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
  const [preparation, setPreparation] = useState<{
    visit: ReceptionRow;
    action: ReceptionVisitAction;
  } | null>(null);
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
  const arrange = async (value: "split" | "stacked") => {
    if (savingArrangement.current || receptionAccessPending) return;
    lastBothLayout.current = value;
    change({ layout: value });
    setLayoutSaveError(false);
    if (
      !receptionPreferencesAccess(actor) ||
      preferenceVersion.current === null
    ) {
      setLayoutSaveError(true);
      return;
    }
    const owner = actor?.id;
    const stillAuthorized = () =>
      arrangementMounted.current &&
      arrangementAuthority.current.actor?.id === owner &&
      !arrangementAuthority.current.receptionAccessPending &&
      receptionPreferencesAccess(arrangementAuthority.current.actor);
    savingArrangement.current = true;
    setLayoutSaving(true);
    try {
      const saved = await api<ReceptionPreferences>(
        "/staff/reception/preferences",
        "PUT",
        safePreferences({
          ...(preferenceSnapshot.current || prefs),
          layout: value,
          version: preferenceVersion.current,
        }),
      );
      if (stillAuthorized()) {
        preferenceVersion.current = saved.version;
        preferenceSnapshot.current = saved;
        setPrefs((current) => ({ ...current, version: saved.version }));
      }
    } catch {
      if (stillAuthorized()) {
        // A lost response may already have saved the arrangement. Read the
        // current version before offering another preference command.
        try {
          const current = await api<ReceptionPreferences>(
            "/staff/reception/preferences",
          );
          if (stillAuthorized()) {
            preferenceVersion.current = current.version;
            preferenceSnapshot.current = current;
            setPrefs((prefs) => ({ ...prefs, version: current.version }));
            setLayoutSaveError(current.layout !== value);
          }
        } catch {
          if (stillAuthorized()) setLayoutSaveError(true);
        }
      }
    } finally {
      savingArrangement.current = false;
      if (arrangementMounted.current) setLayoutSaving(false);
    }
  };
  const setFilter = (key: string, value: string) =>
    setFilters((current) => ({ ...current, [key]: value }));
  const select = (row: ReceptionRow, action: ReceptionVisitAction) => {
    if (row.visitId && ["waiting", "in_room"].includes(row.status)) {
      setPreparation({ visit: row, action });
    }
    updateWorkflowContext?.({
      patientId: row.patientId,
      patientNumber: row.patientNumber,
      canonicalPatientId: row.canonicalPatientId,
      canonicalPatientNumber: row.canonicalPatientNumber,
      patientName: row.patientName,
      visitId: row.visitId || "",
      appointmentId: row.appointmentId || "",
      appointmentDay: receptionAppointmentDay(row),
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
              maxResults={10}
              resultPresentation="reception"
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
        {canDay && c.booking && (
          <div
            className="reception-view-buttons"
            aria-label={ar ? "عرض المكتب" : "Desk view"}
          >
            {(
              [
                ["both", "الانتظار والحجز", "Both lists", PanelsTopLeft],
                ["queue", "الانتظار فقط", "Queue only", ClipboardList],
                ["appointments", "الحجز فقط", "Bookings only", CalendarDays],
              ] as const
            ).map(([value, arabic, english, Icon]) => (
              <button
                key={value}
                aria-pressed={
                  value === "both"
                    ? ["split", "stacked"].includes(layout)
                    : layout === value
                }
                onClick={() =>
                  change({
                    layout: value === "both" ? lastBothLayout.current : value,
                  })
                }
              >
                <Icon size={16} aria-hidden="true" />
                {ar ? arabic : english}
              </button>
            ))}
          </div>
        )}
        {canDay && c.booking && (
          <div
            className="reception-view-buttons reception-arrangement-buttons"
            role="group"
            aria-label={ar ? "ترتيب القائمتين" : "List arrangement"}
          >
            {(
              [
                ["split", "أفقي", "Horizontal", Columns2],
                ["stacked", "رأسي", "Vertical", Rows2],
              ] as const
            ).map(([value, arabic, english, Icon]) => (
              <button
                key={value}
                type="button"
                aria-pressed={lastBothLayout.current === value}
                disabled={layoutSaving || receptionAccessPending}
                onClick={() => void arrange(value)}
              >
                <Icon size={16} aria-hidden="true" />
                {ar ? arabic : english}
              </button>
            ))}
          </div>
        )}
        {layoutSaving && (
          <small role="status">
            {ar ? "جارٍ حفظ طريقة العرض…" : "Saving list arrangement…"}
          </small>
        )}
        {layoutSaveError && (
          <span className="reception-arrangement-error" role="alert">
            {ar
              ? "تم تغيير العرض، لكن تعذر حفظه للحساب."
              : "The view changed, but it could not be saved to your account."}
            <button
              type="button"
              disabled={layoutSaving || receptionAccessPending}
              onClick={() => void arrange(lastBothLayout.current)}
            >
              {ar ? "إعادة المحاولة" : "Retry"}
            </button>
          </span>
        )}
        {prefs.views.map((view) => (
          <span className="reception-saved-view" key={view.id}>
            <button
              onClick={() => {
                setMobileTab(view.panel);
                {
                  const safe =
                    view.panel === "queue"
                      ? safeQueueFilters(view.filters)
                      : safeFilters(view.filters);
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
              </h2>
              <QueueCounts
                day={day.data}
                selectedStatus={filters.status}
                onStatusChange={(status) => setFilter("status", status)}
              />
              <div className="reception-panel-header-actions">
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
                  <span>{ar ? "تصفية" : "Filters"}</span>
                </button>
                <button
                  onClick={() =>
                    setCollapsed((current) => ({ ...current, queue: true }))
                  }
                  aria-label={ar ? "طي الدور" : "Collapse queue"}
                >
                  <Minus size={16} aria-hidden="true" />
                </button>
              </div>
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
                        : !filters.status || filters.status === "all"
                          ? "all"
                          : "custom"
                  }
                  onChange={(event) => {
                    const value = event.target.value;
                    setFilters((current) => {
                      const next: ReceptionFilters = {
                        ...current,
                        status: value === "arrived" ? "arrived" : "all",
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
                <div className="reception-filter-fields">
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
                </div>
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
                <summary>{ar ? "خيارات تصفية إضافية" : "More filters"}</summary>
                <div className="reception-filter-fields">
                  {canFilterPayment && (
                    <label>
                      <span>
                        {ar ? "حالة رسوم الزيارة" : "Visit fee status"}
                      </span>
                      <select
                        aria-label={
                          ar ? "حالة رسوم الزيارة" : "Visit fee status"
                        }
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
                      lang="en"
                      value={filters.fromTime || ""}
                      onChange={(e) => setFilter("fromTime", e.target.value)}
                    />
                  </label>
                  <label>
                    {ar ? "إلى الوقت" : "To time"}
                    <input
                      type="time"
                      lang="en"
                      value={filters.toTime || ""}
                      onChange={(e) => setFilter("toTime", e.target.value)}
                    />
                  </label>
                </div>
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
                  presentation={layout === "split" ? "compact" : "ledger"}
                  reorderSort={authorizedFilters.sort || "queue"}
                  reorderScope={`${query.toString()}|page:${day.page}`}
                  reorderFetching={
                    day.fetching || day.loading || day.loadingMore
                  }
                  onReordered={day.reload}
                  reorderError={day.error}
                  onAction={(row, action) => select(row, action)}
                  onOpenFile={
                    c.registryRead
                      ? (row) =>
                          navigate?.("patient-file", {
                            patientId: row.patientId,
                            patientNumber: row.patientNumber,
                            canonicalPatientId: row.canonicalPatientId,
                            canonicalPatientNumber: row.canonicalPatientNumber,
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
            aria-label={ar ? "قائمة الحجز" : "Booking list"}
          >
            <header>
              <h2>
                <CalendarDays size={20} aria-hidden="true" />
                {ar ? "قائمة الحجز" : "Booking list"}
                {bookingCount !== null && (
                  <span className="reception-panel-count" aria-hidden="true">
                    {bookingCount}
                  </span>
                )}
              </h2>
              <div className="reception-panel-header-actions">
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
                  <span>{ar ? "تصفية" : "Filters"}</span>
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
              </div>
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
                  patientNumber: appointment.patientNumber,
                  canonicalPatientId: appointment.canonicalPatientId,
                  canonicalPatientNumber: appointment.canonicalPatientNumber,
                  patientName: appointment.patientName,
                  appointmentId: appointment.id,
                  appointmentDay: receptionAppointmentDay(appointment),
                  visitId: "",
                });
                setRegistration({ mode: "booking", appointment });
              }}
              filters={appointmentFilters}
              onFiltersChange={setAppointmentFilters}
              columns={prefs.columns}
              density={prefs.density}
              presentation={layout === "split" ? "compact" : "ledger"}
            />
          </section>
        )}
      </div>
      {section === "payments" && receptionFinanceAccess(actor) && (
        <Finance clinic={clinic} />
      )}
      {section === "results" && c.captureResults && <Results />}
      {preparation && (
        <VisitPreparation
          clinic={clinic}
          visit={preparation.visit}
          focus={preparation.action}
          onClose={() => {
            setPreparation(null);
            day.reload();
          }}
        />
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

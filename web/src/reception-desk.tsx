import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  CalendarDays,
  ClipboardList,
  SlidersHorizontal,
  HeartPulse,
} from "lucide-react";
import { VisitPreparation } from "./visit-preparation";
import { VisitPayments } from "./visit-payments";
import Modal from "./modal";
import { RegistrationDialog } from "./registration-dialog";
import { api, list, type Row } from "./api";
import { useApp, useResource, State } from "./ui";
import { Queue, Appointments } from "./operations";
import { Finance } from "./finance";
import { Results } from "./clinical";
import { AppointmentsPanel } from "./reception-appointments";
import { QueuePanel } from "./reception-queue";
import { commandAttempt, type CommandAttempt } from "./reception-state";
import {
  defaultReceptionPreferences,
  projectReceptionFilters,
  projectReceptionPreferences,
  receptionCapabilities,
  receptionFinanceAccess,
  receptionPreferencesAccess,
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
  } | null>(null);
  const [preparation, setPreparation] = useState<ReceptionRow | null>(null);
  const [advance, setAdvance] = useState<Row | null>(null);
  const [legacyBookings, setLegacyBookings] = useState(false);
  const [mobileTab, setMobileTab] = useState<"queue" | "appointments">(
    canDay ? "queue" : "appointments",
  );
  const [collapsed, setCollapsed] = useState({
    queue: false,
    appointments: false,
  });
  const [customizing, setCustomizing] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const attempt = useRef<CommandAttempt | undefined>(undefined);
  const [viewName, setViewName] = useState("");
  const [viewPanel, setViewPanel] = useState<"queue" | "appointments">("queue");
  const split = useRef<HTMLDivElement>(null);
  const change = (patch: Partial<ReceptionPreferences>) => {
    localPrefsChanged.current = true;
    setPrefs((current) => safePreferences({ ...current, ...patch }));
  };
  const save = async () => {
    if (saving || receptionAccessPending) return;
    setSaveError("");
    setSaving(true);
    const pending = commandAttempt(
      attempt.current,
      "/staff/reception/preferences",
      "PUT",
      safePreferences(prefs),
    );
    attempt.current = pending;
    pending.status = "pending";
    try {
      const data = await api<ReceptionPreferences>(
        pending.path,
        pending.method,
        pending.body,
        { "Idempotency-Key": pending.idempotencyKey },
      );
      pending.status = "confirmed";
      pending.result = data;
      setPrefs((current) =>
        safePreferences({ ...current, version: data.version }),
      );
      notify(ar ? "تم حفظ العرض" : "Workspace view saved");
    } catch (error) {
      pending.status = "uncertain";
      setSaveError((error as Error).message);
    } finally {
      setSaving(false);
    }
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
  const layout =
    c.booking && canDay ? prefs.layout : canDay ? "queue" : "appointments";
  const columnLabels: Record<string, [string, string]> = {
    name: ["الطفل", "Child"],
    status: ["الحالة", "Status"],
    slot: ["الموعد", "Slot"],
    arrival: ["الحضور", "Arrival"],
    visitType: ["نوع الزيارة", "Visit type"],
    priority: ["الأولوية", "Priority"],
    source: ["المصدر", "Source"],
    queueOrder: ["الدور", "Queue"],
    age: ["العمر", "Age"],
    identity: ["الملف", "Identity"],
    payment: ["رسوم الزيارة", "Visit fee"],
    preparation: ["التجهيز", "Preparation"],
  };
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
      <div className="reception-desk-heading">
        <div>
          <p className="reception-eyebrow">
            <HeartPulse size={16} />
            {ar ? "خطوة مطمئنة لكل طفل" : "A calm step for every child"}
          </p>
          <h1>{ar ? "مكتب الاستقبال" : "Reception desk"}</h1>
          {day.data && (
            <p className="reception-operating-day">
              {ar ? "يوم العمل" : "Operating day"} <bdi>{day.data.day}</bdi>
            </p>
          )}
        </div>
        <div className="reception-heading-actions">
          {c.queueManage && (
            <button
              disabled={receptionAccessPending}
              onClick={(event) => {
                event.currentTarget.focus();
                setRegistration({ mode: "arrival" });
              }}
            >
              {ar ? "تسجيل حضور" : "Register arrival"}
            </button>
          )}
          {c.booking && (
            <button
              disabled={receptionAccessPending}
              onClick={(event) => {
                event.currentTarget.focus();
                setRegistration({ mode: "booking" });
              }}
            >
              {ar ? "حجز موعد" : "Register booking"}
            </button>
          )}
          {receptionPreferencesAccess(actor) && (
            <button
              onClick={() => setCustomizing((value) => !value)}
              aria-expanded={customizing}
            >
              <SlidersHorizontal size={17} />
              {ar ? "تخصيص المكتب" : "Customize desk"}
            </button>
          )}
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
        </div>
      </div>
      {customizing && (
        <section
          className="reception-customization"
          aria-label={ar ? "تخصيص المكتب" : "Desk customization"}
        >
          <label>
            {ar ? "التخطيط" : "Layout"}
            <select
              value={prefs.layout}
              onChange={(e) =>
                change({
                  layout: e.target.value as ReceptionPreferences["layout"],
                })
              }
            >
              {[
                ["split", "اللوحتان", "Both panels"],
                ["queue", "الدور فقط", "Queue only"],
                ["appointments", "المواعيد فقط", "Appointments only"],
                ["bookings-overlay", "المواعيد عائمة", "Bookings overlay"],
                ["queue-overlay", "الدور عائم", "Queue overlay"],
              ].map(([value, a, en]) => (
                <option key={value} value={value}>
                  {ar ? a : en}
                </option>
              ))}
            </select>
          </label>
          <label>
            {ar ? "الكثافة" : "Density"}
            <select
              value={prefs.density}
              onChange={(e) =>
                change({
                  density: e.target.value as ReceptionPreferences["density"],
                })
              }
            >
              <option value="comfortable">{ar ? "مريح" : "Comfortable"}</option>
              <option value="compact">{ar ? "مضغوط" : "Compact"}</option>
            </select>
          </label>
          <fieldset>
            <legend>{ar ? "الأعمدة" : "Columns"}</legend>
            {Object.entries(columnLabels)
              .filter(
                ([key]) =>
                  (key !== "payment" || canFilterPayment) &&
                  (key !== "preparation" || canFilterPreparation),
              )
              .map(([key, label]) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={prefs.columns.includes(key)}
                    disabled={key === "name"}
                    onChange={(e) =>
                      change({
                        columns: e.target.checked
                          ? [...prefs.columns, key]
                          : prefs.columns.filter((column) => column !== key),
                      })
                    }
                  />
                  {label[ar ? 0 : 1]}
                </label>
              ))}
          </fieldset>
          <label>
            {ar ? "اسم العرض" : "View name"}
            <input
              maxLength={80}
              value={viewName}
              onChange={(e) => setViewName(e.target.value)}
            />
          </label>
          <label>
            {ar ? "لوحة العرض" : "View panel"}
            <select
              value={viewPanel}
              onChange={(e) =>
                setViewPanel(e.target.value as "queue" | "appointments")
              }
            >
              <option value="queue">{ar ? "الدور" : "Queue"}</option>
              <option value="appointments">
                {ar ? "المواعيد" : "Appointments"}
              </option>
            </select>
          </label>
          <button
            disabled={!viewName.trim() || prefs.views.length >= 20}
            onClick={() => {
              const {
                search: _search,
                sort,
                ...saved
              } = viewPanel === "queue" ? filters : appointmentFilters;
              change({
                views: [
                  ...prefs.views,
                  {
                    id: crypto.randomUUID(),
                    name: viewName.trim(),
                    panel: viewPanel,
                    filters: safeFilters(
                      Object.fromEntries(
                        Object.entries(saved).filter(
                          ([, value]) => value !== "",
                        ),
                      ),
                    ),
                    sort: sort || (viewPanel === "queue" ? "queue" : "slot"),
                  },
                ],
              });
              setViewName("");
            }}
          >
            {ar ? "إضافة عرض" : "Add saved view"}
          </button>
          <button
            disabled={saving || preferences.loading || !!preferences.error}
            onClick={() => void save()}
          >
            {ar ? "حفظ عرض المكتب" : "Save workspace view"}
          </button>
          {saveError && <p role="alert">{saveError}</p>}
        </section>
      )}
      <div className="reception-layout-tools">
        <label>
          {ar ? "التخطيط" : "Layout"}
          <select
            value={prefs.layout}
            onChange={(e) =>
              change({
                layout: e.target.value as ReceptionPreferences["layout"],
              })
            }
          >
            <option value="split">{ar ? "اللوحتان" : "Both panels"}</option>
            <option value="queue">{ar ? "الدور" : "Queue"}</option>
            <option value="appointments">
              {ar ? "المواعيد" : "Appointments"}
            </option>
            <option value="bookings-overlay">
              {ar ? "المواعيد عائمة" : "Bookings overlay"}
            </option>
            <option value="queue-overlay">
              {ar ? "الدور عائم" : "Queue overlay"}
            </option>
          </select>
        </label>
        {receptionPreferencesAccess(actor) && (
          <button
            onClick={() => void save()}
            disabled={saving || preferences.loading || !!preferences.error}
          >
            {ar ? "حفظ عرض المكتب" : "Save workspace view"}
          </button>
        )}
        {!customizing && saveError && <p role="alert">{saveError}</p>}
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
              ×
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
              change({ layout: "split" });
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
              change({ layout: "split" });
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
            aria-label={ar ? "دور اليوم" : "Today's queue"}
          >
            <header>
              <h2>
                <ClipboardList size={20} />
                {ar ? "دور اليوم" : "Today's queue"}
              </h2>
              <button
                onClick={() =>
                  setCollapsed((current) => ({ ...current, queue: true }))
                }
                aria-label={ar ? "طي الدور" : "Collapse queue"}
              >
                −
              </button>
            </header>
            <div className="reception-filters">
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
                      {t(value)}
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
                      {t(value)}
                    </option>
                  ))}
                </select>
              </label>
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
                  onSelect={(row: ReceptionRow) => select(row)}
                />
              )}
            </State>
            <div className="reception-pagination">
              <button disabled={!day.hasPrevious} onClick={day.previousPage}>
                {ar ? "الصفحة السابقة للدور" : "Previous queue page"}
              </button>
              <span>{day.page}</span>
              <button
                disabled={!day.hasMore || day.loadingMore}
                onClick={day.loadMore}
              >
                {ar ? "الصفحة التالية للدور" : "Next queue page"}
              </button>
            </div>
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
            aria-label={ar ? "المواعيد" : "Appointments"}
          >
            <header>
              <h2>
                <CalendarDays size={20} />
                {ar ? "المواعيد" : "Appointments"}
              </h2>
              <button
                onClick={() =>
                  setCollapsed((current) => ({
                    ...current,
                    appointments: true,
                  }))
                }
                aria-label={ar ? "طي المواعيد" : "Collapse appointments"}
              >
                −
              </button>
            </header>
            <AppointmentsPanel
              clinic={clinic}
              onSelect={select}
              filters={appointmentFilters}
              onFiltersChange={setAppointmentFilters}
              columns={prefs.columns}
              density={prefs.density}
            />
            <details
              className="reception-legacy-bookings"
              onToggle={(e) => setLegacyBookings(e.currentTarget.open)}
            >
              <summary>
                {ar ? "الحجز وإدارة المواعيد" : "Book and manage appointments"}
              </summary>
              {legacyBookings && <Appointments clinic={clinic} />}
            </details>
          </section>
        )}
      </div>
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
      {advance && (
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
        !workflowContext.visitId &&
        receptionFinanceAccess(actor) && (
          <button onClick={() => setAdvance(workflowContext)}>
            {ar ? "تحصيل مقدم الموعد" : "Collect booking advance"}
          </button>
        )}
      {registration && (
        <RegistrationDialog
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

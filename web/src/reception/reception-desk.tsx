import { NumericDateInput } from "../shared/numeric-date-input";
import { fieldPlaceholder } from "../shared/field-placeholder";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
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
import { PatientSearch } from "../patients/patient-search";
import { useRegistrationSources } from "../registration/registration-sources";
import { useApplicationMutation } from "../access/application-access";
import { VisitPreparation } from "../visits/visit-preparation";
import { ReceptionRefundDialog } from "./reception-refund-dialog";
import { ReceptionVisitUnarriveDialog } from "./reception-visit-unarrive";
import { RegistrationDialog } from "../registration/registration-dialog";
import { api, list, type Row } from "../shared/api";
import "./reception-list-design.css";
import { useApp, useResource, State } from "../shared/ui";
import {
  ResourceTransitionBoundary,
  useResourceTransition,
} from "../shared/resource-transition";
import { Results } from "../clinical/clinical";
import {
  AppointmentsPanel,
  useBookingListResources,
} from "./reception-appointments";
import { QueueCounts, QueuePanel } from "./reception-queue";
import { ReceptionPagination } from "./reception-pagination";
import {
  useReceptionDayRefresh,
  useReceptionToday,
} from "./reception-day-clock";
import {
  defaultReceptionPreferences,
  projectReceptionFilters,
  projectReceptionPreferences,
  receptionCapabilities,
  receptionLabel,
  receptionPreferencesAccess,
  receptionAppointmentDay,
  type ReceptionDay,
  type ReceptionFilters,
  type ReceptionPreferences,
  type ReceptionRow,
  type ReceptionVisitAction,
} from "./reception-model";
const separatorWidth = 16;

function headerMinimumWidths(panels: (HTMLElement | null)[]) {
  // Insert all probes before reading geometry to share the forced layout.
  const probes = panels.map((panel) => {
    const header = panel?.querySelector("header");
    if (!panel || panel.hidden || !header) return null;
    const probe = header.cloneNode(true) as HTMLElement;
    probe.dataset.headerProbe = "true";
    probe.setAttribute("aria-hidden", "true");
    probe.inert = true;
    panel.append(probe);
    return { panel, probe };
  });
  const widths = probes.map((entry) => {
    if (!entry) return { singleRow: 0, twoRows: 0 };
    const { panel, probe } = entry;
    const style = getComputedStyle(panel);
    const borders =
      parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth);
    const headerStyle = getComputedStyle(probe);
    const width = (selector: string) =>
      probe.querySelector(selector)?.getBoundingClientRect().width || 0;
    const twoRows =
      Math.max(
        width("h2") +
          width(".reception-panel-header-actions") +
          parseFloat(headerStyle.columnGap),
        width(".reception-queue-counts, .reception-booking-header-controls"),
      ) +
      parseFloat(headerStyle.paddingLeft) +
      parseFloat(headerStyle.paddingRight) +
      borders;
    const singleRow = probe.getBoundingClientRect().width + borders;
    return { singleRow: Math.ceil(singleRow), twoRows: Math.ceil(twoRows) };
  });
  for (const entry of probes) entry?.probe.remove();
  return widths;
}

type ReceptionDeskProps = {
  clinic: Row;
  section?: "intake" | "results";
};

export function ReceptionDesk(props: ReceptionDeskProps) {
  return (
    <ResourceTransitionBoundary prepareInitial={false}>
      <ReceptionDeskContent {...props} />
    </ResourceTransitionBoundary>
  );
}

function ReceptionDeskContent({ clinic, section }: ReceptionDeskProps) {
  const [compactDisplayOptions, setCompactDisplayOptions] = useState(
    () => window.matchMedia("(max-width: 600px)").matches,
  );
  const [displayOptionsOpen, setDisplayOptionsOpen] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 600px)");
    const update = () => setCompactDisplayOptions(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const {
    actor,
    lang,
    t,
    workflowContext,
    updateWorkflowContext,
    receptionAccessPending,
    notify: appNotify,
  } = useApp();
  const c = receptionCapabilities(actor),
    ar = lang === "ar";
  const resourceTransition = useResourceTransition();
  const sourceSettings = useRegistrationSources();
  const patientWritable = useApplicationMutation("patients");
  const canDay = c.queueRead || c.intakeRead;
  const canFilterPayment =
    c.queueRead || c.booking || c.intakeRead || c.clinicalRead;
  const canFilterPreparation = c.intakeRead || c.clinicalRead;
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
  const safeQueueFilters = (value: ReceptionFilters): ReceptionFilters => {
    const safe = safeFilters(value);
    delete safe.fromTime;
    delete safe.toTime;
    if (["not_started", "incomplete"].includes(safe.preparation))
      safe.preparation = "needs_preparation";
    return {
      ...safe,
      status: value.status === "expected" ? "all" : value.status || "all",
    };
  };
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
  const [layoutSaveError, setLayoutSaveErrorState] = useState(false);
  const setLayoutSaveError = (failed: boolean) => {
    setLayoutSaveErrorState(failed);
    if (failed)
      appNotify(
        ar
          ? "تم تغيير العرض، لكن تعذر حفظه للحساب."
          : "The view changed, but it could not be saved to your account.",
        true,
      );
  };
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
  const preferencesLoading =
    receptionPreferencesAccess(actor) &&
    !initialized.current &&
    !preferences.error;
  useEffect(() => {
    setPrefs((current) => safePreferences(current));
    setFilters((current) => safeQueueFilters(current));
    setAppointmentFilters((current) => safeFilters(current));
  }, [canFilterPayment, canFilterPreparation]);
  const authorizedFilters = safeQueueFilters(filters);
  const query = new URLSearchParams({
    ...authorizedFilters,
    limit: "50",
    attendedOnly: "true",
    ...(filters.source ? { source: filters.source.trim() } : {}),
  }); // Financial/preparation keys are never defaults or speculative reads.
  const day = useResource<ReceptionDay>(
    canDay && !receptionAccessPending
      ? "/staff/reception/day?" + query.toString()
      : null,
    "page",
  );
  const registrationSources = Array.from(
    new Set(
      [
        ...sourceSettings.value.sources.map((source) => source.id),
        ...(day.data?.rows || []).map((row) => row.source),
        filters.source?.trim(),
      ].filter(
        (source): source is string => typeof source === "string" && !!source,
      ),
    ),
  );
  // Active types come from the clinic snapshot; types on today's rows (disabled
  // or added since the app loaded) use the names the server resolved per row.
  const visitTypeOptions = new Map<
    string,
    { nameAr?: string; nameEn?: string }
  >();
  for (const type of list(clinic.visitTypes))
    visitTypeOptions.set(type.id, { nameAr: type.nameAr, nameEn: type.nameEn });
  for (const row of day.data?.rows || [])
    if (row.visitType && !visitTypeOptions.has(row.visitType))
      visitTypeOptions.set(row.visitType, {
        nameAr: row.visitTypeNameAr,
        nameEn: row.visitTypeNameEn,
      });
  if (
    filters.visitType &&
    filters.visitType !== "all" &&
    !visitTypeOptions.has(filters.visitType)
  )
    visitTypeOptions.set(filters.visitType, {});
  const today = useReceptionToday(day.data);
  const queueDay = day.data?.day || today;
  const [selectedBookingDay, setSelectedBookingDay] = useState<string | null>(
    null,
  );
  const bookingDay = selectedBookingDay || queueDay;
  // Read bookings before the saved arrangement arrives, like the queue above.
  const bookings = useBookingListResources(
    bookingDay,
    appointmentFilters,
    c.booking && !receptionAccessPending,
  );
  const bookingCounts = bookings.counts;
  useReceptionDayRefresh(day.data, day.reload);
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
  const [filtersOpen, setFiltersOpen] = useState({
    queue: false,
    appointments: false,
  });
  const [mobileTab, setMobileTab] = useState<"queue" | "appointments">(
    canDay ? "queue" : "appointments",
  );
  const split = useRef<HTMLDivElement>(null);
  const [queueTableNavigation, setQueueTableNavigation] =
    useState<HTMLDivElement | null>(null);
  const [bookingTableNavigation, setBookingTableNavigation] =
    useState<HTMLDivElement | null>(null);
  const [panelWidths, setPanelWidths] = useState({
    available: 0,
    queue: 0,
    booking: 0,
    compactHeaders: false,
  });
  useLayoutEffect(() => {
    const element = split.current;
    if (!element) return;
    const queue = element.querySelector<HTMLElement>(".reception-queue-panel"),
      booking = element.querySelector<HTMLElement>(".reception-booking-panel");
    let intrinsicWidths: ReturnType<typeof headerMinimumWidths> | undefined;
    const measure = () => {
      const available = element.getBoundingClientRect().width;
      // The combined workspace keeps the desk mounted while its tab is hidden.
      // Hidden headers have no layout, so measure them after the desk is shown.
      if (available === 0) {
        intrinsicWidths = undefined;
        return;
      }
      intrinsicWidths ??= headerMinimumWidths([queue, booking]);
      const [queueWidths, bookingWidths] = intrinsicWidths;
      // The divider uses whole percentages; leave enough room after rounding.
      const compactHeaders =
        Math.ceil(
          ((queueWidths.singleRow + separatorWidth / 2) / available) * 100,
        ) >
          Math.floor(
            ((available - bookingWidths.singleRow - separatorWidth / 2) /
              available) *
              100,
          );
      const next = {
        available,
        queue: compactHeaders ? queueWidths.twoRows : queueWidths.singleRow,
        booking: compactHeaders
          ? bookingWidths.twoRows
          : bookingWidths.singleRow,
        compactHeaders,
      };
      setPanelWidths((current) =>
        Object.keys(next).every(
          (key) =>
            current[key as keyof typeof next] ===
            next[key as keyof typeof next],
        )
          ? current
          : next,
      );
    };
    let frame = 0;
    const scheduleMeasure = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    };
    measure();
    const observedWidths = new WeakMap<Element, number>();
    const resize = new ResizeObserver((entries) => {
      let widthChanged = false;
      for (const entry of entries) {
        if (observedWidths.get(entry.target) !== entry.contentRect.width) {
          observedWidths.set(entry.target, entry.contentRect.width);
          widthChanged = true;
        }
      }
      // Row loading and badge paging change panel height, not header minima.
      if (widthChanged) scheduleMeasure();
    });
    resize.observe(element);
    const invalidateWidths = () => {
      intrinsicWidths = undefined;
      scheduleMeasure();
    };
    const content = new MutationObserver(invalidateWidths);
    for (const panel of [queue, booking]) {
      const header = panel?.querySelector("header");
      if (!header) continue;
      content.observe(header, {
        childList: true,
        subtree: true,
        characterData: true,
      });
      for (const child of header.children) resize.observe(child);
    }
    document.fonts.addEventListener("loadingdone", invalidateWidths);
    window.addEventListener("resize", invalidateWidths);
    return () => {
      resize.disconnect();
      content.disconnect();
      if (frame) cancelAnimationFrame(frame);
      document.fonts.removeEventListener("loadingdone", invalidateWidths);
      window.removeEventListener("resize", invalidateWidths);
    };
  }, [preferencesLoading, lang, prefs.layout, canDay, c.booking, mobileTab]);
  const minimumShare = panelWidths.available
    ? Math.max(
        1,
        Math.ceil(
          ((panelWidths.queue + separatorWidth / 2) / panelWidths.available) *
            100,
        ),
      )
    : 1;
  const maximumShare = panelWidths.available
    ? Math.min(
        99,
        Math.floor(
          ((panelWidths.available - panelWidths.booking - separatorWidth / 2) /
            panelWidths.available) *
            100,
        ),
      )
    : 99;
  const splitResizable =
    panelWidths.queue > 0 &&
    panelWidths.booking > 0 &&
    minimumShare <= maximumShare;
  const clampShare = (value: number) =>
    Math.max(minimumShare, Math.min(maximumShare, value));
  const displayedQueueShare = splitResizable
    ? clampShare(prefs.queueShare)
    : prefs.queueShare;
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
  const setFilter = (key: string, value: string) => {
    const update = () =>
      setFilters((current) => ({ ...current, [key]: value }));
    if (key === "status") resourceTransition.run(update);
    else update();
  };
  const changeAppointmentFilters = (next: ReceptionFilters) => {
    const update = () => setAppointmentFilters(next);
    if (next.status !== appointmentFilters.status || resourceTransition.pending)
      resourceTransition.run(update);
    else update();
  };
  const select = (row: ReceptionRow, action: ReceptionVisitAction) => {
    if (resourceTransition.pending) return;
    if (
      row.visitId &&
      (["waiting", "in_room", "post_consultation"].includes(row.status) ||
        (row.status === "cancelled" &&
          (action === "edit" || action === "refund")))
    ) {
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
  const queueShown = canDay && (!c.booking || prefs.layout !== "appointments");
  const bookingShown = c.booking && (!canDay || prefs.layout !== "queue");
  // Legacy overlay preferences retain their data while the desk shows both lists.
  const layout =
    c.booking && canDay
      ? prefs.layout === "bookings-overlay" || prefs.layout === "queue-overlay"
        ? "split"
        : prefs.layout
      : canDay
        ? "queue"
        : "appointments";
  const searchRow =
    c.registryCreate || (c.registryRead && (c.visitCreate || c.bookingCreate));
  const displayOptions = (
    <details
      className="reception-display-options"
      open={!compactDisplayOptions || displayOptionsOpen}
      onToggle={(event) => {
        if (compactDisplayOptions)
          setDisplayOptionsOpen(event.currentTarget.open);
      }}
    >
      <summary>{ar ? "خيارات العرض" : "Display Options"}</summary>
      <div className="reception-layout-tools">
        {canDay && c.booking && (
          <div
            className="reception-view-buttons"
            aria-label={ar ? "عرض المكتب" : "Desk View"}
          >
            {(
              [
                ["both", "الانتظار والحجز", "Both Lists", PanelsTopLeft],
                ["queue", "الانتظار", "Queue Only", ClipboardList],
                ["appointments", "الحجز", "Bookings Only", CalendarDays],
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
            aria-label={ar ? "ترتيب القائمتين" : "List Arrangement"}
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
        {layoutSaveError && (
          <span className="reception-arrangement-retry">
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
                    {
                      ...safe,
                      search: "",
                      sort: view.sort,
                    },
                  );
                }
                change({ layout: view.panel });
              }}
            >
              {view.name}
            </button>
            <button
              data-action="delete"
              aria-label={(ar ? "حذف العرض " : "Delete View ") + view.name}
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
      </div>
    </details>
  );
  if (preferencesLoading)
    return <State resource={{ ...preferences, loading: true }}>{null}</State>;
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
      style={
        {
          "--queue-share": `${displayedQueueShare}%`,
          "--queue-min-width": `${panelWidths.queue}px`,
          "--booking-min-width": `${panelWidths.booking}px`,
        } as CSSProperties
      }
    >
      {searchRow && (
        <section className="reception-patient-search">
          {c.registryRead && (c.visitCreate || c.bookingCreate) && (
            <PatientSearch
              value=""
              label={ar ? "ابحث عن المريض أولًا" : "Find the Patient First"}
              maxResults={10}
              resultPresentation="reception"
              fieldPresentation="reception"
              placeholder={
                ar
                  ? "اسم المريض، رقم المريض، الهاتف أو العنوان"
                  : "Patient name, file number, phone or address"
              }
              newAfterSearch
              showNew={c.registryCreate && patientWritable}
              newLabel={ar ? "تسجيل مريض جديد" : "Register New Patient"}
              onNew={() =>
                setRegistration({
                  mode: c.visitCreate ? "arrival" : "booking",
                  newPatient: true,
                })
              }
              onSelect={(patient) =>
                setRegistration({
                  patient,
                  mode: c.visitCreate ? "arrival" : "booking",
                })
              }
            />
          )}
          {c.registryCreate && (
            <div className="reception-heading-actions">
              <button
                className="primary"
                disabled={receptionAccessPending || !patientWritable}
                onClick={() =>
                  setRegistration({
                    mode: "arrival",
                    newPatient: true,
                    patientOnly: true,
                  })
                }
              >
                <UserPlus size={17} aria-hidden="true" />
                {ar ? "مريض جديد" : "New Patient"}
              </button>
            </div>
          )}
          {displayOptions}
        </section>
      )}
      {!searchRow && displayOptions}
      <div
        className="reception-mobile-tabs"
        role="tablist"
        aria-label={ar ? "لوحات المكتب" : "Desk Panels"}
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
              change({ layout: "appointments" });
            }}
          >
            {ar ? "المواعيد" : "Appointments"}
          </button>
        )}
      </div>
      <div
        className="reception-panels"
        ref={split}
        data-resizable={splitResizable}
        data-compact-headers={panelWidths.compactHeaders}
      >
        {canDay && (
          <section
            className="reception-panel reception-queue-panel"
            hidden={!queueShown}
            aria-label={ar ? "قائمة الانتظار" : "Waiting List"}
          >
            <header>
              <h2>
                <ClipboardList size={20} aria-hidden="true" />
                {ar ? "قائمة الانتظار" : "Waiting List"}
              </h2>
              <QueueCounts
                day={day.data}
                selectedStatus={filters.status}
                onStatusChange={(status) => setFilter("status", status)}
              />
              <div className="reception-panel-header-actions">
                {layout !== "split" && (
                  <div
                    className="reception-table-navigation-slot"
                    ref={setQueueTableNavigation}
                  />
                )}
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
                {c.booking && (
                  <button
                    onClick={() => change({ layout: "appointments" })}
                    aria-label={ar ? "طي الدور" : "Collapse Queue"}
                  >
                    <Minus size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
            </header>
            <div
              className="reception-filters"
              id="reception-queue-filters"
              hidden={!filtersOpen.queue}
            >
              <div className="reception-filter-fields">
                <label>
                  {ar ? "بحث" : "Search"}
                  <input
                    placeholder={fieldPlaceholder(
                      ar ? "بحث" : "Search",
                      "search",
                    )}
                    type="search"
                    maxLength={200}
                    value={filters.search || ""}
                    onChange={(e) => setFilter("search", e.target.value)}
                  />
                </label>
                <label>
                  {ar ? "أولوية الزيارة" : "Visit Priority"}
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
                {canFilterPayment && (
                  <label>
                    <span>{ar ? "حالة الدفع" : "Payment Status"}</span>
                    <select
                      aria-label={ar ? "حالة الدفع" : "Payment Status"}
                      value={filters.payment || "all"}
                      onChange={(event) =>
                        setFilter("payment", event.target.value)
                      }
                    >
                      <option value="all">{t("all")}</option>
                      <option value="paid">{ar ? "تم الدفع" : "Paid"}</option>
                      <option value="unpaid">
                        {ar ? "غير مدفوع" : "Unpaid"}
                      </option>
                    </select>
                  </label>
                )}
                {canFilterPreparation && (
                  <label>
                    <span>{ar ? "حالة التجهيز" : "Preparation Status"}</span>
                    <select
                      aria-label={ar ? "حالة التجهيز" : "Preparation Status"}
                      value={filters.preparation || "all"}
                      onChange={(event) =>
                        setFilter("preparation", event.target.value)
                      }
                    >
                      <option value="all">{t("all")}</option>
                      <option value="complete">{ar ? "جاهز" : "Ready"}</option>
                      <option value="needs_preparation">
                        {ar ? "غير جاهز" : "Not Ready"}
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
                    {[...visitTypeOptions].map(([id, type]) => (
                      <option key={id} value={id}>
                        {(ar ? type.nameAr : type.nameEn) ||
                          (ar ? type.nameEn : type.nameAr) ||
                          id}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {ar ? "مصدر التسجيل" : "Registration Source"}
                  <select
                    value={filters.source || ""}
                    onChange={(e) => setFilter("source", e.target.value)}
                  >
                    <option value="">{t("all")}</option>
                    {registrationSources.map((source) => (
                      <option key={source} value={source}>
                        {sourceSettings.label(source)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {ar ? "ترتيب حسب" : "Sort by"}
                  <select
                    value={filters.sort || "queue"}
                    onChange={(e) => setFilter("sort", e.target.value)}
                  >
                    {(
                      [
                        ["queue", "الدور", "Queue Order"],
                        ["slot", "وقت الموعد", "Appointment Time"],
                        ["arrival", "وقت الوصول", "Arrival Time"],
                        ["name", "اسم المريض", "Patient Name"],
                      ] as const
                    ).map(([value, arabic, english]) => (
                      <option key={value} value={value}>
                        {ar ? arabic : english}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
            <div
              className="reception-list-content"
              aria-busy={resourceTransition.pending}
              inert={resourceTransition.pending || undefined}
            >
              <State
                resource={{
                  loading: day.loading,
                  error: day.error,
                  errorCode: day.errorCode,
                  reload: day.reload,
                }}
              >
                {day.data && (
                  <QueuePanel
                    tableNavigationTarget={
                      layout !== "split" ? queueTableNavigation : undefined
                    }
                    clinic={clinic}
                    day={day.data}
                    filters={authorizedFilters}
                    columns={prefs.columns}
                    density={prefs.density}
                    presentation={layout === "split" ? "compact" : "ledger"}
                    reorderSort={authorizedFilters.sort || "queue"}
                    reorderScope={`${queueDay}|${query.toString()}|page:${day.page}`}
                    reorderFetching={
                      resourceTransition.pending ||
                      day.fetching ||
                      day.loading ||
                      day.loadingMore
                    }
                    onReordered={day.reload}
                    reorderError={day.error}
                    onAction={(row, action) => select(row, action)}
                  />
                )}
              </State>
              <ReceptionPagination
                page={day.page}
                hasPrevious={day.hasPrevious}
                hasMore={day.hasMore}
                loading={
                  resourceTransition.pending || day.loading || day.loadingMore
                }
                onPrevious={day.previousPage}
                onNext={day.loadMore}
                previousLabel={
                  ar ? "الصفحة السابقة للدور" : "Previous Queue Page"
                }
                nextLabel={ar ? "الصفحة التالية للدور" : "Next Queue Page"}
              />
            </div>
          </section>
        )}
        {canDay && c.booking && layout === "split" && splitResizable && (
          <div
            className="reception-separator"
            role="separator"
            aria-label={ar ? "عرض الدور" : "Queue Width"}
            aria-orientation="vertical"
            aria-valuemin={minimumShare}
            aria-valuemax={maximumShare}
            aria-valuenow={displayedQueueShare}
            tabIndex={0}
            onKeyDown={(e) => {
              if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
              e.preventDefault();
              const grow = ar ? e.key === "ArrowLeft" : e.key === "ArrowRight";
              change({
                queueShare: clampShare(displayedQueueShare + (grow ? 1 : -1)),
              });
            }}
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.focus();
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
                queueShare: clampShare(Math.round((x / box.width) * 100)),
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
            aria-label={ar ? "قائمة الحجز" : "Booking List"}
          >
            <header>
              <h2>
                <CalendarDays size={20} aria-hidden="true" />
                {ar ? "قائمة الحجز" : "Booking List"}
              </h2>
              <div className="reception-booking-header-controls">
                <NumericDateInput
                  className="reception-booking-date reception-list-date"
                  aria-label={ar ? "تاريخ الحجز" : "Booking Date"}
                  value={bookingDay}
                  onValue={(value) =>
                    resourceTransition.run(() =>
                      setSelectedBookingDay(value || null),
                    )
                  }
                />
                <div
                  className="reception-counts reception-booking-statuses"
                  role="group"
                  aria-label={ar ? "حالة الحجز" : "Booking Status"}
                  aria-busy={!bookingCounts}
                >
                  {(["scheduled", "cancelled"] as const).map((status) => (
                    <button
                      key={status}
                      type="button"
                      data-status={status}
                      aria-pressed={
                        (appointmentFilters.status === "cancelled"
                          ? "cancelled"
                          : "scheduled") === status
                      }
                      onClick={() =>
                        resourceTransition.run(() =>
                          setAppointmentFilters((current) => ({
                            ...current,
                            status,
                          })),
                        )
                      }
                    >
                      <b>{bookingCounts?.[status] ?? "—"}</b>
                      {status === "cancelled"
                        ? ar
                          ? "ملغى"
                          : "Cancelled"
                        : ar
                          ? "حجز"
                          : "Booked"}
                    </button>
                  ))}
                </div>
              </div>
              <div className="reception-panel-header-actions">
                {layout !== "split" && (
                  <div
                    className="reception-table-navigation-slot"
                    ref={setBookingTableNavigation}
                  />
                )}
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
                {canDay && (
                  <button
                    onClick={() => change({ layout: "queue" })}
                    aria-label={ar ? "طي المواعيد" : "Collapse Appointments"}
                  >
                    <Minus size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
            </header>
            <div
              className="reception-list-content"
              aria-busy={resourceTransition.pending}
              inert={resourceTransition.pending || undefined}
            >
              <AppointmentsPanel
                clinic={clinic}
                day={bookingDay}
                attendanceClock={day.data}
                attendanceAvailable={
                  !resourceTransition.pending && !day.fetching && !day.error
                }
                refreshWorkday={day.reload}
                filtersOpen={filtersOpen.appointments}
                filterId="reception-appointment-filters"
                bookings={bookings}
                onSelect={(appointment) => {
                  if (resourceTransition.pending) return;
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
                onFiltersChange={changeAppointmentFilters}
                columns={prefs.columns}
                density={prefs.density}
                paymentFilter={canFilterPayment}
                presentation={layout === "split" ? "compact" : "ledger"}
                tableNavigationTarget={
                  layout !== "split" ? bookingTableNavigation : undefined
                }
              />
            </div>
          </section>
        )}
      </div>
      {section === "results" && c.resultsRead && <Results />}
      {preparation?.action === "unarrive" ? (
        <ReceptionVisitUnarriveDialog
          row={preparation.visit}
          onClose={() => setPreparation(null)}
          onSaved={() => day.reload()}
        />
      ) : preparation?.action === "refund" ? (
        <ReceptionRefundDialog
          row={preparation.visit}
          clinic={clinic}
          onClose={() => setPreparation(null)}
          onSaved={() => day.reload()}
        />
      ) : (
        preparation && (
          <VisitPreparation
            clinic={clinic}
            visit={preparation.visit}
            focus={preparation.action}
            onClose={() => {
              setPreparation(null);
              day.reload();
            }}
          />
        )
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
            ? "اختر مهمة مصرحًا بها من رئيسية الاستقبال"
            : "Choose an authorized task from reception home"}
        </p>
      )}
    </div>
  );
}

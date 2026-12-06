import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Clock3, Copy, Globe2, Info, Search, Users } from "lucide-react";
import { api, ApiError, type Row } from "../shared/api";
import { ActionButton } from "../shared/action-button";
import {
  AdministrationEditorLayout,
  AdministrationSelectionPrompt,
  AdministrationStatus,
} from "../administration/administration-design";
import {
  useApplicationMutation,
  useApplicationOperation,
} from "../access/application-access";
import { weekdayLabel, workingDays } from "../clinic-settings/clinic-setup-fields";
import { useListPage } from "../shared/list-page";
import { useOperationFeedback } from "../shared/operation-feedback";
import { ReceptionPagination } from "../reception/reception-pagination";
import { Card, Rows, useApp } from "../shared/ui";
import {
  copyWorkingDayCapacity,
  scheduleWithDailyCapacity,
} from "./daily-capacity-settings-model";
import {
  PortalCapacityEditor,
  portalCapacityDrafts,
  portalCapacityValue,
  type PortalCapacityDraft,
} from "./portal-capacity-fields";
import {
  visitCapacityDrafts,
  type VisitCapacityDraft,
} from "../visits/visit-capacity-fields";
import "./daily-capacity-settings.css";

function CapacityField({
  value,
  label,
  priority,
  onChange,
}: {
  value: string;
  label: string;
  priority: "normal" | "urgent";
  onChange: (value: string) => void;
}) {
  const { lang } = useApp();
  const ar = lang === "ar",
    help = useId();
  const requiresOverride = value.trim() !== "" && Number(value) === 0;
  return (
    <label className="field daily-capacity-field" data-priority={priority}>
      <span>
        {priority === "normal"
          ? ar
            ? "زيارات عادية / يوم"
            : "Normal Visits / Day"
          : ar
            ? "زيارات عاجلة / يوم"
            : "Urgent Visits / Day"}
      </span>
      <input
        type="number"
        lang="en"
        dir="ltr"
        min={0}
        step={1}
        value={value}
        placeholder={ar ? "بلا حد" : "No limit"}
        aria-label={label}
        aria-describedby={requiresOverride ? help : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {requiresOverride && (
        <span id={help} className="small daily-capacity-field-hint">
          {ar ? "يتطلب تجاوز السعة" : "Requires a Capacity Override"}
        </span>
      )}
    </label>
  );
}

export function DailyCapacitySettings({
  values,
  refreshing = false,
  readError = "",
  reload,
}: {
  values: Row;
  refreshing?: boolean;
  readError?: string;
  reload?: () => void;
}) {
  const { lang, online, changed, notify } = useApp();
  const ar = lang === "ar";
  const portalTitle = ar
    ? "حدود الحجز عبر بوابة المرضى"
    : "Patient Portal Booking Limits";
  const writable = useApplicationMutation();
  const canEdit = useApplicationOperation("settings.manage");
  const incoming = values.schedule || {},
    incomingVersion = values._versions?.schedule || 0;
  const [snapshot, setSnapshot] = useState({
    value: incoming,
    version: incomingVersion,
  });
  const days = workingDays(snapshot.value);
  const types: Row[] = snapshot.value.visitTypes || [];
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [draft, setDraft] = useState<VisitCapacityDraft | null>(null);
  // Both editors save the same versioned schedule, so only one is open at a time.
  const [portalDraft, setPortalDraft] = useState<PortalCapacityDraft | null>(
    null,
  );
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("enabled");
  const [copySource, setCopySource] = useState("");
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [, setError, reportError, inlineError] = useOperationFeedback();
  const submitting = useRef(false);
  const totals = useRef<HTMLFieldSetElement>(null);
  const portalFields = useRef<HTMLFieldSetElement>(null);
  const copyHelp = useId();
  const stale = conflict || incomingVersion > snapshot.version;
  const blocked =
    !canEdit ||
    !writable ||
    !online ||
    busy ||
    refreshing ||
    !!readError ||
    stale;
  const selected = days.find((day) => day.day === selectedDay);
  const editing = !!draft;
  const editingPortal = !!portalDraft;
  const capacities = visitCapacityDrafts(snapshot.value);
  const current = draft || (selected ? capacities[selected.day] : null);
  const copyDays = days.filter((day) => day.enabled && day.day !== selectedDay);
  const source = copyDays.find((day) => String(day.day) === copySource);
  const name = (type: Row) =>
    String(
      type[ar ? "nameAr" : "nameEn"] ||
        type[ar ? "nameEn" : "nameAr"] ||
        (ar ? "نوع زيارة" : "Visit Type"),
    );
  const query = search.trim().toLocaleLowerCase();
  const visible = types.filter(
    (type) =>
      (filter === "all" ||
        (type.enabled !== false) === (filter === "enabled")) &&
      (!query ||
        [type.nameAr, type.nameEn].some((value) =>
          String(value || "")
            .toLocaleLowerCase()
            .includes(query),
        )),
  );
  const pagination = useListPage(
    visible,
    JSON.stringify([selectedDay, query, filter]),
  );

  useEffect(() => {
    if (incomingVersion > snapshot.version && !draft && !portalDraft && !busy) {
      setSnapshot({ value: incoming, version: incomingVersion });
      setConflict(false);
    }
  }, [incoming, incomingVersion, snapshot.version, draft, portalDraft, busy]);
  useEffect(() => {
    if (editing) totals.current?.querySelector("input")?.focus();
  }, [editing]);
  useEffect(() => {
    if (editingPortal) portalFields.current?.querySelector("input")?.focus();
  }, [editingPortal]);

  function cancel() {
    setDraft(null);
    setPortalDraft(null);
    setConflict(false);
    setError("");
  }
  function copyToDraft() {
    if (blocked || !draft || !selected?.enabled || !source) return;
    setDraft(copyWorkingDayCapacity(draft, capacities[source.day], types));
    setCopySource("");
    setError("");
    totals.current?.querySelector("input")?.focus();
  }
  function update(
    priority: "normal" | "urgent",
    value: string,
    visitType?: string,
  ) {
    setDraft((draft) => {
      if (!draft) return draft;
      if (!visitType) return { ...draft, [priority]: value };
      const existing = draft.visitTypes.some(
        (type) => type.visitType === visitType,
      );
      return {
        ...draft,
        visitTypes: existing
          ? draft.visitTypes.map((type) =>
              type.visitType === visitType
                ? { ...type, [priority]: value }
                : type,
            )
          : [
              ...draft.visitTypes,
              { visitType, normal: "", urgent: "", [priority]: value },
            ],
      };
    });
  }
  function saveDay(event: FormEvent) {
    event.preventDefault();
    if (!draft || !selected?.enabled) return;
    void save(
      () => scheduleWithDailyCapacity(snapshot.value, draft, lang),
      ar
        ? "تم حفظ سعة الحجز لهذا اليوم"
        : "Booking capacity saved for this day",
    );
  }
  function savePortal(event: FormEvent) {
    event.preventDefault();
    if (!portalDraft) return;
    void save(
      () => ({
        ...snapshot.value,
        portalLimits: portalCapacityValue(portalDraft, types, lang),
      }),
      ar ? "تم حفظ حدود حجز البوابة" : "Portal booking limits saved",
    );
  }
  async function save(build: () => Row, savedMessage: string) {
    if (blocked || submitting.current) return;
    setError("");
    let value: Row;
    try {
      value = build();
    } catch (failure) {
      reportError(failure);
      return;
    }
    submitting.current = true;
    setBusy(true);
    try {
      const result = await api<Row>("/staff/settings/schedule", "PUT", {
        version: snapshot.version,
        value,
      });
      setSnapshot({ value: result.value, version: result.version });
      setDraft(null);
      setPortalDraft(null);
      setConflict(false);
      notify(savedMessage);
      changed();
    } catch (failure) {
      reportError(failure);
      if (
        failure instanceof ApiError &&
        (failure.httpStatus === 409 || failure.code === "conflict")
      ) {
        setConflict(true);
        reload?.();
      }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  function field(priority: "normal" | "urgent", type?: Row) {
    if (!selected || !current) return null;
    const typeDraft = type
      ? current.visitTypes.find((row) => row.visitType === type.id)
      : current;
    const dayName = weekdayLabel(selected.day, lang);
    const label = type
      ? ar
        ? `الحد اليومي للزيارات ${priority === "normal" ? "العادية" : "العاجلة"} لنوع الزيارة ${name(type)} يوم ${dayName}`
        : `${dayName} ${priority} limit: ${name(type)}`
      : ar
        ? `الحد اليومي للزيارات ${priority === "normal" ? "العادية" : "العاجلة"} يوم ${dayName}`
        : `${dayName} daily ${priority} limit`;
    return (
      <CapacityField
        priority={priority}
        value={typeDraft?.[priority] || ""}
        label={label}
        onChange={(value) => update(priority, value, type?.id)}
      />
    );
  }

  return (
    <div className="daily-capacity-settings">
      {(stale || readError) && (
        <div className="callout" role="alert">
          <p>
            {readError ||
              (ar
                ? "تغيرت الإعدادات أثناء التعديل. حمّل النسخة الأحدث قبل الحفظ."
                : "Settings changed while editing. Load the latest version before saving.")}
          </p>
          <button
            type="button"
            disabled={busy || refreshing}
            onClick={() => {
              if (readError) reload?.();
              else {
                setSnapshot({ value: incoming, version: incomingVersion });
                cancel();
              }
            }}
          >
            {stale && !readError
              ? ar
                ? "تحميل النسخة الأحدث وإلغاء التعديل"
                : "Load Latest and Discard Edits"
              : ar
                ? "إعادة المحاولة"
                : "Retry"}
          </button>
        </div>
      )}
      {inlineError && (
        <p className="callout" role="alert">
          {inlineError}
        </p>
      )}
      {!days.some((day) => day.enabled) && (
        <p className="callout" role="status">
          {ar
            ? "حدد أيام العمل من «مواعيد العيادة» أولاً لتعديل سعة الحجز."
            : "Set working days in Clinic hours before editing booking capacity."}
        </p>
      )}
      <AdministrationEditorLayout
        compact
        navigation={
          <Card
            className="daily-capacity-sidebar"
            title={ar ? "أسبوع العمل" : "Working Week"}
          >
            <div data-touch-table="keep">
              <Rows
                rows={days.map((day) => ({ ...day, id: String(day.day) }))}
                columns={[
                  {
                    key: "day",
                    title: ar ? "اليوم" : "Day",
                    render: (day) => (
                      <strong>{weekdayLabel(day.day, lang)}</strong>
                    ),
                  },
                  {
                    key: "dailyTotal",
                    title: ar ? "إجمالي اليوم" : "Daily Total",
                    render: (day) => {
                      if (!day.enabled) return null;
                      const { normal, urgent } = capacities[day.day];
                      const unlimited = ar ? "بلا حد" : "No limit";
                      return (
                        <div className="daily-capacity-summary small">
                          <span>
                            {ar ? "عادية" : "Normal"}{" "}
                            <bdi>{normal || unlimited}</bdi>
                          </span>
                          <span>
                            {ar ? "عاجلة" : "Urgent"}{" "}
                            <bdi>{urgent || unlimited}</bdi>
                          </span>
                        </div>
                      );
                    },
                  },
                  {
                    key: "enabled",
                    title: ar ? "الحالة" : "Status",
                    render: (day) => (
                      <AdministrationStatus
                        tone={day.enabled ? "success" : "neutral"}
                      >
                        {day.enabled
                          ? ar
                            ? "يوم عمل"
                            : "Working Day"
                          : ar
                            ? "مغلق"
                            : "Closed"}
                      </AdministrationStatus>
                    ),
                  },
                ]}
                emptyContext="records"
                rowLabel={(day) => weekdayLabel(day.day, lang)}
                rowSelectClassName="daily-capacity-day-select"
                scrollLabel={ar ? "أيام الأسبوع" : "Days of the Week"}
                selectedId={String(selectedDay ?? "")}
                selectionDisabled={editing || busy}
                onSelect={(day) => {
                  setSelectedDay(day.day);
                  setError("");
                }}
              />
            </div>
          </Card>
        }
      >
        <Card
          className="daily-capacity-details"
          title={ar ? "تفاصيل السعة اليومية" : "Daily Capacity Details"}
        >
          {selected && current ? (
            <>
              <header className="daily-capacity-day-header">
                <div>
                  <h3>{weekdayLabel(selected.day, lang)}</h3>
                  <p>
                    {selected.enabled ? (
                      <>
                        <Clock3 size={15} aria-hidden="true" />
                        {selected.periods.map((period, index) => (
                          <span key={index}>
                            {index > 0 && (ar ? "، " : ", ")}
                            <bdi dir="ltr">
                              {period.opens} – {period.closes}
                            </bdi>
                          </span>
                        ))}
                      </>
                    ) : ar ? (
                      "يوم إغلاق؛ الحدود المحفوظة تُستخدم عند إعادة تفعيله."
                    ) : (
                      "Closed day; saved limits apply when the day is enabled again."
                    )}
                  </p>
                </div>
                {!editing && (
                  <ActionButton
                    action="edit"
                    type="button"
                    disabled={blocked || editingPortal || !selected.enabled}
                    onClick={() => {
                      setDraft(structuredClone(current));
                      setCopySource("");
                      setError("");
                    }}
                  >
                    {ar ? "تعديل" : "Edit"}
                  </ActionButton>
                )}
              </header>
              <form onSubmit={saveDay}>
                <fieldset
                  className="daily-capacity-totals daily-capacity-day-totals"
                  ref={totals}
                  disabled={!editing || blocked || !selected.enabled}
                >
                  <legend>{ar ? "إجمالي اليوم" : "Daily Total"}</legend>
                  <div className="daily-capacity-inputs">
                    {field("normal")}
                    {field("urgent")}
                  </div>
                </fieldset>
                <p className="daily-capacity-help muted small">
                  <Info size={16} aria-hidden="true" />
                  <span>
                    {ar
                      ? "يُطبّق إجمالي اليوم وحد نوع الزيارة معًا. الحقل الفارغ بلا حد. الصفر يتطلب تجاوز السعة وفق قواعد الحجز."
                      : "Daily and visit-type limits both apply. Blank means no limit. Zero requires a capacity override under the booking rules."}
                  </span>
                </p>
                {editing && copyDays.length > 0 && (
                  <fieldset
                    className="daily-capacity-copy"
                    disabled={blocked || !selected.enabled}
                  >
                    <div className="daily-capacity-copy-controls">
                      <label className="field">
                        <span>
                          {ar ? "نسخ السعة من" : "Copy Capacity From"}
                        </span>
                        <select
                          value={copySource}
                          aria-describedby={copyHelp}
                          onChange={(event) =>
                            setCopySource(event.target.value)
                          }
                        >
                          <option value="">
                            {ar ? "اختر يوم عمل" : "Choose a working day"}
                          </option>
                          {copyDays.map((day) => (
                            <option key={day.day} value={day.day}>
                              {weekdayLabel(day.day, lang)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button
                        type="button"
                        disabled={!source}
                        onClick={copyToDraft}
                      >
                        <Copy size={16} aria-hidden="true" />
                        {ar ? "نسخ إلى المسودة" : "Copy to Draft"}
                      </button>
                    </div>
                    <p id={copyHelp} className="muted small">
                      {ar
                        ? "يستبدل النسخ إجمالي اليوم وحدود أنواع الزيارات المفعّلة في المسودة. اضغط «حفظ» لتطبيقها."
                        : "Copying replaces the daily totals and enabled visit-type limits in the draft. Select Save to apply them."}
                    </p>
                  </fieldset>
                )}
                <section
                  className="daily-capacity-types"
                  aria-label={ar ? "حدود أنواع الزيارات" : "Visit-Type Limits"}
                >
                  <header className="daily-capacity-types-heading">
                    <h3>{ar ? "حدود أنواع الزيارات" : "Visit-Type Limits"}</h3>
                    <span className="muted small">
                      <bdi dir="ltr">
                        {visible.length} / {types.length}
                      </bdi>
                    </span>
                  </header>
                  <div className="daily-capacity-type-tools">
                    <label className="daily-capacity-search">
                      <Search size={18} aria-hidden="true" />
                      <input
                        type="search"
                        value={search}
                        aria-label={
                          ar ? "البحث في أنواع الزيارات" : "Search Visit Types"
                        }
                        placeholder={
                          ar ? "ابحث عن نوع زيارة…" : "Search visit types…"
                        }
                        onChange={(event) => setSearch(event.target.value)}
                        onKeyDown={(event) => {
                          if (
                            event.key === "Enter" &&
                            !event.nativeEvent.isComposing
                          )
                            event.preventDefault();
                        }}
                      />
                    </label>
                    <label className="field">
                      <span>
                        {ar ? "عرض أنواع الزيارات" : "Show Visit Types"}
                      </span>
                      <select
                        value={filter}
                        aria-label={
                          ar ? "عرض أنواع الزيارات" : "Show Visit Types"
                        }
                        onChange={(event) => setFilter(event.target.value)}
                      >
                        <option value="enabled">
                          {ar ? "الفعّالة" : "Enabled"}
                        </option>
                        <option value="all">
                          {ar ? "كل الأنواع" : "All Types"}
                        </option>
                        <option value="disabled">
                          {ar ? "غير الفعّالة" : "Disabled"}
                        </option>
                      </select>
                    </label>
                  </div>
                  <fieldset
                    className="daily-capacity-type-fields"
                    disabled={!editing || blocked || !selected.enabled}
                  >
                    {pagination.rows.map((type) => (
                      <section
                        className="daily-capacity-type-row"
                        key={type.id}
                        aria-label={name(type)}
                      >
                        <div className="daily-capacity-type-title">
                          <strong dir="auto">{name(type)}</strong>
                          {type.enabled === false && (
                            <AdministrationStatus>
                              {ar ? "غير فعّال" : "Disabled"}
                            </AdministrationStatus>
                          )}
                        </div>
                        <div className="daily-capacity-inputs">
                          {field("normal", type)}
                          {field("urgent", type)}
                        </div>
                      </section>
                    ))}
                  </fieldset>
                  {pagination.paginated && (
                    <ReceptionPagination {...pagination} />
                  )}
                  {!visible.length && (
                    <p className="empty" data-empty-state="true">
                      {types.length
                        ? ar
                          ? "لا توجد أنواع مطابقة للبحث أو التصفية."
                          : "No visit types match this search or filter."
                        : ar
                          ? "أضف أنواع الزيارات لتحديد حدود منفصلة لها. يمكنك ضبط إجمالي اليوم الآن."
                          : "Add visit types to set separate limits. You can set daily totals now."}
                    </p>
                  )}
                </section>
                {editing && (
                  <div className="daily-capacity-actions">
                    <ActionButton
                      key="save"
                      action="save"
                      type="submit"
                      busy={busy}
                      disabled={blocked || !selected.enabled}
                    >
                      {ar ? "حفظ" : "Save"}
                    </ActionButton>
                    <ActionButton
                      key="cancel"
                      action="cancel"
                      type="button"
                      disabled={busy}
                      onClick={cancel}
                    >
                      {ar ? "إلغاء" : "Cancel"}
                    </ActionButton>
                  </div>
                )}
              </form>
            </>
          ) : (
            <AdministrationSelectionPrompt
              icon={Users}
              title={ar ? "اختر يومًا" : "Select a Day"}
            >
              {ar
                ? "اختر يومًا من القائمة لعرض سعة الحجز وحدود كل نوع زيارة فيه."
                : "Choose a day from the list to view its booking capacity and limits by visit type."}
            </AdministrationSelectionPrompt>
          )}
        </Card>
      </AdministrationEditorLayout>
      <Card
        className="booking-capacity-portal"
        title={portalTitle}
        icon={<Globe2 size={20} />}
        aside={
          !editingPortal && (
            <ActionButton
              action="edit"
              type="button"
              disabled={blocked || editing}
              onClick={() => {
                setPortalDraft(portalCapacityDrafts(snapshot.value));
                setError("");
              }}
            >
              {ar ? "تعديل حدود البوابة" : "Edit Portal Limits"}
            </ActionButton>
          )
        }
      >
        <form onSubmit={savePortal}>
          <fieldset
            className="daily-capacity-totals"
            ref={portalFields}
            disabled={!editingPortal || blocked}
          >
            <PortalCapacityEditor
              showHeading={false}
              draft={portalDraft || portalCapacityDrafts(snapshot.value)}
              visitTypes={types}
              onChange={setPortalDraft}
            />
          </fieldset>
          {editingPortal && (
            <div className="daily-capacity-actions">
              <ActionButton
                key="save"
                action="save"
                type="submit"
                busy={busy}
                disabled={blocked}
              >
                {ar ? "حفظ حدود البوابة" : "Save Portal Limits"}
              </ActionButton>
              <ActionButton
                key="cancel"
                action="cancel"
                type="button"
                disabled={busy}
                onClick={cancel}
              >
                {ar ? "إلغاء" : "Cancel"}
              </ActionButton>
            </div>
          )}
        </form>
      </Card>
    </div>
  );
}

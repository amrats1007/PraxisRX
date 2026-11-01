import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Search } from "lucide-react";
import { api, ApiError, type Row } from "./api";
import { ActionButton } from "./action-button";
import {
  AdministrationEditorLayout,
  AdministrationStatus,
} from "./administration-design";
import {
  useApplicationMutation,
  useApplicationOperation,
} from "./application-access";
import { weekdayLabel, workingDays } from "./clinic-setup-fields";
import { FormActionControls } from "./form-action-controls";
import { useOperationFeedback } from "./operation-feedback";
import { Card, useApp } from "./ui";
import { scheduleWithDailyCapacity } from "./daily-capacity-settings-model";
import {
  visitCapacityDrafts,
  type VisitCapacityDraft,
} from "./visit-capacity-fields";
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
  return (
    <label className="field daily-capacity-field">
      <span>
        {priority === "normal"
          ? ar
            ? "زيارات عادية / يوم"
            : "Normal visits / day"
          : ar
            ? "زيارات عاجلة / يوم"
            : "Urgent visits / day"}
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
        aria-describedby={help}
        onChange={(event) => onChange(event.target.value)}
      />
      <span id={help} className="muted small daily-capacity-field-hint">
        {!value.trim()
          ? ar
            ? "بلا حد لهذه الفئة"
            : "No limit for this category"
          : Number(value) === 0
            ? ar
              ? "الحجز بواسطة الموظفين فقط"
              : "Staff booking only"
            : ar
              ? "يُطبّق مع باقي حدود اليوم"
              : "Other daily limits also apply"}
      </span>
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
  const [selectedDay, setSelectedDay] = useState(
    () => days.find((day) => day.enabled)?.day ?? 0,
  );
  const [draft, setDraft] = useState<VisitCapacityDraft | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("enabled");
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [, setError, reportError, inlineError] = useOperationFeedback();
  const submitting = useRef(false);
  const totals = useRef<HTMLFieldSetElement>(null);
  const stale = conflict || incomingVersion > snapshot.version;
  const blocked =
    !canEdit ||
    !writable ||
    !online ||
    busy ||
    refreshing ||
    !!readError ||
    stale;
  const selected = days.find((day) => day.day === selectedDay)!;
  const editing = !!draft;
  const capacities = visitCapacityDrafts(snapshot.value);
  const current = draft || capacities[selectedDay];
  const name = (type: Row) =>
    String(
      type[ar ? "nameAr" : "nameEn"] ||
        type[ar ? "nameEn" : "nameAr"] ||
        (ar ? "نوع زيارة" : "Visit type"),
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

  useEffect(() => {
    if (incomingVersion > snapshot.version && !draft && !busy) {
      setSnapshot({ value: incoming, version: incomingVersion });
      setConflict(false);
    }
  }, [incoming, incomingVersion, snapshot.version, draft, busy]);
  useEffect(() => {
    if (editing) totals.current?.querySelector("input")?.focus();
  }, [editing]);

  function cancel() {
    setDraft(null);
    setConflict(false);
    setError("");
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
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || blocked || !selected.enabled || submitting.current) return;
    setError("");
    let value: Row;
    try {
      value = scheduleWithDailyCapacity(snapshot.value, draft, lang);
    } catch (failure) {
      setError((failure as Error).message);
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
      setConflict(false);
      notify(
        ar
          ? "تم حفظ سعة الحجز لهذا اليوم"
          : "Booking capacity saved for this day",
      );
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
  const summary = (value: string) =>
    value === ""
      ? ar
        ? "بلا حد"
        : "No limit"
      : value === "0"
        ? ar
          ? "0 · حجز الموظفين فقط"
          : "0 · Staff booking only"
        : value;
  function field(priority: "normal" | "urgent", type?: Row) {
    const typeDraft = type
      ? current.visitTypes.find((row) => row.visitType === type.id)
      : current;
    const dayName = weekdayLabel(selectedDay, lang);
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
    <Card className="daily-capacity-settings">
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
                setDraft(null);
                setConflict(false);
                setError("");
              }
            }}
          >
            {stale && !readError
              ? ar
                ? "تحميل النسخة الأحدث وإلغاء التعديل"
                : "Load latest and discard edit"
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
        className="daily-capacity-builder"
        navigation={
          <Card className="daily-capacity-sidebar">
            <h3>{ar ? "أيام الأسبوع" : "Weekdays"}</h3>
            <nav
              className="daily-capacity-day-list"
              aria-label={ar ? "اختر يوم الحجز" : "Choose booking day"}
            >
              {days.map((day) => {
                const limits = capacities[day.day];
                const custom = limits.visitTypes.filter(
                  (type) => type.normal !== "" || type.urgent !== "",
                ).length;
                return (
                  <button
                    type="button"
                    className="daily-capacity-day-select"
                    key={day.day}
                    aria-label={weekdayLabel(day.day, lang)}
                    aria-pressed={selectedDay === day.day}
                    disabled={editing || busy}
                    onClick={() => {
                      setSelectedDay(day.day);
                      setError("");
                    }}
                  >
                    <span className="daily-capacity-day-title">
                      <strong>{weekdayLabel(day.day, lang)}</strong>
                      <AdministrationStatus
                        tone={day.enabled ? "success" : "neutral"}
                      >
                        {day.enabled
                          ? ar
                            ? "يوم عمل"
                            : "Working day"
                          : ar
                            ? "مغلق"
                            : "Closed"}
                      </AdministrationStatus>
                    </span>
                    <span className="daily-capacity-day-summary">
                      <span>
                        {ar ? "عادية" : "Normal"}: {summary(limits.normal)}
                      </span>
                      <span>
                        {ar ? "عاجلة" : "Urgent"}: {summary(limits.urgent)}
                      </span>
                    </span>
                    {custom > 0 && (
                      <span className="muted small">
                        {ar
                          ? `أنواع لها حدود: ${custom}`
                          : `Types with limits: ${custom}`}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </Card>
        }
      >
        <Card className="daily-capacity-details">
          <header className="admin-section-heading">
            <div>
              <h3>{weekdayLabel(selectedDay, lang)}</h3>
              <p>
                {selected.enabled ? (
                  <bdi dir="ltr">
                    {selected.opens} – {selected.closes}
                  </bdi>
                ) : ar ? (
                  "يوم إغلاق؛ الحدود المحفوظة تُستخدم عند إعادة تفعيله."
                ) : (
                  "Closed day; saved limits apply when the day is enabled again."
                )}
              </p>
            </div>
          </header>
          <p className="daily-capacity-help muted small">
            {ar
              ? "الفارغ بلا حد. الصفر يوقف حجز بوابة المريض لهذه الفئة. يظل الحجز بواسطة الموظفين متاحاً. إجمالي اليوم وحد نوع الزيارة يُطبّقان معاً."
              : "Blank means no limit. Zero stops patient-portal booking for this category. Staff booking remains available. Daily totals and visit-type limits both apply."}
          </p>
          <form onSubmit={save}>
            <fieldset
              className="daily-capacity-totals"
              ref={totals}
              disabled={!editing || blocked || !selected.enabled}
            >
              <legend>{ar ? "إجمالي اليوم" : "Daily total"}</legend>
              <div className="daily-capacity-inputs">
                {field("normal")}
                {field("urgent")}
              </div>
            </fieldset>
            <section
              className="daily-capacity-types"
              aria-label={ar ? "حدود أنواع الزيارات" : "Visit-type limits"}
            >
              <header className="daily-capacity-types-heading">
                <h3>{ar ? "حدود أنواع الزيارات" : "Visit-type limits"}</h3>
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
                      ar ? "البحث في أنواع الزيارات" : "Search visit types"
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
                  <span>{ar ? "عرض أنواع الزيارات" : "Show visit types"}</span>
                  <select
                    value={filter}
                    aria-label={ar ? "عرض أنواع الزيارات" : "Show visit types"}
                    onChange={(event) => setFilter(event.target.value)}
                  >
                    <option value="enabled">
                      {ar ? "المفعّلة" : "Enabled"}
                    </option>
                    <option value="all">
                      {ar ? "كل الأنواع" : "All types"}
                    </option>
                    <option value="disabled">
                      {ar ? "غير المفعّلة" : "Disabled"}
                    </option>
                  </select>
                </label>
              </div>
              <fieldset
                className="daily-capacity-type-fields"
                disabled={!editing || blocked || !selected.enabled}
              >
                {visible.map((type) => (
                  <section
                    className="daily-capacity-type-row"
                    key={type.id}
                    aria-label={name(type)}
                  >
                    <div className="daily-capacity-type-title">
                      <strong dir="auto">{name(type)}</strong>
                      {type.enabled === false && (
                        <AdministrationStatus>
                          {ar ? "غير مفعّل" : "Disabled"}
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
            <div className="daily-capacity-actions">
              {editing ? (
                <>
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
                </>
              ) : (
                <ActionButton
                  key="edit"
                  action="edit"
                  type="button"
                  disabled={blocked || !selected.enabled}
                  onClick={() => {
                    if (!blocked && selected.enabled) {
                      setDraft(structuredClone(current));
                      setError("");
                    }
                  }}
                >
                  {ar ? "تعديل" : "Edit"}
                </ActionButton>
              )}
              <FormActionControls editing={editing} />
            </div>
          </form>
        </Card>
      </AdministrationEditorLayout>
    </Card>
  );
}

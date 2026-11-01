import { RequiredMark } from "./required-mark";
import { fieldPlaceholder } from "./field-placeholder";
import { emptyDataText } from "./i18n";
import { useEffect, useState } from "react";
import { CalendarDays, Plus, Trash2 } from "lucide-react";
import { api, ApiError, type Row } from "./api";
import { useApplicationOperation } from "./application-access";
import { hasOperation } from "./permissions";
import { Card, CommandForm, date, day, State, useApp, useResource } from "./ui";
import {
  AdministrationSection,
  AdministrationStatus,
  AdministrationSummary,
} from "./administration-design";
import "./clinic-holiday-settings.css";

type Action =
  | "directVisit"
  | "receptionBooking"
  | "attendance"
  | "guardianRequest"
  | "followupBooking"
  | "bookingApproval"
  | "reschedule";
type Rules = Record<Action, boolean>;
type Override = "inherit" | "allow" | "deny";
type Holiday = {
  id: string;
  name: string;
  enabled: boolean;
  kind: "date" | "range" | "weekly";
  startDate?: string;
  endDate?: string;
  weekdays?: number[];
  annual?: boolean;
  customized?: boolean;
  overrides?: Partial<Record<Action, Override>>;
};
type HolidayCalendar = {
  dayBasis: "workday" | "calendar";
  defaults: Rules;
  entries: Holiday[];
};
type PreviewDay = {
  date: string;
  holiday: boolean;
  allowed: boolean;
  holidayNames?: string[];
  actions?: Rules;
  bookingCount?: number;
  appointments?: Row[];
};
type Availability = {
  action: Action;
  dayBasis: "workday" | "calendar";
  workdayConfigured: boolean;
  today: string;
  operatingDay: string;
  days: PreviewDay[];
};
const actions: {
  key: Action;
  label: [string, string];
  allow: [string, string];
}[] = [
  {
    key: "directVisit",
    label: ["تسجيل زيارة مباشرة", "Direct visit registration"],
    allow: ["السماح بتسجيل زيارة مباشرة", "Allow direct visit registration"],
  },
  {
    key: "receptionBooking",
    label: ["الحجز من الاستقبال", "Reception booking"],
    allow: ["السماح بالحجز من الاستقبال", "Allow reception booking"],
  },
  {
    key: "attendance",
    label: ["تسجيل حضور حجز سابق", "Existing booking attendance"],
    allow: ["السماح بتسجيل حضور حجز سابق", "Allow existing booking attendance"],
  },
  {
    key: "guardianRequest",
    label: ["طلبات بوابة ولي الأمر", "Guardian portal requests"],
    allow: ["السماح بطلبات بوابة ولي الأمر", "Allow guardian portal requests"],
  },
  {
    key: "followupBooking",
    label: ["حجز متابعة الطبيب", "Doctor follow-up booking"],
    allow: ["السماح بحجز متابعة الطبيب", "Allow doctor follow-up booking"],
  },
  {
    key: "bookingApproval",
    label: ["تأكيد طلبات الحجز", "Booking request approval"],
    allow: ["السماح بتأكيد طلبات الحجز", "Allow booking request approval"],
  },
  {
    key: "reschedule",
    label: ["نقل حجز إلى يوم أجازة", "Rescheduling onto a holiday"],
    allow: [
      "السماح بنقل حجز إلى يوم أجازة",
      "Allow rescheduling onto a holiday",
    ],
  },
];
const weekdays = [
  ["الأحد", "Sunday"],
  ["الاثنين", "Monday"],
  ["الثلاثاء", "Tuesday"],
  ["الأربعاء", "Wednesday"],
  ["الخميس", "Thursday"],
  ["الجمعة", "Friday"],
  ["السبت", "Saturday"],
];
const deniedRules = () =>
  Object.fromEntries(actions.map(({ key }) => [key, false])) as Rules;
function storedCalendar(schedule: Row): HolidayCalendar {
  const stored = schedule.holidayCalendar;
  return structuredClone(
    stored
      ? { ...stored, entries: stored.entries || [] }
      : { dayBasis: "workday", defaults: deniedRules(), entries: [] },
  );
}
function presetRules(preset: string): Rules {
  return {
    ...deniedRules(),
    attendance: ["attendance", "followup"].includes(preset),
    followupBooking: preset === "followup",
  };
}
function Preset({
  ar,
  value = "manual",
  onChange,
  label,
}: {
  ar: boolean;
  value?: string;
  onChange: (value: string) => void;
  label: string;
}) {
  return (
    <label className="field holiday-preset">
      <span>{label}</span>
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="deny">
          {ar ? "منع جميع الإجراءات" : "Block all actions"}
        </option>
        <option value="attendance">
          {ar
            ? "السماح بحضور الحجوزات السابقة فقط"
            : "Allow existing booking attendance only"}
        </option>
        <option value="followup">
          {ar
            ? "السماح بحجوزات المتابعة وحضور الحجوزات السابقة"
            : "Allow follow-up bookings and existing booking attendance"}
        </option>
        <option value="manual">
          {ar ? "تخصيص يدوي" : "Manual customization"}
        </option>
      </select>
    </label>
  );
}

export function ClinicHolidaySettings({
  values,
  refreshing,
  readError,
  reload,
}: {
  values: Row;
  refreshing: boolean;
  readError: string;
  reload: () => void;
}) {
  const { actor, lang, navigate } = useApp(),
    ar = lang === "ar";
  const incomingSchedule = values.schedule || {},
    incomingVersion = values._versions?.schedule ?? 0;
  const [snapshot, setSnapshot] = useState(() => ({
    schedule: structuredClone(incomingSchedule),
    calendar: storedCalendar(incomingSchedule),
    version: incomingVersion,
  }));
  const [draft, setDraft] = useState<HolidayCalendar>(() =>
    storedCalendar(incomingSchedule),
  );
  const [conflict, setConflict] = useState(false);
  const [generalPreset, setGeneralPreset] = useState("manual");
  const [entryPresets, setEntryPresets] = useState<Record<string, string>>({});
  const dirty = JSON.stringify(draft) !== JSON.stringify(snapshot.calendar);
  const stale = conflict || (incomingVersion > snapshot.version && dirty);
  useEffect(() => {
    if (incomingVersion > snapshot.version && !dirty && !conflict) {
      setSnapshot({
        schedule: structuredClone(incomingSchedule),
        calendar: storedCalendar(incomingSchedule),
        version: incomingVersion,
      });
      setDraft(storedCalendar(incomingSchedule));
      setGeneralPreset("manual");
      setEntryPresets({});
    }
  }, [incomingVersion, snapshot.version, dirty, conflict, incomingSchedule]);
  const canAdd = useApplicationOperation("settings.create"),
    canEdit = useApplicationOperation("settings.manage"),
    canDelete = useApplicationOperation("settings.delete");
  const hasCalendar = !!snapshot.schedule.holidayCalendar;
  const canInitializeCalendar =
    hasCalendar || (snapshot.version > 0 ? canEdit : canAdd);
  const canChangeGeneral = snapshot.version > 0 ? canEdit : canAdd;
  const canSave = canInitializeCalendar && (canAdd || canEdit || canDelete);
  const update = (id: string, patch: Partial<Holiday>) =>
    setDraft({
      ...draft,
      entries: draft.entries.map((entry) =>
        entry.id === id ? { ...entry, ...patch } : entry,
      ),
    });
  const adoptLatest = () => {
    if (
      refreshing ||
      readError ||
      (conflict && incomingVersion === snapshot.version)
    ) {
      reload();
      return;
    }
    setSnapshot({
      schedule: structuredClone(incomingSchedule),
      calendar: storedCalendar(incomingSchedule),
      version: incomingVersion,
    });
    setDraft(storedCalendar(incomingSchedule));
    setConflict(false);
    setGeneralPreset("manual");
    setEntryPresets({});
  };
  return (
    <>
      <Card
        className="clinic-holiday-settings"
        title={ar ? "أجازات العيادة" : "Clinic holidays"}
      >
        <AdministrationSummary>
          <AdministrationStatus tone={stale ? "warning" : "neutral"}>
            {stale
              ? ar
                ? "توجد نسخة أحدث"
                : "Newer version available"
              : ar
                ? "الإعدادات الحالية"
                : "Current settings"}
          </AdministrationStatus>
          <span>
            {ar ? "الأجازات المسجلة" : "Registered holidays"}:{" "}
            <strong>{draft.entries.length}</strong>
          </span>
          <span>
            {ar ? "الإصدار المحفوظ" : "Saved version"}:{" "}
            <strong>{snapshot.version}</strong>
          </span>
        </AdministrationSummary>
        <p className="muted">
          {ar
            ? "حدّد أيام الأجازة وما يمكن تنفيذه خلالها. السماح هنا يرفع قيد الأجازة فقط؛ تبقى الصلاحيات وساعات الحجز والسعة وبقية شروط الإجراء سارية."
            : "Choose holiday dates and the actions available on them. Permission here removes only the holiday restriction; user permissions, booking hours, capacity and other requirements still apply."}
        </p>
        {(stale || readError) && (
          <div className="callout" role="alert">
            <p>
              {readError ||
                (ar
                  ? "تغيرت إعدادات الجدول من جهاز آخر. بقيت تعديلاتك مسودة؛ تحميل النسخة الأحدث يستبدل هذه المسودة قبل الحفظ."
                  : "Schedule settings changed on another device. Your draft is retained; loading the latest version replaces this draft before saving.")}
            </p>
            <button type="button" disabled={refreshing} onClick={adoptLatest}>
              {ar ? "تحميل النسخة الأحدث" : "Load latest version"}
            </button>
          </div>
        )}
        <CommandForm
          editFirst={canEdit || canDelete || !canSave}
          minimumLevel={canEdit || canDelete ? undefined : 2}
          editKey={`holidayCalendar:${snapshot.version}`}
          reset={false}
          disabled={!canSave || refreshing || !!readError || stale}
          onCancel={() => {
            setDraft(structuredClone(snapshot.calendar));
          }}
          onSubmit={async () => {
            const calendar = {
              ...draft,
              entries: draft.entries.map((entry) => ({
                ...entry,
                name: entry.name.trim(),
              })),
            };
            if (
              calendar.entries.some(
                (entry) =>
                  !entry.name ||
                  (entry.kind === "weekly"
                    ? !entry.weekdays?.length
                    : !entry.startDate ||
                      (entry.kind === "range" &&
                        (!entry.endDate || entry.endDate < entry.startDate))),
              )
            )
              throw new Error(
                ar
                  ? "أدخل اسم كل أجازة وتاريخًا أو فترة صحيحة، ويومًا واحدًا على الأقل للأجازة الأسبوعية."
                  : "Enter each holiday name and valid date or range, with at least one weekday for weekly holidays.",
              );
            try {
              const saved = await api<Row>("/staff/settings/schedule", "PUT", {
                version: snapshot.version,
                value: { ...snapshot.schedule, holidayCalendar: calendar },
              });
              const savedSchedule = saved.value || {
                ...snapshot.schedule,
                holidayCalendar: calendar,
              };
              setSnapshot({
                schedule: structuredClone(savedSchedule),
                calendar: storedCalendar(savedSchedule),
                version: saved.version ?? snapshot.version + 1,
              });
              setDraft(storedCalendar(savedSchedule));
              setConflict(false);
              reload();
            } catch (error) {
              if (error instanceof ApiError && error.httpStatus === 409) {
                setConflict(true);
                reload();
              }
              throw error;
            }
          }}
        >
          <AdministrationSection
            className="holiday-settings-section wide"
            title={ar ? "القواعد العامة" : "General rules"}
          >
            <fieldset disabled={!canChangeGeneral}>
              <label className="field">
                <span>
                  {ar ? "أساس احتساب يوم الأجازة" : "Holiday day basis"}
                </span>
                <select
                  aria-label={
                    ar ? "أساس احتساب يوم الأجازة" : "Holiday day basis"
                  }
                  value={draft.dayBasis || "workday"}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      dayBasis: event.target
                        .value as HolidayCalendar["dayBasis"],
                    })
                  }
                >
                  <option value="workday">
                    {ar ? "يوم تشغيل العيادة" : "Clinic operating day"}
                  </option>
                  <option value="calendar">
                    {ar
                      ? "اليوم التقويمي بتوقيت القاهرة"
                      : "Calendar day in Cairo time"}
                  </option>
                </select>
              </label>
              <p className="muted">
                {draft.dayBasis !== "calendar"
                  ? snapshot.schedule.workday
                    ? ar
                      ? "تعتمد الأجازة يوم التشغيل المحفوظ للعيادة، حتى لو امتد بعد منتصف الليل."
                      : "Holidays follow the clinic's saved operating day, including its extension after midnight."
                    : ar
                      ? "لم يُفعّل تعريف يوم العمل؛ يستخدم النظام اليوم التقويمي بتوقيت القاهرة حتى تفعيله."
                      : "The workday definition is not activated; the system uses the calendar day in Cairo time until it is activated."
                  : ar
                    ? "يُحسب اليوم من بداية التاريخ إلى بداية التاريخ التالي بتوقيت القاهرة، حتى لو استمر يوم تشغيل سابق."
                    : "The day runs from the start of this calendar date to the next in Cairo time, even while a previous operating day continues."}
              </p>
              <Preset
                ar={ar}
                value={generalPreset}
                label={ar ? "قالب القواعد العامة" : "General rules preset"}
                onChange={(value) => {
                  setGeneralPreset(value);
                  if (value !== "manual")
                    setDraft({ ...draft, defaults: presetRules(value) });
                }}
              />
              <div className="holiday-default-rules">
                {actions.map(({ key, allow }) => (
                  <label className="check system-toggle" key={key}>
                    <input
                      type="checkbox"
                      checked={!!draft.defaults?.[key]}
                      onChange={(event) => {
                        setDraft({
                          ...draft,
                          defaults: {
                            ...draft.defaults,
                            [key]: event.target.checked,
                          },
                        });
                        setGeneralPreset("manual");
                      }}
                    />
                    <span>{allow[ar ? 0 : 1]}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </AdministrationSection>
          <AdministrationSection
            className="holiday-settings-section wide"
            title={ar ? "الأجازات المسجلة" : "Registered holidays"}
            actions={<span className="muted">{draft.entries.length}</span>}
          >
            {!draft.entries.length && (
              <p data-empty-state="true" className="muted">
                {emptyDataText(ar, "registeredHolidays")}
              </p>
            )}
            <div className="clinic-holiday-entries">
              {draft.entries.map((entry) => {
                const existing = snapshot.calendar.entries.some(
                    (saved) => saved.id === entry.id,
                  ),
                  editable = existing ? canEdit : canAdd;
                return (
                  <section className="clinic-holiday-entry" key={entry.id}>
                    <div className="holiday-entry-heading">
                      <strong>
                        <CalendarDays size={18} aria-hidden="true" />
                        {entry.name || (ar ? "أجازة جديدة" : "New holiday")}
                      </strong>
                      <button
                        data-action="delete"
                        type="button"
                        className="holiday-delete"
                        disabled={existing ? !canDelete : !canAdd}
                        onClick={() =>
                          setDraft({
                            ...draft,
                            entries: draft.entries.filter(
                              (item) => item.id !== entry.id,
                            ),
                          })
                        }
                      >
                        <Trash2 size={16} aria-hidden="true" />
                        {ar ? "حذف الأجازة" : "Delete holiday"}
                      </button>
                    </div>
                    <fieldset disabled={!editable}>
                      <div className="holiday-entry-fields">
                        <label className="field">
                          <span>
                            {ar ? "اسم الأجازة" : "Holiday name"}
                            <RequiredMark />
                          </span>
                          <input
                            placeholder={fieldPlaceholder(
                              ar ? "اسم الأجازة" : "Holiday name",
                              "text",
                            )}
                            aria-label={ar ? "اسم الأجازة" : "Holiday name"}
                            value={entry.name}
                            maxLength={200}
                            required
                            onChange={(event) =>
                              update(entry.id, { name: event.target.value })
                            }
                          />
                        </label>
                        <label className="field">
                          <span>{ar ? "نوع الأجازة" : "Holiday type"}</span>
                          <select
                            aria-label={ar ? "نوع الأجازة" : "Holiday type"}
                            value={entry.kind}
                            onChange={(event) => {
                              const kind = event.target
                                .value as Holiday["kind"];
                              update(entry.id, {
                                kind,
                                ...(kind === "weekly"
                                  ? {
                                      annual: false,
                                      startDate: undefined,
                                      endDate: undefined,
                                      weekdays: entry.weekdays || [],
                                    }
                                  : {
                                      weekdays: undefined,
                                      startDate: entry.startDate || day(),
                                      ...(kind === "date"
                                        ? { endDate: undefined }
                                        : {
                                            endDate:
                                              entry.endDate ||
                                              entry.startDate ||
                                              day(),
                                          }),
                                    }),
                              });
                            }}
                          >
                            <option value="date">
                              {ar ? "يوم محدد" : "Single date"}
                            </option>
                            <option value="range">
                              {ar ? "فترة شاملة" : "Inclusive date range"}
                            </option>
                            <option value="weekly">
                              {ar
                                ? "أجازة أسبوعية متكررة"
                                : "Recurring weekly holiday"}
                            </option>
                          </select>
                        </label>
                        {entry.kind !== "weekly" && (
                          <label className="field">
                            <span>
                              {ar
                                ? entry.kind === "range"
                                  ? "من تاريخ"
                                  : "تاريخ الأجازة"
                                : entry.kind === "range"
                                  ? "Start date"
                                  : "Holiday date"}
                              <RequiredMark />
                            </span>
                            <input
                              type="date"
                              lang="en"
                              aria-label={
                                ar
                                  ? entry.kind === "range"
                                    ? "من تاريخ"
                                    : "تاريخ الأجازة"
                                  : entry.kind === "range"
                                    ? "Start date"
                                    : "Holiday date"
                              }
                              value={entry.startDate || ""}
                              required
                              onChange={(event) =>
                                update(entry.id, {
                                  startDate: event.target.value,
                                })
                              }
                            />
                          </label>
                        )}
                        {entry.kind === "range" && (
                          <label className="field">
                            <span>
                              {ar ? "إلى تاريخ — شامل" : "End date"}
                              <RequiredMark />
                            </span>
                            <input
                              type="date"
                              lang="en"
                              aria-label={ar ? "إلى تاريخ — شامل" : "End date"}
                              value={entry.endDate || ""}
                              min={entry.startDate}
                              required
                              onChange={(event) =>
                                update(entry.id, {
                                  endDate: event.target.value,
                                })
                              }
                            />
                          </label>
                        )}
                      </div>
                      {entry.kind === "weekly" && (
                        <fieldset
                          className="holiday-weekdays"
                          aria-label={ar ? "أيام الأسبوع" : "Weekdays"}
                        >
                          <legend>
                            {ar ? "أيام الأسبوع" : "Weekdays"}
                            <RequiredMark />
                          </legend>
                          {weekdays.map((label, index) => (
                            <label className="check" key={index}>
                              <input
                                type="checkbox"
                                checked={
                                  entry.weekdays?.includes(index) || false
                                }
                                onChange={(event) =>
                                  update(entry.id, {
                                    weekdays: event.target.checked
                                      ? [...(entry.weekdays || []), index].sort(
                                          (a, b) => a - b,
                                        )
                                      : entry.weekdays?.filter(
                                          (value) => value !== index,
                                        ),
                                  })
                                }
                              />
                              <span>{label[ar ? 0 : 1]}</span>
                            </label>
                          ))}
                        </fieldset>
                      )}
                      <div className="holiday-entry-toggles">
                        <label className="check system-toggle">
                          <input
                            type="checkbox"
                            checked={!!entry.enabled}
                            onChange={(event) =>
                              update(entry.id, {
                                enabled: event.target.checked,
                              })
                            }
                          />
                          <span>{ar ? "مفعّلة" : "Enabled"}</span>
                        </label>
                        {entry.kind !== "weekly" && (
                          <label className="check system-toggle">
                            <input
                              type="checkbox"
                              checked={entry.annual || false}
                              onChange={(event) =>
                                update(entry.id, {
                                  annual: event.target.checked,
                                })
                              }
                            />
                            <span>
                              {ar
                                ? "التكرار السنوي الميلادي"
                                : "Repeat annually on the Gregorian date"}
                            </span>
                          </label>
                        )}
                        <label className="check system-toggle">
                          <input
                            type="checkbox"
                            checked={entry.customized || false}
                            onChange={(event) =>
                              update(entry.id, {
                                customized: event.target.checked,
                              })
                            }
                          />
                          <span>
                            {ar
                              ? "تخصيص قواعد هذه الأجازة"
                              : "Customize this holiday's rules"}
                          </span>
                        </label>
                      </div>
                      {entry.annual && (
                        <p className="muted">
                          {ar
                            ? "التكرار للتاريخ الميلادي المدخل. أجازة 29 فبراير المنفردة لا تطابق يومًا آخر في سنة غير كبيسة."
                            : "Repeats the entered Gregorian date. A single February 29 holiday does not match another date in a non-leap year."}
                        </p>
                      )}
                      {entry.customized ? (
                        <>
                          <Preset
                            ar={ar}
                            value={entryPresets[entry.id] || "manual"}
                            label={ar ? "قالب الأجازة" : "Holiday preset"}
                            onChange={(value) => {
                              setEntryPresets({
                                ...entryPresets,
                                [entry.id]: value,
                              });
                              if (value !== "manual") {
                                const rules = presetRules(value);
                                update(entry.id, {
                                  overrides: Object.fromEntries(
                                    actions.map(({ key }) => [
                                      key,
                                      rules[key] ? "allow" : "deny",
                                    ]),
                                  ),
                                });
                              }
                            }}
                          />
                          <div className="holiday-override-rules">
                            {actions.map(({ key, label }) => (
                              <label className="field" key={key}>
                                <span>{label[ar ? 0 : 1]}</span>
                                <select
                                  aria-label={label[ar ? 0 : 1]}
                                  value={entry.overrides?.[key] || "inherit"}
                                  onChange={(event) => {
                                    update(entry.id, {
                                      overrides: {
                                        ...entry.overrides,
                                        [key]: event.target.value as Override,
                                      },
                                    });
                                    setEntryPresets({
                                      ...entryPresets,
                                      [entry.id]: "manual",
                                    });
                                  }}
                                >
                                  <option value="inherit">
                                    {ar
                                      ? "حسب القواعد العامة"
                                      : "Use general rule"}
                                  </option>
                                  <option value="allow">
                                    {ar ? "سماح" : "Allow"}
                                  </option>
                                  <option value="deny">
                                    {ar ? "منع" : "Block"}
                                  </option>
                                </select>
                              </label>
                            ))}
                          </div>
                        </>
                      ) : (
                        <p className="holiday-inherited">
                          {ar
                            ? "اتباع القواعد العامة"
                            : "Following general rules"}
                        </p>
                      )}
                    </fieldset>
                  </section>
                );
              })}
            </div>
            <button
              type="button"
              className="holiday-add"
              disabled={!canAdd || !canInitializeCalendar}
              onClick={() =>
                setDraft({
                  ...draft,
                  entries: [
                    ...draft.entries,
                    {
                      id: crypto.randomUUID(),
                      name: "",
                      enabled: true,
                      kind: "date",
                      startDate: day(),
                      customized: false,
                    },
                  ],
                })
              }
            >
              <Plus size={18} aria-hidden="true" />
              {ar ? "إضافة أجازة" : "Add holiday"}
            </button>
          </AdministrationSection>
        </CommandForm>
      </Card>
      <HolidayPreview />
    </>
  );
}

function HolidayPreview() {
  const { actor, lang } = useApp(),
    ar = lang === "ar";
  const [selectedDay, setSelectedDay] = useState(day());
  const resource = useResource<Availability>(
    selectedDay
      ? `/staff/holidays/availability?from=${selectedDay}&to=${selectedDay}&action=receptionBooking`
      : null,
  );
  const today = resource.data?.today;
  const [dateEdited, setDateEdited] = useState(false);
  useEffect(() => {
    if (today && !dateEdited) setSelectedDay(today);
  }, [today, dateEdited]);
  const preview = resource.data?.days.find((item) => item.date === selectedDay);
  const canReadBookings =
    hasOperation(actor, "appointments.manage") ||
    hasOperation(actor, "appointments.read");
  return (
    <Card
      className="clinic-holiday-preview"
      title={ar ? "معاينة اليوم" : "Day preview"}
    >
      <p className="muted">
        {ar
          ? "تعرض المعاينة الإعدادات المحفوظة. احفظ تعديلاتك لتظهر هنا."
          : "The preview uses saved settings. Save your changes to include them here."}
      </p>
      <label className="field holiday-preview-date">
        <span>{ar ? "تاريخ المعاينة" : "Preview date"}</span>
        <input
          type="date"
          lang="en"
          aria-label={ar ? "تاريخ المعاينة" : "Preview date"}
          value={selectedDay}
          onChange={(event) => {
            setDateEdited(true);
            setSelectedDay(event.target.value);
          }}
        />
      </label>
      <State resource={resource}>
        {preview && (
          <div aria-live="polite">
            <div
              className={`holiday-preview-status${preview.holiday ? " is-holiday" : ""}`}
            >
              <CalendarDays size={20} aria-hidden="true" />
              <strong>
                {preview.holiday
                  ? ar
                    ? "هذا اليوم أجازة"
                    : "This day is a holiday"
                  : ar
                    ? "هذا اليوم ليس أجازة"
                    : "This day is not a holiday"}
              </strong>
              <bdi dir="ltr">{preview.date}</bdi>
            </div>
            {!!preview.holidayNames?.length && (
              <p>{preview.holidayNames.join(ar ? "، " : ", ")}</p>
            )}
            {resource.data && (
              <p className="muted">
                {resource.data.dayBasis === "workday" &&
                resource.data.workdayConfigured
                  ? ar
                    ? "الاحتساب حسب يوم تشغيل العيادة المحفوظ."
                    : "Calculated using the clinic's saved operating day."
                  : resource.data.dayBasis === "workday" &&
                      !resource.data.workdayConfigured
                    ? ar
                      ? "لم يُفعّل يوم العمل؛ يُستخدم اليوم التقويمي بتوقيت القاهرة."
                      : "The workday is not activated; the calendar day in Cairo time is used."
                    : ar
                      ? "الاحتساب حسب اليوم التقويمي بتوقيت القاهرة."
                      : "Calculated using the calendar day in Cairo time."}
              </p>
            )}
            {!!preview.actions && (
              <div className="holiday-preview-rules">
                {actions.map(({ key, label }) => (
                  <div
                    className="holiday-preview-rule"
                    key={key}
                    data-allowed={preview.actions![key]}
                  >
                    <span>{label[ar ? 0 : 1]}</span>
                    <strong>
                      {preview.actions![key]
                        ? ar
                          ? "مسموح"
                          : "Allowed"
                        : ar
                          ? "ممنوع"
                          : "Blocked"}
                    </strong>
                  </div>
                ))}
              </div>
            )}
            {(preview.holidayNames?.length || 0) > 1 && (
              <p className="callout">
                {ar
                  ? "تتداخل أكثر من أجازة في هذا اليوم. يُسمح بالإجراء فقط إذا سمحت به كل الأجازات المطابقة؛ أي منع يظل ساريًا."
                  : "More than one holiday overlaps this day. An action is allowed only when every matching holiday allows it; any block still applies."}
              </p>
            )}
            {preview.holiday &&
              canReadBookings &&
              typeof preview.bookingCount === "number" && (
                <p className="holiday-booking-count">
                  {ar ? "الحجوزات المتأثرة: " : "Affected bookings: "}
                  {preview.bookingCount}
                </p>
              )}
            {preview.holiday &&
              canReadBookings &&
              !!preview.appointments?.length && (
                <ul className="holiday-booking-details">
                  {preview.appointments.map((appointment, index) => (
                    <li key={appointment.id || index}>
                      <strong>
                        {appointment.patientName ||
                          (ar ? "حجز قائم" : "Existing booking")}
                      </strong>
                      {(appointment.bookingDay || appointment.startAt) && (
                        <bdi dir="ltr">
                          {appointment.bookingDay ||
                            date(appointment.startAt, lang)}
                        </bdi>
                      )}
                    </li>
                  ))}
                </ul>
              )}
          </div>
        )}
      </State>
      <p className="callout">
        {ar
          ? "إضافة أجازة لا تلغي الحجوزات القائمة ولا تحذفها أو ترد أموالها تلقائيًا. يراجع النظام قواعد الأجازة عند تنفيذ الحضور أو التأكيد أو تعديل الموعد. توثيق المتابعة الطبية يظل متاحًا."
          : "Adding a holiday does not cancel or delete existing bookings or refund them automatically. Holiday rules are checked when attendance, approval or rescheduling is performed. Medical follow-up documentation remains available."}
      </p>
    </Card>
  );
}

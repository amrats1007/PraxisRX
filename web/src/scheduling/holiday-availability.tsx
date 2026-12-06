import { NumericDateInput } from "../shared/numeric-date-input";
import { numericDate } from "../clinic-settings/clinic-date";
import { RequiredMark } from "../shared/required-mark";
import { loadingDataText } from "../shared/i18n";
import { ResourceLoadingText } from "../shared/resource-loading-boundary";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { api, ApiError } from "../shared/api";
import { useApp, useResource } from "../shared/ui";
import {
  availabilityPath,
  calendarDays,
  currentHolidayDay,
  holidaySelection,
  type HolidayAction,
  type HolidayAvailability,
} from "./holiday-calendar-model";
import "./holiday-availability.css";

export type {
  HolidayAction,
  HolidayAvailability,
} from "./holiday-calendar-model";

// This only chooses the initial month to read. Constraints use the server response.
function initialDay() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
const validDate = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(`${value}T12:00:00Z`)) &&
  new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
function actionName(action: HolidayAction, ar: boolean) {
  const names: Record<HolidayAction, [string, string]> = {
    directVisit: ["تسجيل زيارة مباشرة", "direct registration"],
    receptionBooking: ["الحجز من الاستقبال", "reception booking"],
    attendance: ["تسجيل الحضور", "attendance"],
    guardianRequest: ["طلب الحجز", "booking requests"],
    followupBooking: ["حجز المتابعة", "follow-up booking"],
    bookingApproval: ["تأكيد الحجز", "booking approval"],
    reschedule: ["نقل الحجز", "rescheduling"],
  };
  return names[action][ar ? 0 : 1];
}
function denial(action: HolidayAction, day: string, ar: boolean) {
  return ar
    ? `يوم ${numericDate(day, ar ? "ar" : "en")} أجازة؛ ${actionName(action, ar)} غير مسموح.`
    : `${numericDate(day, ar ? "ar" : "en")} is a clinic holiday; ${actionName(action, ar)} is unavailable.`;
}

export function useHolidayAvailability(
  action: HolidayAction,
  selectedDay = "",
  enabled = true,
  timed = false,
) {
  const { actor } = useApp();
  const [serverDay, setServerDay] = useState("");
  const anchor = validDate(selectedDay)
    ? selectedDay
    : serverDay || initialDay();
  const days = calendarDays(anchor);
  const resource = useResource<HolidayAvailability>(
    actor && enabled
      ? availabilityPath(actor.portal, action, days[0], days[41], timed)
      : null,
  );
  useEffect(() => {
    const current = holidaySelection(resource.data, "").minimum;
    if (!validDate(selectedDay) && current) setServerDay(current);
  }, [
    selectedDay,
    resource.data?.today,
    resource.data?.operatingDay,
    resource.data?.dayBasis,
  ]);
  const reload = useRef(resource.reload);
  reload.current = resource.reload;
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => reload.current();
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    const visible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [enabled]);
  return resource;
}

// Call for fresh intent only. Uncertain/confirmed receipt replay must reach the
// command endpoint unchanged even if the current holiday policy has changed.
export async function requireHolidayAvailability(
  action: HolidayAction,
  day: string,
  lang: string,
  portal: "staff" | "guardian" = "staff",
  interval?: {
    startAt?: string;
    endAt?: string;
    visitType?: string;
    priority?: string;
  },
) {
  const queryDay = validDate(day) ? day : initialDay();
  let path = availabilityPath(
    portal,
    action,
    queryDay,
    queryDay,
    !!interval?.startAt,
  );
  if (interval?.startAt)
    path += `&startAt=${encodeURIComponent(interval.startAt)}`;
  if (interval?.endAt) path += `&endAt=${encodeURIComponent(interval.endAt)}`;
  if (interval?.visitType)
    path += `&visitType=${encodeURIComponent(interval.visitType)}`;
  if (interval?.priority)
    path += `&priority=${encodeURIComponent(interval.priority)}`;
  let data = await api<HolidayAvailability>(path);
  if (!Array.isArray(data?.days) || !data.today || !data.operatingDay)
    throw new Error(
      lang === "ar"
        ? "تعذّر التحقق من إتاحة اليوم. مدخلاتك محفوظة؛ أعد المحاولة."
        : "Day availability could not be verified. Your draft is preserved; retry.",
    );
  // Empty day means actual server now (registration/attendance), independent of
  // a workstation clock and of a workday extending across civil midnight.
  const target = validDate(day) ? day : currentHolidayDay(data);
  if (!data.interval && !data.days.some((entry) => entry.date === target))
    data = await api<HolidayAvailability>(
      availabilityPath(portal, action, target, target),
    );
  if (!data.interval && !data.days?.some((entry) => entry.date === target))
    throw new Error(
      lang === "ar"
        ? "تعذّر التحقق من إتاحة اليوم. مدخلاتك محفوظة؛ أعد المحاولة."
        : "Day availability could not be verified. Your draft is preserved; retry.",
    );
  const blocked = data.interval
    ? !data.interval.allowed
    : data.days.find((entry) => entry.date === target)?.allowed === false;
  if (blocked)
    throw new ApiError(
      "clinic_holiday",
      denial(action, data.interval?.day || target, lang === "ar"),
      undefined,
      409,
    );
  return data;
}

export function HolidayNotice({
  action,
  day = "",
  warningOnly = false,
}: {
  action: HolidayAction;
  day?: string;
  warningOnly?: boolean;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const availability = useHolidayAvailability(action, day);
  const target = day || currentHolidayDay(availability.data);
  const entry = availability.data?.days?.find((item) => item.date === target);
  if (availability.error)
    return (
      <p className="holiday-status holiday-error" role="status">
        {ar
          ? "تعذّر تحديث إتاحة الأيام. مدخلاتك محفوظة؛ أعد المحاولة قبل الحفظ."
          : "Day availability could not be refreshed. Your draft is preserved; retry before saving."}{" "}
        <button type="button" onClick={availability.reload}>
          {ar ? "إعادة المحاولة" : "Retry"}
        </button>
      </p>
    );
  if (!entry?.holiday) return null;
  return (
    <p className="holiday-status" role="status">
      {entry.allowed
        ? ar
          ? `يوم ${numericDate(target, lang)} أجازة؛ ${actionName(action, ar)} مسموح.`
          : `${numericDate(target, lang)} is a clinic holiday; ${actionName(action, ar)} is allowed.`
        : denial(action, target, ar)}
      {warningOnly &&
        (ar
          ? " يمكن حفظ توثيق المتابعة؛ هذا التنبيه خاص بالحجز المرتبط بها."
          : "Follow-up documentation can be saved; this warning concerns its linked booking.")}
    </p>
  );
}

export function HolidayDateField({
  action,
  label,
  name,
  value,
  defaultValue = "",
  onChange,
  required,
  disabled,
  min = "",
  allowExistingDay = "",
  warningOnly = false,
  futureOnly = false,
  allowPast = false,
  timed = false,
}: {
  action: HolidayAction;
  label: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (day: string) => void;
  required?: boolean;
  disabled?: boolean;
  min?: string;
  allowExistingDay?: string;
  warningOnly?: boolean;
  futureOnly?: boolean;
  allowPast?: boolean;
  timed?: boolean;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const id = useId(),
    input = useRef<HTMLInputElement>(null),
    container = useRef<HTMLDivElement>(null),
    calendar = useRef<HTMLElement>(null);
  const [local, setLocal] = useState(defaultValue),
    [open, setOpen] = useState(false),
    [month, setMonth] = useState("");
  const selected = value ?? local;
  const availability = useHolidayAvailability(
    action,
    month || selected,
    true,
    timed,
  );
  const anchor =
    month ||
    (validDate(selected)
      ? selected
      : holidaySelection(availability.data, "").minimum || initialDay());
  const days = calendarDays(anchor);
  const selection = holidaySelection(availability.data, selected);
  const tomorrow = new Date(
    `${availability.data?.today || initialDay()}T12:00:00Z`,
  );
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const earliest = futureOnly
    ? tomorrow.toISOString().slice(0, 10)
    : allowPast
      ? ""
      : selection.minimum;
  const minimum = min > earliest ? min : earliest;
  const tooEarly = !!minimum && !!selected && selected < minimum;
  const existing = selected === allowExistingDay && !!allowExistingDay;
  const forbidden =
    (futureOnly && tooEarly) ||
    (!warningOnly &&
      !existing &&
      ((!allowPast && selection.forbidden) ||
        availability.data?.days?.find((entry) => entry.date === selected)
          ?.allowed === false ||
        tooEarly));
  const message =
    selected && !validDate(selected)
      ? ar
        ? "أدخل تاريخًا صحيحًا بصيغة سنة/شهر/يوم (YYYY/MM/DD)."
        : "Enter a valid date in DD/MM/YYYY format."
      : futureOnly && tooEarly
        ? ar
          ? "اختر تاريخًا بعد اليوم؛ أقرب موعد متاح هو غدًا."
          : "Choose a date after today; the earliest follow-up is tomorrow."
        : forbidden
          ? selection.holiday
            ? denial(action, selected, ar)
            : ar
              ? "اختر تاريخ اليوم أو تاريخًا لاحقًا."
              : "Choose today or a later date."
          : "";
  useLayoutEffect(() => {
    const panel = calendar.current;
    const control = container.current?.querySelector(".holiday-date-control");
    if (!open || !panel || !control) return;
    // Keep the calendar in the top layer so rounded cards and scrolling dialogs
    // cannot clip its final week. Anchor it to the field within the viewport.
    panel.showPopover();
    const position = () => {
      const margin = 8;
      const gap = 6;
      const anchor = control.getBoundingClientRect();
      panel.style.maxHeight = `${Math.max(0, window.innerHeight - margin * 2)}px`;
      const bounds = panel.getBoundingClientRect();
      const left = ar ? anchor.right - bounds.width : anchor.left;
      const top =
        anchor.bottom + gap + bounds.height <= window.innerHeight - margin
          ? anchor.bottom + gap
          : anchor.top - gap - bounds.height;
      panel.style.left = `${Math.max(margin, Math.min(left, window.innerWidth - bounds.width - margin))}px`;
      panel.style.top = `${Math.max(margin, Math.min(top, window.innerHeight - bounds.height - margin))}px`;
    };
    position();
    window.addEventListener("resize", position);
    document.addEventListener("scroll", position, true);
    const observer = new ResizeObserver(position);
    observer.observe(panel);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", position);
      document.removeEventListener("scroll", position, true);
      if (panel.matches(":popover-open")) panel.hidePopover();
    };
  }, [open, ar]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  useEffect(() => {
    const form = input.current?.form;
    const reset = () => {
      setLocal(defaultValue);
      setMonth("");
    };
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, [defaultValue]);
  const choose = (day: string) => {
    const field = input.current;
    if (!field) return;
    // Dispatch a real bubbling input event so CommandForm captures the date in
    // its existing draft and native FormData includes the original field name.
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(field, numericDate(day, lang));
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.dispatchEvent(new Event("change", { bubbles: true }));
    setLocal(day);
    onChange?.(day);
    setOpen(false);
    field.focus();
  };
  const move = (delta: number) => {
    const date = new Date(`${anchor.slice(0, 7)}-01T12:00:00Z`);
    date.setUTCMonth(date.getUTCMonth() + delta);
    setMonth(date.toISOString().slice(0, 10));
  };
  const format = new Intl.DateTimeFormat(ar ? "ar-EG-u-nu-latn" : "en-GB", {
    year: "numeric",
    month: "long",
    timeZone: "UTC",
  });
  return (
    <div
      ref={container}
      className="field holiday-date-field"
      dir={ar ? "rtl" : "ltr"}
      onKeyDownCapture={(event) => {
        if (open && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          input.current?.focus();
        }
      }}
    >
      <label htmlFor={id}>
        {label}
        {required && (
          <b className="required" aria-hidden="true">
            {" "}
            *
          </b>
        )}
      </label>
      <div className="holiday-date-control">
        <NumericDateInput
          inputRef={input}
          id={id}
          calendar={false}
          name={name}
          aria-label={label}
          min={
            (!warningOnly || futureOnly) && (!existing || futureOnly)
              ? minimum || undefined
              : undefined
          }
          required={required}
          disabled={disabled}
          value={selected}
          defaultValue={defaultValue}
          validationMessage={message}
          aria-describedby={`${id}-status`}
          onValue={(day) => {
            setLocal(day);
            setMonth("");
            onChange?.(day);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" && event.altKey) {
              event.preventDefault();
              setOpen(true);
            }
          }}
        />
        <button
          type="button"
          disabled={disabled}
          aria-label={ar ? `فتح تقويم ${label}` : `Open ${label} calendar`}
          aria-expanded={open}
          aria-controls={`${id}-calendar`}
          onClick={() => setOpen(!open)}
        >
          <CalendarDays size={19} aria-hidden="true" />
        </button>
      </div>
      {open && (
        <section
          ref={calendar}
          id={`${id}-calendar`}
          className="holiday-calendar"
          popover="manual"
          aria-label={ar ? "اختيار التاريخ" : "Choose date"}
          onKeyDown={(event) => {
            const delta =
              event.key === "ArrowRight"
                ? ar
                  ? -1
                  : 1
                : event.key === "ArrowLeft"
                  ? ar
                    ? 1
                    : -1
                  : event.key === "ArrowDown"
                    ? 7
                    : event.key === "ArrowUp"
                      ? -7
                      : 0;
            if (!delta) return;
            const buttons = [
              ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
                "button[data-day]",
              ),
            ];
            const at = buttons.indexOf(
              document.activeElement as HTMLButtonElement,
            );
            if (at < 0) return;
            event.preventDefault();
            let next = at + delta;
            while (buttons[next]?.disabled) next += delta > 0 ? 1 : -1;
            buttons[next]?.focus();
          }}
        >
          <div className="holiday-calendar-heading">
            <button
              type="button"
              aria-label={ar ? "الشهر السابق" : "Previous month"}
              onClick={() => move(-1)}
            >
              {ar ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
            </button>
            <strong aria-live="polite">
              {format.format(new Date(`${anchor.slice(0, 7)}-01T12:00:00Z`))}
            </strong>
            <button
              type="button"
              aria-label={ar ? "الشهر التالي" : "Next month"}
              onClick={() => move(1)}
            >
              {ar ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
            </button>
          </div>
          <div className="holiday-calendar-grid">
            {Array.from({ length: 7 }, (_, index) => (
              <span
                key={index}
                className="holiday-calendar-weekday"
                aria-hidden="true"
              >
                {new Intl.DateTimeFormat(ar ? "ar-EG" : "en-GB", {
                  weekday: "short",
                  timeZone: "UTC",
                }).format(new Date(Date.UTC(2024, 0, index + 1)))}
              </span>
            ))}
            {days.map((day) => {
              const entry = availability.data?.days?.find(
                (item) => item.date === day,
              );
              const blocked =
                ((futureOnly || !warningOnly) && !!minimum && day < minimum) ||
                (!warningOnly && entry?.allowed === false);
              const unknown = !availability.data?.days?.some(
                (item) => item.date === day,
              );
              const caption =
                numericDate(day, lang) +
                (entry?.holiday ? (ar ? "، أجازة" : ", holiday") : "") +
                (blocked ? (ar ? "، غير متاح" : ", unavailable") : "");
              return (
                <button
                  key={day}
                  type="button"
                  data-day={day}
                  aria-label={caption}
                  aria-pressed={selected === day}
                  disabled={
                    disabled ||
                    blocked ||
                    (!warningOnly && (unknown || availability.fetching))
                  }
                  className={`${day.slice(0, 7) !== anchor.slice(0, 7) ? "adjacent" : ""} ${entry?.holiday ? "holiday" : ""}`}
                  onClick={() => choose(day)}
                >
                  {Number(day.slice(8))}
                </button>
              );
            })}
          </div>
          <small>
            {ar
              ? "الأيام المعلّمة أجازات؛ الإتاحة حسب الإجراء الحالي."
              : "Marked days are holidays; availability depends on this action."}
          </small>
        </section>
      )}
      <div
        id={`${id}-status`}
        className="holiday-status"
        role={availability.loading ? undefined : "status"}
        aria-busy={availability.loading || undefined}
      >
        {availability.error ? (
          <span className="holiday-error">
            {ar
              ? "تعذّر تحديث إتاحة الأيام. مدخلاتك محفوظة."
              : "Day availability could not be refreshed. Your draft is preserved."}{" "}
            <button type="button" onClick={availability.reload}>
              {ar ? "إعادة المحاولة" : "Retry"}
            </button>
          </span>
        ) : availability.loading ? (
          <ResourceLoadingText>
            <span>{loadingDataText(ar)}</span>
          </ResourceLoadingText>
        ) : (
          message ||
          (selection.holiday ? (
            <span>
              {ar ? "التاريخ المحدد أجازة." : "The selected day is a holiday."}{" "}
              {warningOnly
                ? ar
                  ? "يمكن حفظ توثيق المتابعة؛ الحجز المرتبط بها يخضع لقواعد الأجازة."
                  : "Follow-up documentation can be saved; linked booking follows the holiday rules."
                : existing
                  ? ar
                    ? "يمكن حفظ الملاحظات دون تغيير الموعد."
                    : "Notes can be saved without changing the appointment."
                  : ar
                    ? "هذا الإجراء مسموح."
                    : "This action is allowed."}
            </span>
          ) : null)
        )}
      </div>
    </div>
  );
}

export function HolidayDateTimeField({
  action,
  name,
  label,
  value,
  defaultValue = "",
  onChange,
  required = false,
}: {
  action: HolidayAction;
  name?: string;
  label: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  required?: boolean;
}) {
  const { lang } = useApp();
  const field = useRef<HTMLDivElement>(null);
  const [local, setLocal] = useState(defaultValue);
  useEffect(() => {
    const form = field.current?.closest("form");
    const reset = () => setLocal(defaultValue);
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, [defaultValue]);
  const selected = value ?? local;
  const update = (date: string, time: string) => {
    const next = date && time ? `${date}T${time}` : date ? `${date}T` : "";
    setLocal(next);
    onChange?.(next);
  };
  return (
    <div ref={field} className="holiday-date-time wide">
      <input
        type="hidden"
        name={name}
        value={selected.includes("T") && selected.split("T")[1] ? selected : ""}
      />
      <HolidayDateField
        action={action}
        allowPast
        timed
        label={lang === "ar" ? `${label} — التاريخ` : `${label} — date`}
        value={selected.slice(0, 10)}
        onChange={(date) => update(date, selected.split("T")[1] || "")}
        required={required || !!selected.split("T")[1]}
      />
      <label className="field">
        <span>
          {label}
          <RequiredMark required={required || !!selected.slice(0, 10)} />
        </span>
        <input
          type="time"
          lang="en"
          aria-label={label}
          required={required || !!selected.slice(0, 10)}
          value={selected.split("T")[1] || ""}
          onChange={(event) =>
            update(selected.slice(0, 10), event.target.value)
          }
        />
      </label>
    </div>
  );
}

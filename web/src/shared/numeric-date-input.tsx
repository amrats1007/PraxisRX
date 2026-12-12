import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type InputHTMLAttributes,
  type Ref,
} from "react";
import { CalendarDays } from "lucide-react";
import { useApp } from "./ui";
import {
  clinicDatePattern,
  formatNumericDateInput,
  numericDate,
  parseNumericDate,
} from "../clinic-settings/clinic-date";
import "./numeric-date-input.css";

type Props = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "value" | "defaultValue" | "onChange" | "min" | "max"
> & {
  value?: string;
  defaultValue?: string;
  min?: string | number;
  max?: string | number;
  onValue?: (value: string) => void;
  inputRef?: Ref<HTMLInputElement>;
  validationMessage?: string;
  calendar?: boolean;
};

/** A visible fixed-format editor paired with the canonical named form control. */
export function NumericDateInput({
  value,
  defaultValue = "",
  onValue,
  name,
  min,
  max,
  inputRef,
  validationMessage = "",
  calendar = true,
  ...props
}: Props) {
  const lang = useApp()?.lang,
    ar = lang === "ar";
  const [draft, setDraft] = useState(() => ({
    text: numericDate(value ?? defaultValue, lang),
    lang,
  }));
  // Parse the draft in the language in which it was entered. Changing language
  // only reformats a valid date; it must never swap its day and month.
  const iso = parseNumericDate(draft.text, draft.lang);
  const text = iso && draft.lang !== lang ? numericDate(iso, lang) : draft.text;
  const setText = (text: string) => setDraft({ text, lang });
  const input = useRef<HTMLInputElement>(null),
    canonical = useRef<HTMLInputElement>(null),
    picker = useRef<HTMLInputElement>(null);
  const emitted = useRef(value ?? defaultValue);
  const callback = useRef(onValue);
  callback.current = onValue;
  const error =
    text && !iso
      ? ar
        ? "أدخل تاريخًا صحيحًا بصيغة سنة/شهر/يوم (YYYY/MM/DD)."
        : "Enter a valid date as day/month/year (DD/MM/YYYY)."
      : iso && min && iso < String(min)
        ? ar
          ? `أقرب تاريخ مسموح هو ${numericDate(String(min), lang)}.`
          : `The earliest allowed date is ${numericDate(String(min), lang)}.`
        : iso && max && iso > String(max)
          ? ar
            ? `آخر تاريخ مسموح هو ${numericDate(String(max), lang)}.`
            : `The latest allowed date is ${numericDate(String(max), lang)}.`
          : validationMessage;
  useLayoutEffect(() => {
    input.current?.setCustomValidity(error);
  }, [error]);
  useLayoutEffect(() => {
    if (value !== undefined && value !== emitted.current) {
      emitted.current = value;
      setText(numericDate(value, lang));
    }
  }, [value]);
  useEffect(() => {
    const field = canonical.current,
      form = field?.form;
    const sync = () => {
      const next = field?.value || "";
      emitted.current = next;
      setText(numericDate(next, lang));
      callback.current?.(next);
    };
    const reset = () => {
      const next = defaultValue;
      emitted.current = next;
      setText(numericDate(next, lang));
      if (field) field.value = next;
      callback.current?.(next);
    };
    field?.addEventListener("clinic-date-sync", sync);
    form?.addEventListener("reset", reset);
    return () => {
      field?.removeEventListener("clinic-date-sync", sync);
      form?.removeEventListener("reset", reset);
    };
  }, [defaultValue, lang]);
  const change = (next: string, formatTyped = false) => {
    const formatted = formatTyped
      ? formatNumericDateInput(next, text, lang)
      : next;
    const day = parseNumericDate(formatted, lang);
    emitted.current = day;
    // Update before the input event bubbles to CommandForm's draft capture.
    if (canonical.current) canonical.current.value = day;
    setText(formatted);
    onValue?.(day);
  };
  const openPicker = () => {
    const element = picker.current;
    if (!element) return;
    try {
      if (typeof element.showPicker === "function") {
        element.showPicker();
        return;
      }
    } catch {
      // Fall back to focus/click when a browser rejects or lacks showPicker().
    }
    element.focus({ preventScroll: true });
    element.click();
  };
  return (
    <>
      <input
        ref={canonical}
        type="hidden"
        name={name}
        value={iso}
        disabled={props.disabled}
        data-clinic-date-value="true"
      />
      <span
        className={calendar ? "numeric-date-control" : "numeric-date-editor"}
      >
        <input
          {...props}
          ref={(node) => {
            input.current = node;
            if (typeof inputRef === "function") inputRef(node);
            else if (inputRef) inputRef.current = node;
          }}
          type="text"
          dir="ltr"
          lang="en-GB"
          inputMode="numeric"
          autoComplete="off"
          placeholder={clinicDatePattern(lang)}
          title={
            ar ? "سنة/شهر/يوم (YYYY/MM/DD)" : "Day/Month/Year (DD/MM/YYYY)"
          }
          min={min}
          max={max}
          value={text}
          aria-invalid={!!error || props["aria-invalid"] || undefined}
          onChange={(event) => change(event.target.value, true)}
        />
        {calendar && (
          <>
            <input
              ref={picker}
              className="numeric-date-native-picker"
              type="date"
              tabIndex={-1}
              aria-hidden="true"
              value={iso}
              min={min}
              max={max}
              disabled={props.disabled || props.readOnly}
              onChange={(event) => {
                const next = event.target.value;
                change(numericDate(next, lang));
                // Native calendar changes must also reach form draft listeners.
                canonical.current?.dispatchEvent(
                  new Event("input", { bubbles: true }),
                );
                canonical.current?.dispatchEvent(
                  new Event("change", { bubbles: true }),
                );
                if (!document.documentElement.hasAttribute("data-finger"))
                  input.current?.focus();
              }}
            />
            <button
              type="button"
              disabled={props.disabled || props.readOnly}
              aria-label={
                ar
                  ? `فتح تقويم ${props["aria-label"] || "التاريخ"}`
                  : `Open ${props["aria-label"] || "date"} calendar`
              }
              onClick={openPicker}
            >
              <CalendarDays size={18} aria-hidden="true" />
            </button>
          </>
        )}
      </span>
    </>
  );
}

export function syncNumericDates(form: HTMLFormElement) {
  form
    .querySelectorAll<HTMLInputElement>("[data-clinic-date-value][name]")
    .forEach((input) => input.dispatchEvent(new Event("clinic-date-sync")));
  // Phone inputs keep their country and number apart from the hidden value too.
  form
    .querySelectorAll<HTMLInputElement>("[data-phone-value][name]")
    .forEach((input) => input.dispatchEvent(new Event("clinic-phone-sync")));
}

export function NumericDateTimeInput({
  value,
  defaultValue = "",
  onValue,
  name,
  ...props
}: Props) {
  const [local, setLocal] = useState(value ?? defaultValue);
  const emitted = useRef(value ?? defaultValue);
  const callback = useRef(onValue);
  callback.current = onValue;
  useLayoutEffect(() => {
    if (value !== undefined && value !== emitted.current) {
      emitted.current = value;
      setLocal(value);
    }
  }, [value]);
  // Keep partial date/time entry locally until both parts can be emitted as ISO.
  const combined = local;
  const [selectedDate = "", selectedTime = ""] = combined.split("T");
  const canonical = useRef<HTMLInputElement>(null);
  const ar = useApp()?.lang === "ar";
  const update = (date: string, time: string) => {
    const next = date && time ? `${date}T${time}` : "";
    emitted.current = next;
    if (canonical.current) canonical.current.value = next;
    setLocal(date || time ? `${date}T${time}` : "");
    onValue?.(next);
  };
  useEffect(() => {
    const field = canonical.current,
      form = field?.form;
    const sync = () => {
      const next = field?.value || "";
      emitted.current = next;
      setLocal(next);
      callback.current?.(next);
    };
    const reset = () => {
      emitted.current = defaultValue;
      setLocal(defaultValue);
      callback.current?.(defaultValue);
    };
    field?.addEventListener("clinic-date-sync", sync);
    form?.addEventListener("reset", reset);
    return () => {
      field?.removeEventListener("clinic-date-sync", sync);
      form?.removeEventListener("reset", reset);
    };
  }, [defaultValue]);
  return (
    <span className="numeric-date-time-control">
      <input
        ref={canonical}
        type="hidden"
        name={name}
        value={selectedDate && selectedTime ? combined : ""}
        disabled={props.disabled}
        data-clinic-date-value="true"
      />
      <NumericDateInput
        {...props}
        value={selectedDate}
        required={props.required || !!selectedTime}
        onValue={(date) => update(date, selectedTime)}
      />
      <input
        type="time"
        lang="en"
        dir="ltr"
        aria-label={`${props["aria-label"]} — ${ar ? "الوقت" : "time"}`}
        value={selectedTime}
        required={props.required || !!selectedDate}
        disabled={props.disabled}
        readOnly={props.readOnly}
        onChange={(event) => update(selectedDate, event.target.value)}
      />
    </span>
  );
}

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type InputHTMLAttributes,
} from "react";
import { ChevronDown } from "lucide-react";
import { westernDigits } from "./i18n";
import {
  cleanNationalNumber,
  composePhone,
  parsePhone,
  phoneCountryOptions,
  phoneDialCode,
  type PhoneParts,
} from "./phone-number";
import { useApp } from "./ui";
import "./phone-input.css";

/**
 * Mirrors the server's patient and contact phone rule (validContactPhone in
 * internal/operations/registry.go): 8 to 15 ASCII digits, spaces allowed, and
 * an optional leading +.
 */
export function validContactPhone(value: string, minDigits = 8) {
  const text = value.trim();
  if (!/^\+?[0-9 ]*$/.test(text)) return false;
  const digits = text.replace(/[^0-9]/g, "").length;
  return digits >= minDigits && digits <= 15;
}

/** Fires on phone inputs whose form values were set outside React. */
export const PHONE_SYNC_EVENT = "clinic-phone-sync";

type PhoneInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "value" | "defaultValue" | "onChange" | "dir"
> & {
  /** Names the field in the country picker and in validation messages. */
  label: string;
  /** Controlled value in stored form ("+20 1012345678"). */
  value?: string;
  defaultValue?: string;
  onValue?: (value: string) => void;
  dir?: string;
  /** Fewest digits after the country code; clinic hotlines are short. */
  minNationalDigits?: number;
};

// While someone types "+966…" by hand, keep the text until the code is complete.
const startsInternational = (text: string) =>
  /^\s*(\+|00[1-9])/.test(westernDigits(text));

const valueOf = (parts: PhoneParts) =>
  parts.national.startsWith("+")
    ? "+" + parts.national.replace(/\D/g, "")
    : composePhone(parts.iso, parts.national);

/**
 * A phone number with its international calling code; Egypt (+20) is the
 * default. The value is "+<code> <number>". With a `name`, a hidden input
 * carries it in the surrounding form.
 */
export function PhoneInput({
  label,
  value,
  defaultValue = "",
  onValue,
  name,
  className = "",
  disabled,
  readOnly,
  dir: _dir,
  minNationalDigits = 7,
  ...props
}: PhoneInputProps) {
  const lang = useApp()?.lang ?? "ar";
  const ar = lang === "ar";
  const [parts, setParts] = useState(() => parsePhone(value ?? defaultValue));
  const composed = valueOf(parts);
  const emitted = useRef(value ?? composed);
  const callback = useRef(onValue);
  callback.current = onValue;
  const hidden = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const countries = useMemo(() => phoneCountryOptions(lang), [lang]);
  const dial = phoneDialCode(parts.iso);

  useLayoutEffect(() => {
    if (value !== undefined && value !== emitted.current) {
      emitted.current = value;
      setParts((current) => parsePhone(value, current.iso));
    }
  }, [value]);

  useEffect(() => {
    const field = hidden.current,
      form = field?.form;
    const sync = () => {
      const next = field?.value || "";
      emitted.current = next;
      setParts((current) => parsePhone(next, current.iso));
      callback.current?.(next);
    };
    const reset = () => {
      emitted.current = defaultValue;
      if (field) field.value = defaultValue;
      setParts(parsePhone(defaultValue));
      callback.current?.(defaultValue);
    };
    field?.addEventListener(PHONE_SYNC_EVENT, sync);
    form?.addEventListener("reset", reset);
    return () => {
      field?.removeEventListener(PHONE_SYNC_EVENT, sync);
      form?.removeEventListener("reset", reset);
    };
  }, [defaultValue]);

  const invalid =
    (parts.national.trim() !== "" && !composed) ||
    (composed !== "" &&
      (!validContactPhone(composed, 1) ||
        composed.replace(/^\+\d+ /, "").replace(/\D/g, "").length <
          minNationalDigits));
  useLayoutEffect(() => {
    input.current?.setCustomValidity(
      invalid
        ? ar
          ? `«${label}»: أدخل رقم هاتف صحيحًا بعد رمز الدولة (+${dial}).`
          : `${label}: Enter a valid phone number after the country code (+${dial}).`
        : "",
    );
  }, [invalid, label, ar, dial]);

  function update(next: PhoneParts) {
    const nextValue = valueOf(next);
    emitted.current = nextValue;
    // Update before the input event bubbles to CommandForm's draft capture.
    if (hidden.current) hidden.current.value = nextValue;
    setParts(next);
    onValue?.(nextValue);
  }

  function type(raw: string) {
    if (startsInternational(raw)) {
      // A pasted or autofilled "+966 50…" picks its country once the code is complete.
      const parsed = parsePhone(raw, parts.iso);
      const digits = westernDigits(raw)
        .replace(/\D/g, "")
        .replace(/^00/, "");
      const code = phoneDialCode(parsed.iso);
      if (digits.startsWith(code) && digits.length > code.length) {
        update(parsed);
        return;
      }
      const rest = westernDigits(raw).trim().replace(/^(\+|00)/, "");
      update({ iso: parts.iso, national: "+" + cleanNationalNumber(rest) });
      return;
    }
    update({ iso: parts.iso, national: cleanNationalNumber(raw) });
  }

  const countryLabel = ar ? `رمز الدولة لـ«${label}»` : `${label} Country Code`;
  return (
    <span
      className={`phone-input ${className}`.trim()}
      dir="ltr"
      data-disabled={disabled || readOnly ? "true" : undefined}
    >
      {name !== undefined && (
        <input
          ref={hidden}
          type="hidden"
          name={name}
          value={composed}
          disabled={disabled}
          data-phone-value="true"
        />
      )}
      <span className="phone-input-country">
        <span className="phone-input-country-text" aria-hidden="true">
          <small>{parts.iso}</small>+{dial}
          <ChevronDown size={14} />
        </span>
        <select
          aria-label={countryLabel}
          title={countryLabel}
          value={parts.iso}
          disabled={disabled || readOnly}
          onChange={(event) =>
            update({ iso: event.target.value, national: parts.national })
          }
        >
          <optgroup label={ar ? "الدول العربية" : "Arab Countries"}>
            {countries.common.map((country) => (
              <option key={country.iso} value={country.iso}>
                {`${country.name} (+${country.dial})`}
              </option>
            ))}
          </optgroup>
          <optgroup label={ar ? "كل الدول" : "All Countries"}>
            {countries.others.map((country) => (
              <option key={country.iso} value={country.iso}>
                {`${country.name} (+${country.dial})`}
              </option>
            ))}
          </optgroup>
        </select>
      </span>
      <input
        {...props}
        ref={input}
        type="tel"
        inputMode="tel"
        lang="en"
        dir="ltr"
        aria-label={label}
        data-phone-name={name}
        disabled={disabled}
        readOnly={readOnly}
        value={parts.national}
        onChange={(event) => type(event.target.value)}
      />
    </span>
  );
}

/** A phone input whose invalid value is announced with the field's name. */
export const ContactPhoneInput = PhoneInput;

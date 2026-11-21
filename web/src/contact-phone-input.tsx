import { useEffect, useRef, type InputHTMLAttributes } from "react";
import { useApp } from "./ui";

/**
 * Mirrors the server's patient and contact phone rule (validContactPhone in
 * internal/operations/registry.go): 8 to 15 ASCII digits, spaces allowed, and
 * an optional leading +.
 */
export function validContactPhone(value: string) {
  const text = value.trim();
  if (!/^\+?[0-9 ]*$/.test(text)) return false;
  const digits = text.replace(/[^0-9]/g, "").length;
  return digits >= 8 && digits <= 15;
}

/** A phone input whose invalid value is announced with the field's name. */
export function ContactPhoneInput({
  label,
  value,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value"> & {
  label: string;
  value: string;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.setCustomValidity(
      value.trim() && !validContactPhone(value)
        ? ar
          ? `«${label}»: أدخل رقم هاتف من 8 إلى 15 رقمًا، ويمكن أن يبدأ بعلامة +.`
          : `${label}: Enter a phone number of 8 to 15 digits; it may start with +.`
        : "",
    );
  }, [value, label, ar]);
  return (
    <input {...props} ref={input} type="tel" aria-label={label} value={value} />
  );
}

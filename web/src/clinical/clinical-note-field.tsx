import { useEffect, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { useApp } from "../shared/ui";
import { fieldPlaceholder } from "../shared/field-placeholder";

export function ClinicalNoteField({
  name,
  label,
  placeholder,
  initialValue = "",
  required = false,
  list,
  Icon,
}: {
  name: string;
  label: string;
  placeholder: string;
  initialValue?: string;
  required?: boolean;
  list?: string;
  Icon: LucideIcon;
}) {
  const { lang } = useApp();
  const labelRef = useRef<HTMLLabelElement>(null);
  const [length, setLength] = useState(initialValue.length);
  useEffect(() => {
    const form = labelRef.current?.closest("form");
    const reset = () => setLength(0);
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, []);
  const props = {
    name,
    required,
    placeholder: placeholder.trim()
      ? placeholder
      : fieldPlaceholder(label, "textarea", lang),
    "aria-label": label,
    onChange: (
      event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => setLength(event.target.value.length),
  };
  return (
    <label
      ref={labelRef}
      className="field clinical-note-field"
      data-note-field={name}
    >
      <span>
        <Icon size={22} aria-hidden="true" />
        {label}
        {required && (
          <b className="required" aria-hidden="true">
            {" "}
            *
          </b>
        )}
      </span>
      {list ? (
        <input {...props} list={list} />
      ) : (
        <textarea {...props} rows={3} />
      )}
      <small
        className="clinical-note-count"
        aria-label={lang === "ar" ? "عدد الأحرف" : "Character Count"}
      >
        {length} {lang === "ar" ? "حرف" : "characters"}
      </small>
    </label>
  );
}

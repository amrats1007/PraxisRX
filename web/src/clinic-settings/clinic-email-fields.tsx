import { Plus, Trash2 } from "lucide-react";
import { useApp } from "../shared/ui";
import "./clinic-setup-fields.css";

export function ClinicEmailFields({
  emails,
  onChange,
}: {
  emails: string[];
  onChange: (emails: string[]) => void;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  return (
    <div
      className="wide clinic-email-editor"
      role="group"
      aria-label={ar ? "البريد الإلكتروني للعيادة" : "Clinic Email Addresses"}
    >
      <div className="clinic-contact-heading">
        <h3>{ar ? "البريد الإلكتروني للعيادة" : "Clinic Email Addresses"}</h3>
        <p className="muted small">
          {ar
            ? "أضف بريدًا إلكترونيًا واحدًا على الأقل، ويمكنك إضافة المزيد عند الحاجة."
            : "Add at least one email address; you can add more when needed."}
        </p>
      </div>
      {emails.map((email, index) => (
        <div className="clinic-email-row" key={index}>
          <label className="field">
            <input
              type="email"
              aria-label={`${ar ? "البريد الإلكتروني" : "Email"}${emails.length > 1 ? ` ${index + 1}` : ""}`}
              name={index === 0 ? "email" : undefined}
              dir="ltr"
              lang="en"
              autoComplete="email"
              maxLength={254}
              placeholder="name@example.com"
              value={email}
              onChange={(event) =>
                onChange(
                  emails.map((value, i) =>
                    i === index ? event.target.value : value,
                  ),
                )
              }
            />
          </label>
          <button
            data-action="delete"
            type="button"
            aria-label={
              ar
                ? `حذف البريد الإلكتروني ${index + 1}`
                : `Remove Email Address ${index + 1}`
            }
            onClick={() =>
              onChange(
                emails.length === 1
                  ? [""]
                  : emails.filter((_, i) => i !== index),
              )
            }
          >
            <Trash2 size={16} aria-hidden="true" /> {ar ? "حذف" : "Remove"}
          </button>
        </div>
      ))}
      <button
        className="clinic-email-add"
        type="button"
        disabled={emails.length >= 20}
        onClick={() => onChange([...emails, ""])}
      >
        <Plus size={16} aria-hidden="true" />{" "}
        {ar ? "إضافة بريد إلكتروني" : "Add Email Address"}
      </button>
    </div>
  );
}

import type { Row } from "./api";
import { Plus, Trash2, UserRound, UsersRound } from "lucide-react";
import { useApp } from "./ui";
import { PatientNationalIdField } from "./patient-national-id";
import { PatientBirthFields } from "./patient-birth";

export function contactHasDetails(contact: Row) {
  return Object.values(contact).some(
    (value) => String(value ?? "").trim() !== "",
  );
}

export function PatientRegistrationFields({
  values,
  contacts,
  onChange,
  patient,
  referenceDay,
  genderChoices = false,
  requiredIdentity = true,
}: {
  values: Row;
  contacts: Row[];
  onChange: (patch: Row) => void;
  patient?: Row;
  referenceDay?: string;
  genderChoices?: boolean;
  requiredIdentity?: boolean;
}) {
  const { t, lang } = useApp();
  const ar = lang === "ar";
  return (
    <>
      <div className="reception-dialog-fields registration-new-grid">
        <PatientNationalIdField
          patient={patient}
          values={values}
          onChange={onChange}
          referenceDay={referenceDay}
        />
        <label className="field registration-name-field">
          <span>
            {t("name")}{" "}
            <span className="registration-required" aria-hidden="true">
              *
            </span>
          </span>
          <input
            name="name"
            aria-label={t("name")}
            placeholder={
              ar ? "أدخل الاسم الكامل للمريض" : "Enter the patient's full name"
            }
            required
            value={values.name || ""}
            onChange={(e) => onChange({ name: e.target.value })}
          />
        </label>
        <PatientBirthFields
          patient={patient}
          required={requiredIdentity}
          values={values}
          onChange={onChange}
          referenceDay={referenceDay}
          compactAge
          hideDateLabel
        />
        <label className="field registration-phone-field">
          <span>
            {t("phone")}{" "}
            {requiredIdentity && (
              <span className="registration-required" aria-hidden="true">
                *
              </span>
            )}
          </span>
          <input
            name="phone"
            aria-label={t("phone")}
            type="tel"
            lang="en"
            placeholder={ar ? "أدخل رقم الهاتف" : "Enter the phone number"}
            required={requiredIdentity}
            value={values.phone || ""}
            onChange={(e) => onChange({ phone: e.target.value })}
          />
        </label>
        <label className="field registration-address-field">
          <span>
            {t("address")}{" "}
            <small className="registration-disclosure-hint">
              ({ar ? "اختياري" : "Optional"})
            </small>
          </span>
          <input
            name="address"
            aria-label={t("address")}
            placeholder={ar ? "أدخل عنوان السكن" : "Enter the home address"}
            value={values.address || ""}
            onChange={(e) => onChange({ address: e.target.value })}
          />
        </label>
        {genderChoices ? (
          <fieldset
            className="registration-gender-field"
            role="radiogroup"
            aria-label={t("gender")}
          >
            <legend>
              {t("gender")}{" "}
              <span className="registration-required" aria-hidden="true">
                *
              </span>
            </legend>
            <div className="registration-gender-choice">
              {(["male", "female"] as const).map((value) => {
                return (
                  <label key={value}>
                    <input
                      type="radio"
                      name="gender"
                      value={value}
                      aria-label={t(value)}
                      required
                      checked={values.gender === value}
                      onChange={() => onChange({ gender: value })}
                    />
                    <span>{t(value)}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        ) : (
          <label className="field registration-gender-field">
            <span>
              {t("gender")}{" "}
              <span className="registration-required" aria-hidden="true">
                *
              </span>
            </span>
            <select
              name="gender"
              aria-label={t("gender")}
              required
              value={
                ["male", "female"].includes(values.gender) ? values.gender : ""
              }
              onChange={(e) => onChange({ gender: e.target.value })}
            >
              <option value="" disabled>
                {ar ? "اختر النوع" : "Select gender"}
              </option>
              {["male", "female"].map((value) => (
                <option key={value} value={value}>
                  {t(value)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <details className="registration-contact-details" open>
        <summary>
          <UsersRound size={18} aria-hidden="true" />
          <span>
            {ar ? "جهات الاتصال والأسرة" : "Contact persons and family"}
          </span>
          <small className="registration-disclosure-hint">
            {ar ? "اختياري" : "Optional"}
          </small>
        </summary>
        <div className="registration-contact-list">
          {contacts.map((contact, index) => (
            <div className="registration-contact-card" key={index}>
              <div className="registration-contact-heading">
                <span className="registration-contact-title">
                  <UserRound size={16} aria-hidden="true" />
                  {ar
                    ? `جهة اتصال ${index + 1}`
                    : `Contact person ${index + 1}`}
                </span>
                <button
                  className="registration-contact-remove"
                  type="button"
                  aria-label={
                    ar
                      ? `حذف جهة اتصال ${index + 1}`
                      : `Remove contact person ${index + 1}`
                  }
                  onClick={() =>
                    onChange({
                      contacts: contacts.filter((_, i) => i !== index),
                    })
                  }
                >
                  <Trash2 size={15} aria-hidden="true" />
                  {ar ? "حذف" : "Remove"}
                </button>
              </div>
              <div className="reception-dialog-fields registration-contact-fields">
                {["name", "phone", "relationship", "address"].map((name) => (
                  <label className="field" key={name}>
                    <span>{t(name)}</span>
                    <input
                      required={
                        (name === "name" || name === "relationship") &&
                        contactHasDetails(contact)
                      }
                      aria-label={`${t(name)} ${index + 1}`}
                      type={name === "phone" ? "tel" : "text"}
                      placeholder={
                        ar
                          ? {
                              name: "اسم جهة الاتصال",
                              phone: "رقم الهاتف",
                              relationship: "مثل: الأب أو الأم",
                              address: "عنوان جهة الاتصال",
                            }[name]
                          : {
                              name: "Contact person's name",
                              phone: "Phone number",
                              relationship: "For example, father or mother",
                              address: "Contact address",
                            }[name]
                      }
                      value={contact[name] || ""}
                      onChange={(e) =>
                        onChange({
                          contacts: contacts.map((item, i) =>
                            i === index
                              ? { ...item, [name]: e.target.value }
                              : item,
                          ),
                        })
                      }
                    />
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
        <button
          className="registration-contact-add"
          type="button"
          onClick={() =>
            onChange({
              contacts: [
                ...contacts,
                { name: "", phone: "", relationship: "", address: "" },
              ],
            })
          }
        >
          <Plus size={16} aria-hidden="true" />
          {ar ? "إضافة جهة اتصال" : "Add contact person"}
        </button>
      </details>
    </>
  );
}

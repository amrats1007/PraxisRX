import type { ChangeEvent } from "react";
import { RequiredMark } from "../shared/required-mark";
import type { Row } from "../shared/api";
import { ContactPhoneInput } from "../shared/contact-phone-input";
import { Plus, Trash2, UserRound, UsersRound } from "lucide-react";
import { useApp } from "../shared/ui";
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
            {t("name")} <RequiredMark />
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
            {t("phone")} <RequiredMark required={requiredIdentity} />
          </span>
          <ContactPhoneInput
            name="phone"
            label={t("phone")}
            lang="en"
            placeholder={ar ? "أدخل رقم الهاتف" : "Enter the phone number"}
            required={requiredIdentity}
            value={values.phone || ""}
            onValue={(phone) => onChange({ phone })}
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
              {t("gender")} <RequiredMark />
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
              {t("gender")} <RequiredMark />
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
              <option value="" data-field-placeholder="true" disabled>
                {ar ? "اختر النوع" : "Select Gender"}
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
            {ar ? "جهات الاتصال" : "Contact Persons"}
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
                    : `Contact Person ${index + 1}`}
                </span>
                <button
                  data-action="delete"
                  className="registration-contact-remove"
                  type="button"
                  aria-label={
                    ar
                      ? `حذف جهة اتصال ${index + 1}`
                      : `Remove Contact Person ${index + 1}`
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
                {["name", "phone", "relationship", "address"].map((name) => {
                  const inputProps = {
                    required:
                      (name === "name" || name === "relationship") &&
                      contactHasDetails(contact),
                    placeholder: ar
                      ? {
                          name: "اسم جهة الاتصال",
                          phone: "رقم الهاتف",
                          relationship: "مثل: الأب أو الأم",
                          address: "عنوان جهة الاتصال",
                        }[name]
                      : {
                          name: "Contact Person's Name",
                          phone: "Phone Number",
                          relationship: "For example, father or mother",
                          address: "Contact Address",
                        }[name],
                    value: String(contact[name] || ""),
                    onChange: (e: ChangeEvent<HTMLInputElement>) =>
                      onChange({
                        contacts: contacts.map((item, i) =>
                          i === index
                            ? { ...item, [name]: e.target.value }
                            : item,
                        ),
                      }),
                  };
                  return (
                    <label className="field" key={name}>
                      <span>
                        {t(name)}
                        <RequiredMark required={inputProps.required} />
                      </span>
                      {name === "phone" ? (
                        <ContactPhoneInput
                          {...inputProps}
                          label={`${t(name)} ${index + 1}`}
                        />
                      ) : (
                        <input
                          {...inputProps}
                          aria-label={`${t(name)} ${index + 1}`}
                          type="text"
                        />
                      )}
                    </label>
                  );
                })}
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
          {ar ? "إضافة جهة اتصال" : "Add Contact Person"}
        </button>
      </details>
    </>
  );
}

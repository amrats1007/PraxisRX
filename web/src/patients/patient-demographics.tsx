import { RequiredMark } from "../shared/required-mark";
import { fieldPlaceholder } from "../shared/field-placeholder";
import { useState, useEffect } from "react";
import { field, list, parse, type Row } from "../shared/api";
import { CommandForm, Field, useApp } from "../shared/ui";
import { PhoneInput } from "../shared/contact-phone-input";
import { usePatientMatches, PatientIdentity } from "./patient-search";
import {
  PatientBirthFields,
  patientBirthInputMode,
  patientBirthPayload,
} from "./patient-birth";
import { PatientNationalIdField } from "./patient-national-id";

import {
  PatientRegistrationFields,
  contactHasDetails,
} from "./patient-registration-fields";
import {
  PatientDuplicateNotice,
  usePatientDuplicateReview,
} from "./patient-duplicate";
export function PatientDemographics({
  patient,
  onSubmit,
  draft,
  onDraft,
  hideIdentityStatus = false,
  submitLabel,
  editFirst = !!patient,
  registrationLayout = false,
  onCancel,
  formId,
  actionsTarget,
}: {
  patient?: Row;
  draft?: Row;
  onDraft?: (values: Row) => void;
  onSubmit: (v: Row) => Promise<any>;
  hideIdentityStatus?: boolean;
  submitLabel?: string;
  editFirst?: boolean;
  registrationLayout?: boolean;
  onCancel?: () => void;
  formId?: string;
  actionsTarget?: HTMLElement | null;
}) {
  const { t, lang } = useApp();
  const [cancelEpoch, setCancelEpoch] = useState(0);
  const [restoredDraft, setRestoredDraft] = useState<{
    scope: string;
    fields: Row;
  } | null>(null);
  const recordScope = `${patient?.id}:${patient?.version}`;
  const [temporary, setTemporary] = useState(
    hideIdentityStatus
      ? !!patient?.temporary
      : (draft?.temporary ?? String(!!patient?.temporary)) === "true",
  );
  const [contacts, setContacts] = useState<Row[]>(() => {
    const existing = list(draft?.contacts || parse(patient?.contacts));
    return registrationLayout && !existing.length
      ? [{ name: "", phone: "", relationship: "", address: "" }]
      : existing;
  });
  const [input, setInput] = useState<Row>(
    draft ||
      (registrationLayout
        ? { ...patient, birthInputMode: patientBirthInputMode({}, patient) }
        : {}),
  );
  const duplicate = usePatientDuplicateReview();
  const gender = input.gender ?? draft?.gender ?? patient?.gender;
  const selectedGender = ["male", "female"].includes(gender) ? gender : "";
  const matches = usePatientMatches(
    registrationLayout ? "" : String(input.phone || input.name || ""),
  );
  useEffect(() => {
    onDraft?.({ ...input, contacts });
  }, [contacts]);
  return (
    <CommandForm
      submitAction="save"
      formId={formId}
      actionsTarget={actionsTarget}
      onCancel={() => {
        const storedContacts = list(parse(patient?.contacts));
        const restoredContacts =
          registrationLayout && !storedContacts.length
            ? [{ name: "", phone: "", relationship: "", address: "" }]
            : structuredClone(storedContacts);
        const restored = {
          ...patient,
          birthInputMode: patientBirthInputMode({}, patient),
          temporary: String(!!patient?.temporary),
        };
        setInput(restored);
        setTemporary(!!patient?.temporary);
        setContacts(restoredContacts);
        setRestoredDraft({
          scope: recordScope,
          fields: { ...restored, contacts: restoredContacts },
        });
        duplicate.clear();
        onDraft?.({ ...restored, contacts: restoredContacts });
        setCancelEpoch((value) => value + 1);
        onCancel?.();
      }}
      className={registrationLayout ? "patient-demographics-registration" : ""}
      editFirst={editFirst}
      editKey={patient?.id + ":" + patient?.version}
      key={`${patient?.id}:${cancelEpoch}`}
      reset={false}
      submitLabel={
        submitLabel || (lang === "ar" ? "حفظ المريض" : "Save Patient")
      }
      draft={
        restoredDraft?.scope === recordScope
          ? { ...restoredDraft.fields, gender: selectedGender }
          : draft
            ? { ...draft, gender: selectedGender }
            : undefined
      }
      onDraft={(values) => {
        duplicate.clear();
        const next = { ...input, ...values };
        setInput(next);
        onDraft?.({ ...next, contacts });
      }}
      onSubmit={(v) => {
        const body = {
          name: v.name,
          nationalId:
            input.nationalId ?? v.nationalId ?? patient?.nationalId ?? "",
          ...patientBirthPayload({ ...input, ...v }, patient),
          gender: v.gender,
          phone: v.phone,
          address: v.address,
          temporary: hideIdentityStatus
            ? String(!!patient?.temporary)
            : v.temporary,
          identityReason: hideIdentityStatus
            ? field(patient || {}, "identityReason")
            : v.identityReason,
          guardians: list(parse(patient?.guardians)),
          contacts: registrationLayout
            ? contacts.filter(contactHasDetails)
            : contacts,
          ...(patient && !registrationLayout ? { reason: v.reason } : {}),
        };
        return patient ? onSubmit(body) : duplicate.submit(body, onSubmit);
      }}
    >
      {registrationLayout ? (
        <fieldset
          className="registration-new-fields"
          aria-label={lang === "ar" ? "بيانات المريض" : "Patient Details"}
        >
          <PatientRegistrationFields
            values={input}
            patient={patient}
            contacts={contacts}
            genderChoices
            requiredIdentity={!temporary}
            onChange={(patch) => {
              duplicate.clear();
              const next = { ...input, ...patch };
              setInput(next);
              if (patch.contacts) setContacts(list(patch.contacts));
              onDraft?.({ ...next, contacts: patch.contacts || contacts });
            }}
          />
        </fieldset>
      ) : (
        <>
          {matches.rows.length > 0 && (
            <div className="wide" role="status">
              {lang === "ar"
                ? "سجلات مشابهة — راجع هوية كل مريض؛ قد يشترك الإخوة في الهاتف"
                : "Similar records — review each patient; siblings can share a phone"}
              {matches.rows.map((row) => (
                <PatientIdentity key={row.id} patient={row} />
              ))}
            </div>
          )}
          <PatientNationalIdField
            values={input}
            patient={patient}
            onChange={(patch) => {
              duplicate.clear();
              const next = { ...input, ...patch };
              setInput(next);
              onDraft?.({ ...next, contacts });
            }}
          />
          <Field
            name="name"
            label={t("name")}
            required
            defaultValue={patient?.name}
          />
          <PatientBirthFields
            values={input}
            patient={patient}
            required={!temporary}
            onChange={(patch) => {
              duplicate.clear();
              const next = { ...input, ...patch };
              setInput(next);
              onDraft?.({ ...next, contacts });
            }}
          />
          <Field
            key={selectedGender}
            name="gender"
            label={t("gender")}
            required
            options={["male", "female"].map((k) => ({
              value: k,
              label: t(k),
            }))}
            defaultValue={selectedGender}
          />
          <Field
            name="phone"
            label={t("phone")}
            required={!temporary}
            type="tel"
            defaultValue={patient?.phone}
          />
          <Field
            name="address"
            label={t("address")}
            defaultValue={patient?.address}
          />
          {!hideIdentityStatus && (
            <Field
              name="temporary"
              label={lang === "ar" ? "هوية المريض" : "Identity Status"}
              defaultValue={String(Boolean(patient?.temporary))}
              onValue={(value) => setTemporary(value === "true")}
              options={[
                {
                  value: "false",
                  label: lang === "ar" ? "بيانات مكتملة" : "Complete Identity",
                },
                {
                  value: "true",
                  label:
                    lang === "ar"
                      ? "مؤقت للطوارئ"
                      : "Temporary Emergency Identity",
                },
              ]}
            />
          )}
          {!hideIdentityStatus && (
            <Field
              name="identityReason"
              label={
                lang === "ar"
                  ? "سبب الهوية المؤقتة"
                  : "Temporary Identity Reason"
              }
              defaultValue={field(patient || {}, "identityReason")}
              required={temporary}
            />
          )}
          <div className="wide">
            <p>{lang === "ar" ? "جهات الاتصال" : "Contact Persons"}</p>
            {contacts.map((contact, index) => (
              <div className="clinical-history-row" key={index}>
                {["name", "phone", "relationship", "address"].map((key) => (
                  <label className="field" key={key}>
                    <span>
                      {t(key)}
                      <RequiredMark required={key === "name"} />
                    </span>
                    {key === "phone" ? (
                      <PhoneInput
                        label={t(key)}
                        placeholder={fieldPlaceholder(t(key), "tel")}
                        value={contact[key] || ""}
                        onValue={(phone) =>
                          setContacts(
                            contacts.map((item, i) =>
                              i === index ? { ...item, phone } : item,
                            ),
                          )
                        }
                      />
                    ) : (
                      <input
                        aria-label={t(key)}
                        placeholder={fieldPlaceholder(t(key), "text")}
                        type="text"
                        value={contact[key] || ""}
                        required={key === "name"}
                        onChange={(event) =>
                          setContacts(
                            contacts.map((item, i) =>
                              i === index
                                ? { ...item, [key]: event.target.value }
                                : item,
                            ),
                          )
                        }
                      />
                    )}
                  </label>
                ))}
                <button
                  data-action="delete"
                  type="button"
                  onClick={() =>
                    setContacts(contacts.filter((_, i) => i !== index))
                  }
                >
                  {lang === "ar" ? "حذف" : "Remove"}
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                setContacts([
                  ...contacts,
                  { name: "", phone: "", relationship: "", address: "" },
                ])
              }
            >
              {lang === "ar" ? "إضافة جهة اتصال" : "Add Contact Person"}
            </button>
          </div>
        </>
      )}
      {duplicate.review && (
        <PatientDuplicateNotice matches={duplicate.review.matches} />
      )}
      {patient && !registrationLayout && (
        <Field name="reason" label={t("reason")} required />
      )}
    </CommandForm>
  );
}

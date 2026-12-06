import { fieldPlaceholder } from "../shared/field-placeholder";
import { ClipboardList, CreditCard } from "lucide-react";
import type { Row } from "../shared/api";
import { receptionLabel } from "./reception-model";
import { RegistrationSourceSelect } from "../registration/registration-sources";
import { useApp } from "../shared/ui";
import { VisitPaymentChoice } from "../finance/visit-payment-choice";
import "../visits/visit-preparation.css";
import { HolidayDateField } from "../scheduling/holiday-availability";
import { visitTypeChoiceLabel, visitTypeChoices } from "../visits/visit-type-choices";

export function ReceptionBookingEditFields({
  values,
  types,
  onChange,
  existingDay,
  recorded,
}: {
  values: Row;
  types: Row[];
  onChange: (patch: Row) => void;
  existingDay?: string;
  recorded?: Row;
}) {
  const { lang, t } = useApp(),
    ar = lang === "ar";
  return (
    <div className="form-grid">
      <section className="reception-visit-edit-section wide">
        <h3 className="reception-visit-edit-section-title">
          <ClipboardList size={18} aria-hidden="true" />
          {ar ? "بيانات الزيارة" : "Visit Details"}
        </h3>
        <div className="reception-visit-edit-fields">
          <label className="field">
            <span>
              {t("visitType")}{" "}
              <b className="required" aria-hidden="true">
                *
              </b>
            </span>
            <select
              aria-label={t("visitType")}
              required
              value={values.visitType}
              onChange={(event) => onChange({ visitType: event.target.value })}
            >
              <option value="" data-field-placeholder="true">
                {fieldPlaceholder(t("visitType"), "select")}
              </option>
              {visitTypeChoices(types, recorded).map((type) => (
                <option key={type.id} value={type.id}>
                  {visitTypeChoiceLabel(type, ar)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t("priority")}</span>
            <select
              aria-label={t("priority")}
              value={values.priority}
              onChange={(event) => onChange({ priority: event.target.value })}
            >
              {["normal", "urgent"].map((priority) => (
                <option key={priority} value={priority}>
                  {receptionLabel(priority, lang)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>
              {ar ? "المصدر" : "Source"}{" "}
              <b className="required" aria-hidden="true">
                *
              </b>
            </span>
            <RegistrationSourceSelect
              label={ar ? "المصدر" : "Source"}
              value={values.source}
              current={values.source}
              onChange={(source) => onChange({ source })}
            />
          </label>
        </div>
        <div className="reception-booking-edit-schedule">
          <HolidayDateField
            action="reschedule"
            label={t("date")}
            required
            value={values.day}
            allowExistingDay={existingDay}
            onChange={(day) => onChange({ day })}
          />
        </div>
      </section>
      <section className="reception-visit-edit-section wide">
        <h3 className="reception-visit-edit-section-title">
          <CreditCard size={18} aria-hidden="true" />
          {ar ? "بيانات الدفع" : "Payment Details"}
        </h3>
        <VisitPaymentChoice
          mode={values.paymentMode || "later"}
          transferType={values.transferType}
          recorded={recorded}
          onModeChange={(paymentMode, transferType) =>
            onChange({ paymentMode, transferType: transferType || "" })
          }
        />
      </section>
      <section
        className="reception-visit-edit-section reception-visit-edit-notes-grid wide"
        aria-label={ar ? "ملاحظات الزيارة" : "Visit Notes"}
      >
        <div className="reception-visit-edit-notes">
          <label className="field">
            <span>{ar ? "ملاحظات" : "Notes"}</span>
            <textarea
              aria-label={ar ? "ملاحظات" : "Notes"}
              rows={2}
              placeholder={
                ar ? "ملاحظات تنظيمية للزيارة" : "Organizational visit notes"
              }
              value={values.notes || ""}
              onChange={(event) => onChange({ notes: event.target.value })}
            />
          </label>
        </div>
        <div className="reception-visit-edit-notes">
          <label className="field">
            <span>{ar ? "ملاحظة للطبيب" : "Note to Doctor"}</span>
            <textarea
              placeholder={fieldPlaceholder(
                ar ? "ملاحظة للطبيب" : "Note to doctor",
                "textarea",
              )}
              aria-label={ar ? "ملاحظة للطبيب" : "Note to Doctor"}
              rows={1}
              value={values.doctorNote || ""}
              onChange={(event) => onChange({ doctorNote: event.target.value })}
            />
          </label>
        </div>
      </section>
    </div>
  );
}

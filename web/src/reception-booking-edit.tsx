import { fieldPlaceholder } from "./field-placeholder";
import { ClipboardList, CreditCard } from "lucide-react";
import type { Row } from "./api";
import { receptionLabel } from "./reception-model";
import { RegistrationSourceSelect } from "./registration-sources";
import { useApp } from "./ui";
import { VisitPaymentChoice } from "./visit-payment-choice";
import "./visit-preparation.css";
import { HolidayDateField } from "./holiday-availability";

export function ReceptionBookingEditFields({
  values,
  types,
  onChange,
  existingDay,
}: {
  values: Row;
  types: Row[];
  onChange: (patch: Row) => void;
  existingDay?: string;
}) {
  const { lang, t } = useApp(),
    ar = lang === "ar";
  return (
    <div className="form-grid">
      <section className="reception-visit-edit-section wide">
        <h3 className="reception-visit-edit-section-title">
          <ClipboardList size={18} aria-hidden="true" />
          {ar ? "بيانات الزيارة" : "Visit details"}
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
              {types
                .filter((type) => type.enabled !== false)
                .map((type) => (
                  <option key={type.id} value={type.id}>
                    {type[ar ? "nameAr" : "nameEn"] || type.id}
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
          {ar ? "بيانات الدفع" : "Payment details"}
        </h3>
        <VisitPaymentChoice
          mode={values.paymentMode || "later"}
          transferType={
            values.transferType === "wallet" ? "wallet" : "instapay"
          }
          onModeChange={(paymentMode) => onChange({ paymentMode })}
          onTransferTypeChange={(transferType) => onChange({ transferType })}
        />
      </section>
      <section
        className="reception-visit-edit-section reception-visit-edit-notes-grid wide"
        aria-label={ar ? "ملاحظات الزيارة" : "Visit notes"}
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
            <span>{ar ? "ملاحظة للطبيب" : "Note to doctor"}</span>
            <textarea
              placeholder={fieldPlaceholder(
                ar ? "ملاحظة للطبيب" : "Note to doctor",
                "textarea",
              )}
              aria-label={ar ? "ملاحظة للطبيب" : "Note to doctor"}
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

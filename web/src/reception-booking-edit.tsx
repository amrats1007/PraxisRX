import { ClipboardList, CreditCard } from "lucide-react";
import type { Row } from "./api";
import { receptionLabel } from "./reception-model";
import { useApp } from "./ui";
import { VisitPaymentChoice } from "./visit-payment-choice";
import "./visit-preparation.css";

export function ReceptionBookingEditFields({
  values,
  types,
  onChange,
}: {
  values: Row;
  types: Row[];
  onChange: (patch: Row) => void;
}) {
  const { lang, t } = useApp(),
    ar = lang === "ar";
  const sources = Array.from(
    new Set(
      [
        "walk-in",
        "phone",
        "guardian",
        "staff",
        "doctor-followup",
        values.source,
      ].filter(
        (source): source is string => typeof source === "string" && !!source,
      ),
    ),
  );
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
              <option value="">—</option>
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
            <select
              aria-label={ar ? "المصدر" : "Source"}
              required
              value={values.source}
              onChange={(event) => onChange({ source: event.target.value })}
            >
              {sources.map((source) => (
                <option key={source} value={source}>
                  {receptionLabel(source, lang)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="reception-booking-edit-schedule">
          <label className="field">
            <span>
              {t("date")}{" "}
              <b className="required" aria-hidden="true">
                *
              </b>
            </span>
            <input
              type="date"
              lang="en"
              aria-label={t("date")}
              required
              value={values.day}
              onChange={(event) => onChange({ day: event.target.value })}
            />
          </label>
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
      <label className="field wide">
        <span>{ar ? "ملاحظات" : "Notes"}</span>
        <textarea
          aria-label={ar ? "ملاحظات" : "Notes"}
          rows={3}
          value={values.notes || ""}
          onChange={(event) => onChange({ notes: event.target.value })}
        />
      </label>
    </div>
  );
}

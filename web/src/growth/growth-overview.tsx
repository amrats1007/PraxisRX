import type { Row } from "../shared/api";
import { growthMetrics, type GrowthMetric } from "./growth-model";
import { growthAgeText, growthOverview } from "./growth-overview-model";
import { measurementUnitLabel } from "../measurements/measurement-units";
import { formatQuantity } from "../shared/i18n";
import "./growth-overview.css";

export function GrowthOverview({
  visits,
  dob,
  visit,
  metric,
  onMetric,
  lang,
}: {
  visits: Row[];
  dob: string;
  visit?: Row;
  metric: GrowthMetric;
  onMetric: (metric: GrowthMetric) => void;
  lang: "ar" | "en";
}) {
  const ar = lang === "ar";
  const signedValue = new Intl.NumberFormat("en", {
    maximumFractionDigits: 2,
    signDisplay: "exceptZero",
  });
  return (
    <div
      className="growth-overview"
      role="group"
      aria-label={ar ? "القياسات المحفوظة" : "Saved Measurements"}
    >
      {growthOverview(visits, dob, visit).map((item) => {
        const measurement = growthMetrics[item.metric];
        const unit = measurementUnitLabel(measurement.unit, lang);
        return (
          <button
            key={item.metric}
            type="button"
            className="growth-overview-card"
            data-growth-metric={item.metric}
            aria-pressed={metric === item.metric}
            onClick={() => onMetric(item.metric)}
          >
            <span className="growth-overview-current">
              <span className="growth-overview-card-heading">
                <strong>{measurement[lang]}</strong>
              </span>
              {item.current ? (
                <>
                  <bdi className="growth-overview-value">
                    <span className="growth-saved-value">
                      {item.current.value}
                    </span>
                    <span className="growth-overview-unit">{unit}</span>
                  </bdi>
                  <span className="growth-overview-metadata">
                    <span>
                      {ar ? "العمر" : "Age"}:{" "}
                      {growthAgeText(item.current.age, lang)}
                      {item.metric === "height"
                        ? ` · ${item.current.posture === "standing" ? (ar ? "واقف" : "Standing") : item.current.posture === "recumbent" ? (ar ? "مستلقي" : "Recumbent") : ar ? "الوضعية غير مسجلة" : "Posture Not Recorded"}`
                        : ""}
                    </span>
                  </span>
                </>
              ) : (
                <span className="growth-overview-missing">
                  {item.unavailable
                    ? ar
                      ? "القياس المسجل غير قابل للعرض"
                      : "Recorded Measurement Unavailable"
                    : visit
                      ? ar
                        ? "غير مسجل في هذه الزيارة"
                        : "Not Recorded for This Visit"
                      : ar
                        ? "لا يوجد قياس محفوظ"
                        : "No Saved Measurement"}
                </span>
              )}
            </span>
            {item.current &&
              (item.previous && item.difference !== null ? (
                <span className="growth-overview-comparison">
                  <span>
                    {ar ? "التغير عن القياس السابق" : "Change Since Previous"}
                  </span>{" "}
                  <span>
                    <bdi dir="ltr">{signedValue.format(item.difference)}</bdi>{" "}
                    {unit}
                    {" · "}
                    <bdi>
                      {formatQuantity(item.elapsedDays ?? NaN, "day", lang)}
                    </bdi>
                  </span>
                </span>
              ) : (
                <span className="growth-overview-empty-comparison">
                  {ar
                    ? "لا يوجد قياس سابق قابل للمقارنة"
                    : "No Earlier Comparable Measurement"}
                </span>
              ))}
          </button>
        );
      })}
    </div>
  );
}

import type { Row } from "./api";
import { growthMetrics, type GrowthMetric } from "./growth-model";
import { growthAgeText, growthOverview } from "./growth-overview-model";
import { date } from "./ui";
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
      aria-label={ar ? "القياسات المحفوظة" : "Saved measurements"}
    >
      {growthOverview(visits, dob, visit).map((item) => {
        const measurement = growthMetrics[item.metric];
        return (
          <button
            key={item.metric}
            type="button"
            className="growth-overview-card"
            data-growth-metric={item.metric}
            aria-pressed={metric === item.metric}
            onClick={() => onMetric(item.metric)}
          >
            <span className="growth-overview-card-heading">
              <strong>{measurement[lang]}</strong>
              <span className="growth-overview-source">
                {visit
                  ? ar
                    ? "الزيارة المختارة"
                    : "Selected visit"
                  : ar
                    ? "آخر قياس محفوظ"
                    : "Latest saved"}
              </span>
            </span>
            {item.current ? (
              <>
                <bdi className="growth-overview-value">
                  <span className="growth-saved-value">
                    {item.current.value}
                  </span>
                  <span className="growth-overview-unit">
                    {measurement.unit}
                  </span>
                </bdi>
                <span className="growth-overview-metadata">
                  <span>{date(item.current.measuredAt, lang)}</span>
                  <span>
                    {ar ? "العمر" : "Age"}:{" "}
                    {growthAgeText(item.current.age, lang)}
                    {item.metric === "height"
                      ? ` · ${item.current.posture === "standing" ? (ar ? "واقف" : "Standing") : item.current.posture === "recumbent" ? (ar ? "مستلقي" : "Lying") : ar ? "الوضعية غير مسجلة" : "Posture not recorded"}`
                      : ""}
                  </span>
                </span>
                {item.previous && item.difference !== null ? (
                  <span className="growth-overview-comparison">
                    <span>
                      {ar ? "التغير عن القياس السابق" : "Change since previous"}
                    </span>
                    <span>
                      <bdi>
                        {signedValue.format(item.difference)} {measurement.unit}
                      </bdi>
                      {" · "}
                      <bdi>{item.elapsedDays}</bdi> {ar ? "يومًا" : "days"}
                    </span>
                  </span>
                ) : (
                  <span className="growth-overview-empty-comparison">
                    {ar
                      ? "لا يوجد قياس سابق قابل للمقارنة"
                      : "No earlier comparable measurement"}
                  </span>
                )}
              </>
            ) : (
              <span className="growth-overview-missing">
                {item.unavailable
                  ? ar
                    ? "القياس المسجل غير قابل للعرض"
                    : "Recorded measurement unavailable"
                  : visit
                    ? ar
                      ? "غير مسجل في هذه الزيارة"
                      : "Not recorded for this visit"
                    : ar
                      ? "لا يوجد قياس محفوظ"
                      : "No saved measurement"}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

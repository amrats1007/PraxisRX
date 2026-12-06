import type { GrowthMetric, GrowthPoint } from "./growth-model";
import { growthMetrics } from "./growth-model";
import { growthAgeText } from "./growth-overview-model";
import { measurementUnitLabel } from "../measurements/measurement-units";
import { fileDate } from "../patients/patient-file-date";
import {
  growthPercentileText,
  growthScoreReason,
  type GrowthScore,
} from "./growth-score-model";

export function GrowthHistory({
  points,
  metric,
  currentVisitId,
  selectedVisitId,
  lang,
  onSelect,
  scoreFor,
  draftVisitId,
}: {
  points: GrowthPoint[];
  metric: GrowthMetric;
  currentVisitId?: string;
  selectedVisitId?: string;
  lang: "ar" | "en";
  onSelect: (point: GrowthPoint) => void;
  scoreFor: (point: GrowthPoint) => GrowthScore;
  draftVisitId?: string;
}) {
  const ar = lang === "ar";
  const measurement = growthMetrics[metric];
  const unit = measurementUnitLabel(measurement.unit, lang);
  const rows = [...points].sort(
    (a, b) =>
      Date.parse(b.measuredAt) - Date.parse(a.measuredAt) ||
      a.visitId.localeCompare(b.visitId),
  );
  return (
    <section
      className="growth-history"
      aria-label={ar ? "سجل قياسات النمو" : "Growth Measurement History"}
    >
      <div className="growth-history-heading">
        <h3>{ar ? "سجل القياسات" : "Measurement History"}</h3>
        <span>
          {measurement[lang]} · {ar ? "عدد القياسات" : "Measurements"}:{" "}
          <bdi>{rows.length}</bdi>
        </span>
      </div>
      {!rows.length ? (
        <p className="muted">
          {ar
            ? "لا توجد قياسات مسجلة لهذا النوع في زيارات المريض."
            : "No measurements of this type are recorded in the patient's visits."}
        </p>
      ) : (
        <div
          className="growth-history-scroll"
          role="region"
          tabIndex={0}
          aria-label={
            ar ? "جدول القياسات، قابل للتمرير" : "Measurement table, scrollable"
          }
        >
          <table aria-label={ar ? "القياسات المسجلة" : "Recorded Measurements"}>
            <thead>
              <tr>
                <th scope="col">{ar ? "تاريخ القياس" : "Measured at"}</th>
                <th scope="col">
                  {ar ? "العمر وقت القياس" : "Age at Measurement"}
                </th>
                <th scope="col">{ar ? "القيمة" : "Value"}</th>
                <th scope="col">{ar ? "المئين" : "Percentile"}</th>
                <th scope="col">{ar ? "الدرجة المعيارية" : "Z-Score"}</th>
                {metric === "height" && (
                  <th scope="col">{ar ? "الوضعية" : "Posture"}</th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((point) => {
                const selected = point.visitId === selectedVisitId;
                const score = scoreFor(point);
                return (
                  <tr
                    key={point.visitId}
                    data-selected={selected}
                    data-current={point.visitId === currentVisitId}
                  >
                    <td>
                      <button
                        type="button"
                        data-growth-history-visit={point.visitId}
                        aria-pressed={selected}
                        onClick={() => onSelect(point)}
                      >
                        {fileDate(point.measuredAt, lang)}
                      </button>
                      {point.visitId === draftVisitId && (
                        <span className="growth-preview-label">
                          {ar ? "معاينة غير محفوظة" : "Unsaved Preview"}
                        </span>
                      )}
                    </td>
                    <td>{growthAgeText(point.age, lang)}</td>
                    <td>
                      <bdi>
                        {point.value} {unit}
                      </bdi>
                    </td>
                    {score.status === "unavailable" ? (
                      <td colSpan={2} className="growth-score-unavailable">
                        {growthScoreReason(score.reason, ar)}
                      </td>
                    ) : (
                      <>
                        <td>
                          <bdi>
                            {score.status === "above95"
                              ? ">95"
                              : growthPercentileText(score.percentile)}
                          </bdi>
                          <small className="growth-score-reference">
                            {score.edition}
                            {score.legacy
                              ? ar
                                ? " · تاريخي"
                                : " · Legacy"
                              : ""}
                          </small>
                        </td>
                        <td>
                          <bdi>
                            {score.status === "available"
                              ? score.z.toFixed(2).replace("-0.00", "0.00")
                              : "—"}
                          </bdi>
                          {score.status === "available" && score.review && (
                            <small className="growth-score-reference">
                              {ar ? "راجع القياس" : "Review Measurement"}
                            </small>
                          )}
                        </td>
                      </>
                    )}
                    {metric === "height" && (
                      <td>
                        {point.posture === "recumbent"
                          ? ar
                            ? "مستلقي"
                            : "Recumbent"
                          : point.posture === "standing"
                            ? ar
                              ? "واقف"
                              : "Standing"
                            : ar
                              ? "غير مسجلة"
                              : "Not Recorded"}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

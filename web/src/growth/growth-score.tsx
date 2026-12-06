import type { GrowthPoint } from "./growth-model";
import {
  growthPercentileText,
  growthScoreReason,
  type GrowthScore,
} from "./growth-score-model";
import { growthAgeText } from "./growth-overview-model";
import { fileDate } from "../patients/patient-file-date";
import { formatQuantity } from "../shared/i18n";

export function GrowthScoreSummary({
  score,
  point,
  lang,
  preview,
}: {
  score: GrowthScore;
  point: GrowthPoint;
  lang: "ar" | "en";
  preview: boolean;
}) {
  const ar = lang === "ar";
  return (
    <section
      className="growth-score"
      aria-label={ar ? "المئين والدرجة المعيارية" : "Percentile and Z-Score"}
    >
      <div className="growth-score-heading">
        <strong>
          {ar ? "المئين والدرجة المعيارية" : "Percentile and Z-Score"}
        </strong>
        <span>
          {fileDate(point.measuredAt, lang)} · {growthAgeText(point.age, lang)}
        </span>
        {preview && (
          <span className="growth-preview-label">
            {ar ? "معاينة غير محفوظة" : "Unsaved Preview"}
          </span>
        )}
      </div>
      {score.status === "unavailable" ? (
        <p>{growthScoreReason(score.reason, ar)}</p>
      ) : (
        <>
          <div className="growth-score-values">
            <span>
              {ar ? "المئين" : "Percentile"}{" "}
              <bdi>
                {score.status === "above95"
                  ? ">95"
                  : growthPercentileText(score.percentile)}
              </bdi>
            </span>
            <span>
              {ar ? "الدرجة المعيارية" : "Z-Score"}{" "}
              <bdi>
                {score.status === "available"
                  ? score.z.toFixed(2).replace("-0.00", "0.00")
                  : "—"}
              </bdi>
            </span>
          </div>
          <p>
            <a href={score.url} target="_blank" rel="noreferrer">
              {score.edition}
            </a>
            {score.legacy
              ? ar
                ? " · مرجع CDC للرضع للمقارنة التاريخية"
                : " · CDC infant legacy comparison"
              : ""}
            {" · "}
            {ar ? "العمر وقت القياس" : "Age at Measurement"}:{" "}
            <bdi>{formatQuantity(score.ageDays, "day", lang)}</bdi>
          </p>
          {score.status === "above95" && (
            <p>
              {ar
                ? "أعلى من المئين 95 في مرجع CDC القياسي؛ لا يُستكمل حساب الدرجة المعيارية أو مئين رقمي خارج هذا الحد."
                : "Above the 95th percentile in the standard CDC reference; numeric percentile and Z-score are not extrapolated beyond this limit."}
            </p>
          )}
          {score.status === "available" && score.review && (
            <p className="growth-score-review">
              {ar
                ? "قيمة متطرفة وفق حدود مراجعة بيانات WHO؛ راجع القياس والوحدة وتاريخ الميلاد."
                : "Extreme value under WHO data review limits; review the measurement, unit and date of birth."}
            </p>
          )}
          <details>
            <summary>{ar ? "تفاصيل الحساب" : "Calculation Details"}</summary>
            <p>
              <bdi>{score.algorithm}</bdi> · {ar ? "محور العمر" : "Age Axis"}:{" "}
              <bdi>{score.ageAxis.toFixed(6)}</bdi>{" "}
              {/* A decimal count takes the singular noun in Arabic. */}
              {score.algorithm.startsWith("WHO")
                ? ar
                  ? "يوم"
                  : "days"
                : ar
                  ? "شهر"
                  : "months"}
            </p>
            <p className="growth-score-lms" dir={ar ? "rtl" : "ltr"}>
              <bdi dir="ltr">
                L={score.lms[0]} · M={score.lms[1]} · S={score.lms[2]}
              </bdi>
            </p>
          </details>
        </>
      )}
      <p className="muted">
        {ar
          ? "النتائج تخص المرجع المختار وعمر القياس؛ لا تمثل تشخيصًا بمفردها. منحنيات العرض الشهرية تقريب بصري، والحساب يستخدم العمر الدقيق."
          : "Results use the selected reference and age at measurement; they do not establish a diagnosis. Monthly display curves are a visual approximation; scoring uses exact age."}
      </p>
    </section>
  );
}

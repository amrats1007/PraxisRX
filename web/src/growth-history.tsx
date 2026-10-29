import type { GrowthMetric, GrowthPoint, GrowthTable } from "./growth-model";
import { growthMetrics } from "./growth-model";
import { growthAgeText } from "./growth-overview-model";
import { date } from "./ui";

export function GrowthHistory({
  points,
  metric,
  tables,
  currentVisitId,
  selectedVisitId,
  draftVisitId,
  lang,
  onSelect,
}: {
  points: GrowthPoint[];
  metric: GrowthMetric;
  tables: GrowthTable[];
  currentVisitId?: string;
  selectedVisitId?: string;
  draftVisitId?: string;
  lang: "ar" | "en";
  onSelect: (point: GrowthPoint) => void;
}) {
  const ar = lang === "ar";
  const measurement = growthMetrics[metric];
  const rows = [...points].sort(
    (a, b) =>
      Date.parse(b.measuredAt) - Date.parse(a.measuredAt) ||
      a.visitId.localeCompare(b.visitId),
  );
  return (
    <section
      className="growth-history"
      aria-label={ar ? "سجل قياسات النمو" : "Growth measurement history"}
    >
      <div className="growth-history-heading">
        <h3>{ar ? "سجل القياسات" : "Measurement history"}</h3>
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
          <table aria-label={ar ? "القياسات المسجلة" : "Recorded measurements"}>
            <thead>
              <tr>
                <th scope="col">{ar ? "تاريخ القياس" : "Measured at"}</th>
                <th scope="col">
                  {ar ? "العمر وقت القياس" : "Age at measurement"}
                </th>
                <th scope="col">{ar ? "القيمة" : "Value"}</th>
                {metric === "height" && (
                  <th scope="col">{ar ? "الوضعية" : "Posture"}</th>
                )}
                <th scope="col">{ar ? "الحالة" : "Status"}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((point) => {
                const ageTables = tables.filter(
                  (table) => point.age >= table.min && point.age <= table.max,
                );
                const available = ageTables.some(
                  (table) =>
                    metric !== "height" || table.posture === point.posture,
                );
                const selected = point.visitId === selectedVisitId;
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
                        {date(point.measuredAt, lang)}
                      </button>
                    </td>
                    <td>{growthAgeText(point.age, lang)}</td>
                    <td>
                      <bdi>
                        {point.value} {measurement.unit}
                      </bdi>
                    </td>
                    {metric === "height" && (
                      <td>
                        {point.posture === "recumbent"
                          ? ar
                            ? "مستلقي"
                            : "Lying"
                          : point.posture === "standing"
                            ? ar
                              ? "واقف"
                              : "Standing"
                            : ar
                              ? "غير مسجلة"
                              : "Not recorded"}
                      </td>
                    )}
                    <td>
                      <div className="growth-history-status">
                        {point.visitId === currentVisitId && (
                          <span>
                            {ar ? "الزيارة المختارة" : "Selected visit"}
                          </span>
                        )}
                        {point.visitId === draftVisitId && (
                          <strong className="growth-preview-label">
                            {ar ? "معاينة غير محفوظة" : "Unsaved preview"}
                          </strong>
                        )}
                        {!available && (
                          <span>
                            {!ageTables.length
                              ? ar
                                ? "خارج نطاق المرجع المختار"
                                : "Outside the selected reference"
                              : ar
                                ? "الوضعية لا تطابق المنحنى"
                                : "Posture does not match the chart"}
                          </span>
                        )}
                        {available &&
                          point.visitId !== currentVisitId &&
                          point.visitId !== draftVisitId && (
                            <span>{ar ? "محفوظ" : "Saved"}</span>
                          )}
                      </div>
                    </td>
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

import { useMemo, useState } from "react";
import { type Row, field, list } from "./api";
import { Empty, useApp } from "./ui";
import { displayLocale } from "./i18n";
import { receptionPatientReference } from "./reception-model";

// Plot only approved reference rows supplied by the growth endpoint. No extrapolation.
export function GrowthPlot({ growth }: { growth: Row }) {
  const { t, lang } = useApp();
  const tables: Row[] = useMemo(
    () =>
      list(growth.references).flatMap((reference) =>
        list(reference.tables).map((table, index) => ({
          ...table,
          reference,
          key: reference.packId + ":" + index,
        })),
      ),
    [growth],
  );
  const [selected, setSelected] = useState("");
  const table =
    tables.find((table) => table.key === selected) ||
    tables.find(
      (table) => table.reference.reference === growth.currentReference,
    ) ||
    tables[0];
  if (!table) return <Empty />;
  const axis = table.axis || "ageDays";
  const reference = table.reference;
  const rows = list(table.rows).filter(
    (row) =>
      axis === "lengthCm" ||
      (Number(row.age) >= Number(reference.ageMinDays || 0) &&
        (reference.ageMaxDaysExclusive === undefined ||
          Number(row.age) < Number(reference.ageMaxDaysExclusive))),
  );
  const bands = list(growth.bandsByMetric?.[table.metric] ?? growth.bands);
  const x = (row: Row) => Number(axis === "lengthCm" ? row.length : row.age);
  const y = (row: Row, z: number) => {
    const base = 1 + Number(row.l) * Number(row.s) * z;
    return Number(row.l) === 0
      ? Number(row.m) * Math.exp(Number(row.s) * z)
      : base > 0
        ? Number(row.m) * Math.pow(base, 1 / Number(row.l))
        : NaN;
  };
  const series: (Row & { points: { x: number; y: number }[] })[] = bands.map(
    (band) => ({
      ...band,
      points: rows
        .map((row) => ({ x: x(row), y: y(row, Number(band.z)) }))
        .filter(
          (point) => Number.isFinite(point.x) && Number.isFinite(point.y),
        ),
    }),
  );
  const observations: (Row & { x: number; y: number })[] = list(growth.points)
    .filter(
      (point) =>
        point.metric === table.metric && point.packId === reference.packId,
    )
    .map((point) => ({
      ...point,
      x: Number(axis === "lengthCm" ? point.lengthCm : point.ageDays),
      y: Number(point.value),
    }))
    .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
  const all = series.flatMap((line) => line.points).concat(observations);
  if (!all.length) return <Empty />;
  const xMin = Math.min(...all.map((point) => point.x)),
    xMax = Math.max(...all.map((point) => point.x));
  const yMin = Math.max(0, Math.min(...all.map((point) => point.y)) * 0.95),
    yMax = Math.max(...all.map((point) => point.y)) * 1.05;
  const left = 65,
    right = 720,
    top = 22,
    bottom = 295;
  const px = (value: number) =>
    left + ((value - xMin) / Math.max(1, xMax - xMin)) * (right - left);
  const py = (value: number) =>
    bottom - ((value - yMin) / Math.max(0.01, yMax - yMin)) * (bottom - top);
  const number = (value: number) =>
    new Intl.NumberFormat(displayLocale(lang), {
      maximumFractionDigits: 1,
    }).format(value);
  return (
    <div className="growth-plot">
      <label className="field">
        <span>
          {lang === "ar"
            ? "المرجع والقياس ووضع القياس"
            : "Reference, measurement and posture"}
        </span>
        <select
          aria-label={lang === "ar" ? "مرجع النمو" : "Growth reference"}
          value={table.key}
          onChange={(event) => setSelected(event.target.value)}
        >
          {tables.map((option) => (
            <option key={option.key} value={option.key}>
              {option.reference.reference} · {t(option.metric)} ·{" "}
              {t(option.posture)}
            </option>
          ))}
        </select>
      </label>
      <div className="growth-svg">
        <svg
          viewBox="0 0 770 355"
          role="img"
          aria-label={
            lang === "ar"
              ? "منحنى النمو من المرجع المعتمد والقياسات الفعلية"
              : "Growth plot from approved reference and actual measurements"
          }
        >
          {[0, 1, 2, 3, 4, 5].map((tick) => {
            const value = yMin + ((yMax - yMin) * tick) / 5;
            const position = py(value);
            return (
              <g key={"y" + tick}>
                <line
                  x1={left}
                  y1={position}
                  x2={right}
                  y2={position}
                  className="grid-line"
                />
                <text x={left - 12} y={position + 4} textAnchor="end">
                  {number(value)}
                </text>
              </g>
            );
          })}
          {[0, 1, 2, 3, 4, 5].map((tick) => {
            const value = xMin + ((xMax - xMin) * tick) / 5;
            const position = px(value);
            return (
              <g key={"x" + tick}>
                <line
                  x1={position}
                  y1={top}
                  x2={position}
                  y2={bottom}
                  className="grid-line"
                />
                <text x={position} y={bottom + 24} textAnchor="middle">
                  {number(value)}
                </text>
              </g>
            );
          })}
          {series.map((line) => (
            <path
              key={line.z}
              d={line.points
                .map(
                  (point, index) =>
                    (index ? "L" : "M") +
                    px(point.x).toFixed(2) +
                    "," +
                    py(point.y).toFixed(2),
                )
                .join(" ")}
              fill="none"
              stroke={
                line.z === 0
                  ? "#087f80"
                  : Math.abs(line.z) >= 3
                    ? "#b79b82"
                    : "#a5bdc4"
              }
              strokeWidth={line.z === 0 ? 2 : 1}
              strokeDasharray={line.z === 0 ? "" : "5 4"}
            >
              <title>
                {number(line.percentile)}% · Z {line.z}
              </title>
            </path>
          ))}
          {observations.map((point, index) => (
            <circle
              key={point.visitId + index}
              cx={px(point.x)}
              cy={py(point.y)}
              r="4.5"
              fill="#17334e"
              stroke="white"
              strokeWidth="2"
            >
              <title>
                {point.measuredAt} · {number(point.value)} {point.unit} ·{" "}
                {point.z === undefined || point.z === null
                  ? lang === "ar"
                    ? "درجة Z غير متاحة"
                    : "Z-score unavailable"
                  : "Z " + number(point.z)}{" "}
                ·{" "}
                {point.percentile === undefined || point.percentile === null
                  ? point.unavailable === "cdc_extended_bmi_reference_required"
                    ? lang === "ar"
                      ? "يتطلب مؤشر كتلة الجسم مرجع CDC الموسع؛ النسبة المئوية غير متاحة"
                      : "Extended CDC BMI reference required; percentile unavailable"
                    : lang === "ar"
                      ? "النسبة المئوية غير متاحة خارج نطاق المرجع المعتمد"
                      : "Percentile unavailable outside validated reference domain"
                  : number(point.percentile) + "%"}
                {point.sourcePatientId &&
                  ` · ${lang === "ar" ? "الهوية الأصلية" : "Original patient"}: ${receptionPatientReference({ patientNumber: point.sourcePatientNumber })} · ${lang === "ar" ? "تاريخ الميلاد" : "DOB"}: ${point.sourceDob || ""}${point.sourceDobEstimated ? (lang === "ar" ? " (تقريبي)" : " (estimated)") : ""}`}
              </title>
            </circle>
          ))}
          <text x={(left + right) / 2} y="347" textAnchor="middle">
            {axis === "lengthCm"
              ? lang === "ar"
                ? "الطول المستلقي (سم)"
                : "Recumbent length (cm)"
              : lang === "ar"
                ? "العمر الزمني (أيام)"
                : "Chronological age (days)"}
          </text>
          <text x="12" y="18">
            {table.unit}
          </text>
        </svg>
      </div>
      <div className="growth-legend">
        <span>
          <b className="legend-point" />
          {lang === "ar" ? "قياس فعلي" : "Actual measurement"}
        </span>
        <span>
          <b className="legend-line" />
          {lang === "ar" ? "وسيط المرجع" : "Reference median"}
        </span>
        <span>
          {lang === "ar" ? "خطوط المرجع" : "Reference bands"}:{" "}
          {bands.map((band) => number(band.percentile) + "%").join(" · ")}
        </span>
      </div>
      <p className="muted small">
        {reference.name} · {reference.version} · {growth.sex} ·{" "}
        <a href={reference.sourceUrl} target="_blank" rel="noreferrer">
          {lang === "ar" ? "مصدر المرجع المعتمد" : "Approved reference source"}
        </a>
      </p>
    </div>
  );
}

import { useId, type ReactNode } from "react";
import type { Row } from "../shared/api";
import { fileDate } from "../patients/patient-file-date";
import { reportNumber } from "./report-model";

export function ReportSection({
  title,
  description,
  children,
  className = "",
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <section
      className={`admin-section report-section ${className}`}
      aria-labelledby={id}
    >
      <header className="report-section-heading">
        <h3 id={id}>{title}</h3>
        {description && <p>{description}</p>}
      </header>
      {children}
    </section>
  );
}

export function ReportMetric({
  id,
  label,
  value,
  help,
  unit,
}: {
  id: string;
  label: string;
  value: string;
  help?: string;
  unit?: string;
}) {
  return (
    <article className="report-metric" data-metric={id}>
      <p>{label}</p>
      <div>
        <strong>
          <bdi>{value}</bdi>
        </strong>
        {unit && value !== "—" && <span>{unit}</span>}
      </div>
      {help && <small>{help}</small>}
    </article>
  );
}

export function ReportBars({
  rows,
  ar,
  label,
}: {
  rows: Row[];
  ar: boolean;
  label: (row: Row) => string;
}) {
  const maximum = Math.max(1, ...rows.map((row) => Number(row.count) || 0));
  if (!rows.length)
    return (
      <p className="report-empty" data-empty-state="true">
        {ar ? "لا توجد بيانات لهذه الفترة." : "No data for this period."}
      </p>
    );
  return (
    <ul className="report-bars">
      {rows.map((row, index) => (
        <li key={index}>
          <div>
            <span>{label(row)}</span>
            <strong>{reportNumber(row.count, ar)}</strong>
          </div>
          <span className="report-bar-track" aria-hidden="true">
            <span
              style={{
                width: `${Math.max(0, ((Number(row.count) || 0) / maximum) * 100)}%`,
              }}
            />
          </span>
        </li>
      ))}
    </ul>
  );
}

export function ReportDailyChart({ rows, ar }: { rows: Row[]; ar: boolean }) {
  const title = ar ? "حركة الزيارات اليومية" : "Daily Visit Activity";
  const id = useId().replace(/:/g, "");
  if (!rows.length)
    return (
      <p className="report-empty">
        {ar
          ? "لا تتوفر بيانات الحركة اليومية."
          : "Daily activity is unavailable."}
      </p>
    );
  const maximum = Math.max(1, ...rows.map((row) => Number(row.visits) || 0));
  const ticks = [...new Set([0, Math.ceil(maximum / 2), maximum])];
  const longestTick = Math.max(
    ...ticks.map((tick) => reportNumber(tick, ar).length),
  );
  const left = Math.max(64, longestTick * 20 + 22),
    right = 780,
    top = 18,
    bottom = 194;
  const points = rows.map((row, index) => [
    rows.length === 1
      ? (left + right) / 2
      : left + (index / (rows.length - 1)) * (right - left),
    bottom - ((Number(row.visits) || 0) / maximum) * (bottom - top),
  ]);
  const path = points
    .map(([x, y], index) => `${index ? "L" : "M"}${x},${y}`)
    .join(" ");
  return (
    <figure className="report-daily-chart">
      <svg
        viewBox="0 0 800 220"
        role="img"
        aria-label={title}
        data-tooltip={title}
      >
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--teal)" stopOpacity=".24" />
            <stop offset="100%" stopColor="var(--teal)" stopOpacity=".02" />
          </linearGradient>
        </defs>
        {ticks.map((tick) => {
          const y = bottom - (tick / maximum) * (bottom - top);
          return (
            <g key={tick}>
              <line
                x1={left}
                y1={y}
                x2={right}
                y2={y}
                className="report-chart-grid"
              />
              <text x={left - 12} y={y + 4} textAnchor="end">
                {reportNumber(tick, ar)}
              </text>
            </g>
          );
        })}
        {points.length > 1 && (
          <path
            d={`${path} L${points.at(-1)![0]},${bottom} L${points[0][0]},${bottom} Z`}
            fill={`url(#${id})`}
          />
        )}
        <path
          d={path}
          fill="none"
          stroke="var(--teal)"
          strokeWidth="3"
          vectorEffect="non-scaling-stroke"
        />
        {points.length <= 31 &&
          points.map(([x, y], index) => (
            <circle
              key={index}
              cx={x}
              cy={y}
              r={points.length === 1 ? 4 : 2.5}
              fill="var(--teal)"
              data-tooltip={`${fileDate(rows[index].date, ar ? "ar" : "en")}: ${reportNumber(rows[index].visits, ar)}`}
              aria-label={`${fileDate(rows[index].date, ar ? "ar" : "en")}: ${reportNumber(rows[index].visits, ar)}`}
            />
          ))}
      </svg>
      <figcaption>
        <bdi>{fileDate(rows[0].date, ar ? "ar" : "en")}</bdi>
        {rows.length > 1 && (
          <bdi>{fileDate(rows.at(-1)!.date, ar ? "ar" : "en")}</bdi>
        )}
      </figcaption>
    </figure>
  );
}

import { emptyDataText, loadingDataText } from "./i18n";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Table2 } from "lucide-react";
import type { Row } from "./api";
import Modal from "./modal";
import { useApp, useResource } from "./ui";
import { fileDate, fileDateTime } from "./patient-file-date";
import { clinicalVisitTime } from "./clinical-tab-history-model";
import {
  comparisonCell,
  comparisonColumns,
  comparisonLabel,
  comparisonObservations,
  comparisonSeries,
  comparisonUnits,
  comparisonVisits,
} from "./measurement-comparison-model";
import { useMeasurementComparisonData } from "./measurement-comparison-data";
import "./measurement-comparison.css";

export function MeasurementComparison({
  patientId,
  visit,
  draftKey,
  revision = 0,
  children,
}: {
  patientId: string;
  patientName?: string;
  visit?: Row;
  draftKey: string;
  revision?: number;
  children: ReactNode;
}) {
  const { actor, lang, receptionDrafts, accessRevision } = useApp();
  const ar = lang === "ar";
  const scope = JSON.stringify([
    patientId,
    actor?.id,
    actor?.portal,
    actor?.permissions,
    accessRevision,
  ]);
  const permitted =
    !!patientId &&
    actor?.portal === "staff" &&
    actor.permissions.some((p) => p === "*" || p === "clinical.read");
  const [openScope, setOpen] = useState<string | null>(null);
  const [wide, setWide] = useState(
    () => window.matchMedia("(min-width: 1200px)").matches,
  );
  const [, renderDraft] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const open = permitted && openScope === scope;
  useEffect(() => {
    if (openScope && openScope !== scope) setOpen(null);
  }, [scope]);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 1200px)");
    const update = () => setWide(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const close = () => {
    setOpen(null);
    trigger.current?.focus({ preventScroll: true });
  };
  const draft = receptionDrafts?.current[draftKey];
  const dirty = !!(
    draft?.versions?.["dirty:intake"] ||
    (draft?.attempts?.["visit.intake"] &&
      draft.attempts["visit.intake"].status !== "confirmed")
  );
  const title = ar
    ? "مقارنة القياسات والعلامات الحيوية"
    : "Measurement and vital sign comparison";
  const panel = open ? (
    <ComparisonContent
      key={scope}
      patientId={patientId}
      visit={visit}
      revision={revision}
      dirty={dirty}
    />
  ) : null;
  return (
    <div
      className="measurement-comparison-layout"
      data-open={open && wide}
      onChangeCapture={() => renderDraft((value) => value + 1)}
    >
      {permitted && (
        <div className="measurement-comparison-toolbar">
          <button
            ref={trigger}
            type="button"
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOpen(open ? null : scope)}
          >
            <Table2 size={18} aria-hidden="true" />
            {ar ? "مقارنة القياسات" : "Compare measurements"}
            {ar ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
          </button>
        </div>
      )}
      <div className="measurement-comparison-form">{children}</div>
      {open &&
        (wide ? (
          <aside
            id={id}
            className="measurement-comparison-panel"
            aria-label={title}
          >
            {panel}
          </aside>
        ) : (
          <Modal
            id={id}
            className="measurement-comparison-panel measurement-comparison-modal"
            title={title}
            closeLabel={ar ? "إغلاق المقارنة" : "Close comparison"}
            onClose={close}
          >
            {panel}
          </Modal>
        ))}
    </div>
  );
}

function ComparisonContent({
  patientId,
  visit,
  revision,
  dirty,
}: {
  patientId: string;
  visit?: Row;
  revision: number;
  dirty: boolean;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const history = useMeasurementComparisonData(patientId, revision);
  const fields = useResource<Row>("/staff/reception/intake-settings");
  const visits =
    history.authorized && !history.denied
      ? comparisonVisits(history.rows, visit)
      : [];
  const columns = comparisonColumns(visits, fields.data?.fields || []);
  const [page, setPage] = useState(0);
  const [highlight, setHighlight] = useState("");
  const [measurement, setMeasurement] = useState("");
  const [chosenUnit, setUnit] = useState<string | null>(null);
  const numeric = columns.filter(
    (field) => comparisonUnits(visits, field.key).length > 0,
  );
  const key = numeric.some((field) => field.key === measurement)
    ? measurement
    : numeric.find((field) => field.key === "weight")?.key ||
      numeric[0]?.key ||
      "";
  const units = comparisonUnits(visits, key);
  const currentObservation = comparisonObservations(
    visits.find((row) => row.id === visit?.id) || {},
  )[key];
  const preferredUnit = [
    typeof currentObservation?.value === "number"
      ? String(currentObservation.unit || "")
      : undefined,
    columns.find((field) => field.key === key)?.unit,
  ].find((value) => value !== undefined && units.includes(value));
  const unit =
    chosenUnit !== null && units.includes(chosenUnit)
      ? chosenUnit
      : (preferredUnit ?? units[0] ?? "");
  const series = comparisonSeries(visits, key, unit);
  const pageSize = 20,
    pageCount = Math.max(1, Math.ceil(visits.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const select = (id: string) => {
    setHighlight(id);
    const at = visits.findIndex((row) => row.id === id);
    if (at >= 0) setPage(Math.floor(at / pageSize));
  };
  useEffect(() => {
    const at = visits.findIndex((row) => row.id === visit?.id);
    if (at >= 0) setPage(Math.floor(at / pageSize));
  }, [visit?.id, history.rows.length]);
  const selected = series.find(
    (point) => point.visit.id === (highlight || visit?.id),
  );
  return (
    <div className="measurement-comparison-content" aria-busy={history.loading}>
      {dirty && (
        <p role="status" className="measurement-comparison-notice">
          {ar
            ? "المقارنة تعرض القياسات المحفوظة؛ احفظ التعديلات لتحديثها."
            : "Comparison shows saved measurements. Save your changes to update it."}
        </p>
      )}
      {history.loading && (
        <p role="status">
          {loadingDataText(ar)}{" "}
          {ar ? "البيانات المعروضة جزئية…" : "Displayed data is partial…"}{" "}
          {visits.length}
        </p>
      )}
      {history.error && (
        <div role="alert" className="measurement-comparison-notice">
          <p>{history.error}</p>
          <p>
            {ar
              ? "لم يكتمل تحديث السجل؛ البيانات المعروضة ليست السجل الكامل المحدث."
              : "History refresh is incomplete; displayed data is not the complete updated history."}
          </p>
          <button type="button" onClick={history.retry}>
            {ar ? "إعادة محاولة السجل" : "Retry history"}
          </button>
        </div>
      )}
      {fields.error && (
        <div role="alert">
          <p>
            {ar
              ? "تعذّر تحميل تعريفات القياسات؛ تُعرض المفاتيح والقيم المحفوظة."
              : "Measurement definitions could not be loaded; saved keys and values are shown."}
          </p>
          <button type="button" onClick={fields.reload}>
            {ar ? "إعادة محاولة التعريفات" : "Retry definitions"}
          </button>
        </div>
      )}
      {!history.loading && !history.error && !columns.length ? (
        <p>{emptyDataText(ar)}</p>
      ) : (
        !!visits.length && (
          <>
            <div
              className="measurement-comparison-grid"
              tabIndex={0}
              aria-label={
                ar ? "جدول مقارنة القياسات" : "Measurement comparison table"
              }
            >
              <table>
                <thead>
                  <tr>
                    <th scope="col">{ar ? "الزيارة" : "Visit"}</th>
                    {columns.map((field) => (
                      <th key={field.key} scope="col">
                        {comparisonLabel(field, lang)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visits
                    .slice(currentPage * pageSize, (currentPage + 1) * pageSize)
                    .map((row) => (
                      <tr
                        key={row.id}
                        data-visit-id={row.id}
                        data-current={row.id === visit?.id}
                        data-highlighted={row.id === highlight}
                      >
                        <th scope="row">
                          <button type="button" onClick={() => select(row.id)}>
                            <bdi>{fileDate(clinicalVisitTime(row))}</bdi>
                          </button>
                        </th>
                        {columns.map((field) => {
                          const cell = comparisonCell(
                            row,
                            field.key,
                            columns,
                            lang,
                          );
                          return (
                            <td key={field.key}>
                              <span dir="auto">
                                {cell.text}
                                {cell.unit && " " + cell.unit}
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            {pageCount > 1 && (
              <nav
                className="measurement-comparison-pagination"
                aria-label={ar ? "صفحات المقارنة" : "Comparison pages"}
              >
                <button
                  type="button"
                  disabled={!currentPage}
                  onClick={() => setPage(currentPage - 1)}
                >
                  {ar ? "السابق" : "Previous"}
                </button>
                <span>
                  {currentPage + 1} / {pageCount}
                </span>
                <button
                  type="button"
                  disabled={currentPage + 1 >= pageCount}
                  onClick={() => setPage(currentPage + 1)}
                >
                  {ar ? "التالي" : "Next"}
                </button>
              </nav>
            )}
            <div className="measurement-comparison-chart-controls">
              {numeric.length > 0 && (
                <label>
                  {ar ? "قياس الرسم" : "Chart measurement"}
                  <select
                    aria-label={ar ? "قياس الرسم" : "Chart measurement"}
                    value={key}
                    onChange={(event) => {
                      setMeasurement(event.target.value);
                      setUnit(null);
                      setHighlight("");
                    }}
                  >
                    {numeric.map((field) => (
                      <option key={field.key} value={field.key}>
                        {comparisonLabel(field, lang)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {units.length > 1 && (
                <label>
                  {ar ? "وحدة الرسم" : "Chart unit"}
                  <select
                    aria-label={ar ? "وحدة الرسم" : "Chart unit"}
                    value={unit}
                    onChange={(event) => setUnit(event.target.value)}
                  >
                    {units.map((value) => (
                      <option key={value} value={value}>
                        {value || (ar ? "دون وحدة مسجلة" : "No saved unit")}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            {numeric.length ? (
              <ComparisonChart
                series={series}
                label={comparisonLabel(
                  columns.find((field) => field.key === key) || { key },
                  lang,
                )}
                unit={unit}
                current={visit?.id}
                highlight={highlight}
                onSelect={select}
              />
            ) : (
              <p>{emptyDataText(ar)}</p>
            )}
            {selected?.value != null && (
              <p role="status" className="measurement-comparison-point">
                <bdi>
                  {fileDateTime(clinicalVisitTime(selected.visit), lang)}
                </bdi>{" "}
                · {selected.visit.visitNumber || selected.visit.id}:{" "}
                {selected.value} {unit}
                {selected.measuredAt && (
                  <>
                    <br />
                    {ar ? "وقت القياس: " : "Measured: "}
                    <bdi>{fileDateTime(selected.measuredAt, lang)}</bdi>
                  </>
                )}
              </p>
            )}
          </>
        )
      )}
    </div>
  );
}

function ComparisonChart({
  series,
  label,
  unit,
  current,
  highlight,
  onSelect,
}: {
  series: ReturnType<typeof comparisonSeries>;
  label: string;
  unit: string;
  current?: string;
  highlight: string;
  onSelect: (id: string) => void;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const values = series.flatMap((point) =>
    point.value === null ? [] : [point.value],
  );
  const svg = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(600);
  const hasPoints = values.length > 0;
  useEffect(() => {
    const element = svg.current;
    if (!element) return;
    const update = () =>
      setWidth(
        Math.max(300, Math.round(element.getBoundingClientRect().width)),
      );
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasPoints]);
  if (!values.length) return <p>{emptyDataText(ar)}</p>;
  const low = Math.min(...values),
    high = Math.max(...values),
    padding = (high - low) * 0.1 || Math.max(Math.abs(high) * 0.1, 1);
  const bottom = low - padding,
    top = high + padding;
  const x = (index: number) =>
    series.length === 1
      ? (width + 10) / 2
      : 60 + (index / (series.length - 1)) * (width - 110);
  const y = (value: number) => 210 - ((value - bottom) / (top - bottom)) * 170;
  let path = "",
    continuing = false;
  series.forEach((point, index) => {
    if (point.value === null) {
      continuing = false;
      return;
    }
    path += (continuing ? " L" : " M") + x(index) + " " + y(point.value);
    continuing = true;
  });
  return (
    <figure className="measurement-comparison-chart">
      <figcaption>
        {label}
        {unit && " · " + unit}
      </figcaption>
      <svg
        ref={svg}
        viewBox={"0 0 " + width + " 270"}
        role="group"
        aria-label={
          ar
            ? "رسم القيم المحفوظة حسب ترتيب الزيارات"
            : "Saved values by visit order"
        }
        style={{ direction: "ltr" }}
      >
        <line x1="60" y1="210" x2={width - 50} y2="210" />
        <line x1="60" y1="40" x2="60" y2="210" />
        {[0, 0.5, 1].map((fraction) => (
          <g key={fraction}>
            <text x="50" y={210 - fraction * 170 + 4} textAnchor="end">
              {Number((bottom + fraction * (top - bottom)).toPrecision(4))}
            </text>
          </g>
        ))}
        <path d={path} className="comparison-line" />
        {series.map((point, index) =>
          point.value === null ? null : (
            <circle
              key={point.visit.id}
              cx={x(index)}
              cy={y(point.value)}
              r={
                point.visit.id === highlight
                  ? 7
                  : point.visit.id === current
                    ? 6
                    : 4
              }
              data-current={point.visit.id === current}
              data-highlighted={point.visit.id === highlight}
              tabIndex={0}
              role="button"
              aria-label={
                fileDateTime(clinicalVisitTime(point.visit), lang) +
                " · " +
                point.visit.id +
                ": " +
                point.value +
                " " +
                unit
              }
              onFocus={() => onSelect(point.visit.id)}
              onClick={() => onSelect(point.visit.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect(point.visit.id);
                }
              }}
            >
              <title>
                {fileDateTime(clinicalVisitTime(point.visit), lang) +
                  " · " +
                  point.value +
                  " " +
                  unit}
              </title>
            </circle>
          ),
        )}
        {[0, series.length - 1]
          .filter((value, index, array) => array.indexOf(value) === index)
          .map((index) => (
            <text
              key={index}
              x={x(index)}
              y="236"
              textAnchor={index === 0 ? "start" : "end"}
            >
              {
                fileDateTime(
                  clinicalVisitTime(series[index].visit),
                  lang,
                ).split(" ")[0]
              }
            </text>
          ))}
        <text x={(width + 10) / 2} y="260" textAnchor="middle">
          {ar ? "الزيارات بترتيب زمني" : "Visits in chronological order"}
        </text>
      </svg>
      <p className="muted">
        {ar
          ? "لكل زيارة موضع مستقل؛ المسافات تمثل ترتيب الزيارات. الفجوات قياسات غائبة أو بوحدة مختلفة، دون تحويل للوحدات."
          : "Each visit has its own position; spacing represents visit order. Gaps are missing or differently unitized measurements; units are not converted."}
      </p>
    </figure>
  );
}

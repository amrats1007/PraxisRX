import { emptyDataText } from "./i18n";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ChevronLeft,
  ChevronRight,
  PersonStanding,
  Table2,
} from "lucide-react";
import type { Row } from "./api";
import Modal from "./modal";
import { useApp, useResource } from "./ui";
import { fileDate, fileDateTime } from "./patient-file-date";
import { LocalizedDateTime } from "./localized-date-time";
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
import {
  measurementUnitLabel,
  measurementUnitOptionLabel,
} from "./measurement-units";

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
            onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true });
              setOpen(open ? null : scope);
            }}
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
  return (
    <div className="measurement-comparison-content" aria-busy={history.loading}>
      {dirty && (
        <p role="status" className="measurement-comparison-notice">
          {ar
            ? "المقارنة تعرض القياسات المحفوظة؛ احفظ التعديلات لتحديثها."
            : "Comparison shows saved measurements. Save your changes to update it."}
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
        <p data-empty-state="true">
          {emptyDataText(ar, "clinicalComparisonMeasurements")}
        </p>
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
                          const savedPosture =
                            field.key === "height" && cell.text !== "—"
                              ? comparisonObservations(row).height?.posture
                              : undefined;
                          const posture =
                            savedPosture === "standing"
                              ? "standing"
                              : savedPosture === "recumbent" ||
                                  savedPosture === "lying"
                                ? "recumbent"
                                : undefined;
                          const postureLabel =
                            (ar
                              ? "وضع قياس الطول: "
                              : "Height measurement position: ") +
                            (posture === "standing"
                              ? ar
                                ? "واقف"
                                : "Standing"
                              : ar
                                ? "مستلقي"
                                : "Lying");
                          return (
                            <td key={field.key}>
                              <span className="measurement-comparison-value">
                                <span dir="auto">
                                  {cell.text}
                                  {cell.unit &&
                                    " " + measurementUnitLabel(cell.unit, lang)}
                                </span>
                                {posture && (
                                  <span
                                    className="measurement-posture-icon"
                                    data-posture={posture}
                                    data-tooltip={postureLabel}
                                    role="img"
                                    aria-label={postureLabel}
                                    tabIndex={0}
                                  >
                                    <PersonStanding
                                      size={16}
                                      aria-hidden="true"
                                    />
                                  </span>
                                )}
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
                  {ar ? "القياس المعروض" : "Measurement to display"}
                  <select
                    aria-label={
                      ar ? "القياس المعروض" : "Measurement to display"
                    }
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
                  {ar ? "وحدة القياس" : "Measurement unit"}
                  <select
                    aria-label={ar ? "وحدة القياس" : "Measurement unit"}
                    value={unit}
                    onChange={(event) => setUnit(event.target.value)}
                  >
                    {units.map((value) => (
                      <option key={value} value={value}>
                        {value
                          ? measurementUnitOptionLabel(value, lang)
                          : ar
                            ? "دون وحدة مسجلة"
                            : "No saved unit"}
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
              <p data-empty-state="true">
                {emptyDataText(ar, "clinicalComparisonNumericMeasurements")}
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
  const tooltip = useRef<HTMLDivElement>(null);
  const tooltipId = useId();
  const [width, setWidth] = useState(600);
  const [hovered, setHovered] = useState("");
  const [focused, setFocused] = useState("");
  const [tooltipPosition, setTooltipPosition] = useState({ left: 8, top: 8 });
  const activeId = hovered || focused;
  const activeIndex = series.findIndex(
    (point) => point.visit.id === activeId && point.value !== null,
  );
  const activePoint = series[activeIndex];
  const hasPoints = values.length > 0;
  useEffect(() => {
    const element = svg.current;
    if (!element) return;
    const update = () =>
      setWidth(
        Math.max(160, Math.round(element.getBoundingClientRect().width)),
      );
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasPoints]);
  const low = hasPoints ? Math.min(...values) : 0,
    high = hasPoints ? Math.max(...values) : 0,
    padding = (high - low) * 0.1 || Math.max(Math.abs(high) * 0.1, 1);
  const bottom = low - padding,
    top = high + padding;
  const x = (index: number) =>
    series.length === 1
      ? (width + 28) / 2
      : 52 + (index / (series.length - 1)) * (width - 76);
  const y = (value: number) => 210 - ((value - bottom) / (top - bottom)) * 170;
  useLayoutEffect(() => {
    const element = tooltip.current;
    const chart = svg.current;
    if (!element || !chart || !activePoint || activePoint.value === null)
      return;
    const pointValue = activePoint.value;
    const position = () => {
      const bounds = chart.getBoundingClientRect();
      const tip = element.getBoundingClientRect();
      const scale = bounds.width / width;
      const anchorX = x(activeIndex) * scale;
      const anchorY = y(pointValue) * scale;
      const above = anchorY - tip.height - 14;
      const left = Math.max(
        8,
        Math.min(anchorX - tip.width / 2, bounds.width - tip.width - 8),
      );
      const top = Math.max(
        8,
        Math.min(
          above >= 8 ? above : anchorY + 14,
          bounds.height - tip.height - 8,
        ),
      );
      setTooltipPosition((previous) =>
        previous.left === left && previous.top === top
          ? previous
          : { left, top },
      );
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(element);
    return () => observer.disconnect();
  }, [activePoint, activeIndex, width, label, unit, lang]);
  if (!hasPoints)
    return (
      <p data-empty-state="true">
        {emptyDataText(ar, "clinicalComparisonChartPoints")}
      </p>
    );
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
        <span>{label}</span>
        {unit && (
          <bdi className="comparison-chart-unit" dir="auto">
            {measurementUnitLabel(unit, lang)}
          </bdi>
        )}
      </figcaption>
      <div className="comparison-chart-plot">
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
          onKeyDown={(event) => {
            if (event.key === "Escape" && activePoint) {
              event.preventDefault();
              event.stopPropagation();
              setHovered("");
              setFocused("");
            }
          }}
        >
          <line x1="52" y1="210" x2={width - 24} y2="210" />
          <line x1="52" y1="40" x2="52" y2="210" />
          {[0, 0.5, 1].map((fraction) => (
            <g key={fraction}>
              {!!fraction && (
                <line
                  className="comparison-gridline"
                  x1="52"
                  x2={width - 24}
                  y1={210 - fraction * 170}
                  y2={210 - fraction * 170}
                />
              )}
              <text x="42" y={210 - fraction * 170 + 4} textAnchor="end">
                {Number((bottom + fraction * (top - bottom)).toPrecision(4))}
              </text>
            </g>
          ))}
          {activePoint && (
            <line
              className="comparison-guide"
              x1={x(activeIndex)}
              x2={x(activeIndex)}
              y1="40"
              y2="210"
            />
          )}
          <path d={path} className="comparison-line" />
          {series.map((point, index) =>
            point.value === null ? null : (
              <g
                key={point.visit.id}
                className="comparison-point"
                onPointerEnter={() => setHovered(point.visit.id)}
                onPointerLeave={() => setHovered("")}
                onClick={(event) => {
                  event.currentTarget
                    .querySelector("circle")
                    ?.focus({ preventScroll: true });
                  setFocused(point.visit.id);
                  onSelect(point.visit.id);
                }}
              >
                <rect
                  className="comparison-point-hitarea"
                  x={x(index) - 16}
                  y={y(point.value) - 16}
                  width="32"
                  height="32"
                  aria-hidden="true"
                />
                <circle
                  cx={x(index)}
                  cy={y(point.value)}
                  r={
                    point.visit.id === highlight || point.visit.id === activeId
                      ? 7
                      : point.visit.id === current
                        ? 6
                        : 4
                  }
                  data-current={point.visit.id === current}
                  data-highlighted={point.visit.id === highlight}
                  data-active={point.visit.id === activeId}
                  tabIndex={0}
                  role="button"
                  aria-label={`${ar ? "الزيارة" : "Visit"} ${index + 1}, ${label}: ${point.value} ${measurementUnitLabel(unit, lang)}, ${fileDateTime(clinicalVisitTime(point.visit), lang)}`}
                  aria-describedby={
                    point.visit.id === activeId ? tooltipId : undefined
                  }
                  onFocus={() => {
                    setFocused(point.visit.id);
                    onSelect(point.visit.id);
                  }}
                  onBlur={() => setFocused("")}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setFocused(point.visit.id);
                      onSelect(point.visit.id);
                    }
                  }}
                />
              </g>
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
                {fileDate(clinicalVisitTime(series[index].visit))}
              </text>
            ))}
          <text x={(width + 28) / 2} y="260" textAnchor="middle">
            {ar ? "ترتيب الزيارات" : "Visit order"}
          </text>
        </svg>
        {activePoint && (
          <div
            ref={tooltip}
            id={tooltipId}
            role="tooltip"
            className="comparison-chart-tooltip system-tooltip-surface"
            dir={ar ? "rtl" : "ltr"}
            style={tooltipPosition}
          >
            <strong
              className="comparison-tooltip-value"
              dir={ar ? "rtl" : "ltr"}
            >
              <bdi>{activePoint.value}</bdi>
              {unit && <bdi dir="auto">{measurementUnitLabel(unit, lang)}</bdi>}
            </strong>
            <LocalizedDateTime
              value={clinicalVisitTime(activePoint.visit)}
              lang={lang}
            />
          </div>
        )}
      </div>
      <p className="muted">
        {ar
          ? "الزيارات من الأقدم إلى الأحدث بفواصل متساوية. الفجوات تعني قياسًا غير مسجّل أو وحدة مختلفة؛ تُعرض القيم بوحداتها المحفوظة."
          : "Visits run from oldest to newest with equal spacing. Gaps indicate missing measurements or a different unit; saved units are preserved."}
      </p>
    </figure>
  );
}

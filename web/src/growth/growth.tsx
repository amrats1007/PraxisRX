import { useOperationFeedback } from "../shared/operation-feedback";
import { ActionButton } from "../shared/action-button";
import { fieldPlaceholder } from "../shared/field-placeholder";
import { loadingDataText } from "../shared/i18n";
import { ResourceLoadingText } from "../shared/resource-loading-boundary";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { api, ApiError, parse, type Row } from "../shared/api";
import { useApp, useResource } from "../shared/ui";
import { useApplicationGate } from "../access/application-access";
import {
  bmiMismatch,
  bmiMismatchText,
  measurementAccess,
  measurementRanges,
} from "../measurements/intake-measurements";
import { measurementUnitLabel } from "../measurements/measurement-units";
import { fileDate } from "../patients/patient-file-date";
import { GrowthOverview } from "./growth-overview";
import { growthAgeText } from "./growth-overview-model";
import { GrowthHistory } from "./growth-history";
import { GrowthScoreSummary } from "./growth-score";
import { growthScore } from "./growth-score-model";
import {
  ageMonths,
  growthMetrics,
  growthCurveRows,
  growthPercentiles,
  growthPoints,
  growthTables,
  measurementUpdate,
  percentileValue,
  validGrowthValue,
  type GrowthMetric,
  type GrowthPoint,
  type GrowthReference,
  type GrowthTable,
} from "./growth-model";
import {
  availableGrowthReferences,
  customGrowthTables,
  growthStandardsError,
  type GrowthStandards,
} from "./growth-standards-model";
import "./growth.css";

function fits(table: GrowthTable, point: GrowthPoint, metric: GrowthMetric) {
  return (
    point.age >= table.min &&
    point.age <= table.max &&
    (metric !== "height" || table.posture === point.posture)
  );
}

type GrowthRange = "age" | "recent" | "all";

function chartBounds(tables: GrowthTable[], age: number, range: GrowthRange) {
  const max = Math.max(...tables.map((table) => table.max));
  const min = Math.min(...tables.map((table) => table.min));
  const xMax =
    range === "all"
      ? max
      : range === "recent"
        ? Math.min(max, Math.max(min + 12, age))
        : Math.min(max, age < 24 ? 24 : age <= 60 ? 60 : max);
  return {
    xMin: range === "recent" ? Math.max(min, xMax - 12) : min,
    xMax,
  };
}

export function GrowthPlot({
  tables,
  points,
  currentVisitId,
  age,
  metric,
  lang,
  onValue,
  onSelect,
  range = "age",
  selectedVisitId,
  draftVisitId,
  postureNote,
}: {
  tables: GrowthTable[];
  points: GrowthPoint[];
  currentVisitId?: string;
  age: number;
  metric: GrowthMetric;
  lang: string;
  onValue?: (value: number) => void;
  onSelect?: (point: GrowthPoint) => void;
  range?: GrowthRange;
  selectedVisitId?: string;
  draftVisitId?: string;
  postureNote?: string;
}) {
  const ar = lang === "ar";
  // Chart units follow the interface language like every other measurement label.
  const unit = measurementUnitLabel(growthMetrics[metric].unit, lang);
  const transitionNoteId = useId();
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(960);
  useEffect(() => {
    if (!host.current) return;
    const observer = new ResizeObserver((entries) =>
      setWidth(Math.max(300, Math.round(entries[0].contentRect.width))),
    );
    observer.observe(host.current);
    return () => observer.disconnect();
  }, []);
  const { xMin, xMax } = chartBounds(tables, age, range);
  const visible = points.filter(
    (p) =>
      p.age >= xMin && p.age <= xMax && tables.some((t) => fits(t, p, metric)),
  );
  const curves = tables
    .map((table) => ({
      table,
      rows: growthCurveRows(table, xMin, xMax),
    }))
    .filter((c) => c.rows.length > 1);
  const beforeTransition = tables.find(
    (table) =>
      (table.reference === "who" || table.reference === "cdc") &&
      table.metric === metric &&
      table.min < 24 &&
      table.max === 24 &&
      (metric !== "height" || table.posture === "recumbent"),
  );
  const showTableTransition =
    (metric === "height" || metric === "bmi") &&
    xMin < 24 &&
    xMax > 24 &&
    !!beforeTransition &&
    tables.some(
      (table) =>
        table.reference === beforeTransition.reference &&
        table.metric === metric &&
        table.sex === beforeTransition.sex &&
        table.min === 24 &&
        table.max > 24 &&
        (metric !== "height" || table.posture === "standing"),
    );
  const showCdcBmiStart =
    metric === "bmi" &&
    xMin <= 24 &&
    xMax > 24 &&
    tables.some(
      (table) =>
        table.reference === "cdc" &&
        table.metric === "bmi" &&
        table.min === 24 &&
        table.max > 24,
    );
  const showTransition = showTableTransition || showCdcBmiStart;
  const transitionTitle = showCdcBmiStart
    ? ar
      ? "بداية مرجع CDC عند 24 شهرًا"
      : "CDC reference starts at 24 months"
    : ar
      ? "انتقال المرجع عند 24 شهرًا"
      : "Reference Transition at 24 Months";
  const transitionExplanation = showCdcBmiStart
    ? ar
      ? "منحنى CDC لمؤشر كتلة الجسم (BMI) متاح من عمر سنتين فأكثر؛ تمثل العلامة بداية النطاق العمري لهذا المرجع."
      : "The CDC BMI-for-age reference is available from two years (24 months). The marker identifies the start of this reference."
    : metric === "height"
      ? beforeTransition?.reference === "cdc"
        ? ar
          ? "عند عمر سنتين ينتقل مرجع CDC من قياس الطول مستلقيًا إلى القامة واقفًا؛ لذلك يظهر فرق مرجعي يقارب 0.8 سم عند هذا الفاصل."
          : "At two years, the CDC reference changes from recumbent length to standing height, producing a reference difference of about 0.8 cm at this boundary."
        : ar
          ? "عند عمر سنتين ينتقل مرجع WHO من قياس الطول مستلقيًا إلى القامة واقفًا؛ لذلك يظهر فرق مرجعي يقارب 0.7 سم عند هذا الفاصل."
          : "At two years, the WHO reference changes from recumbent length to standing height, producing a reference difference of about 0.7 cm at this boundary."
      : ar
        ? "عند عمر سنتين ينتقل مرجع WHO من BMI المبني على الطول مستلقيًا إلى BMI المبني على القامة واقفًا؛ لذلك تظهر قفزة صغيرة بين الجدولين المرجعيين."
        : "At two years, the WHO BMI reference changes from recumbent length to standing height, producing a small step between the two reference tables.";
  const ys = curves
    .flatMap((c) =>
      c.rows.flatMap((row) => [
        percentileValue(row, 3, "percentiles"),
        percentileValue(row, 97, "percentiles"),
      ]),
    )
    .concat(visible.map((p) => p.value));
  if (!ys.length || xMax <= xMin) return null;
  const low = Math.min(...ys),
    high = Math.max(...ys);
  const padding = Math.max((high - low) * 0.1, 1);
  const yMin = Math.max(0, low - padding),
    yMax = high + padding;
  const left = 54,
    right = width - 38,
    top = 24,
    bottom = 356;
  const x = (value: number) =>
    left + ((value - xMin) / (xMax - xMin)) * (right - left);
  const y = (value: number) =>
    bottom - ((value - yMin) / (yMax - yMin)) * (bottom - top);
  const transitionLabelX = Math.max(left + 48, Math.min(right - 48, x(24)));
  const path = (
    rows: number[][],
    percentile: number,
    format: GrowthTable["format"],
  ) =>
    rows
      .map(
        (row, i) =>
          `${i ? "L" : "M"}${x(row[0])},${y(percentileValue(row, percentile, format))}`,
      )
      .join(" ");
  const choose = (event: MouseEvent<SVGSVGElement>) => {
    if (!onValue || event.button !== 0) return;
    const matrix = event.currentTarget.getScreenCTM();
    if (!matrix) return;
    const point = event.currentTarget.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const local = point.matrixTransform(matrix.inverse());
    if (local.x < left || local.x > right || local.y < top || local.y > bottom)
      return;
    const value = yMin + ((bottom - local.y) / (bottom - top)) * (yMax - yMin);
    const step = growthMetrics[metric].step;
    onValue(Number((Math.round(value / step) * step).toFixed(2)));
  };
  return (
    <div className="growth-chart" ref={host}>
      {postureNote && (
        <p className="growth-posture-note" role="status">
          {postureNote}
        </p>
      )}
      <svg
        viewBox={`0 0 ${width} 410`}
        style={{ direction: "ltr" }}
        role="group"
        aria-label={ar ? "منحنى النمو" : "Growth Chart"}
        aria-describedby={showTransition ? transitionNoteId : undefined}
        data-tooltip={ar ? "منحنى النمو حسب العمر" : "Growth by Age"}
        onClick={choose}
        className={onValue ? "growth-chart-editable" : ""}
      >
        <desc>{ar ? "منحنى النمو حسب العمر" : "Growth by Age"}</desc>
        {[0, 1, 2, 3, 4].map((i) => {
          const value = yMin + (i / 4) * (yMax - yMin);
          return (
            <g key={i}>
              <line
                x1={left}
                x2={right}
                y1={y(value)}
                y2={y(value)}
                className="growth-grid"
              />
              <text x={left - 10} y={y(value) + 4} textAnchor="end">
                {Number(value.toFixed(1))}
              </text>
            </g>
          );
        })}
        {(() => {
          const count = width < 420 ? 5 : 7;
          return Array.from({ length: count }, (_, i) => i / (count - 1));
        })().map((fraction, i) => {
          const value = xMin + fraction * (xMax - xMin);
          return (
            <g key={i}>
              <line
                x1={x(value)}
                x2={x(value)}
                y1={top}
                y2={bottom}
                className="growth-grid"
              />
              <text x={x(value)} y={bottom + 25} textAnchor="middle">
                {Number(value.toFixed(1))}
              </text>
            </g>
          );
        })}
        <text x={left} y={15}>
          {unit}
        </text>
        <text x={(left + right) / 2} y={402} textAnchor="middle">
          {ar ? "العمر بالأشهر" : "Age in Months"}
        </text>
        {curves.flatMap(({ table, rows }, index) =>
          growthPercentiles.map((p) => (
            <path
              key={`${index}-${p}`}
              d={path(rows, p, "percentiles")}
              fill="none"
              className={
                p === 50 ? "growth-centile growth-median" : "growth-centile"
              }
              data-percentile={p}
              data-tooltip={`${table.edition} · P${p}`}
              aria-description={`${table.edition} · P${p}`}
            />
          )),
        )}
        {curves
          .filter(({ rows }) => rows.at(-1)?.[0] === xMax)
          .flatMap(({ rows }, index) =>
            growthPercentiles.map((percentile) => (
              <text
                key={`${index}-${percentile}`}
                x={right + 6}
                y={
                  y(percentileValue(rows.at(-1)!, percentile, "percentiles")) +
                  4
                }
                className="growth-centile-label"
              >
                P{percentile}
              </text>
            )),
          )}
        {age >= xMin && age <= xMax && (
          <line
            x1={x(age)}
            x2={x(age)}
            y1={top}
            y2={bottom}
            className="growth-age-line"
          />
        )}
        <path
          className="growth-trajectory"
          d={visible
            .map((p, i) => `${i ? "L" : "M"}${x(p.age)},${y(p.value)}`)
            .join(" ")}
        />
        {showTransition && (
          <g
            className="growth-reference-transition"
            aria-hidden="true"
            onClick={(event) => event.stopPropagation()}
          >
            <line
              data-growth-transition="24"
              x1={x(24)}
              x2={x(24)}
              y1={top + 26}
              y2={bottom}
            />
            <rect
              x={x(24) - 5}
              y={top + 26}
              width={10}
              height={bottom - top - 26}
              fill="transparent"
            />
            <g
              className="growth-transition-label"
              data-tooltip={`${transitionTitle}: ${transitionExplanation}`}
              data-tooltip-follow="true"
            >
              <rect
                x={transitionLabelX - 48}
                y={top}
                width={96}
                height={24}
                rx={6}
              />
              <text
                x={transitionLabelX}
                y={top + 16}
                textAnchor="middle"
                style={{ direction: ar ? "rtl" : "ltr" }}
              >
                {ar ? "24 شهرًا" : "24 months"}
              </text>
            </g>
          </g>
        )}
        {visible.map((p) => (
          <g key={p.visitId} className="growth-point-group">
            <circle
              cx={x(p.age)}
              cy={y(p.value)}
              r={22}
              fill="transparent"
              className="growth-point-hitarea"
              aria-hidden="true"
              onClick={(e) => {
                e.stopPropagation();
                onSelect?.(p);
              }}
            />
            <circle
              cx={x(p.age)}
              cy={y(p.value)}
              r={
                p.visitId === selectedVisitId
                  ? 8
                  : p.visitId === currentVisitId
                    ? 6
                    : 5
              }
              className={`growth-point${p.visitId === currentVisitId ? " growth-current" : ""}${p.visitId === selectedVisitId ? " growth-selected" : ""}${p.visitId === draftVisitId ? " growth-draft" : ""}`}
              data-growth-point={p.visitId}
              data-value={p.value}
              data-selected={p.visitId === selectedVisitId}
              data-draft={p.visitId === draftVisitId}
              tabIndex={0}
              role="button"
              aria-pressed={p.visitId === selectedVisitId}
              aria-label={`${fileDate(p.measuredAt, lang as "ar" | "en")} · ${p.value} ${unit}`}
              data-tooltip={`${fileDate(p.measuredAt, lang as "ar" | "en")} · ${p.value} ${unit}`}
              onClick={(e) => {
                e.stopPropagation();
                onSelect?.(p);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect?.(p);
                }
              }}
            />
          </g>
        ))}
      </svg>
      <div className="growth-legend" dir="ltr">
        {growthPercentiles.map((p) => (
          <span key={p}>
            <i data-legend-percentile={p} aria-hidden="true" />P{p}
          </span>
        ))}
      </div>
      {showTransition && (
        <p className="growth-transition-note" id={transitionNoteId}>
          <strong>{transitionTitle}</strong>
          <span>{transitionExplanation}</span>
        </p>
      )}
    </div>
  );
}

export function GrowthPanel({
  patientId,
  patient,
  visit,
}: {
  patientId: string;
  patient?: Row;
  visit?: Row;
}) {
  const { actor, lang } = useApp();
  const [reference, setReference] = useState<GrowthReference>("who");
  const [metric, setMetric] = useState<GrowthMetric>("weight");
  const configuration = useResource<Row>("/staff/growth-standards");
  const standards = useMemo(
    () =>
      configuration.data?.value &&
      !growthStandardsError(configuration.data.value)
        ? (configuration.data.value as GrowthStandards)
        : null,
    [configuration.data],
  );
  const initialized = useRef<string | null>(null);
  const references = standards ? availableGrowthReferences(standards) : [];
  useEffect(() => {
    if (!standards) return;
    if (initialized.current !== actor?.id) {
      initialized.current = actor?.id || "";
      setReference(standards.defaultReference);
      setMetric(standards.defaultMetric);
    } else if (
      !availableGrowthReferences(standards).some((r) => r.id === reference)
    ) {
      setReference(standards.defaultReference);
    }
  }, [standards, actor?.id, reference]);
  const history = useResource<Row[]>(
    `/staff/visits?patientId=${encodeURIComponent(patientId)}&limit=200`,
  );
  useEffect(() => {
    if (
      history.hasMore &&
      !history.fetching &&
      !history.loadingMore &&
      !history.error
    )
      history.loadMore();
  }, [
    history.hasMore,
    history.fetching,
    history.loadingMore,
    history.error,
    history.loadMore,
  ]);
  const ar = lang === "ar";
  const patientResource = useResource<Row>(
    !patient?.gender &&
      actor?.permissions.some((p) => p === "*" || p === "patients.read")
      ? `/staff/patients/${encodeURIComponent(patientId)}`
      : null,
  );
  const selected = patientResource.data || patient;
  const dob = selected?.dob || visit?.patientDob;
  const sex = selected?.gender;
  const customReference = standards?.references.find(
    (r) => r.id === reference && r.enabled,
  );
  const tables = standards
    ? customReference
      ? customGrowthTables(customReference, metric, sex)
      : growthTables(reference, metric, sex)
    : [];
  const referenceLabel = customReference
    ? customReference[ar ? "nameAr" : "nameEn"] ||
      customReference[ar ? "nameEn" : "nameAr"]
    : reference.toUpperCase();
  const configurationError =
    configuration.error ||
    (configuration.data && !standards
      ? ar
        ? "تعذر قراءة مراجع النمو. راجع الإعدادات ثم أعد المحاولة."
        : "Growth reference settings could not be read. Review the settings and retry."
      : "");
  const rows = [...(history.data || [])];
  if (visit) rows.push(visit);
  const current = rows
    .filter((v) => v.id === visit?.id)
    .sort((a, b) => Number(b.version) - Number(a.version))[0];
  const toolbarFields = (
    <>
        <label className="field">
          <span>{ar ? "نوع القياس" : "Measurement"}</span>
          <select
            name="growthMetric"
            value={metric}
            disabled={!standards}
            onChange={(e) => setMetric(e.target.value as GrowthMetric)}
          >
            {Object.entries(growthMetrics).map(([key, m]) => (
              <option key={key} value={key}>
                {m[ar ? "ar" : "en"]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{ar ? "مرجع المنحنى" : "Chart Reference"}</span>
          <select
            name="growthReference"
            value={reference}
            disabled={!standards}
            onChange={(e) => setReference(e.target.value as GrowthReference)}
          >
            {references.map((item) => (
              <option key={item.id} value={item.id}>
                {item.official
                  ? item.id.toUpperCase()
                  : `${item[ar ? "nameAr" : "nameEn"] || item[ar ? "nameEn" : "nameAr"]}${ar ? " (خاص)" : " (Custom)"}`}
              </option>
            ))}
          </select>
        </label>
    </>
  );
  const measuring =
    !!dob && ["male", "female"].includes(sex) && !!standards;
  return (
    <section className="growth-panel">
      {dob && !history.loading && !history.hasMore && !history.error && (
        <GrowthOverview
          visits={rows}
          dob={dob}
          visit={current}
          metric={metric}
          onMetric={setMetric}
          lang={lang}
        />
      )}
      {!measuring && <div className="growth-toolbar">{toolbarFields}</div>}
      {!configuration.data && !configuration.error && (
        <p className="muted" role="status" aria-label={loadingDataText(ar)}>
          <ResourceLoadingText>{loadingDataText(ar)}</ResourceLoadingText>
        </p>
      )}
      {configurationError && (
        <div role="alert">
          <p>{configurationError}</p>
          <button type="button" onClick={configuration.reload}>
            {ar ? "إعادة المحاولة" : "Retry"}
          </button>
        </div>
      )}
      {history.loading || history.hasMore ? (
        <p className="muted" role="status" aria-label={loadingDataText(ar)}>
          <ResourceLoadingText>{loadingDataText(ar)}</ResourceLoadingText>
        </p>
      ) : null}
      {history.error || patientResource.error ? (
        <div role="alert">
          <p>{history.error || patientResource.error}</p>
          <button
            type="button"
            onClick={() => {
              history.reload();
              patientResource.reload();
            }}
          >
            {ar ? "إعادة المحاولة" : "Retry"}
          </button>
        </div>
      ) : null}
      {!dob || !["male", "female"].includes(sex) ? (
        <p className="muted">
          {ar
            ? "يلزم تاريخ الميلاد والجنس لعرض المنحنى المناسب."
            : "Date of birth and sex are needed to select the chart."}
        </p>
      ) : standards ? (
        <GrowthMeasurement
          key={`${patientId}|${current?.id || ""}|${metric}`}
          patientId={patientId}
          dob={dob}
          sex={sex}
          dobEstimated={
            !!(selected?.dobEstimated ?? current?.patientDobEstimated)
          }
          reference={reference}
          visit={current}
          visits={rows}
          metric={metric}
          referenceLabel={referenceLabel}
          toolbar={toolbarFields}
          tables={tables}
          fresh={
            !configuration.fetching &&
            !configurationError &&
            !history.fetching &&
            !history.hasMore &&
            !history.error &&
            !patientResource.fetching &&
            !patientResource.error
          }
          reload={history.reload}
        />
      ) : null}
    </section>
  );
}

function GrowthMeasurement({
  patientId,
  dob,
  sex,
  dobEstimated,
  reference,
  visit: sourceVisit,
  visits: sourceVisits,
  metric,
  referenceLabel,
  toolbar,
  tables,
  fresh,
  reload,
}: {
  patientId: string;
  dob: string;
  sex: string;
  dobEstimated: boolean;
  reference: string;
  visit?: Row;
  visits: Row[];
  metric: GrowthMetric;
  referenceLabel: string;
  toolbar: ReactNode;
  tables: GrowthTable[];
  fresh: boolean;
  reload: () => void;
}) {
  const app = useApp();
  const [confirmedVisit, setConfirmedVisit] = useState<Row | null>(null);
  const visit =
    confirmedVisit?.id === sourceVisit?.id &&
    Number(confirmedVisit?.version) > Number(sourceVisit?.version)
      ? confirmedVisit
      : sourceVisit;
  const visits =
    visit && visit !== sourceVisit
      ? [...sourceVisits.filter((item) => item.id !== visit.id), visit]
      : sourceVisits;
  const {
    actor,
    lang,
    drafts,
    online,
    changed,
    notify,
    receptionAccessPending,
  } = app;
  const ar = lang === "ar";
  const gate = useApplicationGate();
  const key = `${patientId}|${visit?.id || ""}|growth|${metric}`;
  const [, render] = useState(0);
  const [error, setError, reportError, inlineError] = useOperationFeedback();
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<GrowthPoint | null>(null);
  const [range, setRange] = useState<GrowthRange>("age");
  const [chartEditing, setChartEditing] = useState(false);
  const running = useRef(false);
  const mounted = useRef(true);
  const live = useRef(app);
  live.current = app;
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  const draft =
    drafts.current[key]?.fields.owner === actor?.id
      ? drafts.current[key]
      : undefined;
  const observation = parse(visit?.observations)?.[metric];
  const m = growthMetrics[metric];
  const unitLabel = measurementUnitLabel(m.unit, lang);
  const unitCompatible = !observation || observation.unit === m.unit;
  const measuredAt = observation?.measuredAt || visit?.arrivedAt;
  const age = ageMonths(dob, measuredAt || "");
  const value =
    draft?.fields.value ??
    (observation?.value === undefined ? "" : String(observation.value));
  const posture =
    draft?.fields.posture ??
    (observation
      ? observation.posture || ""
      : age !== null && age < 24
        ? "recumbent"
        : "standing");
  const supported =
    age !== null && tables.some((t) => age >= t.min && age <= t.max);
  const belowCdcBmiAge =
    metric === "bmi" &&
    age !== null &&
    age < 24 &&
    tables.some(
      (table) =>
        table.reference === "cdc" && table.metric === "bmi" && table.min === 24,
    );
  const can = (permission: string) =>
    !!actor?.permissions.some((p) => p === "*" || p === permission);
  const access = measurementAccess(can, true);
  const permitted = observation ? access.edit : access.create;
  const stale =
    !!draft && Number(draft.fields.version) !== Number(visit?.version);
  const uncertain = draft?.fields.uncertain === "true";
  const allowed =
    permitted &&
    !!visit &&
    visit.status !== "cancelled" &&
    supported &&
    unitCompatible &&
    online &&
    !receptionAccessPending &&
    gate("intake") &&
    gate("clinical") &&
    fresh &&
    !stale &&
    !uncertain;
  const numeric = Number(value);
  const postureValid =
    metric !== "height" || ["recumbent", "standing"].includes(posture);
  const valid = value.trim() !== "" && validGrowthValue(metric, numeric);
  const points = growthPoints(visits, dob, metric).filter(
    (p) => p.visitId !== visit?.id || !draft,
  );
  if (draft && valid && age !== null && visit)
    points.push({
      visitId: visit.id,
      value: numeric,
      measuredAt,
      age,
      posture,
    });
  points.sort(
    (a, b) => a.age - b.age || a.measuredAt.localeCompare(b.measuredAt),
  );
  const detail = selected && points.find((p) => p.visitId === selected.visitId);
  const scorePoint =
    detail ||
    (visit ? points.find((p) => p.visitId === visit.id) : points.at(-1));
  const scoreFor = (point: GrowthPoint) =>
    growthScore({
      reference,
      metric,
      sex,
      dob,
      dobEstimated,
      measuredAt: point.measuredAt,
      value: point.value,
      posture: point.posture,
    });
  const compatible =
    age !== null &&
    tables.some((t) => fits(t, { age, posture } as GrowthPoint, metric));
  const omittedPosture =
    metric === "height" &&
    points.some(
      (p) =>
        tables.some((t) => p.age >= t.min && p.age <= t.max) &&
        !tables.some((t) => fits(t, p, metric)),
    );
  const setValue = (next: string, nextPosture = posture) => {
    if (!allowed || running.current) return;
    if (
      next === String(observation?.value ?? "") &&
      (metric !== "height" || nextPosture === (observation?.posture || posture))
    )
      delete drafts.current[key];
    else
      drafts.current[key] = {
        fields: {
          value: next,
          posture: nextPosture,
          version: draft?.fields.version || String(visit?.version),
          owner: actor!.id,
          requestKey: crypto.randomUUID(),
        },
        medicines: [],
      };
    setError("");
    render((n) => n + 1);
  };
  const cancel = () => {
    delete drafts.current[key];
    setChartEditing(false);
    setError("");
    reload();
    render((n) => n + 1);
  };
  const save = async () => {
    if (
      !allowed ||
      !draft ||
      !valid ||
      !postureValid ||
      running.current ||
      live.current.actor?.id !== draft.fields.owner ||
      !gate("intake") ||
      !gate("clinical")
    )
      return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      const body = measurementUpdate(visit!, metric, numeric, posture);
      const saved = await api<Row>(
        `/staff/visits/${encodeURIComponent(visit!.id)}/observations`,
        "POST",
        {
          ...body,
          reason: ar
            ? "تحديث القياس بواسطة الطبيب من منحنى النمو"
            : "Physician updated measurement from growth chart",
        },
        { "Idempotency-Key": draft.fields.requestKey },
      );
      if (mounted.current && saved?.id === visit!.id) setConfirmedVisit(saved);
      if (drafts.current[key] === draft) delete drafts.current[key];
      if (mounted.current) setChartEditing(false);
      if (mounted.current && live.current.actor?.id === draft.fields.owner)
        notify(ar ? "تم حفظ القياس." : "Measurement saved.");
      changed();
      reload();
    } catch (e) {
      if (e instanceof ApiError && e.code === "disconnected")
        draft.fields.uncertain = "true";
      if (mounted.current) reportError(e);
      if (e instanceof ApiError && e.httpStatus === 409) {
        changed();
        reload();
      }
    } finally {
      running.current = false;
      if (mounted.current) {
        setBusy(false);
        render((n) => n + 1);
      }
    }
  };
  // Without a visit, open at the latest measurement, or the patient's current
  // age when nothing is recorded; this only chooses the displayed range.
  const ageForChart =
    age ?? points.at(-1)?.age ?? ageMonths(dob, new Date().toISOString()) ?? 0;
  const scoreVisit =
    scorePoint?.visitId === visit?.id
      ? visit
      : visits
          .filter((item) => item.id === scorePoint?.visitId)
          .sort((a, b) => Number(b.version) - Number(a.version))[0];
  const scoreObservations = parse(scoreVisit?.observations) || {};
  const canonicalValue = (key: "weight" | "height") =>
    scoreObservations[key]?.unit === measurementRanges[key].unit
      ? scoreObservations[key].value
      : undefined;
  const expectedBmi =
    metric === "bmi" && scorePoint
      ? bmiMismatch(
          canonicalValue("weight"),
          canonicalValue("height"),
          scorePoint.value,
        )
      : null;
  const editions = [
    ...new Set(
      tables
        .filter((t) => t.min <= ageForChart && t.max >= ageForChart)
        .map((t) => t.edition)
        .filter(Boolean),
    ),
  ].join(" / ");
  const selectPoint = (point: GrowthPoint) => {
    setSelected(point);
    setChartEditing(false);
    const bounds = chartBounds(tables, ageForChart, range);
    if (point.age < bounds.xMin || point.age > bounds.xMax) setRange("all");
  };
  return (
    <>
      <div className="growth-toolbar">
        {toolbar}
        <div className="growth-reference-note">
          <strong>
            {editions ? `${referenceLabel} · ${editions}` : referenceLabel}
          </strong>
          <span>
            {sex === "male" ? (ar ? "ذكور" : "Boys") : ar ? "إناث" : "Girls"}
          </span>
        </div>
        <label className="field">
          <span>{ar ? "نطاق العرض" : "Display Range"}</span>
          <select
            name="growthRange"
            value={range}
            onChange={(event) => setRange(event.target.value as typeof range)}
          >
            <option value="age">{ar ? "الفئة العمرية" : "Age Range"}</option>
            <option value="recent">
              {ar ? "آخر 12 شهرًا" : "Last 12 Months"}
            </option>
            <option value="all">
              {ar ? "المرجع كاملًا" : "Full Reference"}
            </option>
          </select>
        </label>
      </div>
      {!unitCompatible && (
        <p className="muted">
          {ar
            ? "وحدة القياس المسجلة غير مدعومة في هذا المنحنى. راجع القياس الأصلي قبل تعديله."
            : "The recorded measurement unit is not supported by this chart. Review the original measurement before editing."}
        </p>
      )}
      {/* Visit measurement first, then its centile and z-score, side by side. */}
      <div className="growth-measure-row">
        {visit && supported && unitCompatible && (
          <div className="growth-encounter-editor">
            <div className="growth-editor-heading">
              <h3>{ar ? "قياس الزيارة" : "Visit Measurement"}</h3>
              <span className="growth-measured-at">
                {fileDate(measuredAt, lang)}
              </span>
              {draft && (
                <span className="growth-preview-label">
                  {ar ? "معاينة غير محفوظة" : "Unsaved Preview"}
                </span>
              )}
            </div>
            <form
              className="growth-editor"
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
            >
              <label className="field">
                <span>
                  {m[ar ? "ar" : "en"]} · {unitLabel}
                </span>
                <input
                  placeholder={fieldPlaceholder(m[ar ? "ar" : "en"], "number")}
                  name="growthValue"
                  lang="en"
                  type="number"
                  inputMode="decimal"
                  step={m.step}
                  min={m.step}
                  max={measurementRanges[metric].max}
                  value={value}
                  disabled={!allowed || busy}
                  onChange={(e) => setValue(e.target.value)}
                />
              </label>
              {metric === "height" && (
                <label className="field">
                  <span>{ar ? "وضع قياس الطول" : "Height Posture"}</span>
                  <select
                    aria-label={ar ? "وضع قياس الطول" : "Height Posture"}
                    value={posture}
                    disabled={!allowed || busy}
                    onChange={(e) => setValue(value, e.target.value)}
                  >
                    <option value="" data-field-placeholder="true" disabled>
                      {ar ? "اختر طريقة القياس" : "Choose Height Posture"}
                    </option>
                    <option value="recumbent">
                      {ar ? "مستلقي" : "Recumbent"}
                    </option>
                    <option value="standing">{ar ? "واقف" : "Standing"}</option>
                  </select>
                </label>
              )}
              <div className="growth-actions">
                <ActionButton
                  busy={busy}
                  action="save"
                  className="primary"
                  type="submit"
                  disabled={!allowed || !draft || !valid || !postureValid || busy}
                >
                  {busy ? (ar ? "جارٍ الحفظ…" : "Saving…") : ar ? "حفظ" : "Save"}
                </ActionButton>
                <ActionButton
                  action="cancel"
                  type="button"
                  disabled={!draft || busy}
                  onClick={cancel}
                >
                  {ar ? "إلغاء" : "Cancel"}
                </ActionButton>
              </div>
            </form>
          </div>
        )}
        {scorePoint && (
          <GrowthScoreSummary
            score={scoreFor(scorePoint)}
            point={scorePoint}
            lang={lang}
            preview={!!draft && scorePoint.visitId === visit?.id}
          />
        )}
      </div>
      {expectedBmi !== null && (
        <p className="growth-bmi-warning" role="status">
          {bmiMismatchText(expectedBmi, lang)}
        </p>
      )}
      {stale && (
        <p role="alert">
          {ar
            ? "تغيرت بيانات الزيارة. ألغِ التعديل وراجع القياس الحالي قبل الحفظ."
            : "The visit changed. Cancel this edit and review the current measurement before saving."}
        </p>
      )}
      {uncertain && (
        <p role="alert">
          {ar
            ? "تعذر تأكيد الحفظ. حدّث البيانات وراجع القياس قبل إعادة المحاولة."
            : "Saving could not be confirmed. Refresh and review the measurement before retrying."}
          <button
            type="button"
            onClick={() => {
              changed();
              reload();
            }}
          >
            {ar ? "تحديث البيانات" : "Refresh Measurements"}
          </button>
        </p>
      )}
      {inlineError && <p role="alert">{inlineError}</p>}
      {!supported && visit ? (
        <p role="status" className="muted">
          {belowCdcBmiAge
            ? ar
              ? "لا يتوفر منحنى CDC لمؤشر كتلة الجسم لهذا العمر؛ يبدأ هذا المرجع عند 24 شهرًا (سنتين)."
              : "The CDC BMI chart is unavailable for the patient's age; this reference starts at 24 months (two years)."
            : ar
              ? "لا يتوفر هذا المنحنى لعمر المريض في المرجع المختار. اختر مرجعًا أو قياسًا آخر."
              : "This chart is unavailable for the patient's age in this reference. Choose another reference or measurement."}
        </p>
      ) : null}
      {visit && supported && unitCompatible && tables.length > 0 && (
        <div className="growth-chart-mode">
          <button
            type="button"
            aria-pressed={chartEditing && allowed && !busy}
            disabled={!allowed || !compatible || busy}
            onClick={() => {
              setChartEditing(!chartEditing);
              setSelected(null);
            }}
          >
            {ar ? "تعديل على المنحنى" : "Edit on Chart"}
          </button>
          {chartEditing && allowed && !busy && (
            <span>
              {ar
                ? "اضغط على المنحنى لمعاينة قيمة جديدة؛ لن تُحفظ إلا بعد الضغط على «حفظ»."
                : "Click the chart to preview a new value, then press Save."}
            </span>
          )}
        </div>
      )}
      {tables.length > 0 && (
        <GrowthPlot
          tables={tables}
          points={points}
          currentVisitId={visit?.id}
          age={ageForChart}
          metric={metric}
          lang={lang}
          range={range}
          selectedVisitId={detail?.visitId}
          draftVisitId={draft ? visit?.id : undefined}
          onValue={
            allowed && compatible && !busy && chartEditing
              ? (n) => setValue(String(n))
              : undefined
          }
          onSelect={setSelected}
          postureNote={
            omittedPosture
              ? ar
                ? "بعض قياسات الطول لا تطابق وضعية القياس المطلوبة للمنحنى؛ راجع الاستلقاء أو الوقوف في القياس المسجل."
                : "Some length/height measurements do not match the chart posture; review the recorded lying or standing measurement."
              : undefined
          }
        />
      )}
      {detail && (
        <p className="growth-point-details" role="status">
          {fileDate(detail.measuredAt, lang)} ·{" "}
          <bdi>
            {detail.value} {unitLabel}
          </bdi>
          {" · "}
          {ar ? "العمر" : "Age"}: {growthAgeText(detail.age, lang)}
          {metric === "height"
            ? ` · ${detail.posture === "recumbent" ? (ar ? "مستلقي" : "Recumbent") : detail.posture === "standing" ? (ar ? "واقف" : "Standing") : ar ? "الوضعية غير مسجلة" : "Posture Not Recorded"}`
            : ""}
        </p>
      )}
      <GrowthHistory
        points={points}
        metric={metric}
        currentVisitId={visit?.id}
        selectedVisitId={detail?.visitId}
        lang={lang}
        onSelect={selectPoint}
        scoreFor={scoreFor}
        draftVisitId={draft ? visit?.id : undefined}
      />
    </>
  );
}

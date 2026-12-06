import { fieldPlaceholder } from "../shared/field-placeholder";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { growthMetrics, type GrowthMetric } from "./growth-model";
import { measurementUnitLabel } from "../measurements/measurement-units";
import type {
  GrowthCustomRow,
  GrowthCustomTable,
} from "./growth-standards-model";

export function GrowthStandardsTable({
  table,
  lang,
  editable,
  canAdd,
  canEditRow,
  canDeleteRow,
  onChange,
}: {
  table: GrowthCustomTable;
  lang: string;
  editable: boolean;
  canAdd: boolean;
  canEditRow: (id: string) => boolean;
  canDeleteRow: (id: string) => boolean;
  onChange: (table: GrowthCustomTable) => void;
}) {
  const ar = lang === "ar";
  const [page, setPage] = useState(0);
  const pageSize = 25;
  const currentPage = Math.min(
    page,
    Math.max(0, Math.ceil(table.rows.length / pageSize) - 1),
  );
  const offset = currentPage * pageSize;
  const hasDelete = table.rows.some((row) => canDeleteRow(row.id));
  const columns = ["age", "p3", "p10", "p50", "p90", "p97"] as const;
  const columnLabel = (key: string) =>
    key === "age"
      ? ar
        ? "العمر بالأشهر"
        : "Age in Months"
      : key.toUpperCase();
  const updateRow = (
    row: GrowthCustomRow,
    key: (typeof columns)[number],
    value: string,
  ) => {
    if (!canEditRow(row.id)) return;
    onChange({
      ...table,
      rows: table.rows.map((r) =>
        r.id === row.id
          ? { ...r, [key]: value.trim() === "" ? NaN : Number(value) }
          : r,
      ),
    });
  };
  return (
    <div className="growth-standards-table-editor">
      <div className="form-grid">
        <label className="field">
          <span>{ar ? "قياس الجدول" : "Table Measurement"}</span>
          <select
            value={table.metric}
            disabled={!editable}
            onChange={(e) => {
              const metric = e.target.value as GrowthMetric;
              onChange({
                ...table,
                metric,
                posture: metric === "height" ? "standing" : "",
              });
            }}
          >
            {Object.entries(growthMetrics).map(([id, metric]) => (
              <option key={id} value={id}>
                {metric[ar ? "ar" : "en"]} ·{" "}
                {measurementUnitLabel(metric.unit, lang)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{ar ? "الجنس" : "Sex"}</span>
          <select
            value={table.sex}
            disabled={!editable}
            onChange={(e) =>
              onChange({ ...table, sex: e.target.value as "male" | "female" })
            }
          >
            <option value="male">{ar ? "ذكر" : "Male"}</option>
            <option value="female">{ar ? "أنثى" : "Female"}</option>
          </select>
        </label>
        {table.metric === "height" && (
          <label className="field">
            <span>{ar ? "وضعية الطول" : "Length / Height Posture"}</span>
            <select
              value={table.posture}
              disabled={!editable}
              onChange={(e) =>
                onChange({
                  ...table,
                  posture: e.target.value as "standing" | "recumbent",
                })
              }
            >
              <option value="recumbent">
                {ar ? "مستلقيًا" : "Recumbent Length"}
              </option>
              <option value="standing">
                {ar ? "واقفًا" : "Standing Height"}
              </option>
            </select>
          </label>
        )}
      </div>
      <p className="muted growth-standards-table-help">
        {ar ? "القيم بوحدة " : "Values in "}
        {measurementUnitLabel(growthMetrics[table.metric].unit, lang)}
        {ar
          ? ". كل صف يحدد عمرًا وقيم المئينات الخمسة. يتم ترتيب الأعمار عند الحفظ."
          : ". Each row defines an age and the five percentile values. Ages are sorted when saved."}
      </p>
      <div
        className="growth-standards-table-scroll"
        tabIndex={0}
        role="region"
        aria-label={ar ? "جدول قيم النمو" : "Growth Reference Values"}
      >
        <table className="growth-standards-rows" dir={ar ? "rtl" : "ltr"}>
          <thead>
            <tr>
              {columns.map((key) => (
                <th key={key} scope="col">
                  {columnLabel(key)}
                </th>
              ))}
              {hasDelete && (
                <th scope="col" aria-label={ar ? "إجراءات" : "Actions"} />
              )}
            </tr>
          </thead>
          <tbody>
            {table.rows.slice(offset, offset + pageSize).map((row, index) => (
              <tr key={row.id}>
                {columns.map((key) => (
                  <td key={key}>
                    <input
                      placeholder={fieldPlaceholder(
                        `${columnLabel(key)} · ${ar ? "الصف" : "row"} ${offset + index + 1}`,
                        "number",
                      )}
                      type="number"
                      step="any"
                      min={key === "age" ? 0 : undefined}
                      max={key === "age" ? 240 : undefined}
                      aria-label={`${columnLabel(key)} · ${ar ? "الصف" : "row"} ${offset + index + 1}`}
                      value={Number.isFinite(row[key]) ? row[key] : ""}
                      disabled={!canEditRow(row.id)}
                      onChange={(e) => updateRow(row, key, e.target.value)}
                    />
                  </td>
                ))}
                {hasDelete && (
                  <td>
                    {canDeleteRow(row.id) && (
                      <button
                        data-action="delete"
                        type="button"
                        className="quiet"
                        aria-label={ar ? "حذف الصف" : "Delete Row"}
                        onClick={() =>
                          onChange({
                            ...table,
                            rows: table.rows.filter((r) => r.id !== row.id),
                          })
                        }
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="growth-standards-table-footer">
        {canAdd && (
          <button
            type="button"
            onClick={() => {
              onChange({ ...table, rows: [...table.rows, emptyGrowthRow()] });
              setPage(Math.floor(table.rows.length / pageSize));
            }}
          >
            <Plus size={16} />
            {ar ? "إضافة صف" : "Add Row"}
          </button>
        )}
        {table.rows.length > pageSize && (
          <nav aria-label={ar ? "صفحات جدول النمو" : "Growth Table Pages"}>
            <button
              type="button"
              disabled={currentPage === 0}
              onClick={() => setPage(currentPage - 1)}
            >
              {ar ? "السابق" : "Previous"}
            </button>
            <span>
              {offset + 1}–{Math.min(offset + pageSize, table.rows.length)} /{" "}
              {table.rows.length}
            </span>
            <button
              type="button"
              disabled={offset + pageSize >= table.rows.length}
              onClick={() => setPage(currentPage + 1)}
            >
              {ar ? "التالي" : "Next"}
            </button>
          </nav>
        )}
      </div>
    </div>
  );
}

export function emptyGrowthRow(): GrowthCustomRow {
  return {
    id: crypto.randomUUID(),
    age: NaN,
    p3: NaN,
    p10: NaN,
    p50: NaN,
    p90: NaN,
    p97: NaN,
  };
}

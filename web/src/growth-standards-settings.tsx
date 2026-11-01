import { useOperationFeedback } from "./operation-feedback";
import { ActionButton } from "./action-button";
import { fieldPlaceholder } from "./field-placeholder";
import {
  AdministrationEditorLayout,
  AdministrationSummary,
  AdministrationStatus,
  AdministrationSection,
  AdministrationToolbar,
} from "./administration-design";
import "./administration-catalogs.css";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Copy, Plus, Trash2 } from "lucide-react";
import { api, ApiError, type Row } from "./api";
import { Card, useApp } from "./ui";
import { useApplicationOperation } from "./application-access";
import { useApplicationMutation } from "./application-access";
import { FormEditButton, useFormEditMode } from "./form-edit-mode";
import { useFormActionControls } from "./form-action-controls";
import {
  growthMetrics,
  growthTables,
  percentileValue,
  type GrowthMetric,
} from "./growth-model";
import {
  availableGrowthReferences,
  cloneGrowthReference,
  customGrowthTables,
  defaultGrowthStandards,
  growthStandardsError,
  type GrowthCustomReference,
  type GrowthCustomTable,
  type GrowthStandards,
} from "./growth-standards-model";
import { GrowthPlot } from "./growth";
import { emptyGrowthRow, GrowthStandardsTable } from "./growth-standards-table";
import "./growth-standards-settings.css";

function officialTables(reference: "who" | "cdc"): GrowthCustomTable[] {
  return (Object.keys(growthMetrics) as GrowthMetric[]).flatMap((metric) =>
    ["male", "female"].flatMap((sex) =>
      growthTables(reference, metric, sex).map((t, index) => ({
        id: `${reference}-${metric}-${sex}-${index}`,
        metric,
        sex: sex as "male" | "female",
        posture: t.posture as GrowthCustomTable["posture"],
        rows: t.data.map((row, rowIndex) => ({
          id: `official-${rowIndex}`,
          age: row[0],
          p3: percentileValue(row, 3),
          p10: percentileValue(row, 10),
          p50: percentileValue(row, 50),
          p90: percentileValue(row, 90),
          p97: percentileValue(row, 97),
        })),
      })),
    ),
  );
}

export function GrowthStandardsSettings({
  values,
  refreshing,
  readError,
  reload,
}: {
  values: Row;
  refreshing: boolean;
  readError: string;
  reload: () => void;
}) {
  const { actor, lang, online, accessRevision, changed, notify } = useApp();
  const formActionControls = useFormActionControls();
  const ar = lang === "ar";
  const writable = useApplicationMutation();
  const canAdd = useApplicationOperation("settings.create");
  const canEdit = useApplicationOperation("settings.manage");
  const canDelete = useApplicationOperation("settings.delete");
  const incoming = (values.growthStandards ??
    defaultGrowthStandards()) as GrowthStandards;
  const incomingVersion = values._versions?.growthStandards ?? 0;
  const [snapshot, setSnapshot] = useState({
    value: incoming,
    version: incomingVersion,
  });
  const [draft, setDraft] = useState<GrowthStandards>(() =>
    structuredClone(incoming),
  );
  const [selectedId, setSelectedId] = useState("who");
  const [selectedTableId, setSelectedTableId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError, reportError, inlineError] = useOperationFeedback();
  const [stale, setStale] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const submitting = useRef(false);
  const edit = useFormEditMode(
    snapshot.version > 0,
    `${actor?.id}|${accessRevision}|${snapshot.version}`,
  );
  const dirty = JSON.stringify(draft) !== JSON.stringify(snapshot.value);
  useEffect(() => {
    if (incomingVersion <= snapshot.version) return;
    if (dirty) {
      setStale(true);
      return;
    }
    setSnapshot({ value: incoming, version: incomingVersion });
    setDraft(structuredClone(incoming));
  }, [incomingVersion, snapshot.version, dirty, incoming]);
  const blocked =
    busy ||
    refreshing ||
    !!readError ||
    !online ||
    !writable ||
    stale ||
    uncertain;
  const editing = !edit.locked;
  const canChange = !blocked && editing;
  const maySetDefaults =
    canChange && (snapshot.version === 0 ? canAdd : canEdit);
  const maySave =
    writable &&
    (snapshot.version === 0 ? canAdd : canAdd || canEdit || canDelete);
  const custom = draft.references.find(
    (reference) => reference.id === selectedId,
  );
  const originalReference = snapshot.value.references.find(
    (reference) => reference.id === selectedId,
  );
  const official = selectedId === "who" || selectedId === "cdc";
  const tables = official ? officialTables(selectedId) : custom?.tables || [];
  const table = tables.find((item) => item.id === selectedTableId) || tables[0];
  const originalTable = originalReference?.tables.find(
    (item) => item.id === table?.id,
  );
  const references = [
    { id: "who", nameAr: "WHO", nameEn: "WHO" },
    { id: "cdc", nameAr: "CDC", nameEn: "CDC" },
    ...draft.references,
  ];
  const label = (reference: Pick<GrowthCustomReference, "nameAr" | "nameEn">) =>
    reference[ar ? "nameAr" : "nameEn"] ||
    reference[ar ? "nameEn" : "nameAr"] ||
    (ar ? "مرجع جديد" : "New reference");
  const updateReference = (value: GrowthCustomReference) => {
    setDraft((current) => ({
      ...current,
      references: current.references.map((r) =>
        r.id === value.id ? value : r,
      ),
    }));
    setError("");
  };
  const updateTable = (next: GrowthCustomTable) => {
    if (custom)
      updateReference({
        ...custom,
        tables: custom.tables.map((item) =>
          item.id === next.id ? next : item,
        ),
      });
  };
  const addReference = (reference?: GrowthCustomReference) => {
    if (!canAdd || blocked) return;
    const created =
      reference ||
      ({
        id: `custom-${crypto.randomUUID()}`,
        nameAr: "",
        nameEn: "",
        source: "",
        edition: "",
        enabled: true,
        tables: [
          {
            id: crypto.randomUUID(),
            metric: "weight",
            sex: "male",
            posture: "",
            rows: [emptyGrowthRow(), emptyGrowthRow()],
          },
        ],
      } satisfies GrowthCustomReference);
    setDraft((current) => ({
      ...current,
      references: [...current.references, created],
    }));
    setSelectedId(created.id);
    setSelectedTableId(created.tables[0]?.id || "");
    setError("");
    edit.begin();
  };
  const cancel = () => {
    setDraft(structuredClone(snapshot.value));
    setError("");
    edit.end();
    if (
      !official &&
      !snapshot.value.references.some((r) => r.id === selectedId)
    )
      setSelectedId("who");
  };
  const reloadCurrent = () => {
    cancel();
    setStale(false);
    setUncertain(false);
    reload();
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canChange || !maySave || !dirty || submitting.current) return;
    const ordered: GrowthStandards = {
      ...draft,
      references: draft.references.map((reference) => ({
        ...reference,
        tables: reference.tables.map((table) => ({
          ...table,
          rows: [...table.rows].sort((a, b) => a.age - b.age),
        })),
      })),
    };
    const validation = growthStandardsError(ordered, lang);
    if (validation) {
      setError(validation);
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ value: GrowthStandards; version: number }>(
        "/staff/settings/growthStandards",
        "PUT",
        { version: snapshot.version, value: ordered },
      );
      setSnapshot({ value: result.value, version: result.version });
      setDraft(structuredClone(result.value));
      edit.end();
      notify(
        ar
          ? "تم حفظ مراجع ومعايير النمو"
          : "Growth references and standards saved",
      );
      changed();
    } catch (caught) {
      reportError(caught);
      if (caught instanceof ApiError && caught.code === "conflict")
        setStale(true);
      if (
        caught instanceof ApiError &&
        (caught.code === "disconnected" || (caught.httpStatus || 0) >= 500)
      )
        setUncertain(true);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  const canEditReference =
    canChange && !!custom && (canEdit || (!originalReference && canAdd));
  const tableName = (item: GrowthCustomTable) =>
    `${growthMetrics[item.metric][ar ? "ar" : "en"]} · ${item.sex === "male" ? (ar ? "ذكر" : "Male") : ar ? "أنثى" : "Female"}${item.posture ? ` · ${item.posture === "standing" ? (ar ? "واقفًا" : "Standing") : ar ? "مستلقيًا" : "Recumbent"}` : ""} · \u2066${Number.isFinite(item.rows[0]?.age) ? item.rows[0].age : "…"}–${Number.isFinite(item.rows.at(-1)?.age) ? item.rows.at(-1)!.age : "…"}\u2069`;
  const previewReference =
    custom && table
      ? {
          ...custom,
          tables: [
            { ...table, rows: [...table.rows].sort((a, b) => a.age - b.age) },
          ],
        }
      : undefined;
  const previewValid =
    previewReference &&
    !growthStandardsError(
      {
        defaultReference: "who",
        defaultMetric: table!.metric,
        references: [previewReference],
      },
      lang,
    );
  const previewTables =
    official && table
      ? growthTables(selectedId, table.metric, table.sex).filter(
          (t) =>
            t.posture === table.posture &&
            t.min === table.rows[0].age &&
            t.max === table.rows.at(-1)?.age,
        )
      : previewValid
        ? customGrowthTables(previewReference!, table!.metric, table!.sex)
        : [];
  const officialDefinition = official ? previewTables[0] : undefined;
  const displayError =
    inlineError ||
    readError ||
    (stale
      ? ar
        ? "تغيرت الإعدادات على جهاز آخر. احتفظنا بتعديلاتك؛ حمّل الإعدادات الحالية قبل الحفظ."
        : "Settings changed on another device. Your edits are retained; reload current settings before saving."
      : "");
  return (
    <Card className="growth-standards-settings">
      <form className="admin-form" onSubmit={submit} noValidate>
        <AdministrationSummary>
          <span>
            <strong>{references.length}</strong> {ar ? "مراجع" : "references"}
          </span>
          <AdministrationStatus tone="neutral">
            {ar
              ? "المراجع الرسمية للعرض فقط"
              : "Official references are read-only"}
          </AdministrationStatus>
          {dirty && (
            <AdministrationStatus tone="warning">
              {ar ? "تغييرات غير محفوظة" : "Unsaved changes"}
            </AdministrationStatus>
          )}
        </AdministrationSummary>
        <div className="growth-standards-heading">
          <p className="muted">
            {ar
              ? "اختر إعدادات العرض وأدر المراجع الخاصة. تُستخدم القيم المحفوظة في تابة النمو."
              : "Choose display defaults and manage custom references. Saved settings are used in the Growth tab."}
          </p>
        </div>
        <AdministrationSection
          title={ar ? "إعدادات العرض" : "Display defaults"}
        >
          <div className="form-grid growth-standards-defaults">
            <label className="field">
              <span>{ar ? "المرجع الافتراضي" : "Default reference"}</span>
              <select
                value={draft.defaultReference}
                disabled={!maySetDefaults}
                onChange={(e) =>
                  setDraft({ ...draft, defaultReference: e.target.value })
                }
              >
                {availableGrowthReferences(draft).map((reference) => (
                  <option key={reference.id} value={reference.id}>
                    {label(reference)}
                    {reference.official ? "" : ar ? " (خاص)" : " (Custom)"}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{ar ? "القياس الافتراضي" : "Default measurement"}</span>
              <select
                value={draft.defaultMetric}
                disabled={!maySetDefaults}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    defaultMetric: e.target.value as GrowthMetric,
                  })
                }
              >
                {Object.entries(growthMetrics).map(([id, metric]) => (
                  <option key={id} value={id}>
                    {metric[ar ? "ar" : "en"]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </AdministrationSection>
        <AdministrationEditorLayout
          className="growth-standards-layout"
          navigation={
            <aside
              className="growth-standards-reference-list"
              aria-label={ar ? "مراجع النمو" : "Growth references"}
            >
              {canAdd && writable && (
                <button
                  type="button"
                  className="primary"
                  disabled={blocked}
                  onClick={() => addReference()}
                >
                  <Plus size={17} />
                  {ar ? "إضافة مرجع" : "Add reference"}
                </button>
              )}
              {references.map((reference) => (
                <button
                  type="button"
                  key={reference.id}
                  data-reference-id={reference.id}
                  aria-pressed={selectedId === reference.id}
                  onClick={() => {
                    setSelectedId(reference.id);
                    setSelectedTableId("");
                  }}
                >
                  <strong>{label(reference)}</strong>
                  <small>
                    {reference.id === "who" || reference.id === "cdc"
                      ? ar
                        ? "مرجع رسمي"
                        : "Official reference"
                      : (reference as GrowthCustomReference).enabled
                        ? ar
                          ? "مرجع خاص"
                          : "Custom reference"
                        : ar
                          ? "غير مفعّل"
                          : "Disabled"}
                  </small>
                </button>
              ))}
            </aside>
          }
        >
          <section
            className="growth-standards-details"
            aria-label={ar ? "تفاصيل المرجع" : "Reference details"}
          >
            <div className="growth-standards-reference-heading">
              <h3>
                {label(
                  references.find((r) => r.id === selectedId) || references[0],
                )}
              </h3>
              {official && canAdd && writable && (
                <button
                  type="button"
                  disabled={blocked}
                  onClick={() => addReference(cloneGrowthReference(selectedId))}
                >
                  <Copy size={16} />
                  {ar ? "نسخ كمرجع خاص" : "Copy as custom reference"}
                </button>
              )}
              {custom &&
                (originalReference ? canDelete : canAdd) &&
                writable && (
                  <button
                    data-action="delete"
                    type="button"
                    disabled={!canChange}
                    onClick={() => {
                      if (draft.defaultReference === custom.id) {
                        setError(
                          ar
                            ? "اختر مرجعًا افتراضيًا آخر قبل حذف هذا المرجع."
                            : "Choose another default reference before deleting this reference.",
                        );
                        return;
                      }
                      setDraft({
                        ...draft,
                        references: draft.references.filter(
                          (r) => r.id !== custom.id,
                        ),
                      });
                      setSelectedId("who");
                      setSelectedTableId("");
                    }}
                  >
                    <Trash2 size={16} />
                    {ar ? "حذف المرجع" : "Delete reference"}
                  </button>
                )}
            </div>
            {official && (
              <p className="muted">
                {ar
                  ? "المصدر الرسمي محفوظ للعرض. أنشئ نسخة خاصة لتعديل القيم."
                  : "The official source is preserved for viewing. Make a custom copy to edit its values."}{" "}
                <a
                  href={
                    selectedId === "who"
                      ? "https://www.who.int/tools/child-growth-standards"
                      : "https://www.cdc.gov/growthcharts/cdc-data-files.htm"
                  }
                  target="_blank"
                  rel="noreferrer"
                >
                  {ar ? "المصدر" : "Source"}
                </a>
              </p>
            )}
            {custom && (
              <>
                <div className="form-grid">
                  <label className="field">
                    <span>
                      {ar ? "اسم المرجع بالعربية" : "Arabic reference name"}
                    </span>
                    <input
                      placeholder={fieldPlaceholder(
                        ar ? "اسم المرجع بالعربية" : "Arabic reference name",
                        "text",
                      )}
                      value={custom.nameAr}
                      disabled={!canEditReference}
                      maxLength={120}
                      onChange={(e) =>
                        updateReference({ ...custom, nameAr: e.target.value })
                      }
                    />
                  </label>
                  <label className="field">
                    <span>
                      {ar ? "اسم المرجع بالإنجليزية" : "English reference name"}
                    </span>
                    <input
                      placeholder={fieldPlaceholder(
                        ar
                          ? "اسم المرجع بالإنجليزية"
                          : "English reference name",
                        "text",
                      )}
                      value={custom.nameEn}
                      disabled={!canEditReference}
                      maxLength={120}
                      onChange={(e) =>
                        updateReference({ ...custom, nameEn: e.target.value })
                      }
                    />
                  </label>
                  <label className="field">
                    <span>
                      {ar ? "المصدر أو الملاحظات" : "Source or notes"}
                    </span>
                    <input
                      placeholder={fieldPlaceholder(
                        ar ? "المصدر أو الملاحظات" : "Source or notes",
                        "text",
                      )}
                      value={custom.source}
                      disabled={!canEditReference}
                      maxLength={1000}
                      onChange={(e) =>
                        updateReference({ ...custom, source: e.target.value })
                      }
                    />
                  </label>
                  <label className="field">
                    <span>{ar ? "الإصدار" : "Edition"}</span>
                    <input
                      placeholder={fieldPlaceholder(
                        ar ? "الإصدار" : "Edition",
                        "text",
                      )}
                      value={custom.edition}
                      disabled={!canEditReference}
                      maxLength={120}
                      onChange={(e) =>
                        updateReference({ ...custom, edition: e.target.value })
                      }
                    />
                  </label>
                </div>
                <label className="system-toggle growth-standards-enabled">
                  <input
                    type="checkbox"
                    checked={custom.enabled}
                    disabled={!canEditReference}
                    onChange={(e) =>
                      updateReference({ ...custom, enabled: e.target.checked })
                    }
                  />
                  {ar ? "متاح في تابة النمو" : "Available in the Growth tab"}
                </label>
              </>
            )}
            <AdministrationToolbar className="growth-standards-table-select">
              <label className="field">
                <span>{ar ? "الجدول" : "Table"}</span>
                <select
                  value={table?.id || ""}
                  onChange={(e) => setSelectedTableId(e.target.value)}
                >
                  {tables.map((item) => (
                    <option key={item.id} value={item.id}>
                      {tableName(item)}
                    </option>
                  ))}
                </select>
              </label>
              {custom && canAdd && writable && (
                <button
                  type="button"
                  disabled={!canChange}
                  onClick={() => {
                    const added: GrowthCustomTable = {
                      id: crypto.randomUUID(),
                      metric: "weight",
                      sex: "male",
                      posture: "",
                      rows: [emptyGrowthRow(), emptyGrowthRow()],
                    };
                    updateReference({
                      ...custom,
                      tables: [...custom.tables, added],
                    });
                    setSelectedTableId(added.id);
                  }}
                >
                  <Plus size={16} />
                  {ar ? "إضافة جدول" : "Add table"}
                </button>
              )}
              {custom &&
                table &&
                (originalTable ? canDelete : canAdd) &&
                writable && (
                  <button
                    data-action="delete"
                    type="button"
                    disabled={!canChange}
                    onClick={() => {
                      updateReference({
                        ...custom,
                        tables: custom.tables.filter(
                          (item) => item.id !== table.id,
                        ),
                      });
                      setSelectedTableId("");
                    }}
                  >
                    <Trash2 size={16} />
                    {ar ? "حذف الجدول" : "Delete table"}
                  </button>
                )}
            </AdministrationToolbar>
            {table && (
              <>
                {officialDefinition && (
                  <p className="muted growth-standards-official-source">
                    {officialDefinition.edition} ·{" "}
                    <bdi dir="ltr">
                      {officialDefinition.min}–{officialDefinition.max}
                    </bdi>{" "}
                    {ar ? "شهرًا" : "months"} ·{" "}
                    <a
                      href={officialDefinition.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {ar ? "ملف المصدر الرسمي" : "Official source data file"}
                    </a>
                  </p>
                )}
                <GrowthStandardsTable
                  key={`${selectedId}|${table.id}`}
                  table={table}
                  lang={lang}
                  editable={
                    !!custom &&
                    canChange &&
                    (canEdit || (!originalTable && canAdd))
                  }
                  canAdd={!!custom && canChange && canAdd}
                  canEditRow={(id) =>
                    !!custom &&
                    canChange &&
                    (canEdit ||
                      (canAdd &&
                        !originalTable?.rows.some((row) => row.id === id)))
                  }
                  canDeleteRow={(id) =>
                    !!custom &&
                    canChange &&
                    (originalTable?.rows.some((row) => row.id === id)
                      ? canDelete
                      : canAdd)
                  }
                  onChange={updateTable}
                />
              </>
            )}
            {previewTables.length > 0 && table && (
              <details className="growth-standards-preview">
                <summary>{ar ? "معاينة المنحنى" : "Preview chart"}</summary>
                <GrowthPlot
                  tables={previewTables}
                  points={[]}
                  age={(previewTables[0].min + previewTables[0].max) / 2}
                  metric={table.metric}
                  lang={lang}
                />
              </details>
            )}
          </section>
        </AdministrationEditorLayout>
        {(displayError || uncertain) && (
          <div
            className="growth-standards-error"
            role={displayError ? "alert" : undefined}
          >
            {displayError && <p>{displayError}</p>}
            {(stale || uncertain || readError) && (
              <button
                type="button"
                disabled={busy || refreshing || !online}
                onClick={readError ? reload : reloadCurrent}
              >
                {ar ? "تحميل الإعدادات الحالية" : "Reload current settings"}
              </button>
            )}
          </div>
        )}
        <div className="form-actions admin-form-actions growth-standards-actions">
          {edit.saved && edit.locked && formActionControls}
          {maySave && !edit.closed && edit.locked && (
            <FormEditButton
              lang={lang}
              disabled={blocked || !(canEdit || canAdd || canDelete)}
              onClick={edit.begin}
            />
          )}
          {maySave && !edit.closed && editing && (
            <>
              <ActionButton
                action="save"
                type="submit"
                className="primary"
                disabled={blocked || !dirty}
              >
                {ar ? "حفظ" : "Save"}
              </ActionButton>
              {edit.saved && (
                <ActionButton
                  action="cancel"
                  type="button"
                  disabled={busy}
                  onClick={cancel}
                >
                  {ar ? "إلغاء" : "Cancel"}
                </ActionButton>
              )}
            </>
          )}
        </div>
      </form>
    </Card>
  );
}

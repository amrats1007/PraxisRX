import { useEffect, useRef, useState, type FormEvent } from "react";
import { Plus, Search } from "lucide-react";
import { api, ApiError, list, type Row } from "./api";
import { ActionButton } from "./action-button";
import {
  AdministrationEditorLayout,
  AdministrationStatus,
  AdministrationSummary,
} from "./administration-design";
import {
  useApplicationMutation,
  useApplicationOperation,
} from "./application-access";
import { DataLockControl, useDataLock } from "./data-lock";
import { fieldPlaceholder } from "./field-placeholder";
import { FormActionControls } from "./form-action-controls";
import {
  investigationCategories,
  investigationCategoryLabel,
} from "./investigation-categories";
import {
  catalogWithInvestigation,
  catalogWithoutInvestigation,
  filteredInvestigations,
  investigationDraft,
  investigationSettingsSnapshot,
  investigationValue,
  type InvestigationDraft,
  type InvestigationFilters,
} from "./investigation-settings-model";
import Modal from "./modal";
import { useOperationFeedback } from "./operation-feedback";
import { RequiredMark } from "./required-mark";
import { Card, State, useApp } from "./ui";
import "./investigation-settings.css";

const allFilters: InvestigationFilters = {
  search: "",
  category: "all",
  status: "all",
};

export function InvestigationSettingsResource({
  resource,
}: {
  resource: {
    data: Row | null;
    loading: boolean;
    fetching: boolean;
    error: string;
    reload: () => void;
  };
}) {
  const { lang } = useApp();
  const [retained, setRetained] = useState<Row | null>(null);
  let confirmed = false;
  let validationError = "";
  try {
    investigationSettingsSnapshot(resource.data, lang);
    confirmed = true;
  } catch (failure) {
    if (!resource.loading) validationError = (failure as Error).message;
  }
  useEffect(() => {
    if (confirmed) setRetained(resource.data);
  }, [resource.data, confirmed]);
  const values = confirmed ? resource.data : retained;
  return values ? (
    <InvestigationSettings
      values={values}
      refreshing={resource.fetching}
      readError={resource.error || validationError}
      reload={resource.reload}
    />
  ) : (
    <State resource={{ ...resource, error: resource.error || validationError }}>
      {null}
    </State>
  );
}

export function InvestigationSettings({
  values,
  refreshing = false,
  readError = "",
  reload,
}: {
  values: Row;
  refreshing?: boolean;
  readError?: string;
  reload?: () => void;
}) {
  const { lang, online, notify, changed } = useApp();
  const ar = lang === "ar";
  const writable = useApplicationMutation();
  const canAdd = useApplicationOperation("settings.create");
  const canEdit = useApplicationOperation("settings.manage");
  const canDelete = useApplicationOperation("settings.delete");
  const incoming = values.clinicalMasterData || {};
  const incomingVersion = values._versions?.clinicalMasterData ?? 0;
  const [snapshot, setSnapshot] = useState({
    value: incoming,
    version: incomingVersion,
  });
  const items = list(snapshot.value.investigations);
  const [selectedId, setSelectedId] = useState<string | null>(
    items[0]?.id || null,
  );
  const [draft, setDraft] = useState<InvestigationDraft | null>(null);
  const [filters, setFilters] = useState(allFilters);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Row | null>(null);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [categoryName, setCategoryName] = useState("");
  const [categoryError, setCategoryError] = useState("");
  const [, setError, reportError, inlineError] = useOperationFeedback();
  const submitting = useRef(false);
  const firstInput = useRef<HTMLInputElement>(null);
  const returnSelection = useRef(selectedId);
  const selected = items.find((item) => item.id === selectedId);
  const current = draft || (selected ? investigationDraft(selected) : null);
  const visible = filteredInvestigations(snapshot.value, filters);
  const lock = useDataLock(
    selected && !draft?.isNew
      ? {
          applicationId: "investigations",
          resourceType: "setting-item",
          resourceId: "clinicalMasterData",
          itemKey: `investigations/${encodeURIComponent(selected.id)}`,
        }
      : null,
  );
  const stale = conflict || incomingVersion > snapshot.version;
  const blocked =
    busy || !online || !writable || refreshing || !!readError || stale;
  const itemBlocked = blocked || !lock.writable;
  const mayChange = draft?.isNew ? canAdd : canEdit;
  const categories = investigationCategories(
    {
      ...snapshot.value,
      investigationCategories: [
        ...(snapshot.value.investigationCategories || []),
        ...(draft?.newCategories || []),
      ],
    },
    current?.category,
  );
  const name = (item: Row) =>
    item[ar ? "nameAr" : "nameEn"] ||
    item[ar ? "nameEn" : "nameAr"] ||
    (ar ? "فحص جديد" : "New investigation");
  const categoryLabel = (value?: string) =>
    value
      ? investigationCategoryLabel(value, ar)
      : ar
        ? "بدون فئة"
        : "Uncategorized";

  useEffect(() => {
    if (
      incomingVersion > snapshot.version &&
      !draft &&
      !busy &&
      !deleteTarget
    ) {
      setSnapshot({ value: incoming, version: incomingVersion });
      setConflict(false);
      setSelectedId((id) =>
        list(incoming.investigations).some((item) => item.id === id)
          ? id
          : incoming.investigations?.[0]?.id || null,
      );
    }
  }, [incoming, incomingVersion, snapshot.version, draft, busy, deleteTarget]);
  useEffect(() => {
    if (
      !draft &&
      !deleteTarget &&
      !busy &&
      !visible.some((item) => item.id === selectedId)
    )
      setSelectedId(visible[0]?.id || null);
  }, [visible, selectedId, draft, deleteTarget, busy]);
  useEffect(() => {
    if (draft) firstInput.current?.focus();
  }, [!!draft]);

  function cancel() {
    setDraft(null);
    setSelectedId(returnSelection.current);
    setCategoryOpen(false);
    setError("");
  }
  async function loadLatest() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      const latest = await api<Row>("/staff/settings");
      const confirmed = investigationSettingsSnapshot(latest, lang);
      const { value } = confirmed;
      setSnapshot(confirmed);
      setSelectedId(
        list(value.investigations).some(
          (item) => item.id === (selectedId || returnSelection.current),
        )
          ? selectedId || returnSelection.current
          : value.investigations?.[0]?.id || null,
      );
      setDraft(null);
      setDeleteTarget(null);
      setCategoryOpen(false);
      setConflict(false);
      setError("");
      reload?.();
    } catch (failure) {
      reportError(failure);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  async function persist(value: Row, id: string | null, savedRow?: Row) {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await api<Row>(
        "/staff/settings/clinicalMasterData",
        "PUT",
        { version: snapshot.version, value },
      );
      if (
        !Number.isSafeInteger(result?.version) ||
        result.version < snapshot.version ||
        !Array.isArray(result?.value?.investigations)
      ) {
        setConflict(true);
        throw new Error(
          ar
            ? "تعذر تأكيد نتيجة الحفظ. حمّل النسخة الأحدث قبل المحاولة مجددًا."
            : "The save result could not be confirmed. Load the latest version before trying again.",
        );
      }
      setSnapshot({ value: result.value, version: result.version });
      setSelectedId(id);
      if (
        savedRow &&
        !filteredInvestigations({ investigations: [savedRow] }, filters).length
      )
        setFilters(allFilters);
      setDraft(null);
      setDeleteTarget(null);
      setConflict(false);
      notify(
        savedRow
          ? ar
            ? "تم حفظ الفحص"
            : "Investigation saved"
          : ar
            ? "تم حذف الفحص"
            : "Investigation deleted",
      );
      changed();
    } catch (failure) {
      reportError(failure);
      if (
        failure instanceof ApiError &&
        (failure.httpStatus === 409 || failure.code === "conflict")
      ) {
        setConflict(true);
        reload?.();
      }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (
      !draft ||
      !mayChange ||
      itemBlocked ||
      submitting.current ||
      (draft.newCategories.length && !canAdd)
    )
      return;
    try {
      const row = investigationValue(draft, snapshot.value, lang);
      await persist(
        catalogWithInvestigation(snapshot.value, draft, lang),
        row.id,
        row,
      );
    } catch (failure) {
      setError((failure as Error).message);
    }
  }
  async function remove() {
    if (
      !deleteTarget ||
      !canDelete ||
      itemBlocked ||
      draft ||
      submitting.current
    )
      return;
    const index = items.findIndex((item) => item.id === deleteTarget.id);
    const value = catalogWithoutInvestigation(snapshot.value, deleteTarget.id);
    await persist(
      value,
      value.investigations[index]?.id ||
        value.investigations[index - 1]?.id ||
        null,
    );
  }
  function addCategory(event: FormEvent) {
    event.preventDefault();
    if (!draft || !canAdd || itemBlocked || !mayChange) return;
    const value = categoryName.trim();
    if (!value || new TextEncoder().encode(value).length > 200) {
      setCategoryError(
        ar
          ? "أدخل اسم فئة صحيحًا ومختصرًا."
          : "Enter a valid, concise category name.",
      );
      return;
    }
    const existing = categories.find(
      (category) =>
        category.trim().toLocaleLowerCase() === value.toLocaleLowerCase(),
    );
    if (
      !existing &&
      (snapshot.value.investigationCategories?.length || 0) +
        draft.newCategories.length >=
        200
    ) {
      setCategoryError(
        ar
          ? "وصلت قائمة الفئات إلى الحد الأقصى."
          : "The category list has reached its limit.",
      );
      return;
    }
    setDraft({
      ...draft,
      category: existing || value,
      newCategories: existing
        ? draft.newCategories
        : [...draft.newCategories, value],
    });
    setCategoryOpen(false);
  }
  function nameField(key: "nameAr" | "nameEn", label: string) {
    return (
      <label className="field">
        <span>
          {label}
          <RequiredMark />
        </span>
        <input
          ref={key === "nameAr" ? firstInput : undefined}
          aria-label={label}
          dir={key === "nameAr" ? "rtl" : "ltr"}
          lang={key === "nameAr" ? "ar" : "en"}
          maxLength={300}
          placeholder={fieldPlaceholder(label, "text")}
          value={current?.[key] || ""}
          required
          onChange={(event) =>
            setDraft(
              (value) => value && { ...value, [key]: event.target.value },
            )
          }
        />
      </label>
    );
  }

  return (
    <Card className="investigation-settings">
      <AdministrationSummary className="investigation-summary">
        <span>
          {ar ? "إجمالي الفحوص" : "Investigations"}:{" "}
          <strong>{items.length}</strong>
        </span>
        <span>
          {ar ? "المفعّلة" : "Enabled"}:{" "}
          <strong>{items.filter((item) => item.enabled).length}</strong>
        </span>
        <span>
          {ar ? "غير المفعّلة" : "Disabled"}:{" "}
          <strong>{items.filter((item) => !item.enabled).length}</strong>
        </span>
      </AdministrationSummary>
      {(stale || readError) && (
        <div className="callout" role="alert">
          <p>
            {readError ||
              (ar
                ? "تغيرت القائمة أثناء التعديل. حمّل النسخة الأحدث قبل الحفظ."
                : "The catalog changed while editing. Load the latest version before saving.")}
          </p>
          {draft && (
            <p>
              {ar
                ? "تظل بياناتك ظاهرة حتى تختار تحميل النسخة الأحدث، وعندها تُلغى التغييرات غير المحفوظة."
                : "Your entered data stays visible until you load the latest version, which discards unsaved changes."}
            </p>
          )}
          <button type="button" disabled={busy || !online} onClick={loadLatest}>
            {ar ? "تحميل النسخة الأحدث" : "Load latest version"}
          </button>
        </div>
      )}
      {inlineError && (
        <p role="alert" className="error">
          {inlineError}
        </p>
      )}
      <AdministrationEditorLayout
        className="investigation-builder"
        navigation={
          <div className="investigation-sidebar">
            <label className="field">
              <span>{ar ? "البحث في الفحوصات" : "Search investigations"}</span>
              <div className="investigation-search">
                <Search size={18} aria-hidden="true" />
                <input
                  type="search"
                  aria-label={
                    ar ? "البحث في الفحوصات" : "Search investigations"
                  }
                  placeholder={
                    ar
                      ? "الاسم بالعربية أو الإنجليزية أو الفئة"
                      : "Arabic or English name, or category"
                  }
                  value={filters.search}
                  disabled={!!draft || busy || !!deleteTarget}
                  onChange={(event) =>
                    setFilters({ ...filters, search: event.target.value })
                  }
                />
              </div>
            </label>
            <div className="investigation-filters">
              <label className="field">
                <span>{ar ? "تصفية بالفئة" : "Filter by category"}</span>
                <select
                  aria-label={ar ? "تصفية بالفئة" : "Filter by category"}
                  value={filters.category}
                  disabled={!!draft || busy || !!deleteTarget}
                  onChange={(event) =>
                    setFilters({ ...filters, category: event.target.value })
                  }
                >
                  <option value="all">
                    {ar ? "كل الفئات" : "All categories"}
                  </option>
                  <option value="uncategorized">
                    {ar ? "بدون فئة" : "Uncategorized"}
                  </option>
                  {categories.map((value) => (
                    <option key={value} value={`category:${value}`}>
                      {categoryLabel(value)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{ar ? "تصفية بالحالة" : "Filter by status"}</span>
                <select
                  aria-label={ar ? "تصفية بالحالة" : "Filter by status"}
                  value={filters.status}
                  disabled={!!draft || busy || !!deleteTarget}
                  onChange={(event) =>
                    setFilters({
                      ...filters,
                      status: event.target
                        .value as InvestigationFilters["status"],
                    })
                  }
                >
                  <option value="all">
                    {ar ? "كل الحالات" : "All statuses"}
                  </option>
                  <option value="enabled">{ar ? "المفعّلة" : "Enabled"}</option>
                  <option value="disabled">
                    {ar ? "غير المفعّلة" : "Disabled"}
                  </option>
                </select>
              </label>
            </div>
            <button
              className="investigation-add"
              type="button"
              disabled={
                !canAdd ||
                blocked ||
                !!draft ||
                !!deleteTarget ||
                items.length >= 2000
              }
              onClick={() => {
                returnSelection.current = selectedId;
                setDraft(investigationDraft());
                setSelectedId(null);
                setFilters(allFilters);
                setError("");
              }}
            >
              <Plus size={18} aria-hidden="true" />
              {ar ? "إضافة فحص" : "Add investigation"}
            </button>
            <p className="investigation-count muted" role="status">
              {ar ? "المعروض" : "Shown"}: {visible.length} / {items.length}
            </p>
            <nav
              className="investigation-list"
              aria-label={ar ? "قائمة الفحوصات" : "Investigation catalog"}
            >
              {visible.map((item) => (
                <button
                  className="investigation-select"
                  key={item.id}
                  type="button"
                  aria-label={name(item)}
                  aria-pressed={selectedId === item.id}
                  disabled={busy || !!draft || !!deleteTarget}
                  onClick={() => {
                    setSelectedId(item.id);
                    setError("");
                  }}
                >
                  <span className="investigation-list-heading">
                    <strong dir="auto">{name(item)}</strong>
                    <AdministrationStatus
                      tone={item.enabled ? "success" : "neutral"}
                    >
                      {item.enabled
                        ? ar
                          ? "مفعّل"
                          : "Enabled"
                        : ar
                          ? "غير مفعّل"
                          : "Disabled"}
                    </AdministrationStatus>
                  </span>
                  <span
                    className="investigation-alternate-name"
                    dir={ar ? "ltr" : "rtl"}
                  >
                    {item[ar ? "nameEn" : "nameAr"] || ""}
                  </span>
                  <span className="investigation-category-label" dir="auto">
                    {categoryLabel(item.category)}
                  </span>
                </button>
              ))}
              {!visible.length && (
                <div className="empty" data-empty-state="true">
                  <p>
                    {items.length
                      ? ar
                        ? "لا توجد فحوص مطابقة للبحث والتصفية."
                        : "No investigations match your search and filters."
                      : ar
                        ? "أضف أول فحص لبدء إعداد القائمة."
                        : "Add your first investigation to start the catalog."}
                  </p>
                  {items.length > 0 && (
                    <button
                      type="button"
                      disabled={busy || !!draft}
                      onClick={() => setFilters(allFilters)}
                    >
                      {ar ? "مسح البحث والتصفية" : "Clear search and filters"}
                    </button>
                  )}
                </div>
              )}
            </nav>
            {draft && (
              <p className="muted">
                {ar
                  ? "احفظ التعديل أو ألغِه لاختيار فحص آخر."
                  : "Save or cancel to select another investigation."}
              </p>
            )}
          </div>
        }
      >
        {current ? (
          <Card className="investigation-details">
            <header className="investigation-detail-heading">
              <h3 dir="auto">
                {draft?.isNew
                  ? ar
                    ? "فحص جديد"
                    : "New investigation"
                  : selected
                    ? name(selected)
                    : ""}
              </h3>
              <AdministrationStatus tone={draft ? "warning" : "neutral"}>
                {draft
                  ? ar
                    ? "تغييرات غير محفوظة"
                    : "Unsaved changes"
                  : ar
                    ? "بيانات محفوظة"
                    : "Saved details"}
              </AdministrationStatus>
            </header>
            <form
              aria-label={ar ? "بيانات الفحص" : "Investigation details"}
              onSubmit={save}
            >
              <fieldset
                className="investigation-fields"
                disabled={!draft || itemBlocked || !mayChange}
              >
                <div className="investigation-field-grid">
                  {nameField(
                    "nameAr",
                    ar ? "اسم الفحص بالعربية" : "Arabic investigation name",
                  )}
                  {nameField(
                    "nameEn",
                    ar ? "اسم الفحص بالإنجليزية" : "English investigation name",
                  )}
                  <div className="field wide">
                    <label htmlFor="investigation-category">
                      {ar ? "الفئة" : "Category"}
                    </label>
                    <div className="investigation-category-control">
                      <select
                        id="investigation-category"
                        aria-label={ar ? "الفئة" : "Category"}
                        value={current.category}
                        onChange={(event) =>
                          setDraft(
                            (value) =>
                              value && {
                                ...value,
                                category: event.target.value,
                              },
                          )
                        }
                      >
                        <option value="">
                          {ar ? "بدون فئة" : "Uncategorized"}
                        </option>
                        {categories.map((value) => (
                          <option key={value} value={value}>
                            {categoryLabel(value)}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!canAdd}
                        onClick={() => {
                          setCategoryName("");
                          setCategoryError("");
                          setCategoryOpen(true);
                        }}
                      >
                        {ar ? "إضافة فئة" : "Add category"}
                      </button>
                    </div>
                  </div>
                  {current.category === "other" && (
                    <label className="field wide">
                      <span>{ar ? "اسم الفئة" : "Category name"}</span>
                      <input
                        aria-label={ar ? "اسم الفئة" : "Category name"}
                        dir="auto"
                        maxLength={200}
                        placeholder={fieldPlaceholder(
                          ar ? "اسم الفئة" : "Category name",
                          "text",
                        )}
                        value={current.otherCategory}
                        onChange={(event) =>
                          setDraft(
                            (value) =>
                              value && {
                                ...value,
                                otherCategory: event.target.value,
                              },
                          )
                        }
                      />
                    </label>
                  )}
                </div>
                <div className="investigation-toggles">
                  <label className="check system-toggle">
                    <input
                      type="checkbox"
                      checked={current.enabled}
                      onChange={(event) =>
                        setDraft(
                          (value) =>
                            value && {
                              ...value,
                              enabled: event.target.checked,
                            },
                        )
                      }
                    />
                    <span>{ar ? "مفعّل" : "Enabled"}</span>
                  </label>
                </div>
              </fieldset>
              <div className="investigation-actions">
                {draft ? (
                  <>
                    <ActionButton
                      key="save"
                      action="save"
                      type="submit"
                      disabled={
                        itemBlocked ||
                        !mayChange ||
                        (!!draft.newCategories.length && !canAdd)
                      }
                      busy={busy}
                    >
                      {ar ? "حفظ" : "Save"}
                    </ActionButton>
                    <ActionButton
                      key="cancel"
                      action="cancel"
                      type="button"
                      disabled={busy}
                      onClick={cancel}
                    >
                      {ar ? "إلغاء" : "Cancel"}
                    </ActionButton>
                  </>
                ) : (
                  <>
                    <ActionButton
                      key="edit"
                      action="edit"
                      type="button"
                      disabled={!canEdit || itemBlocked}
                      onClick={() => {
                        if (selected && canEdit && !itemBlocked) {
                          returnSelection.current = selectedId;
                          setDraft(investigationDraft(selected));
                          setError("");
                        }
                      }}
                    >
                      {ar ? "تعديل" : "Edit"}
                    </ActionButton>
                    {canDelete && (
                      <ActionButton
                        action="delete"
                        type="button"
                        disabled={itemBlocked}
                        onClick={() => setDeleteTarget(selected || null)}
                      >
                        {ar ? "حذف" : "Delete"}
                      </ActionButton>
                    )}
                    {lock.state?.closed && (
                      <DataLockControl
                        lock={lock}
                        scopeLabel={selected ? name(selected) : undefined}
                      />
                    )}
                  </>
                )}
              </div>
            </form>
          </Card>
        ) : (
          <div
            className="empty investigation-no-selection"
            data-empty-state="true"
          >
            {ar
              ? "اختر فحصًا لعرض بياناته أو أضف فحصًا جديدًا."
              : "Select an investigation to view its details, or add a new one."}
          </div>
        )}
      </AdministrationEditorLayout>
      <div className="investigation-setting-controls">
        <FormActionControls editing={!!draft} saved={snapshot.version > 0} />
      </div>
      {categoryOpen && (
        <Modal
          title={ar ? "إضافة فئة" : "Add category"}
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={() => {
            if (!busy) setCategoryOpen(false);
          }}
        >
          <form onSubmit={addCategory} className="form-grid">
            <label className="field wide">
              <span>
                {ar ? "اسم الفئة" : "Category name"}
                <RequiredMark />
              </span>
              <input
                aria-label={ar ? "اسم الفئة" : "Category name"}
                dir="auto"
                placeholder={fieldPlaceholder(
                  ar ? "اسم الفئة" : "Category name",
                  "text",
                )}
                value={categoryName}
                maxLength={200}
                required
                autoFocus
                onChange={(event) => setCategoryName(event.target.value)}
              />
            </label>
            <p className="muted wide">
              {ar
                ? "تُحفظ الفئة الجديدة عند حفظ الفحص."
                : "The new category is saved with the investigation."}
            </p>
            {categoryError && (
              <p role="alert" className="error wide">
                {categoryError}
              </p>
            )}
            <div className="form-actions">
              <ActionButton
                action="confirm"
                type="submit"
                disabled={!canAdd || itemBlocked}
              >
                {ar ? "إضافة" : "Add"}
              </ActionButton>
              <ActionButton
                action="cancel"
                type="button"
                onClick={() => setCategoryOpen(false)}
              >
                {ar ? "إلغاء" : "Cancel"}
              </ActionButton>
            </div>
          </form>
        </Modal>
      )}
      {deleteTarget && (
        <Modal
          title={ar ? "حذف الفحص" : "Delete investigation"}
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={() => {
            if (!busy) setDeleteTarget(null);
          }}
        >
          <p>
            {ar
              ? "هل تريد حذف هذا الفحص من القائمة؟"
              : "Delete this investigation from the catalog?"}
          </p>
          <p>
            <strong dir="auto">{name(deleteTarget)}</strong>
          </p>
          <p className="muted">
            {ar
              ? "تبقى الفحوص والنتائج المسجلة في الزيارات السابقة محفوظة."
              : "Previously recorded visit requests and results remain saved."}
          </p>
          <div className="form-actions">
            <ActionButton
              action="delete"
              type="button"
              disabled={itemBlocked || !canDelete}
              busy={busy}
              onClick={remove}
            >
              {ar ? "حذف" : "Delete"}
            </ActionButton>
            <ActionButton
              action="cancel"
              type="button"
              disabled={busy}
              onClick={() => setDeleteTarget(null)}
            >
              {ar ? "إلغاء" : "Cancel"}
            </ActionButton>
          </div>
        </Modal>
      )}
    </Card>
  );
}

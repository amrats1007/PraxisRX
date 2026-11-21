import { useEffect, useRef, useState, type FormEvent } from "react";
import { CalendarDays, Plus } from "lucide-react";
import { api, ApiError, type Row } from "./api";
import { ActionButton } from "./action-button";
import { toggleStateText } from "./toggle-state-text";
import { ToggleState } from "./toggle-state";
import {
  AdministrationEditorLayout,
  AdministrationSelectionPrompt,
  AdministrationStatus,
  AdministrationToolbar,
} from "./administration-design";
import {
  useApplicationMutation,
  useApplicationOperation,
} from "./application-access";
import { DataLockControl, useDataLock } from "./data-lock";
import { fieldPlaceholder } from "./field-placeholder";
import { FormActionControls } from "./form-action-controls";
import { useListPage } from "./list-page";
import Modal from "./modal";
import { useOperationFeedback } from "./operation-feedback";
import { ReceptionPagination } from "./reception-pagination";
import { RequiredMark } from "./required-mark";
import { Card, Rows, useApp } from "./ui";
import {
  scheduleWithoutVisitType,
  scheduleWithVisitType,
  visitTypeDraft,
  visitTypeValue,
  type VisitTypeDraft,
} from "./visit-type-settings-model";
import "./visit-type-settings.css";

export function VisitTypeSettings({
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
  const { lang, online, changed, notify } = useApp();
  const ar = lang === "ar";
  const writable = useApplicationMutation();
  const canAdd = useApplicationOperation("settings.create");
  const canEdit = useApplicationOperation("settings.manage");
  const canDelete = useApplicationOperation("settings.delete");
  const incoming = values.schedule || {};
  const incomingVersion = values._versions?.schedule || 0;
  const [snapshot, setSnapshot] = useState({
    value: incoming,
    version: incomingVersion,
  });
  const types: Row[] = snapshot.value.visitTypes || [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<VisitTypeDraft | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Row | null>(null);
  const [, setError, reportError, inlineError] = useOperationFeedback();
  const submitting = useRef(false);
  const firstInput = useRef<HTMLInputElement>(null);
  const returnSelection = useRef<string | null>(selectedId);
  const selected = types.find((type) => type.id === selectedId);
  const lock = useDataLock(
    selected && !draft?.isNew
      ? {
          applicationId: "visit-types",
          resourceType: "setting-item",
          resourceId: "schedule",
          itemKey: `visitTypes/${selected.id}`,
        }
      : null,
  );
  const stale = conflict || incomingVersion > snapshot.version;
  const blocked =
    busy || !online || !writable || refreshing || !!readError || stale;
  const itemBlocked = blocked || !lock.writable;
  const editing = !!draft;
  const mayChange = draft?.isNew ? canAdd : canEdit;
  const current = draft || (selected ? visitTypeDraft(selected) : null);
  const name = (type: Row) =>
    type[ar ? "nameAr" : "nameEn"] ||
    type[ar ? "nameEn" : "nameAr"] ||
    (ar ? "نوع زيارة جديد" : "New Visit Type");
  const query = search.trim().toLocaleLowerCase();
  const visible = types.filter(
    (type) =>
      (!query ||
        [type.nameAr, type.nameEn].some((value) =>
          String(value || "")
            .toLocaleLowerCase()
            .includes(query),
        )) &&
      (filter === "all" || (type.enabled !== false) === (filter === "enabled")),
  );
  const pagination = useListPage(visible, JSON.stringify([query, filter]));
  const selectionDisabled = editing || busy || !!deleteTarget;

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
        (incoming.visitTypes || []).some((type: Row) => type.id === id)
          ? id
          : null,
      );
    }
  }, [incoming, incomingVersion, snapshot.version, draft, busy, deleteTarget]);
  useEffect(() => {
    if (editing) firstInput.current?.focus();
  }, [editing]);

  function cancel() {
    setDraft(null);
    setConflict(false);
    setSelectedId(returnSelection.current);
    setError("");
  }
  async function persist(value: Row, id: string | null, message: string) {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await api<Row>("/staff/settings/schedule", "PUT", {
        version: snapshot.version,
        value,
      });
      setSnapshot({ value: result.value, version: result.version });
      setConflict(false);
      setSelectedId(id);
      setDraft(null);
      setDeleteTarget(null);
      notify(message);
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
    if (!draft || !mayChange || itemBlocked || submitting.current) return;
    try {
      const type = visitTypeValue(draft, lang);
      await persist(
        scheduleWithVisitType(snapshot.value, type),
        type.id,
        ar ? "تم حفظ نوع الزيارة" : "Visit type saved",
      );
    } catch (failure) {
      reportError(failure);
    }
  }
  async function remove() {
    if (
      !deleteTarget ||
      !canDelete ||
      itemBlocked ||
      editing ||
      submitting.current
    )
      return;
    const value = scheduleWithoutVisitType(snapshot.value, deleteTarget.id);
    const index = types.findIndex((type) => type.id === deleteTarget.id);
    const next =
      value.visitTypes[index]?.id || value.visitTypes[index - 1]?.id || null;
    await persist(
      value,
      next,
      ar ? "تم حذف نوع الزيارة" : "Visit type deleted",
    );
  }
  function field(
    key: "nameAr" | "nameEn" | "durationMinutes" | "price" | "urgentPrice",
    label: string,
  ) {
    const numeric = !["nameAr", "nameEn"].includes(key);
    const duration = key === "durationMinutes";
    return (
      <label className={`field${duration ? " wide" : ""}`}>
        <span>
          {label}
          <RequiredMark />
        </span>
        <input
          ref={key === "nameAr" ? firstInput : undefined}
          aria-label={label}
          value={current?.[key] ?? ""}
          placeholder={fieldPlaceholder(label, numeric ? "number" : "text")}
          type={numeric ? "number" : "text"}
          dir={key === "nameAr" ? "rtl" : "ltr"}
          lang={key === "nameAr" ? "ar" : key === "nameEn" ? "en" : undefined}
          min={numeric ? (duration ? 5 : 0) : undefined}
          max={duration ? 240 : undefined}
          step={numeric ? (duration ? "1" : "0.01") : undefined}
          maxLength={numeric ? undefined : 250}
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
    <div className="visit-type-settings">
      {(stale || readError) && (
        <div className="callout" role="alert">
          <p>
            {readError ||
              (ar
                ? "تغيرت الإعدادات أثناء التعديل. حمّل النسخة الأحدث قبل الحفظ."
                : "Settings changed while editing. Load the latest version before saving.")}
          </p>
          <button
            type="button"
            disabled={busy || refreshing}
            onClick={() => {
              if (readError) reload?.();
              else if (stale) {
                setSnapshot({ value: incoming, version: incomingVersion });
                setConflict(false);
                setDraft(null);
                setDeleteTarget(null);
                setError("");
                setSelectedId(
                  (incoming.visitTypes || []).some(
                    (type: Row) => type.id === selectedId,
                  )
                    ? selectedId
                    : null,
                );
              } else reload?.();
            }}
          >
            {stale && !readError
              ? ar
                ? "تحميل النسخة الأحدث وإلغاء التعديل"
                : "Load Latest and Discard Edits"
              : ar
                ? "إعادة المحاولة"
                : "Retry"}
          </button>
        </div>
      )}
      {inlineError && (
        <p className="callout" role="alert">
          {inlineError}
        </p>
      )}
      <AdministrationEditorLayout
        compact
        navigation={
          <Card className="visit-type-sidebar">
            <AdministrationToolbar>
              <label className="field">
                <span>{ar ? "بحث أنواع الزيارات" : "Find Visit Types"}</span>
                <input
                  type="search"
                  aria-label={
                    ar ? "البحث في أنواع الزيارات" : "Search Visit Types"
                  }
                  placeholder={
                    ar ? "ابحث عن نوع زيارة…" : "Search visit types…"
                  }
                  value={search}
                  disabled={selectionDisabled}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </label>
              <label className="field">
                <span>{ar ? "الحالة" : "Status"}</span>
                <select
                  aria-label={ar ? "عرض الأنواع" : "Show Types"}
                  value={filter}
                  disabled={selectionDisabled}
                  onChange={(event) => setFilter(event.target.value)}
                >
                  <option value="all">{ar ? "كل الأنواع" : "All Types"}</option>
                  <option value="enabled">{ar ? "الفعّالة" : "Enabled"}</option>
                  <option value="disabled">
                    {ar ? "غير الفعّالة" : "Disabled"}
                  </option>
                </select>
              </label>
            </AdministrationToolbar>
            <button
              className="visit-type-add"
              type="button"
              disabled={!canAdd || blocked || selectionDisabled}
              onClick={() => {
                returnSelection.current = selectedId;
                setDraft(visitTypeDraft());
                setSelectedId(null);
                setError("");
              }}
            >
              <Plus size={18} aria-hidden="true" />
              {ar ? "إضافة نوع زيارة" : "Add Visit Type"}
            </button>
            <Rows
              rows={pagination.rows}
              columns={[
                {
                  key: "name",
                  title: ar ? "نوع الزيارة" : "Visit Type",
                  render: (type) => <strong dir="auto">{name(type)}</strong>,
                },
                {
                  key: "enabled",
                  title: ar ? "الحالة" : "Status",
                  render: (type) => (
                    <AdministrationStatus
                      tone={type.enabled !== false ? "success" : "neutral"}
                    >
                      {toggleStateText(ar, type.enabled !== false)}
                    </AdministrationStatus>
                  ),
                },
              ]}
              emptyContext={types.length ? "visitTypeSearch" : "visitTypes"}
              rowLabel={name}
              rowSelectClassName="visit-type-select"
              scrollLabel={ar ? "أنواع الزيارات" : "Visit Types"}
              selectedId={selectedId ?? ""}
              selectionDisabled={selectionDisabled}
              onSelect={(type) => {
                setSelectedId(type.id);
                setError("");
              }}
            />
            {pagination.paginated && (
              <ReceptionPagination
                {...pagination}
                loading={selectionDisabled}
              />
            )}
          </Card>
        }
      >
        <Card
          className="visit-type-details"
          title={ar ? "تفاصيل نوع الزيارة" : "Visit Type Details"}
        >
          {current ? (
            <form onSubmit={save}>
              <fieldset
                className="visit-type-fields"
                disabled={!editing || itemBlocked || !mayChange}
              >
                <div className="visit-type-field-grid">
                  {field(
                    "nameAr",
                    ar
                      ? "اسم نوع الزيارة بالعربية"
                      : "Visit Type Name in Arabic",
                  )}
                  {field(
                    "nameEn",
                    ar
                      ? "اسم نوع الزيارة بالإنجليزية"
                      : "Visit Type Name in English",
                  )}
                  {field(
                    "durationMinutes",
                    ar
                      ? "مدة الزيارة العادية والعاجلة (بالدقائق)"
                      : "Normal and Urgent Visit Duration (Minutes)",
                  )}
                  {field(
                    "price",
                    ar ? "أجر الزيارة (بالجنيه)" : "Visit Fee (EGP)",
                  )}
                  {field(
                    "urgentPrice",
                    ar
                      ? "أجر الزيارة العاجلة (بالجنيه)"
                      : "Urgent Visit Fee (EGP)",
                  )}
                </div>
                <div className="visit-type-toggles">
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
                    <ToggleState ar={ar} enabled={current.enabled} />
                  </label>
                  <label className="check system-toggle">
                    <input
                      type="checkbox"
                      checked={current.doctorFollowup}
                      onChange={(event) =>
                        setDraft(
                          (value) =>
                            value && {
                              ...value,
                              doctorFollowup: event.target.checked,
                            },
                        )
                      }
                    />
                    {ar
                      ? "متاح لمتابعة الطبيب"
                      : "Available for Doctor Follow-Up"}
                  </label>
                </div>
              </fieldset>
              <div className="visit-type-actions">
                {editing ? (
                  <>
                    <ActionButton
                      key="save"
                      action="save"
                      type="submit"
                      disabled={itemBlocked || !mayChange}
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
                        if (!selected || !canEdit || itemBlocked) return;
                        returnSelection.current = selectedId;
                        setDraft(visitTypeDraft(selected));
                        setError("");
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
          ) : (
            <AdministrationSelectionPrompt
              icon={CalendarDays}
              title={ar ? "اختر نوع زيارة" : "Select a Visit Type"}
            >
              {ar
                ? "اختر نوعًا من القائمة لعرض مدته وأسعاره وإعداداته."
                : "Choose a visit type from the list to view its duration, fees, and settings."}
            </AdministrationSelectionPrompt>
          )}
        </Card>
      </AdministrationEditorLayout>
      <div className="visit-type-setting-controls">
        <FormActionControls editing={editing} saved={snapshot.version > 0} />
      </div>
      {deleteTarget && (
        <Modal
          title={ar ? "حذف نوع الزيارة" : "Delete Visit Type"}
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={() => {
            if (!busy) setDeleteTarget(null);
          }}
          footer={
            <>
              <ActionButton
                action="cancel"
                type="button"
                disabled={busy}
                onClick={() => setDeleteTarget(null)}
              >
                {ar ? "إلغاء" : "Cancel"}
              </ActionButton>
              <ActionButton
                action="delete"
                type="button"
                disabled={!canDelete || itemBlocked}
                busy={busy}
                onClick={remove}
              >
                {ar ? "حذف" : "Delete"}
              </ActionButton>
            </>
          }
        >
          <p>
            {ar ? "هل تريد حذف" : "Delete"}{" "}
            <strong dir="auto">{name(deleteTarget)}</strong>
            {ar ? "؟" : "?"}
          </p>
          <p className="muted">
            {ar
              ? "ستُحذف إعدادات حدود الحجز المرتبطة بهذا النوع أيضاً."
              : "Booking-limit entries linked to this type will also be removed."}
          </p>
        </Modal>
      )}
    </div>
  );
}

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { api, ApiError, type Row } from "../shared/api";
import { useApplicationOperation } from "../access/application-access";
import { ToggleState } from "../shared/toggle-state";
import {
  AdministrationSection,
  AdministrationStatus,
  AdministrationSummary,
} from "../administration/administration-design";
import { Card, CommandForm, useApp } from "../shared/ui";
import { RequiredMark } from "../shared/required-mark";
import { fieldPlaceholder } from "../shared/field-placeholder";
import {
  defaultPaymentMethods,
  type PaymentMethods,
  type PaymentSubmethod,
} from "./payment-methods-model";
import "./payment-methods-settings.css";

export function PaymentMethodsSettings({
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
  const { lang } = useApp(),
    ar = lang === "ar";
  const incoming = (values.paymentMethods ||
    defaultPaymentMethods()) as PaymentMethods;
  const incomingVersion = values._versions?.paymentMethods ?? 0;
  const [snapshot, setSnapshot] = useState({
    value: incoming,
    version: incomingVersion,
  });
  const [draft, setDraft] = useState<PaymentMethods>(() =>
    structuredClone(incoming),
  );
  const [conflict, setConflict] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(snapshot.value);
  const stale = incomingVersion > snapshot.version && dirty;
  useEffect(() => {
    if (incomingVersion > snapshot.version && !dirty && !conflict) {
      setSnapshot({ value: incoming, version: incomingVersion });
      setDraft(structuredClone(incoming));
    }
  }, [incomingVersion, snapshot.version, dirty, incoming, conflict]);
  const canAdd = useApplicationOperation("settings.create"),
    canEdit = useApplicationOperation("settings.manage"),
    canDelete = useApplicationOperation("settings.delete");
  const canSave =
    snapshot.version === 0 ? canAdd : canAdd || canEdit || canDelete;
  const total = draft.methods.reduce(
    (count, method) => count + 1 + method.children.length,
    0,
  );
  const existing = (id: string) =>
    snapshot.version > 0 &&
    snapshot.value.methods.some(
      (method) =>
        method.id === id || method.children.some((child) => child.id === id),
    );
  const editable = (id: string) => canEdit || (!existing(id) && canAdd);
  const removable = (id: string) => (existing(id) ? canDelete : canAdd);
  const update = (id: string, patch: Partial<PaymentSubmethod>) =>
    setDraft((current) => ({
      methods: current.methods.map((method) =>
        method.id === id
          ? { ...method, ...patch }
          : {
              ...method,
              children: method.children.map((child) =>
                child.id === id ? { ...child, ...patch } : child,
              ),
            },
      ),
    }));
  const remove = (id: string) =>
    setDraft((current) => ({
      methods: current.methods
        .filter((method) => method.id !== id)
        .map((method) => ({
          ...method,
          children: method.children.filter((child) => child.id !== id),
        })),
    }));
  const move = (index: number, offset: number, parentId?: string) =>
    setDraft((current) => {
      const reorder = <T,>(items: T[]) => {
        const result = [...items];
        [result[index], result[index + offset]] = [
          result[index + offset],
          result[index],
        ];
        return result;
      };
      return {
        methods: parentId
          ? current.methods.map((method) =>
              method.id === parentId
                ? { ...method, children: reorder(method.children) }
                : method,
            )
          : reorder(current.methods),
      };
    });
  const newEntry = () => ({
    id: `method-${crypto.randomUUID()}`,
    nameAr: "",
    nameEn: "",
    enabled: true,
  });
  function fields(
    entry: PaymentSubmethod,
    index: number,
    count: number,
    parentId?: string,
  ) {
    return (
      <>
        <span className="payment-method-position" aria-hidden="true">
          {index + 1}
        </span>
        {(["nameAr", "nameEn"] as const).map((key) => {
          const label =
            key === "nameAr"
              ? ar
                ? "الاسم بالعربية"
                : "Arabic Name"
              : ar
                ? "الاسم بالإنجليزية"
                : "English Name";
          return (
            <label className="field" key={key}>
              <span>
                {label}
                <RequiredMark />
              </span>
              <input
                aria-label={label}
                placeholder={fieldPlaceholder(label, "text")}
                dir={key === "nameAr" ? "rtl" : "ltr"}
                required
                maxLength={100}
                value={entry[key]}
                disabled={!editable(entry.id)}
                onChange={(event) =>
                  update(entry.id, { [key]: event.target.value })
                }
              />
            </label>
          );
        })}
        <label className="check system-toggle">
          <input
            type="checkbox"
            checked={entry.enabled}
            disabled={!editable(entry.id)}
            onChange={(event) =>
              update(entry.id, { enabled: event.target.checked })
            }
          />
          <ToggleState ar={ar} enabled={entry.enabled} />
        </label>
        <div className="payment-method-actions">
          <button
            type="button"
            aria-label={ar ? "نقل لأعلى" : "Move Up"}
            disabled={!canEdit || index === 0}
            onClick={() => move(index, -1, parentId)}
          >
            <ArrowUp size={17} />
          </button>
          <button
            type="button"
            aria-label={ar ? "نقل لأسفل" : "Move Down"}
            disabled={!canEdit || index === count - 1}
            onClick={() => move(index, 1, parentId)}
          >
            <ArrowDown size={17} />
          </button>
          <button
            type="button"
            data-action="delete"
            aria-label={
              parentId
                ? ar
                  ? "حذف الطريقة الفرعية"
                  : "Delete Submethod"
                : ar
                  ? "حذف طريقة الدفع"
                  : "Delete Method"
            }
            disabled={
              !removable(entry.id) ||
              (!parentId &&
                draft.methods
                  .find((method) => method.id === entry.id)
                  ?.children.some((child) => !removable(child.id)))
            }
            onClick={() => remove(entry.id)}
          >
            <Trash2 size={17} />
          </button>
        </div>
      </>
    );
  }
  return (
    <Card
      className="payment-methods-settings"
      title={ar ? "طرق الدفع" : "Payment Methods"}
    >
      <AdministrationSummary>
        <AdministrationStatus
          tone={stale || conflict || dirty ? "warning" : "success"}
        >
          {stale || conflict
            ? ar
              ? "توجد نسخة أحدث"
              : "Newer Version Available"
            : dirty
              ? ar
                ? "تغييرات غير محفوظة"
                : "Unsaved Changes"
              : ar
                ? "الإعدادات محفوظة"
                : "Settings Saved"}
        </AdministrationStatus>
        <span>
          {ar ? "الطرق الرئيسية" : "Main Methods"}:{" "}
          <strong>{draft.methods.length}</strong>
        </span>
      </AdministrationSummary>
      {(stale || conflict || readError) && (
        <p role="alert" className="callout">
          {readError ||
            (ar
              ? "تغيرت الإعدادات من جهاز آخر. تعديلاتك محفوظة في المسودة؛ حمّل النسخة الأحدث قبل الحفظ."
              : "Settings changed on another device. Your draft is retained; load the latest version before saving.")}{" "}
          <button
            type="button"
            onClick={() => {
              if (incomingVersion > snapshot.version) {
                setSnapshot({ value: incoming, version: incomingVersion });
                setDraft(structuredClone(incoming));
                setConflict(false);
              } else reload();
            }}
          >
            {ar ? "تحميل النسخة الأحدث" : "Load Latest Version"}
          </button>
        </p>
      )}
      <CommandForm
        editFirst={snapshot.version > 0}
        editKey={`paymentMethods:${snapshot.version}`}
        minimumLevel={2}
        reset={false}
        disabled={!canSave || refreshing || !!readError || stale || conflict}
        onCancel={() => setDraft(structuredClone(snapshot.value))}
        onSubmit={async () => {
          const value: PaymentMethods = {
            methods: draft.methods.map((method) => ({
              ...method,
              nameAr: method.nameAr.trim(),
              nameEn: method.nameEn.trim(),
              children: method.children.map((child) => ({
                ...child,
                nameAr: child.nameAr.trim(),
                nameEn: child.nameEn.trim(),
              })),
            })),
          };
          try {
            const saved = await api<Row>(
              "/staff/settings/paymentMethods",
              "PUT",
              { value, version: snapshot.version },
            );
            setSnapshot({ value: saved.value, version: saved.version });
            setDraft(structuredClone(saved.value));
            setConflict(false);
          } catch (error) {
            if (
              error instanceof ApiError &&
              (error.httpStatus === 409 || error.code === "conflict")
            ) {
              setConflict(true);
              reload();
            }
            throw error;
          }
        }}
      >
        <AdministrationSection
          className="wide payment-methods-list administration-settings-collection"
          title={ar ? "طرق الدفع المتاحة" : "Available Payment Methods"}
          description={
            ar ? (
              <>
                {"أضف الطرق الرئيسية والطرق الفرعية الاختيارية."}
                <br />
                {
                  "تعطيل طريقة يُخفيها من الاختيارات الجديدة ويحتفظ بها في الزيارات السابقة."
                }
                <br />
                {"غير مدفوع خيار ثابت ومتاح دائمًا."}
              </>
            ) : (
              <>
                {"Manage main methods and optional submethods."}
                <br />
                {
                  "Disabled choices remain on existing visits and are hidden from new selections."
                }
                <br />
                {"Unpaid is a fixed choice and is always available."}
              </>
            )
          }
        >
          {draft.methods.map((method, index) => (
            <section
              className="payment-method-entry"
              key={method.id}
              aria-label={`${ar ? "طريقة دفع" : "Payment Method"} ${index + 1}`}
            >
              <div className="payment-method-fields">
                {fields(method, index, draft.methods.length)}
              </div>
              <div className="payment-method-children">
                {method.children.map((child, childIndex) => (
                  <section
                    className="payment-submethod-entry payment-method-fields"
                    key={child.id}
                    aria-label={`${ar ? "طريقة فرعية" : "Submethod"} ${childIndex + 1}`}
                  >
                    {fields(
                      child,
                      childIndex,
                      method.children.length,
                      method.id,
                    )}
                  </section>
                ))}
                <button
                  type="button"
                  className="payment-method-add-child"
                  disabled={!canAdd || total >= 500}
                  onClick={() =>
                    setDraft((current) => ({
                      methods: current.methods.map((item) =>
                        item.id === method.id
                          ? {
                              ...item,
                              children: [...item.children, newEntry()],
                            }
                          : item,
                      ),
                    }))
                  }
                >
                  <Plus size={17} />
                  {ar ? "إضافة طريقة فرعية" : "Add Submethod"}
                </button>
              </div>
            </section>
          ))}
          {!draft.methods.length && (
            <p className="muted">
              {ar ? "لا توجد طرق دفع مضافة." : "No payment methods added."}
            </p>
          )}
        </AdministrationSection>
        <div className="wide">
          <button
            type="button"
            disabled={!canAdd || draft.methods.length >= 100 || total >= 500}
            onClick={() =>
              setDraft((current) => ({
                methods: [...current.methods, { ...newEntry(), children: [] }],
              }))
            }
          >
            <Plus size={17} />
            {ar ? "إضافة طريقة دفع" : "Add Method"}
          </button>
        </div>
      </CommandForm>
    </Card>
  );
}

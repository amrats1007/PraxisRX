import { useRef, useState, type FormEvent } from "react";
import { LoaderCircle, Plus, Save, Trash2 } from "lucide-react";
import { list, type Row } from "./api";
import { FormEditButton, useFormEditMode } from "./form-edit-mode";
import { useApp } from "./ui";
import "./vitals-settings.css";

type Entry = { id: string; field: Row };
const entries = (value: Row): Entry[] =>
  list(value.fields).map((field) => ({
    id: crypto.randomUUID(),
    field: { ...field },
  }));

export function VitalsSettings({
  value,
  version,
  onSave,
}: {
  value: Row;
  version: number;
  onSave: (value: Row) => Promise<unknown>;
}) {
  const { actor, accessRevision, lang, online, notify, changed } = useApp();
  const ar = lang === "ar";
  const [original] = useState(() => entries(value));
  const [rows, setRows] = useState(original);
  const [selectedId, setSelected] = useState(
    original.find((entry) => entry.field.key === "weight")?.id ||
      original[0]?.id,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);
  const edit = useFormEditMode(
    version > 0 || original.length > 0,
    JSON.stringify([actor?.id, accessRevision, version]),
  );
  const disabled = edit.locked || busy || !online;
  const selected = rows.find((entry) => entry.id === selectedId);
  const name = (field: Row) =>
    field[ar ? "nameAr" : "nameEn"] ||
    field[ar ? "nameEn" : "nameAr"] ||
    field.key ||
    (ar ? "قياس جديد" : "New measurement");
  const update = (key: string, next: string | boolean) =>
    setRows((current) =>
      current.map((entry) =>
        entry.id === selectedId
          ? { ...entry, field: { ...entry.field, [key]: next } }
          : entry,
      ),
    );
  const remove = (id: string) => {
    if (disabled) return;
    const remaining = rows.filter((entry) => entry.id !== id);
    setRows(remaining);
    if (id === selectedId) {
      const index = rows.findIndex((entry) => entry.id === id);
      setSelected(remaining[Math.min(index, remaining.length - 1)]?.id);
    }
  };
  const cancel = () => {
    setRows(original);
    setSelected(
      original.some((entry) => entry.id === selectedId)
        ? selectedId
        : original[0]?.id,
    );
    setError("");
    edit.end();
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled || submitting.current) return;
    const incomplete = rows.find((entry) =>
      ["key", "nameAr", "nameEn"].some(
        (key) => !String(entry.field[key] || "").trim(),
      ),
    );
    if (!rows.length || incomplete) {
      if (incomplete) setSelected(incomplete.id);
      setError(
        ar
          ? "أكمل رمز القياس واسمه بالعربية والإنجليزية لكل قياس."
          : "Complete the key, Arabic name and English name for each measurement.",
      );
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      await onSave({ ...value, fields: rows.map((entry) => entry.field) });
      edit.end();
      notify(ar ? "تم حفظ القياسات" : "Measurements saved");
      changed();
    } catch (failure) {
      const message = (failure as Error).message;
      setError(message);
      notify(message, true);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  return (
    <section className="card vitals-settings">
      <form className="vitals-settings-form" onSubmit={submit}>
        <div className="vitals-settings-layout">
          <aside
            className="vitals-settings-list"
            aria-label={ar ? "القياسات الحالية" : "Current measurements"}
          >
            <h2>
              {ar ? "القياسات الحالية" : "Current measurements"}{" "}
              <bdi>({rows.length})</bdi>
            </h2>
            <ul>
              {rows.map((entry) => (
                <li key={entry.id} data-selected={entry.id === selectedId}>
                  <button
                    type="button"
                    className="vitals-settings-option"
                    aria-pressed={entry.id === selectedId}
                    aria-controls="vitals-settings-details"
                    disabled={busy}
                    onClick={() => setSelected(entry.id)}
                  >
                    <span className="vitals-settings-option-copy">
                      <strong dir="auto">{name(entry.field)}</strong>
                      <small dir={ar ? "ltr" : "rtl"}>
                        {entry.field[ar ? "nameEn" : "nameAr"] || "—"}
                      </small>
                    </span>
                    <span
                      className="vitals-settings-requirement"
                      data-required={!!entry.field.required}
                    >
                      {entry.field.required
                        ? ar
                          ? "مطلوب"
                          : "Required"
                        : ar
                          ? "اختياري"
                          : "Optional"}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="vitals-settings-remove"
                    disabled={disabled}
                    aria-label={
                      (ar ? "حذف القياس: " : "Delete measurement: ") +
                      name(entry.field)
                    }
                    onClick={() => remove(entry.id)}
                  >
                    <Trash2 size={18} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="vitals-settings-add"
              disabled={disabled}
              onClick={() => {
                const entry = {
                  id: crypto.randomUUID(),
                  field: { required: false },
                };
                setRows([...rows, entry]);
                setSelected(entry.id);
              }}
            >
              <Plus size={20} aria-hidden="true" />{" "}
              {ar ? "إضافة قياس" : "Add measurement"}
            </button>
          </aside>
          <section
            className="vitals-settings-details"
            id="vitals-settings-details"
            aria-label={ar ? "تفاصيل القياس" : "Measurement details"}
          >
            <header>
              <h2>{ar ? "تفاصيل القياس" : "Measurement details"}</h2>
              {selected && (
                <button
                  type="button"
                  className="vitals-settings-delete"
                  disabled={disabled}
                  onClick={() => remove(selected.id)}
                >
                  <Trash2 size={18} aria-hidden="true" />{" "}
                  {ar ? "حذف القياس" : "Delete measurement"}
                </button>
              )}
            </header>
            {selected ? (
              <fieldset disabled={disabled}>
                {[
                  ["nameAr", ar ? "الاسم بالعربية" : "Arabic name", "rtl"],
                  ["nameEn", ar ? "الاسم بالإنجليزية" : "English name", "ltr"],
                  ["key", ar ? "رمز القياس" : "Measurement key", "ltr"],
                  ["unit", ar ? "الوحدة" : "Unit", "ltr"],
                ].map(([key, label, direction]) => (
                  <label className="field" key={key}>
                    <span>{label}</span>
                    <input
                      name={key}
                      dir={direction}
                      value={selected.field[key] ?? ""}
                      required={key !== "unit"}
                      onChange={(event) => update(key, event.target.value)}
                    />
                  </label>
                ))}
                <div className="vitals-settings-required">
                  <label className="check">
                    <input
                      type="checkbox"
                      name="required"
                      checked={!!selected.field.required}
                      onChange={(event) =>
                        update("required", event.target.checked)
                      }
                    />
                    {ar ? "مطلوب" : "Required"}
                  </label>
                  <p>
                    {ar
                      ? "يجب إدخال هذا القياس عند تسجيل المريض"
                      : "This measurement must be entered when registering the patient"}
                  </p>
                </div>
              </fieldset>
            ) : (
              <p className="vitals-settings-empty">
                {ar
                  ? "أضف قياسًا لعرض تفاصيله"
                  : "Add a measurement to view its details"}
              </p>
            )}
          </section>
        </div>
        {error && (
          <p className="vitals-settings-error" role="alert">
            {error}
          </p>
        )}
        <footer className="form-actions vitals-settings-actions">
          {edit.locked ? (
            <FormEditButton
              lang={lang}
              disabled={busy || !online}
              onClick={edit.begin}
            />
          ) : (
            <>
              <button
                type="submit"
                className="primary"
                disabled={busy || !online}
              >
                {busy ? (
                  <LoaderCircle size={18} className="spin" aria-hidden="true" />
                ) : (
                  <Save size={18} aria-hidden="true" />
                )}
                {ar ? "حفظ" : "Save"}
              </button>
              <button type="button" onClick={cancel} disabled={busy}>
                {ar ? "إلغاء" : "Cancel"}
              </button>
            </>
          )}
        </footer>
      </form>
    </section>
  );
}

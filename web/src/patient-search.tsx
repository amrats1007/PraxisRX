import { useEffect, useId, useRef, useState } from "react";
import { api, type Row } from "./api";
import { useApp } from "./ui";
import { receptionAge, receptionCapabilities } from "./reception-model";
export function usePatientMatches(query: string) {
  const { actor, receptionAccessPending } = useApp();
  const c = receptionCapabilities(actor);
  const [rows, setRows] = useState<Row[]>([]),
    [error, setError] = useState("");
  const generation = useRef(0);
  useEffect(() => {
    const current = ++generation.current,
      controller = new AbortController();
    setRows([]);
    setError("");
    if (!query.trim() || !c.registryRead || receptionAccessPending) return;
    const timer = setTimeout(() => {
      api<Row[]>(
        "/staff/patients?search=" + encodeURIComponent(query.trim()),
        "GET",
        undefined,
        undefined,
        undefined,
        { signal: controller.signal },
      )
        .then((data) => {
          if (current === generation.current && !controller.signal.aborted)
            setRows(data);
        })
        .catch((e) => {
          if (!controller.signal.aborted && current === generation.current)
            setError(e.message);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, c.registryRead, receptionAccessPending]);
  return { rows, error };
}
export function PatientIdentity({ patient }: { patient: Row }) {
  const { lang } = useApp();
  const today = new Date().toISOString().slice(0, 10);
  return (
    <span
      className="patient-match-identity"
      style={{ display: "flex", flexWrap: "wrap", gap: ".5rem" }}
    >
      <strong>{patient.name || patient.patientName}</strong>
      <bdi dir="ltr">
        {patient.canonicalId || patient.canonical_id || patient.id}
      </bdi>
      <span>{receptionAge(patient.dob, today, lang)}</span>
      <bdi dir="ltr">{patient.phone}</bdi>
      <span>{patient.address}</span>
    </span>
  );
}
export function PatientSearch({
  value,
  onSelect,
  onNew,
  label,
  placeholder,
  showNew = true,
  newLabel,
  newAfterSearch = false,
}: {
  value: string;
  onSelect: (patient: Row) => void;
  onNew: () => void;
  label?: string;
  placeholder?: string;
  showNew?: boolean;
  newLabel?: string;
  newAfterSearch?: boolean;
}) {
  const { lang, actor } = useApp(),
    ar = lang === "ar",
    c = receptionCapabilities(actor);
  const [query, setQuery] = useState(value),
    [open, setOpen] = useState(false),
    [active, setActive] = useState(-1);
  const id = useId(),
    matches = usePatientMatches(query);
  useEffect(() => {
    setQuery(value);
  }, [value]);
  const choose = (row: Row) => {
    setOpen(false);
    onSelect(row);
  };
  return (
    <div className="patient-search">
      <label>
        {label || (ar ? "البحث عن الطفل" : "Search child")}
        <input
          role="combobox"
          type="search"
          autoComplete="off"
          placeholder={placeholder}
          value={query}
          disabled={!c.registryRead}
          aria-autocomplete="list"
          aria-controls={id}
          aria-expanded={open && matches.rows.length > 0}
          aria-activedescendant={
            active >= 0 && open ? `${id}-${active}` : undefined
          }
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && open) {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setOpen(true);
              setActive((a) =>
                Math.max(
                  0,
                  Math.min(
                    matches.rows.length - 1,
                    a + (e.key === "ArrowDown" ? 1 : -1),
                  ),
                ),
              );
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (open && matches.rows[active]) choose(matches.rows[active]);
            }
          }}
        />
      </label>
      {matches.error && <p role="alert">{matches.error}</p>}
      {open && (
        <div role="listbox" id={id}>
          {matches.rows.map((row, index) => (
            <button
              type="button"
              role="option"
              id={`${id}-${index}`}
              aria-selected={active === index}
              key={row.id}
              onClick={() => choose(row)}
            >
              <PatientIdentity patient={row} />
            </button>
          ))}
        </div>
      )}
      {c.registryWrite &&
        showNew &&
        (!newAfterSearch || (open && !!query.trim())) && (
          <button type="button" onClick={onNew}>
            {newLabel || (ar ? "طفل جديد" : "New child")}
          </button>
        )}
    </div>
  );
}

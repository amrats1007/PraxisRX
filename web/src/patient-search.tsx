import { numericDate } from "./clinic-date";
import { useEffect, useId, useRef, useState } from "react";
import {
  CalendarDays,
  createLucideIcon,
  Folder,
  IdCard,
  MapPin,
  Phone,
  UserRound,
  UsersRound,
} from "lucide-react";
import "./patient-search.css";
import { RequiredMark } from "./required-mark";
import {
  PatientNationalIdBadge,
  patientNationalId,
} from "./patient-national-id-badge";
import { westernDigits } from "./i18n";
import { PatientName } from "./patient-name";
import { api, list, parse, type Row } from "./api";
import { day, useApp } from "./ui";
import { fieldPlaceholder } from "./field-placeholder";
import {
  receptionAge,
  receptionCapabilities,
  receptionPatientReference,
} from "./reception-model";
export function usePatientMatches(query: string, maxResults?: number) {
  const { actor, receptionAccessPending, epochs } = useApp();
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
        "/staff/patients?search=" +
          encodeURIComponent(query.trim()) +
          (maxResults === undefined ? "" : "&limit=" + maxResults),
        "GET",
        undefined,
        undefined,
        undefined,
        { signal: controller.signal },
      )
        .then((data) => {
          if (current === generation.current && !controller.signal.aborted)
            setRows(
              maxResults === undefined ? data : data.slice(0, maxResults),
            );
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
  }, [
    query,
    maxResults,
    c.registryRead,
    receptionAccessPending,
    epochs.patients,
  ]);
  return { rows, error };
}
export function PatientIdentity({ patient }: { patient: Row }) {
  const { lang } = useApp();
  const today = day();
  return (
    <span
      className="patient-match-identity"
      style={{ display: "flex", flexWrap: "wrap", gap: ".5rem" }}
    >
      <strong>
        <PatientName>{patient.name || patient.patientName}</PatientName>
      </strong>
      <bdi dir="ltr">{receptionPatientReference(patient)}</bdi>
      <PatientNationalIdBadge patient={patient} />
      <span>
        {patient.dobEstimated ? "≈ " : ""}
        {receptionAge(patient.dob, today, lang)}
      </span>
      <bdi dir="ltr">{westernDigits(patient.phone)}</bdi>
      <span>{patient.address}</span>
    </span>
  );
}
const MaleIcon = createLucideIcon("Mars", [
  ["circle", { cx: "10", cy: "14", r: "6", key: "circle" }],
  ["path", { d: "m14.5 9.5 6-6M15 3h6v6", key: "arrow" }],
]);
const FemaleIcon = createLucideIcon("Venus", [
  ["circle", { cx: "12", cy: "8", r: "5", key: "circle" }],
  ["path", { d: "M12 13v8m-3-3h6", key: "cross" }],
]);
export function PatientSearchResult({ patient }: { patient: Row }) {
  const { lang, t } = useApp();
  const ar = lang === "ar";
  const gender =
    patient.gender === "male" || patient.gender === "female"
      ? patient.gender
      : "unknown";
  const GenderIcon =
    gender === "male" ? MaleIcon : gender === "female" ? FemaleIcon : UserRound;
  const dob = typeof patient.dob === "string" ? patient.dob : "";
  const parsedDob = /^\d{4}-\d{2}-\d{2}$/.test(dob)
    ? new Date(dob + "T00:00:00Z")
    : null;
  const birthDate =
    parsedDob &&
    !isNaN(parsedDob.getTime()) &&
    parsedDob.toISOString().slice(0, 10) === dob &&
    dob <= day()
      ? (patient.dobEstimated ? "≈ " : "") + numericDate(dob, lang)
      : "";
  const contacts = list(parse(patient.contacts))
    .filter(
      (contact) =>
        contact && typeof contact === "object" && !Array.isArray(contact),
    )
    .map((contact) => ({
      name: typeof contact.name === "string" ? contact.name.trim() : "",
      relationship:
        typeof contact.relationship === "string"
          ? contact.relationship.trim()
          : "",
      phone:
        typeof contact.phone === "string"
          ? westernDigits(contact.phone).trim()
          : "",
      address:
        typeof contact.address === "string" ? contact.address.trim() : "",
    }))
    .filter((contact) => Object.values(contact).some(Boolean));
  const details = [
    {
      field: "file",
      label: ar ? "الملف" : "File Number",
      value: receptionPatientReference(patient),
      Icon: Folder,
    },
    {
      field: "nationalId",
      label: ar ? "الرقم القومى" : "National ID",
      value: patientNationalId(patient),
      Icon: IdCard,
    },
    {
      field: "age",
      label: ar ? "العمر" : "Age",
      value:
        (patient.dobEstimated ? "≈ " : "") +
        receptionAge(patient.dob, day(), lang),
      Icon: CalendarDays,
    },
    {
      field: "dob",
      label: ar ? "تاريخ الميلاد" : "Date of Birth",
      value: birthDate,
      Icon: CalendarDays,
    },
    {
      field: "gender",
      label: ar ? "النوع" : "Gender",
      value:
        patient.gender === "male" ||
        patient.gender === "female" ||
        patient.gender === "unknown"
          ? t(patient.gender)
          : ar
            ? "غير مسجل"
            : "Not Recorded",
      Icon: GenderIcon,
    },
    {
      field: "phone",
      label: ar ? "الهاتف" : "Phone",
      value: westernDigits(patient.phone).trim(),
      Icon: Phone,
    },
    {
      field: "address",
      label: ar ? "العنوان" : "Address",
      value: String(patient.address ?? "").trim(),
      Icon: MapPin,
    },
  ].filter(({ value }) => value);
  return (
    <span className="patient-search-result">
      <span className="patient-search-result-body">
        <strong className="patient-search-result-name">
          <PatientName>{patient.name || patient.patientName}</PatientName>
        </strong>
        <span className="patient-search-result-meta">
          {details.map(({ field, label, value, Icon }) =>
            field === "nationalId" ? (
              <PatientNationalIdBadge key={field} patient={patient} />
            ) : (
              <span
                className="patient-search-result-detail"
                data-field={field}
                key={field}
                data-tooltip={`${label}: ${value}`}
                aria-description={`${label}: ${value}`}
              >
                <Icon size={13} aria-hidden="true" />
                <bdi
                  dir={
                    field === "dob"
                      ? ar
                        ? "rtl"
                        : "ltr"
                      : field === "file" || field === "phone"
                        ? "ltr"
                        : "auto"
                  }
                >
                  {value}
                </bdi>
              </span>
            ),
          )}
        </span>
        {contacts.length > 0 && (
          <span className="patient-search-result-contacts">
            <span className="patient-search-result-contacts-label">
              <UsersRound size={13} aria-hidden="true" />
              {ar ? "جهات الاتصال" : "Contact Persons"}
            </span>
            {contacts.map((contact, index) => (
              <span className="patient-search-result-contact" key={index}>
                {contact.name && (
                  <bdi className="patient-search-contact-name" dir="auto">
                    {contact.name}
                  </bdi>
                )}
                {contact.relationship && (
                  <bdi
                    className="patient-search-contact-relationship"
                    dir="auto"
                  >
                    {contact.relationship}
                  </bdi>
                )}
                {contact.phone && (
                  <span className="patient-search-contact-detail">
                    <Phone size={12} aria-hidden="true" />
                    <bdi dir="ltr">{contact.phone}</bdi>
                  </span>
                )}
                {contact.address && (
                  <span className="patient-search-contact-detail">
                    <MapPin size={12} aria-hidden="true" />
                    <bdi dir="auto">{contact.address}</bdi>
                  </span>
                )}
              </span>
            ))}
          </span>
        )}
      </span>
    </span>
  );
}
export function PatientSearch({
  value,
  onSelect,
  onNew,
  label,
  placeholder,
  maxResults,
  resultPresentation,
  fieldPresentation,
  showNew = true,
  newLabel,
  newAfterSearch = false,
  required = false,
  onClear,
}: {
  value: string;
  onSelect: (patient: Row) => void;
  onNew: () => void;
  label?: string;
  placeholder?: string;
  maxResults?: number;
  resultPresentation?: "reception";
  fieldPresentation?: "reception";
  showNew?: boolean;
  newLabel?: string;
  newAfterSearch?: boolean;
  /** Marks the field required (asterisk and aria-required). */
  required?: boolean;
  /** Called when the field is emptied (typing it away or its clear button). */
  onClear?: () => void;
}) {
  const { lang, actor, receptionAccessPending } = useApp(),
    ar = lang === "ar",
    c = receptionCapabilities(actor);
  const [query, setQuery] = useState(value),
    [open, setOpen] = useState(false),
    [active, setActive] = useState(-1);
  // Focus from a mouse press waits for the click to open the results, so a
  // press on the field's clear button never flashes the list open.
  const pointerFocus = useRef(false);
  const id = useId(),
    matches = usePatientMatches(query, maxResults);
  const container = useRef<HTMLDivElement>(null);
  const previousValue = useRef(value);
  const canCreate = c.registryWrite && showNew && !receptionAccessPending;
  const createInResults = canCreate && newAfterSearch && !!query.trim();
  const optionCount = matches.rows.length + Number(createInResults);
  const resultsOpen = open && optionCount > 0;
  useEffect(() => {
    const previous = previousValue.current;
    previousValue.current = value;
    setQuery((current) =>
      value && open && current !== previous ? current : value,
    );
  }, [value]);
  useEffect(() => {
    setActive(-1);
  }, [matches.rows]);
  useEffect(() => {
    if (resultPresentation !== "reception" || !resultsOpen || active < 0)
      return;
    container.current
      ?.querySelector('[role="option"][aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, resultsOpen, resultPresentation]);
  useEffect(() => {
    if (!open) return;
    const dismissOutside = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        container.current &&
        !container.current.contains(event.target)
      ) {
        setOpen(false);
        setActive(-1);
      }
    };
    document.addEventListener("pointerdown", dismissOutside, true);
    return () =>
      document.removeEventListener("pointerdown", dismissOutside, true);
  }, [open]);
  const choose = (row: Row) => {
    setOpen(false);
    onSelect(row);
  };
  const create = () => {
    setOpen(false);
    setActive(-1);
    onNew();
  };
  return (
    <div
      className="patient-search"
      data-result-presentation={resultPresentation}
      data-field-presentation={fieldPresentation}
      ref={container}
    >
      <label>
        {label || (ar ? "البحث عن المريض" : "Search Patient")}
        <RequiredMark required={required} />
        <input
          role="combobox"
          type="search"
          aria-required={required || undefined}
          autoComplete="off"
          placeholder={
            placeholder?.trim()
              ? placeholder
              : fieldPlaceholder(
                  label || (ar ? "البحث عن المريض" : "Search patient"),
                  "search",
                  lang,
                )
          }
          value={query}
          disabled={!c.registryRead}
          aria-autocomplete="list"
          aria-controls={id}
          aria-expanded={resultsOpen}
          aria-activedescendant={
            active >= 0 && active < optionCount && resultsOpen
              ? createInResults && active === matches.rows.length
                ? `${id}-new`
                : `${id}-${active}`
              : undefined
          }
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActive(-1);
            if (!e.target.value) onClear?.();
          }}
          onPointerDown={() => {
            pointerFocus.current = true;
          }}
          onFocus={() => {
            if (!pointerFocus.current) setOpen(true);
          }}
          onClick={(e) => {
            pointerFocus.current = false;
            if (e.currentTarget.value) setOpen(true);
          }}
          onBlur={() => {
            pointerFocus.current = false;
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && open) {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setOpen(true);
              setActive((a) =>
                optionCount
                  ? Math.max(
                      0,
                      Math.min(
                        optionCount - 1,
                        a + (e.key === "ArrowDown" ? 1 : -1),
                      ),
                    )
                  : -1,
              );
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (
                resultsOpen &&
                createInResults &&
                active === matches.rows.length
              )
                create();
              else if (resultsOpen && matches.rows[active])
                choose(matches.rows[active]);
            }
          }}
        />
      </label>
      {matches.error && <p role="alert">{matches.error}</p>}
      {resultsOpen && (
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
              {resultPresentation === "reception" ? (
                <PatientSearchResult patient={row} />
              ) : (
                <PatientIdentity patient={row} />
              )}
            </button>
          ))}
          {createInResults && (
            <button
              type="button"
              role="option"
              className="patient-search-new-option"
              id={`${id}-new`}
              aria-selected={active === matches.rows.length}
              onClick={create}
            >
              {newLabel || (ar ? "مريض جديد" : "New Patient")}
            </button>
          )}
        </div>
      )}
      {canCreate && !newAfterSearch && (
        <button type="button" onClick={onNew}>
          {newLabel || (ar ? "مريض جديد" : "New Patient")}
        </button>
      )}
    </div>
  );
}

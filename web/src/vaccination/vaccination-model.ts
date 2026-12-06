import { parse, type Row } from "../shared/api";

export type VaccinationAge = { years: number; months: number; days: number };

export const vaccinationDoseUnits = [
  ["ml", "ملليلتر (ml)", "Milliliter (ml)"],
  ["mg", "مليجرام (mg)", "Milligram (mg)"],
  ["mcg", "ميكروجرام (mcg)", "Microgram (mcg)"],
  ["IU", "وحدة دولية (IU)", "International Unit (IU)"],
  ["unit", "وحدة", "Unit"],
  ["drop", "نقطة", "Drop"],
  ["dose", "جرعة", "Dose"],
] as const;

export function vaccinationDoseUnitLabel(
  unit: string | null | undefined,
  ar: boolean,
): string {
  const value = (unit || "").trim();
  if (!ar) return value;
  const configured = vaccinationDoseUnits.find(
    ([code]) => code.toLowerCase() === value.toLowerCase(),
  );
  return configured
    ? configured[1].replace(/\s*\([^)]*\)$/, "")
    : value.toLowerCase() === "cm"
      ? "سنتيمتر"
      : value;
}

export function vaccinationAge(row: Row): VaccinationAge {
  if (row.targetAge)
    return {
      years: row.targetAge.years ?? 0,
      months: row.targetAge.months ?? 0,
      days: row.targetAge.days ?? 0,
    };
  const age = Number(row.age);
  return {
    years:
      row.ageUnit === "years"
        ? age
        : row.ageUnit === "months"
          ? Math.floor(age / 12)
          : 0,
    months: row.ageUnit === "months" ? age % 12 : 0,
    days: row.ageUnit === "weeks" ? age * 7 : row.ageUnit === "days" ? age : 0,
  };
}

export function sortVaccinationDoses(rows: Row[]): Row[] {
  const order = (row: Row) => {
    if (
      !row.targetAge &&
      (!Number.isInteger(row.age) ||
        row.age < 0 ||
        !vaccinationAgeUnits[row.ageUnit])
    )
      return Infinity;
    const age = vaccinationAge(row);
    if (
      !Object.values(age).every(
        (value) =>
          String(value).trim() !== "" &&
          Number.isInteger(Number(value)) &&
          Number(value) >= 0,
      ) ||
      Number(age.months) > 11
    )
      return Infinity;
    // A common calendar origin orders mixed month/week/day definitions without
    // approximating every month as a fixed number of days. Clinical rows also
    // use the patient's actual target dates below when a birth date is known.
    const instant = Date.UTC(
      2000 + Number(age.years),
      Number(age.months),
      1 + Number(age.days),
    );
    return Number.isFinite(instant) ? instant : Infinity;
  };
  return rows
    .map((row) => ({ row, order: order(row) }))
    .sort((a, b) => a.order - b.order || 0)
    .map(({ row }) => row);
}
export function vaccinationAgeLabel(
  row: Row,
  ar: boolean,
  compact = false,
): string {
  const age = vaccinationAge(row);
  if (compact) {
    const units = [
      ["years", "سنة", "سنتان", "سنوات", "year"],
      ["months", "شهر", "شهران", "شهور", "month"],
      ["days", "يوم", "يومان", "أيام", "day"],
    ] as const;
    return (
      units
        .flatMap(([part, singular, dual, plural, english]) => {
          const value = Number(age[part]);
          if (!value) return [];
          if (ar && value === 2) return [dual];
          const label = ar
            ? value >= 3 && value <= 10
              ? plural
              : singular
            : english + (value === 1 ? "" : "s");
          return [`${value} ${label}`];
        })
        .join(ar ? " و" : " · ") || (ar ? "عند الولادة" : "At Birth")
    );
  }
  return `${age.years} ${ar ? "سنة" : "years"} · ${age.months} ${ar ? "شهر" : "months"} · ${age.days} ${ar ? "يوم" : "days"}`;
}

export type VaccinationScheduleEntry = Row & {
  targetDate: string;
  record?: Row;
  current: boolean;
};
export function vaccinationStatusLabel(
  entry: VaccinationScheduleEntry,
  today: string,
  ar: boolean,
): string {
  if (entry.record) return ar ? "مسجل" : "Recorded";
  if (entry.current) return ar ? "التطعيم القادم" : "Next Vaccination";
  if (entry.targetDate && today && entry.targetDate > today)
    return ar ? "قادمة" : "Upcoming";
  return ar ? "غير مسجل" : "Unrecorded";
}
export function vaccinationLocation(
  record: Row | undefined,
): "clinic" | "outside" | undefined {
  if (!record) return undefined;
  const body = parse(record.body) || {};
  const location =
    body.administrationLocation || body.answers?.administrationLocation;
  if (
    location === "clinic" ||
    (!location && record.kind === "vaccination_administration")
  )
    return "clinic";
  if (location === "outside") return "outside";
  return undefined;
}
export function vaccinationLocationLabel(
  record: Row | undefined,
  ar: boolean,
): string {
  const location = vaccinationLocation(record);
  if (location === "clinic") return ar ? "داخل العيادة" : "Inside Clinic";
  if (location === "outside") return ar ? "خارج العيادة" : "Outside Clinic";
  return "—";
}

export const clinicVaccinationKinds = [
  "vaccination",
  "vaccination_administration",
];

export function isClinicVaccination(record: Row): boolean {
  if (!clinicVaccinationKinds.includes(record.kind)) return false;
  const location = vaccinationLocation(record);
  // Legacy vaccination records can describe clinic administrations without a location.
  return location === "clinic" || (record.kind === "vaccination" && !location);
}

export function vaccinationScheduleRows(
  rows: Row[],
  birthDate: string,
  today: string,
  records: Row[],
): VaccinationScheduleEntry[] {
  const replaced = new Set(
    records.map((record) => record.sourceId).filter(Boolean),
  );
  const currentRecords = records.filter(
    (record) =>
      record.status === "saved" &&
      !replaced.has(record.id) &&
      [
        "vaccination_administration",
        "vaccination_history",
        "vaccination",
      ].includes(record.kind),
  );
  const entries: VaccinationScheduleEntry[] = sortVaccinationDoses(rows)
    .filter((row) => row.enabled !== false)
    .map((row) => {
      const targetDate = vaccinationTargetDate(birthDate, row);
      const record = currentRecords.find((record) => {
        const body = parse(record.body) || {};
        return (body.scheduleDoseId || body.scheduleDose?.id) === row.id;
      });
      return { ...row, targetDate, record, current: false };
    })
    .sort((a, b) =>
      a.targetDate && b.targetDate
        ? a.targetDate.localeCompare(b.targetDate)
        : Number(!!b.targetDate) - Number(!!a.targetDate),
    );
  // The next vaccination follows the patient's age, not earlier gaps: the
  // earliest target date today or later that still has an unrecorded dose.
  // Every unrecorded dose sharing that date belongs to the next vaccination.
  const next =
    birthDate && today && birthDate <= today
      ? entries
          .filter(
            (entry) =>
              !entry.record && entry.targetDate && entry.targetDate >= today,
          )
          .map((entry) => entry.targetDate)
          .sort()[0]
      : undefined;
  return entries.map((entry) => ({
    ...entry,
    current: !!next && entry.targetDate === next && !entry.record,
  }));
}

export type VaccinationMode = "history" | "administration";
export type RecordedVaccination = VaccinationScheduleEntry & {
  record: Row;
  hasTargetAge: boolean;
};

export function latestRecordedVaccination(
  records: Row[],
  rows: Row[],
  birthDate: string,
): RecordedVaccination | undefined {
  return latestRecordedVaccinations(records, rows, birthDate)[0];
}

/**
 * The latest recorded vaccination first, followed by every other recorded
 * vaccination that shares its target date (given together on one schedule
 * date). Without a target date only the latest record is returned.
 */
export function latestRecordedVaccinations(
  records: Row[],
  rows: Row[],
  birthDate: string,
): RecordedVaccination[] {
  const saved = records.filter((record) => record.status === "saved");
  const replaced = new Set(
    saved.map((record) => record.sourceId).filter(Boolean),
  );
  const recordedAt = (record: Row) => {
    const time = Date.parse(record.createdAt || record.signedAt || "");
    return Number.isFinite(time) ? time : 0;
  };
  const ordered = saved
    .filter(
      (record) =>
        !replaced.has(record.id) &&
        [
          "vaccination_administration",
          "vaccination_history",
          "vaccination",
        ].includes(record.kind),
    )
    .sort(
      (a, b) =>
        recordedAt(b) - recordedAt(a) ||
        String(b.id || "").localeCompare(String(a.id || "")),
    );
  const entries = ordered.map((record) =>
    recordedVaccinationEntry(record, rows, birthDate),
  );
  const latest = entries[0];
  if (!latest) return [];
  if (!latest.targetDate) return [latest];
  return entries.filter(
    (entry, index) => index === 0 || entry.targetDate === latest.targetDate,
  );
}

function recordedVaccinationEntry(
  record: Row,
  rows: Row[],
  birthDate: string,
): RecordedVaccination {
  const body = parse(record.body) || {};
  const value = (key: string) => body.answers?.[key] ?? body[key];
  // Prefer the saved dose even when its catalog row was renamed or retired.
  const snapshot =
    body.scheduleDose ||
    rows.find((row) => row.id === body.scheduleDoseId) ||
    {};
  const name =
    value("vaccineName") || body.productName || record.productName || body.name;
  const stage = value("doseLabel");
  const amount = value("doseAmount") ?? snapshot.doseAmount;
  const hasTargetAge =
    !!snapshot.targetAge ||
    (snapshot.age != null && !!vaccinationAgeUnits[snapshot.ageUnit]);
  return {
    ...snapshot,
    record,
    current: false,
    hasTargetAge,
    nameAr: snapshot.nameAr || name || snapshot.nameEn,
    nameEn: snapshot.nameEn || name || snapshot.nameAr,
    doseAr: snapshot.doseAr || stage || snapshot.doseEn,
    doseEn: snapshot.doseEn || stage || snapshot.doseAr,
    doseAmount: amount === "" ? undefined : amount,
    doseUnit: value("doseUnit") ?? snapshot.doseUnit,
    site: value("site") ?? snapshot.site,
    targetDate:
      value("targetDate") ||
      (hasTargetAge ? vaccinationTargetDate(birthDate, snapshot) : ""),
  };
}

/** All unrecorded doses that make up the patient's next vaccination. */
export function nextScheduledVaccinations(
  rows: Row[],
  birthDate: string,
  today: string,
  records: Row[],
): VaccinationScheduleEntry[] {
  const birth = vaccinationTargetDate(birthDate, { age: 0, ageUnit: "days" });
  const day = vaccinationTargetDate(today, { age: 0, ageUnit: "days" });
  if (!birth || !day || birth > day) return [];
  return vaccinationScheduleRows(rows, birth, day, records).filter(
    (entry) => entry.current,
  );
}

/** One summary for the next vaccination; differing values are listed together. */
export function nextVaccinationSummary(
  doses: VaccinationScheduleEntry[],
  ar: boolean,
): Record<
  "name" | "dose" | "age" | "targetDate" | "amount" | "site" | "notes",
  string
> {
  const join = (values: unknown[]) =>
    [
      ...new Set(
        values.map((value) => String(value ?? "").trim()).filter(Boolean),
      ),
    ].join(" / ") || "—";
  const pick = (dose: Row, key: "name" | "dose") =>
    key === "name"
      ? dose[ar ? "nameAr" : "nameEn"] || dose.nameAr || dose.nameEn
      : dose[ar ? "doseAr" : "doseEn"] || dose.doseAr || dose.doseEn;
  return {
    name: join(doses.map((dose) => pick(dose, "name"))),
    dose: join(doses.map((dose) => pick(dose, "dose"))),
    age: doses.length ? vaccinationAgeLabel(doses[0], ar, true) : "—",
    targetDate: doses[0]?.targetDate || "",
    amount: join(
      doses.map((dose) =>
        dose.doseAmount != null && dose.doseAmount !== ""
          ? `${dose.doseAmount}${dose.doseUnit ? ` ${vaccinationDoseUnitLabel(dose.doseUnit, ar)}` : ""}`
          : "",
      ),
    ),
    site: join(doses.map((dose) => dose.site)),
    notes: join(doses.map((dose) => dose.notes)),
  };
}

export const vaccinationFieldKey = (mode: VaccinationMode) =>
  mode === "administration"
    ? "vaccinationAdministrationFields"
    : "vaccinationHistoryFields";
export const vaccinationKind = (mode: VaccinationMode) =>
  mode === "administration"
    ? "vaccination_administration"
    : "vaccination_history";

export function configuredVaccinationFields(
  catalog: Row,
  mode: VaccinationMode,
): Row[] {
  const fields = catalog[vaccinationFieldKey(mode)];
  if (Array.isArray(fields)) return fields;
  if (
    mode === "administration" &&
    Array.isArray(catalog.vaccinationHistoryFields)
  )
    return catalog.vaccinationHistoryFields.filter(
      (field: Row) => !["source", "evidenceNote"].includes(field.id),
    );
  return defaultVaccinationFields(mode);
}
export const vaccinationAgeUnits: Record<string, [string, string]> = {
  days: ["يوم", "days"],
  weeks: ["أسبوع", "weeks"],
  months: ["شهر", "months"],
  years: ["سنة", "years"],
};
export function defaultVaccinationFields(mode: VaccinationMode): Row[] {
  if (mode === "administration")
    return defaultVaccinationFields("history")
      .filter((field) => !["source", "evidenceNote"].includes(field.id))
      .map((field) =>
        field.id === "administeredDate"
          ? { ...field, nameAr: "تاريخ الإعطاء", nameEn: "Administration Date" }
          : field,
      );
  const field = (
    id: string,
    nameAr: string,
    nameEn: string,
    type = "text",
    required = false,
  ): Row => ({ id, nameAr, nameEn, type, required, enabled: true });
  const common = [
    field("vaccineName", "اسم التطعيم", "Vaccine Name", "text", true),
  ];
  const doses = [
    field("doseLabel", "الجرعة / المرحلة", "Dose / Stage"),
    field("doseAmount", "مقدار الجرعة", "Dose Amount", "number"),
    field("doseUnit", "وحدة الجرعة", "Dose Unit"),
  ];
  return [
    ...common,
    field(
      "administeredDate",
      "تاريخ التطعيم",
      "Vaccination Date",
      "date",
      true,
    ),
    ...doses,
    {
      ...field("source", "مصدر المعلومة", "Information Source", "select"),
      options: [
        {
          id: "guardian_report",
          nameAr: "ولي الأمر",
          nameEn: "Guardian Report",
        },
        { id: "document", nameAr: "وثيقة", nameEn: "Document" },
        { id: "other_clinic", nameAr: "عيادة أخرى", nameEn: "Other Clinic" },
      ],
    },
    field(
      "evidenceNote",
      "تفاصيل المصدر والتحقق",
      "Source and Verification Note",
      "textarea",
    ),
    field("site", "موضع التطعيم", "Vaccination Site"),
    field("lotNumber", "رقم التشغيلة", "Lot Number"),
    field("notes", "ملاحظات", "Notes", "textarea"),
  ];
}

export function vaccinationTargetDate(
  birthDate: string | undefined,
  row: Row,
): string {
  if (
    !birthDate ||
    !/^\d{4}-\d{2}-\d{2}$/.test(birthDate) ||
    (!row.targetAge &&
      (!Number.isInteger(row.age) ||
        row.age < 0 ||
        !vaccinationAgeUnits[row.ageUnit]))
  )
    return "";
  const date = new Date(birthDate + "T00:00:00Z");
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== birthDate
  )
    return "";
  const age = vaccinationAge(row);
  if (
    !Object.values(age).every(
      (value) => Number.isInteger(value) && value >= 0,
    ) ||
    age.months > 11
  )
    return "";
  {
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + age.years * 12 + age.months);
    const end = new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
    ).getUTCDate();
    date.setUTCDate(Math.min(day, end));
  }
  date.setUTCDate(date.getUTCDate() + age.days);
  return Number.isFinite(date.getTime()) && date.getUTCFullYear() <= 9999
    ? date.toISOString().slice(0, 10)
    : "";
}

export function vaccinationTemplateAnswer(
  field: Row,
  value: any,
  aliases: any[] = [],
): any {
  if (["select", "radio", "multiselect"].includes(field.type)) {
    const values = [
      ...(Array.isArray(value) ? value : [value]),
      ...aliases,
    ].filter((v) => v !== undefined && v !== null && v !== "");
    const option = (field.options || []).find((o: Row) =>
      values.some((v) => o.id === v || o.nameAr === v || o.nameEn === v),
    );
    return field.type === "multiselect"
      ? option
        ? [option.id]
        : []
      : option?.id;
  }
  if (value === undefined || value === null || value === "") return undefined;
  if (field.type === "checkbox")
    return typeof value === "boolean" ? value : undefined;
  if (field.type === "number")
    return Number.isFinite(Number(value)) ? Number(value) : undefined;
  if (["time", "datetime-local", "email", "url"].includes(field.type))
    return undefined;
  if (field.type === "date") {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
      return undefined;
    const parsed = new Date(value + "T00:00:00Z");
    return Number.isFinite(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === value
      ? value
      : undefined;
  }
  return typeof value === "string" || typeof value === "number"
    ? String(value)
    : undefined;
}

import { parse, type Row } from "./api";
import { orderedMeasurementEntries } from "./measurement-order";
import {
  examinationAnswer,
  examinationLabel,
  visibleExaminationFields,
} from "./examination-values";
import { diagnosisDisplay, diagnosisTypeLabel } from "./diagnosis-display";
import { formattedMeasurementResult } from "./intake-measurements";
import { visitDateValue } from "./visit-date";
import {
  customClinicalTabKind,
  isCustomClinicalTab,
  isCustomClinicalTabKind,
} from "./clinical-tabs-model";

export const clinicalHistoryKinds: Record<string, string[]> = {
  clinicalProfile: ["longitudinal_history"],
  medicalExamination: ["medical_examination"],
  diagnosis: ["diagnosis"],
  treatmentPlan: ["treatment_plan"],
  prescription: ["prescription"],
  vaccine: [
    "vaccination",
    "vaccination_administration",
    "vaccination_history",
    "vaccination_recommendation",
  ],
  followup: ["followup"],
  test: ["external_test_result", "test_result"],
};

/** Record kinds shown in a tab's history, including administrator-added tabs. */
export function historyKindsForTab(tab: string): string[] | undefined {
  return (
    clinicalHistoryKinds[tab] ||
    (isCustomClinicalTab(tab) ? [customClinicalTabKind(tab)] : undefined)
  );
}

export type ClinicalHistoryEntry = {
  id: string;
  visitId?: string;
  date: string;
  visit?: Row;
  records: Row[];
  orders: Row[];
};

export function clinicalVisitTime(visit?: Row) {
  return visit?.arrivedAt || visit?.slotAt || visit?.createdAt || "";
}

// A visit keeps its booked day even when attendance is recorded after midnight.
// Keep the actual attendance timestamp separate for chronology and recording times.
const clinicalVisitDate = visitDateValue;

export function historyMeasurements(
  visit: Row,
  tab: string,
  fields: Row[] = [],
): [string, Row][] {
  return orderedMeasurementEntries(
    Object.entries<Row>(parse(visit.observations) || {}),
    fields,
  ).filter(
    ([key, value]) =>
      key !== "chiefComplaint" &&
      value &&
      value.value !== "" &&
      value.value != null &&
      (tab !== "growth" ||
        ["weight", "height", "headCircumference", "bmi"].includes(key)),
  ) as [string, Row][];
}

function revisionSource(record: Row): string {
  return record.sourceId || parse(record.body)?.amendment?.sourceId || "";
}

export function currentHistoryRecords(records: Row[]): Row[] {
  const replaced = new Set(records.map(revisionSource).filter(Boolean));
  return records.filter(
    (row) => row.status !== "superseded" && !replaced.has(row.id),
  );
}

function orderedHistoryValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(orderedHistoryValue);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, orderedHistoryValue(item)]),
    );
  return value;
}

function measurementHistoryState(value: unknown) {
  const observations = parse(value);
  if (
    !observations ||
    typeof observations !== "object" ||
    Array.isArray(observations)
  )
    return null;
  return JSON.stringify(
    orderedHistoryValue(historyMeasurements({ observations }, "visitIntake")),
  );
}

/** Recording activity is separate from the visit time used to group history. */
export function clinicalHistoryRecordedAt(
  entry: ClinicalHistoryEntry,
  tab: string,
) {
  let candidates: string[];
  if (tab === "visitIntake" || tab === "growth") {
    candidates = entry.visit
      ? historyMeasurements(entry.visit, tab).map(
          ([, value]) => value.measuredAt,
        )
      : [];
    if (tab === "visitIntake") {
      const history = parse(entry.visit?.observationHistory);
      if (Array.isArray(history))
        for (let index = 0; index < history.length; index++) {
          // The server snapshots the OLD state at each save. Compare it with
          // the following snapshot (or current visit) to identify measurement
          // saves, excluding complaint-only corrections and unknown metadata.
          const before = measurementHistoryState(history[index]?.observations);
          const after = measurementHistoryState(
            index + 1 < history.length
              ? history[index + 1]?.observations
              : entry.visit?.observations,
          );
          if (before !== null && after !== null && before !== after)
            candidates.push(history[index]?.createdAt);
        }
    }
  } else {
    candidates = [...currentHistoryRecords(entry.records), ...entry.orders].map(
      (row) => row.createdAt,
    );
  }
  return candidates.reduce(
    (latest, value) =>
      Number.isFinite(Date.parse(value)) &&
      (!latest || Date.parse(value) > Date.parse(latest))
        ? value
        : latest,
    "",
  );
}

function unlinkedRevisionGroups(records: Row[]) {
  const parents = new Map<string, string>();
  const root = (id: string): string => {
    const parent = parents.get(id);
    if (!parent) return id;
    const ancestor = root(parent);
    parents.set(id, ancestor);
    return ancestor;
  };
  const byId = new Map(records.map((record) => [record.id, record]));
  for (const record of records) {
    if (record.visitId) continue;
    const sourceId = revisionSource(record);
    const source = byId.get(sourceId);
    if (
      !sourceId ||
      (source && (source.visitId || source.kind !== record.kind))
    )
      continue;
    const childRoot = root(record.id);
    const sourceRoot = root(sourceId);
    if (childRoot !== sourceRoot) parents.set(childRoot, sourceRoot);
  }
  return root;
}

export function clinicalHistoryEntries({
  tab,
  currentVisit,
  visits = [],
  records = [],
  orders = [],
  includeEmptyVisits = false,
}: {
  tab: string;
  currentVisit: Row;
  visits?: Row[];
  records?: Row[];
  orders?: Row[];
  includeEmptyVisits?: boolean;
}): ClinicalHistoryEntry[] {
  const currentTime = Date.parse(clinicalVisitTime(currentVisit));
  const byVisit = new Map(visits.map((visit) => [visit.id, visit]));
  const revisionGroup = unlinkedRevisionGroups(records);
  const entries = new Map<string, ClinicalHistoryEntry>();
  const previous = (visitId: string | undefined, time: string) =>
    visitId !== currentVisit.id &&
    (!Number.isFinite(currentTime) ||
      !Number.isFinite(Date.parse(time)) ||
      Date.parse(time) < currentTime ||
      (!!visitId && Date.parse(time) === currentTime));
  const add = (item: Row, type: "records" | "orders") => {
    const visit = byVisit.get(item.visitId);
    const time = clinicalVisitTime(visit) || item.createdAt || "";
    if (!previous(item.visitId, time)) return;
    // Saved corrections belong to one history entry, including older records
    // without visit linkage. Keep recorded dates rather than guessing a visit.
    const id =
      item.visitId ||
      `${type}:${type === "records" ? revisionGroup(item.id) : item.id}`;
    if (!entries.has(id))
      entries.set(id, {
        id,
        visitId: item.visitId || undefined,
        date: clinicalVisitDate(visit) || time,
        visit,
        records: [],
        orders: [],
      });
    const entry = entries.get(id)!;
    if (!entry[type].some((row) => row.id === item.id)) entry[type].push(item);
  };
  const visitBased = tab === "visitIntake" || tab === "growth";
  if (includeEmptyVisits || visitBased) {
    for (const visit of visits) {
      const time = clinicalVisitTime(visit);
      if (
        !previous(visit.id, time) ||
        (!includeEmptyVisits && !historyMeasurements(visit, tab).length)
      )
        continue;
      entries.set(visit.id, {
        id: visit.id,
        visitId: visit.id,
        date: clinicalVisitDate(visit) || time,
        visit,
        records: [],
        orders: [],
      });
    }
  }
  if (!visitBased) {
    for (const record of records)
      if (historyKindsForTab(tab)?.includes(record.kind))
        add(record, "records");
    if (tab === "test") for (const order of orders) add(order, "orders");
  }
  for (const entry of entries.values())
    entry.records.sort((a, b) =>
      String(b.createdAt || "").localeCompare(String(a.createdAt || "")),
    );
  return [...entries.values()].sort(
    (a, b) =>
      (Date.parse(clinicalVisitTime(b.visit) || b.date) || 0) -
        (Date.parse(clinicalVisitTime(a.visit) || a.date) || 0) ||
      a.id.localeCompare(b.id),
  );
}

export type ClinicalHistorySummaryField = {
  key: string;
  label?: string;
  value: string;
};

export function clinicalHistorySummaryFields(
  entry: ClinicalHistoryEntry,
  tab: string,
  ar: boolean,
  fields: Row[] = [],
  diagnoses: Row[] = [],
) {
  const result: ClinicalHistorySummaryField[] = [];
  const add = (key: string, value: unknown, label?: string) => {
    if (value !== undefined && value !== null && value !== "")
      result.push({ key, label, value: String(value) });
  };
  if (entry.visit && (tab === "visitIntake" || tab === "growth")) {
    for (const [key, measurement] of historyMeasurements(
      entry.visit,
      tab,
      fields,
    )) {
      const field: Row = {
        ...fields.find((item) => item.key === key),
        ...measurement,
        key,
      };
      add(
        key,
        formattedMeasurementResult(
          field,
          measurement.value,
          measurement.unit,
          ar ? "ar" : "en",
        ),
        field[ar ? "nameAr" : "nameEn"] ||
          field.nameAr ||
          field.nameEn ||
          (
            {
              weight: ar ? "الوزن" : "Weight",
              height: ar ? "الطول" : "Height",
              headCircumference: ar ? "محيط الرأس" : "Head Circumference",
            } as Record<string, string>
          )[key],
      );
    }
  }
  for (const record of currentHistoryRecords(entry.records)) {
    const body = parse(record.body) || {};
    if (record.kind === "diagnosis") {
      add(
        "diagnosisType",
        diagnosisTypeLabel(body.diagnosisType, ar),
        ar ? "نوع التشخيص" : "Diagnosis Type",
      );
      add(
        "diagnosis",
        diagnosisDisplay(body, ar, diagnoses) || "—",
        ar ? "التشخيص" : "Diagnosis",
      );
      if (typeof body.description === "string" && body.description.trim())
        add(
          "description",
          body.description.trim(),
          ar ? "الوصف التفصيلي" : "Detailed Description",
        );
    } else if (
      record.kind === "medical_examination" ||
      isCustomClinicalTabKind(record.kind)
    ) {
      if (Array.isArray(body.fields))
        for (const field of visibleExaminationFields(body.fields, body.answers))
          add(
            field.id,
            examinationAnswer(field, body.answers?.[field.id], ar),
            examinationLabel(field, ar),
          );
      else
        for (const finding of body.findings || [])
          add("finding", finding.finding ?? "—", finding.item);
    } else if (
      [
        "vaccination_administration",
        "vaccination_history",
        "vaccination_recommendation",
      ].includes(record.kind) &&
      Array.isArray(body.fields)
    ) {
      for (const field of visibleExaminationFields(body.fields, body.answers))
        add(
          field.id,
          examinationAnswer(field, body.answers?.[field.id], ar),
          examinationLabel(field, ar),
        );
    } else if (record.kind === "prescription")
      for (const medicine of body.medicines || [])
        add("medicines", medicine[ar ? "nameAr" : "nameEn"] || medicine.name);
    else if (record.kind === "longitudinal_history") {
      const profile = body.profile || body;
      for (const row of profile.allergies || [])
        add("allergies", row.name, ar ? "الحساسية" : "Allergies");
      for (const row of profile.chronicConditions || [])
        add(
          "chronicConditions",
          row.name,
          ar ? "الأمراض المزمنة" : "Chronic Conditions",
        );
      const answers: Row = {
        birthHistory: profile.birthHistory,
        medicalHistory: profile.medicalHistory,
        surgicalHistory: profile.surgicalHistory,
        familyHistory: profile.familyHistory,
        ...profile.historyAnswers,
      };
      for (const [key, value] of Object.entries(answers)) {
        if (
          value === undefined ||
          value === null ||
          value === "" ||
          (Array.isArray(value) && !value.length)
        )
          continue;
        const field = profile.historyFields?.find(
          (item: Row) => item.id === key,
        );
        if (["allergies", "chronic_conditions"].includes(field?.type)) continue;
        const answer = examinationAnswer(field || {}, value, ar);
        add(key, answer, field ? examinationLabel(field, ar) : undefined);
      }
    } else {
      add(
        tab === "test"
          ? "test"
          : body.vaccineName || record.productName
            ? "vaccineName"
            : body.name
              ? "name"
              : "type",
        body.vaccineName ||
          record.productName ||
          body.name ||
          (record.kind === "followup"
            ? body[ar ? "typeNameAr" : "typeNameEn"] ||
              body.typeNameAr ||
              body.typeNameEn ||
              body.type
            : body.type),
      );
      add(
        body.instructions ? "instructions" : body.text ? "text" : "targetDate",
        body.instructions || body.text || body.targetDate,
      );
    }
  }
  for (const order of entry.orders) add("test", order.name);
  return result;
}

export function clinicalHistorySummary(
  entry: ClinicalHistoryEntry,
  tab: string,
  ar: boolean,
  fields: Row[] = [],
  diagnoses: Row[] = [],
) {
  return (
    clinicalHistorySummaryFields(entry, tab, ar, fields, diagnoses)
      .map(({ key, label, value }) => {
        const title =
          label || (tab === "visitIntake" || tab === "growth" ? key : "");
        return title ? `${title}: ${value}` : value;
      })
      .join(" · ") ||
    (ar ? "بيانات مسجلة — عرض التفاصيل" : "Recorded Data — View Details")
  );
}

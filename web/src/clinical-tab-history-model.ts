import { parse, type Row } from "./api";
import { orderedMeasurementEntries } from "./measurement-order";
import { examinationAnswer, examinationLabel } from "./examination-values";
import {
  formattedMeasurementValue,
  measurementLabel,
} from "./intake-measurements";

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
  test: ["external_test_result"],
};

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
}: {
  tab: string;
  currentVisit: Row;
  visits?: Row[];
  records?: Row[];
  orders?: Row[];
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
        date: time,
        visit,
        records: [],
        orders: [],
      });
    const entry = entries.get(id)!;
    if (!entry[type].some((row) => row.id === item.id)) entry[type].push(item);
  };
  if (tab === "visitIntake" || tab === "growth") {
    for (const visit of visits) {
      const time = clinicalVisitTime(visit);
      if (
        !previous(visit.id, time) ||
        (!historyMeasurements(visit, tab).length &&
          (tab === "growth" || !visit.chiefComplaint?.trim()))
      )
        continue;
      entries.set(visit.id, {
        id: visit.id,
        visitId: visit.id,
        date: time,
        visit,
        records: [],
        orders: [],
      });
    }
  } else {
    for (const record of records)
      if (clinicalHistoryKinds[tab]?.includes(record.kind))
        add(record, "records");
    if (tab === "test") for (const order of orders) add(order, "orders");
  }
  for (const entry of entries.values())
    entry.records.sort((a, b) =>
      String(b.createdAt || "").localeCompare(String(a.createdAt || "")),
    );
  return [...entries.values()].sort(
    (a, b) =>
      (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0) ||
      a.id.localeCompare(b.id),
  );
}

export function clinicalHistorySummary(
  entry: ClinicalHistoryEntry,
  tab: string,
  ar: boolean,
  fields: Row[] = [],
) {
  const text: string[] = [];
  if (entry.visit && (tab === "visitIntake" || tab === "growth")) {
    if (tab === "visitIntake" && entry.visit.chiefComplaint)
      text.push(entry.visit.chiefComplaint);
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
      text.push(
        `${field.nameAr || field.nameEn ? measurementLabel(field, ar ? "ar" : "en") : ({ weight: ar ? "الوزن" : "Weight", height: ar ? "الطول" : "Height", headCircumference: ar ? "محيط الرأس" : "Head circumference" } as Record<string, string>)[key] || key}: ${formattedMeasurementValue(field, measurement.value, ar ? "ar" : "en")} ${measurement.unit || ""}`,
      );
    }
  }
  const replaced = new Set(entry.records.map(revisionSource).filter(Boolean));
  for (const record of entry.records.filter(
    (row) => row.status !== "superseded" && !replaced.has(row.id),
  )) {
    const body = parse(record.body) || {};
    if (record.kind === "diagnosis")
      text.push(
        body[ar ? "diagnosisNameAr" : "diagnosisNameEn"] ||
          body.diagnosisNameAr ||
          body.diagnosisNameEn ||
          body.description,
      );
    else if (record.kind === "medical_examination") {
      if (Array.isArray(body.fields))
        text.push(
          ...body.fields.map(
            (field: Row) =>
              `${examinationLabel(field, ar)}: ${examinationAnswer(field, body.answers?.[field.id], ar)}`,
          ),
        );
      else
        text.push(
          ...(body.findings || []).map(
            (finding: Row) => `${finding.item}: ${finding.finding}`,
          ),
        );
    } else if (
      [
        "vaccination_administration",
        "vaccination_history",
        "vaccination_recommendation",
      ].includes(record.kind) &&
      Array.isArray(body.fields)
    )
      text.push(
        ...body.fields.map(
          (field: Row) =>
            `${examinationLabel(field, ar)}: ${examinationAnswer(field, body.answers?.[field.id], ar)}`,
        ),
      );
    else if (record.kind === "prescription")
      text.push(
        ...(body.medicines || []).map(
          (medicine: Row) =>
            medicine[ar ? "nameAr" : "nameEn"] || medicine.name,
        ),
      );
    else if (record.kind === "longitudinal_history") {
      const profile = body.profile || body;
      text.push(
        ...[
          ...(profile.allergies || []),
          ...(profile.chronicConditions || []),
        ].map((row: Row) => row.name),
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
        text.push(field ? `${examinationLabel(field, ar)}: ${answer}` : answer);
      }
    } else
      text.push(
        body.vaccineName ||
          record.productName ||
          body.name ||
          (record.kind === "followup"
            ? body[ar ? "typeNameAr" : "typeNameEn"] ||
              body.typeNameAr ||
              body.typeNameEn ||
              body.type
            : body.type),
        body.instructions || body.text || body.targetDate,
      );
  }
  text.push(...entry.orders.map((order) => order.name));
  return (
    text.filter(Boolean).join(" · ") ||
    (ar ? "بيانات مسجلة — عرض التفاصيل" : "Recorded data — view details")
  );
}

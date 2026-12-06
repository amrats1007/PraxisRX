import { parse, type Row } from "../shared/api";

/** Combine saved visits, using only the current revision of each visit record. */
export function clinicalHistoryAssessment(
  records: Row[],
  kind: "allergy" | "condition",
): Row {
  const allergy = kind === "allergy";
  const assessmentKey = allergy ? "allergyAssessment" : "conditionAssessment";
  const entriesKey = allergy ? "allergies" : "chronicConditions";
  const section = allergy ? "allergies" : "chronic_conditions";
  const fields = allergy
    ? ["name", "reaction", "severity"]
    : ["name", "status", "sinceDate", "notes"];
  const matching = [
    ...new Map(records.map((row) => [row.id, row])).values(),
  ].filter((row) => row.kind === "longitudinal_history");
  const byId = new Map(matching.map((row) => [row.id, row]));
  const replaced = new Set(
    matching.flatMap((row) => {
      const source = byId.get(row.sourceId);
      // Copying a previous visit is independent of correcting that visit.
      return source &&
        source.patientId === row.patientId &&
        (source.visitId || "") === (row.visitId || "")
        ? [source.id]
        : [];
    }),
  );
  const profiles = matching
    .filter((row) => row.status === "saved" && !replaced.has(row.id))
    .sort((a, b) =>
      String(b.createdAt || "").localeCompare(String(a.createdAt || "")),
    )
    .map((row) => {
      const body = parse(row.body) || {};
      return body.profile || body;
    })
    .filter((profile) => profile.historySections?.[section] !== false);
  const entries: Row[] = [];
  const seen = new Set<string>();
  for (const profile of profiles) {
    if (profile[assessmentKey] !== "recorded") continue;
    for (const entry of Array.isArray(profile[entriesKey])
      ? profile[entriesKey]
      : []) {
      const key = JSON.stringify(
        fields.map((field) => String(entry[field] ?? "").trim()),
      );
      if (!seen.has(key)) {
        seen.add(key);
        entries.push(entry);
      }
    }
  }
  return {
    [assessmentKey]: entries.length
      ? "recorded"
      : profiles[0]?.[assessmentKey] || "unknown",
    [entriesKey]: entries,
  };
}

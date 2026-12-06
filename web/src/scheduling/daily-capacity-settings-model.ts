import type { Row } from "../shared/api";
import type { Lang } from "../shared/i18n";
import type { VisitCapacityDraft } from "../visits/visit-capacity-fields";

export function copyWorkingDayCapacity(
  target: VisitCapacityDraft,
  source: VisitCapacityDraft,
  visitTypes: Row[],
): VisitCapacityDraft {
  const activeTypes = new Set(
    visitTypes
      .filter((type) => type.enabled !== false)
      .map((type) => String(type.id)),
  );
  const sourceLimits = new Map(
    source.visitTypes.map((type) => [type.visitType, type]),
  );
  return {
    ...target,
    normal: source.normal,
    urgent: source.urgent,
    visitTypes: [
      ...target.visitTypes.filter((type) => !activeTypes.has(type.visitType)),
      ...Array.from(
        activeTypes,
        (visitType) =>
          sourceLimits.get(visitType) ?? { visitType, normal: "", urgent: "" },
      ),
    ],
  };
}

/** Patch one weekday without reconstructing the shared schedule or sibling limits. */
export function scheduleWithDailyCapacity(
  schedule: Row,
  draft: VisitCapacityDraft,
  lang: Lang,
): Row {
  const count = (value: string): number | undefined => {
    if (!value.trim()) return undefined;
    const number = Number(value);
    if (!Number.isSafeInteger(number) || number < 0)
      throw new Error(
        lang === "ar"
          ? "أدخل عدداً صحيحاً غير سالب، أو اترك الحقل فارغاً ليكون بلا حد."
          : "Enter a non-negative whole number, or leave the field blank for no limit.",
      );
    return number;
  };
  const patch = (
    source: Row,
    value: { normal: string; urgent: string },
  ): Row => {
    const { normal: _normal, urgent: _urgent, ...retained } = source;
    const normal = count(value.normal),
      urgent = count(value.urgent);
    return {
      ...retained,
      ...(normal === undefined ? {} : { normal }),
      ...(urgent === undefined ? {} : { urgent }),
    };
  };
  const limits: Row[] = schedule.dailyLimits || [];
  const existing = limits.find((limit) => limit.day === draft.day);
  const source = existing || {
    day: draft.day,
  };
  const types: Row[] = source.visitTypes || [];
  const patchedTypes = types.map((type) => {
    const value = draft.visitTypes.find(
      (item) => item.visitType === type.visitType,
    );
    return value ? patch(type, value) : type;
  });
  for (const type of draft.visitTypes)
    if (!types.some((item) => item.visitType === type.visitType))
      patchedTypes.push(patch({ visitType: type.visitType }, type));
  const retainedTypes = patchedTypes.filter((type) =>
    Object.keys(type).some((key) => key !== "visitType"),
  );
  const { visitTypes: _types, ...retained } = patch(source, draft);
  const value = {
    ...retained,
    ...(retainedTypes.length ? { visitTypes: retainedTypes } : {}),
  };
  const hasLimits = Object.keys(value).some((key) => key !== "day");
  return {
    ...schedule,
    dailyLimits: existing
      ? limits.flatMap((limit) =>
          limit.day === draft.day ? (hasLimits ? [value] : []) : [limit],
        )
      : hasLimits
        ? [...limits, value]
        : limits,
  };
}

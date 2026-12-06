import type { Row } from "../shared/api";
import type { Lang } from "../shared/i18n";

export type VisitTypeDraft = {
  source: Row;
  isNew: boolean;
  nameAr: string;
  nameEn: string;
  durationMinutes: string;
  price: string;
  urgentPrice: string;
  enabled: boolean;
  doctorFollowup: boolean;
};

function feeText(minor: unknown) {
  if (minor === undefined || minor === null) return "";
  const amount = Number(minor);
  return `${Math.floor(amount / 100)}.${String(amount % 100).padStart(2, "0")}`;
}

export function visitTypeDraft(type?: Row): VisitTypeDraft {
  const source = type || { id: crypto.randomUUID() };
  return {
    source,
    isNew: !type,
    nameAr: source.nameAr || "",
    nameEn: source.nameEn || "",
    durationMinutes:
      source.durationMinutes === undefined
        ? ""
        : String(source.durationMinutes),
    price: feeText(source.priceMinor),
    urgentPrice: feeText(source.urgentPriceMinor ?? source.priceMinor),
    enabled: source.enabled !== false,
    doctorFollowup: source.doctorFollowup === true,
  };
}

export function visitTypeValue(draft: VisitTypeDraft, lang: Lang): Row {
  const ar = lang === "ar";
  if (!draft.nameAr.trim() || !draft.nameEn.trim())
    throw new Error(
      ar
        ? "أدخل اسم نوع الزيارة بالعربية والإنجليزية."
        : "Enter the visit type name in Arabic and English.",
    );
  const duration = Number(draft.durationMinutes);
  if (
    !draft.durationMinutes.trim() ||
    !Number.isSafeInteger(duration) ||
    duration < 5 ||
    duration > 240
  )
    throw new Error(
      ar
        ? "أدخل مدة صحيحة من 5 إلى 240 دقيقة."
        : "Enter a whole-number duration from 5 to 240 minutes.",
    );
  const fee = (text: string) => {
    const value = text.trim();
    if (!/^(?:\d+|\d*\.\d{1,2})$/.test(value))
      throw new Error(
        ar
          ? "أدخل أجراً غير سالب بحد أقصى رقمين بعد العلامة العشرية."
          : "Enter a non-negative fee with at most two decimal places.",
      );
    const [whole, fraction = ""] = value.split(".");
    const minor = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
    if (!Number.isSafeInteger(minor))
      throw new Error(
        ar ? "قيمة الأجر أكبر من الحد المسموح." : "The fee is too large.",
      );
    return minor;
  };
  return {
    ...draft.source,
    nameAr: draft.nameAr.trim(),
    nameEn: draft.nameEn.trim(),
    durationMinutes: duration,
    urgentDurationMinutes: duration,
    priceMinor: fee(draft.price),
    urgentPriceMinor: fee(draft.urgentPrice),
    enabled: draft.enabled,
    doctorFollowup: draft.doctorFollowup,
  };
}

export function scheduleWithVisitType(schedule: Row, type: Row): Row {
  const types: Row[] = schedule.visitTypes || [];
  return {
    ...schedule,
    visitTypes: types.some((item) => item.id === type.id)
      ? types.map((item) => (item.id === type.id ? type : item))
      : [...types, type],
  };
}

export function scheduleWithoutVisitType(schedule: Row, id: string): Row {
  return {
    ...schedule,
    visitTypes: (schedule.visitTypes || []).filter(
      (type: Row) => type.id !== id,
    ),
    ...(Array.isArray(schedule.dailyLimits)
      ? {
          dailyLimits: schedule.dailyLimits.map((limits: Row) => ({
            ...limits,
            ...(Array.isArray(limits.visitTypes)
              ? {
                  visitTypes: limits.visitTypes.filter(
                    (type: Row) => type.visitType !== id,
                  ),
                }
              : {}),
          })),
        }
      : {}),
    ...(Array.isArray(schedule.portalLimits?.visitTypes)
      ? {
          portalLimits: {
            ...schedule.portalLimits,
            visitTypes: schedule.portalLimits.visitTypes.filter(
              (type: Row) => type.visitType !== id,
            ),
          },
        }
      : {}),
  };
}

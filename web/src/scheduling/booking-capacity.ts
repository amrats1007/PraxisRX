import { api, ApiError, type Row } from "../shared/api";
import type { Lang } from "../shared/i18n";

export async function bookWithCapacityConfirmation(
  path: string,
  body: Row,
  lang: Lang,
  // Staff may confirm an override unless Registration & Booking Rules
  // switched overrides off; then the full-day error is shown as is.
  canOverride: boolean,
) {
  try {
    return await api(path, "POST", body);
  } catch (error) {
    if (
      !canOverride ||
      !(error instanceof ApiError) ||
      error.code !== "daily_visit_limit" ||
      !window.confirm(
        lang === "ar"
          ? "تم بلوغ الحد الأقصى لعدد الزيارات لهذا اليوم أو نوع الزيارة. هل تؤكد الحجز مع تجاوز العدد المحدد؟ سيُسجّل التجاوز باسمك."
          : "The daily or visit-type booking limit has been reached. Confirm booking above the configured count? The override will be recorded under your account.",
      )
    )
      throw error;
    return api(path, "POST", { ...body, capacityOverride: true });
  }
}

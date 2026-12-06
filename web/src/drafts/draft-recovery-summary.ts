import { api, type Row } from "../shared/api";
import type { ClinicalDraft } from "../shared/ui";
import type { ReceptionDraft } from "../reception/reception-state";
import { hasReceptionDraftWork } from "./draft-recovery-content";

export type RecoveredSnapshot = {
  clinical: Record<string, ClinicalDraft>;
  reception: Record<string, ReceptionDraft>;
};
export type ReceiptState = "committed" | "unresolved" | "unavailable";
export type RecoveredItem = {
  key: string;
  clinical: boolean;
  screen: string;
  patientId?: string;
  patientName?: string;
  patientNumber?: string;
  visitId?: string;
  appointmentId?: string;
};

const text = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

function clinicalScreen(key: string, ar: boolean) {
  const parts = key.split("|");
  const visit = parts[1];
  if (key.startsWith("results:")) return ar ? "نتائج التحاليل" : "Test Results";
  if (parts.includes("growth"))
    return ar ? "قياسات النمو" : "Growth Measurements";
  if (parts.some((part) => part.startsWith("vaccination")))
    return ar ? "التطعيمات" : "Vaccinations";
  if (parts.includes("profile"))
    return ar ? "التاريخ المرضي" : "Medical History";
  if (visit && visit !== "history" && parts.length > 2)
    return ar ? "كشف الزيارة" : "Visit Notes";
  return ar ? "السجل الطبي" : "Medical Record";
}

function receptionScreen(key: string, ar: boolean) {
  const prefix = key.split(":")[0];
  if (
    key === "registration:create" ||
    key === "registration:patient-only:create"
  )
    return ar ? "تسجيل مريض جديد" : "New Patient Registration";
  const labels: Record<string, [string, string]> = {
    registration: ["التسجيل والحجز", "Registration and Booking"],
    "booking-request": ["طلب حجز", "Booking Request"],
    "appointment-cancel": ["إلغاء موعد", "Appointment Cancellation"],
    "reception-refund": ["استرداد مبلغ", "Refund"],
    external: ["نتيجة خارجية", "External Result"],
    "external-upload": ["نتيجة خارجية", "External Result"],
    "clinical-intake": ["بيانات ما قبل الكشف", "Visit Intake"],
    preparation: ["تجهيز الزيارة", "Visit Preparation"],
    "patient-merge": ["دمج ملفات المرضى", "Patient Merge"],
  };
  const label = labels[prefix];
  return label ? label[ar ? 0 : 1] : ar ? "الاستقبال" : "Reception";
}

/** Plain-language rows: which patient, which screen. Never field contents. */
export function recoveredItems(
  snapshot: RecoveredSnapshot,
  ar: boolean,
): RecoveredItem[] {
  const clinical = Object.keys(snapshot.clinical).map((key): RecoveredItem => {
    const patientId = key.startsWith("results:")
      ? text(key.slice("results:".length))
      : key.includes("|")
        ? text(key.split("|")[0])
        : undefined;
    const visit = key.includes("|") ? key.split("|")[1] : undefined;
    return {
      key,
      clinical: true,
      screen: clinicalScreen(key, ar),
      patientId,
      visitId:
        visit && visit !== "history" && visit !== "profile" ? visit : undefined,
    };
  });
  const reception = Object.entries(snapshot.reception).map(
    ([key, draft]): RecoveredItem => ({
      key,
      clinical: false,
      screen: receptionScreen(key, ar),
      patientId: text(draft.context.patientId),
      patientName: text(draft.context.patientName),
      patientNumber: text(draft.context.patientNumber),
      visitId: text(draft.context.visitId),
      appointmentId: text(draft.context.appointmentId),
    }),
  );
  return [...clinical, ...reception];
}

export function unresolvedAttempts(snapshot: RecoveredSnapshot) {
  return [
    ...new Set(
      Object.values(snapshot.reception).flatMap((draft) =>
        Object.values(draft.attempts)
          .filter((attempt) => attempt.status !== "confirmed")
          .map((attempt) => attempt.idempotencyKey),
      ),
    ),
  ];
}

// A receipt is evidence for outcome review, never the original result payload.
// It is read-only and never re-executes the command.
export async function readReceipt(key: string): Promise<ReceiptState> {
  try {
    const result = await api<{ status?: string }>(
      `/staff/command-receipts/${encodeURIComponent(key)}`,
      "GET",
      undefined,
      undefined,
      undefined,
      { applicationScope: null, background: true },
    );
    return result.status === "committed" || result.status === "unresolved"
      ? result.status
      : "unavailable";
  } catch {
    return "unavailable";
  }
}

/**
 * Drops reception drafts whose only remaining work was a command the server
 * has already recorded. A committed receipt never advances a draft that still
 * holds other work: that draft is restored with its attempts left for review.
 */
export function withoutCommittedWork(
  snapshot: RecoveredSnapshot,
  receipts: Record<string, ReceiptState>,
): RecoveredSnapshot {
  const reception = Object.fromEntries(
    Object.entries(snapshot.reception).filter(([, draft]) => {
      const settled = structuredClone(draft);
      for (const attempt of Object.values(settled.attempts))
        if (receipts[attempt.idempotencyKey] === "committed")
          attempt.status = "confirmed";
      return hasReceptionDraftWork(settled);
    }),
  );
  return { clinical: snapshot.clinical, reception };
}

export async function readPatientName(patientId: string) {
  try {
    const patient = await api<Row>(
      `/staff/patients/${encodeURIComponent(patientId)}`,
      "GET",
      undefined,
      undefined,
      undefined,
      { background: true },
    );
    return text(patient?.name) || text(patient?.patientName);
  } catch {
    return undefined;
  }
}

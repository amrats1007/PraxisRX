import { RotateCcw } from "lucide-react";
import { api, type Row } from "../shared/api";
import type { ReceptionRow } from "./reception-model";
import { PreparationForm } from "../visits/visit-preparation-form";
import { useApp } from "../shared/ui";
import {
  registrationPolicyBlock,
  useRegistrationPolicy,
} from "../registration/registration-policy-access";

export function ReceptionVisitRestore({
  row,
  disabled,
  onSaved,
}: {
  row: ReceptionRow;
  disabled?: boolean;
  onSaved?: () => void;
}) {
  const { lang } = useApp();
  const blocked = registrationPolicyBlock(
    useRegistrationPolicy(),
    "restore",
    lang === "ar",
  );
  disabled = disabled || !!blocked;
  const label = lang === "ar" ? "إرجاع إلى آخر دور" : "Restore to End of Queue";
  const read = async (id: string) => {
    if (id !== row.visitId)
      throw new Error(
        lang === "ar"
          ? "راجع الزيارة الأصلية قبل الاسترجاع"
          : "Review the original visit before restoring",
      );
    const detail = await api<Row>(
      `/staff/reception/visits/${encodeURIComponent(id)}/preparation`,
    );
    const result = detail.visit;
    if (
      result.visitId !== id ||
      result.patientId !== row.patientId ||
      result.status !== "waiting" ||
      result.version <= row.version
    )
      throw new Error(
        lang === "ar"
          ? "لم يتم تأكيد استرجاع الزيارة الأصلية بعد"
          : "Restoration of the original visit has not been confirmed",
      );
    return result;
  };
  return (
    <fieldset
      className="reception-visit-restore"
      disabled={disabled}
      data-tooltip={blocked || undefined}
      aria-description={blocked || undefined}
    >
      <PreparationForm
        draftKey={`preparation:${row.visitId}`}
        stage="visit.restore"
        section="restore"
        version={row.version}
        path={`/staff/visits/${row.visitId}/restore`}
        body={(values) => ({ version: values.__version })}
        submitClassName="reception-icon-action"
        submitLabel={label}
        label={<RotateCcw size={18} aria-hidden="true" />}
        confirmation={{
          title:
            lang === "ar" ? "تأكيد إرجاع الزيارة" : "Confirm Visit Restoration",
          message:
            lang === "ar"
              ? "هل تريد إرجاع الزيارة إلى «منتظر»؟ ستُضاف إلى آخر الدور في قائمة الانتظار."
              : "Restore this visit to Waiting? It will be added at the end of the waiting list.",
          confirmLabel: lang === "ar" ? "تأكيد الإرجاع" : "Confirm Restore",
          subtitle:
            lang === "ar"
              ? "إعادة الزيارة إلى قائمة الانتظار"
              : "Return the visit to the waiting list",
          disabled,
        }}
        recoveryReview={{ scope: row.visitId, read, onAdopt: onSaved }}
        onSaved={onSaved}
      >
        {null}
      </PreparationForm>
    </fieldset>
  );
}

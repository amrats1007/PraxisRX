import { useState } from "react";
import { api } from "../shared/api";
import { formatDateTime } from "../shared/date-time";
import { Card, useApp } from "../shared/ui";

export type ReadinessState = { state: string; code: string };
export type OperationalReadiness = {
  storage: {
    volumeProtection: ReadinessState;
    serviceIdentity: ReadinessState;
    environmentQualification: ReadinessState;
  };
  local: ReadinessState & { snapshotAgeUpperBoundSeconds?: number };
  siteCopy: ReadinessState & { siteLossSurvival: ReadinessState };
  cloud: ReadinessState;
  rpo: ReadinessState & {
    targetSeconds: number;
    observedUpperBoundSeconds?: number;
  };
  rto: ReadinessState & { targetSeconds: number; observedSeconds?: number };
};
export type OperationalIncident = {
  code: string;
  severity: string;
  ownerRole: string;
  assigneeId?: string;
  firstSeen: string;
  resolvedAt?: string;
  acknowledgedAt?: string;
  acknowledgedBy?: string;
  occurrences: number;
  escalatesAfterSeconds: number;
};

const runbooks: Record<string, [string, string]> = {
  backup_failed: [
    "راجع المساحة وصلاحية مجلد النسخ، وأنشئ نقطة استعادة جديدة وتحقق منها.",
    "Check capacity and backup-directory access, then create and verify a recovery point.",
  ],
  backup_stale: [
    "راجع جدولة النسخ وأنشئ نقطة استعادة حديثة؛ نجاح الرفع وحده لا يعالج تأخر النسخة المحلية.",
    "Check the schedule and create a fresh recovery point. Upload success alone does not repair a stale local backup.",
  ],
  recovery_point_unknown: [
    "أنشئ نسخة حديثة ذات وقت التقاط معروف واختبر استعادتها؛ وقت اكتمال النسخ وحده لا يثبت RPO.",
    "Create a backup with a known snapshot time and verify recovery. Completion time alone does not establish RPO.",
  ],
  data_space_low: [
    "وسّع مساحة البيانات أو احذف ملفات مؤقتة معتمدة فقط. لا تحذف القاعدة أو WAL أو المرفقات يدويًا.",
    "Extend data capacity or remove approved temporary files. Never manually delete the database, WAL or attachments.",
  ],
  backup_space_low: [
    "وسّع مساحة النسخ واستخدم سياسة الاحتفاظ المدعومة. لا تحذف الأجسام المشفرة يدويًا.",
    "Extend backup capacity and use supported retention. Never delete encrypted objects manually.",
  ],
  cloud_backup_failed: [
    "راجع اتصال المزود وبياناته ثم تحقق من التسليم. وظائف العيادة المحلية مستقلة.",
    "Check provider connectivity and credentials, then verify delivery. Local clinic functions remain independent.",
  ],
};

export function OperationalHealth({
  readiness,
  incidents = [],
  status,
  reload,
  stale,
}: {
  readiness?: OperationalReadiness;
  incidents?: OperationalIncident[];
  status?: string;
  reload: () => void;
  stale: boolean;
}) {
  const { lang, actor, online, notify } = useApp();
  const ar = lang === "ar";
  const [busy, setBusy] = useState("");
  const states: Record<string, string> = {
    active: ar ? "نشط" : "Active",
    unconfigured: ar ? "غير مهيأ" : "Unconfigured",
    unknown: ar ? "غير معروف" : "Unknown",
    failed: ar ? "فاشل" : "Failed",
    disabled: ar ? "معطل" : "Disabled",
  };
  const label = (s?: ReadinessState) =>
    states[s?.state || "unknown"] || states.unknown;
  const rows: [string, ReadinessState | undefined][] = [
    [
      ar ? "حماية أحجام التخزين" : "Volume Protection",
      readiness?.storage.volumeProtection,
    ],
    [
      ar ? "هوية خدمة Windows" : "Windows Service Identity",
      readiness?.storage.serviceIdentity,
    ],
    [
      ar ? "تأهيل الجهاز والمتصفح" : "Device and Browser Qualification",
      readiness?.storage.environmentQualification,
    ],
    [ar ? "النسخة المحلية" : "Local Copy", readiness?.local],
    [
      ar ? "نسخة مستقلة عن الموقع" : "Independent Site Copy",
      readiness?.siteCopy.siteLossSurvival,
    ],
    [ar ? "النسخة السحابية" : "Cloud Copy", readiness?.cloud],
    [ar ? "قياس أقصى فقد للبيانات RPO" : "Measured RPO", readiness?.rpo],
    [ar ? "قياس زمن التعافي RTO" : "Measured RTO", readiness?.rto],
  ];
  return (
    <Card
      title={
        ar
          ? "التعافي والمتابعة التشغيلية"
          : "Recovery and Operational Follow-Up"
      }
    >
      <p>
        {ar
          ? "هذه حالات مستقلة. الإعداد أو نجاح النسخ لا يثبت استعادة الموقع أو زمن التعافي؛ يلزم دليل اختبار فعلي."
          : "These states are independent. Configuration or backup completion does not prove site recovery or recovery time; an actual drill is required."}
      </p>
      <dl className="health-details">
        {rows.map(([title, state]) => (
          <div key={title}>
            <dt>{title}</dt>
            <dd>{label(state)}</dd>
          </div>
        ))}
      </dl>
      {readiness?.local.snapshotAgeUpperBoundSeconds !== undefined && (
        <p>
          {ar
            ? "الحد الأعلى لعمر لقطة النسخة المحلية (دقيقة)"
            : "Local snapshot age upper bound (minutes)"}
          :{" "}
          <bdi>
            {Math.ceil(readiness.local.snapshotAgeUpperBoundSeconds / 60)}
          </bdi>
        </p>
      )}
      {status === "unavailable" && (
        <p role="alert">
          {ar
            ? "تعذر تحميل سجل المتابعة؛ لا يعني ذلك عدم وجود أعطال."
            : "The follow-up register is unavailable; this does not mean there are no faults."}
        </p>
      )}
      {incidents
        .filter((i) => !i.resolvedAt)
        .map((item) => (
          <section className="draft-conflict" key={item.code}>
            <p>
              <strong>{runbooks[item.code]?.[ar ? 0 : 1] || item.code}</strong>
            </p>
            <p>
              {ar ? "المسؤول" : "Owner"}:{" "}
              <bdi>
                {item.assigneeId ||
                  (ar
                    ? "مسؤول إدارة العيادة — لم يتسلمها شخص بعد"
                    : "Clinic administrator — not yet claimed")}
              </bdi>
            </p>
            <p>
              {ar ? "بدأت" : "Opened"}:{" "}
              <time dateTime={item.firstSeen}>
                {formatDateTime(
                  new Date(item.firstSeen),
                  ar ? "ar-EG" : "en-GB",
                  { dateStyle: "short", timeStyle: "medium" },
                )}
              </time>
            </p>
            {Date.now() - Date.parse(item.firstSeen) >
              item.escalatesAfterSeconds * 1000 && (
              <p>
                {ar
                  ? "تجاوزت مهلة المتابعة؛ يلزم تصعيدها لمسؤول العيادة."
                  : "The follow-up deadline has elapsed; escalate to the clinic administrator."}
              </p>
            )}
            <p>
              {item.acknowledgedAt
                ? ar
                  ? "تم الإقرار بالمتابعة؛ ما زال السبب قائمًا."
                  : "Follow-up acknowledged; the cause remains active."
                : ar
                  ? "بانتظار الإقرار والمتابعة."
                  : "Awaiting acknowledgment and follow-up."}
            </p>
            {!item.acknowledgedAt &&
              (actor?.permissions.includes("settings.manage") ||
                actor?.permissions.includes("*")) && (
                <button
                  type="button"
                  disabled={!online || stale || !!busy}
                  onClick={async () => {
                    setBusy(item.code);
                    try {
                      await api(
                        `/staff/health/incidents/${encodeURIComponent(item.code)}/ack`,
                        "POST",
                        { occurrences: item.occurrences },
                      );
                      reload();
                    } catch (error) {
                      notify(
                        error instanceof Error ? error.message : String(error),
                        true,
                      );
                    } finally {
                      setBusy("");
                    }
                  }}
                >
                  {ar
                    ? "أتولى متابعة هذه الحالة"
                    : "Take Responsibility for Follow-Up"}
                </button>
              )}
          </section>
        ))}
    </Card>
  );
}

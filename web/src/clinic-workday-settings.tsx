import { useState } from "react";
import { api, ApiError, type Row } from "./api";
import { hasOperation } from "./permissions";
import { displayLocale } from "./i18n";
import { Card, CommandForm, Field, useApp } from "./ui";
import {
  AdministrationSection,
  AdministrationStatus,
  AdministrationSummary,
} from "./administration-design";

type WorkdayDefinition = {
  closesAt: string;
  closesNextDay: boolean;
};

type StoredDefinition = Partial<WorkdayDefinition> & { startsAt?: string };

const initialDefinition: WorkdayDefinition = {
  closesAt: "06:00",
  closesNextDay: true,
};

// Legacy visits close at the next start, rather than at the old hours end.
function cutoffDefinition(stored?: StoredDefinition): WorkdayDefinition {
  if (!stored) return { ...initialDefinition };
  return stored.closesAt !== undefined
    ? { closesAt: stored.closesAt, closesNextDay: !!stored.closesNextDay }
    : { closesAt: stored.startsAt || "", closesNextDay: true };
}

export function ClinicWorkdaySettings({
  values,
  refreshing,
  readError,
  reload,
}: {
  values: Row;
  refreshing: boolean;
  readError: string;
  reload: () => void;
}) {
  const { actor, lang } = useApp();
  const ar = lang === "ar";
  const [confirmed, setConfirmed] = useState(values);
  const schedule = confirmed.schedule || {};
  const stored = schedule.workday as StoredDefinition | undefined;
  const [draft, setDraft] = useState<WorkdayDefinition>(() =>
    cutoffDefinition(stored),
  );
  const [uncertain, setUncertain] = useState(false);
  const maySave = hasOperation(
    actor,
    stored ? "settings.manage" : "settings.create",
  );
  const snapshot = confirmed._workday as Row | undefined;
  const boundary = snapshot?.nextDayAt
    ? cairoDateTime(snapshot.nextDayAt, lang)
    : "";
  return (
    <Card
      className="clinic-workday-settings"
      title={ar ? "الإغلاق التلقائي للزيارات" : "Automatic visit closure"}
    >
      <AdministrationSummary>
        <AdministrationStatus tone={stored ? "success" : "warning"}>
          {stored
            ? ar
              ? "موعد الإغلاق مفعّل"
              : "Closure time active"
            : ar
              ? "موعد الإغلاق غير مفعّل"
              : "Closure time inactive"}
        </AdministrationStatus>
        {snapshot && (
          <span>
            {ar ? "يوم الزيارات الجاري" : "Current visit date"}:{" "}
            <strong>
              <bdi dir="ltr">{snapshot.day}</bdi>
            </strong>
          </span>
        )}
      </AdministrationSummary>
      <p className="muted">
        {ar
          ? "موعد واحد بتوقيت القاهرة لإغلاق جميع الزيارات المفتوحة في حالات منتظر، وبالغرفة، وتم الكشف، وملغى. يظل تسجيل حضور حجوزات يوم الزيارة متاحًا حتى هذا الموعد، وتبقى الزيارات المغلقة محفوظة وقابلة للتعديل من سجل زيارات المريض."
          : "One Cairo-time cutoff closes all open waiting, in-room, examined and cancelled visits. Attendance for the booking date remains available until this cutoff. Closed visits remain saved and editable from the patient's visit history."}
      </p>
      {!stored && (
        <p className="callout">
          {ar
            ? "لم يُفعّل موعد الإغلاق بعد. سيغلق التفعيل الزيارات التي تجاوزت موعد إغلاقها، مع حفظ بياناتها وآخر حالاتها. الموعد أدناه مثال قابل للتعديل؛ الحفظ يفعّل التعريف."
            : "The cutoff is not activated yet. Activation will close visits past their deadline, retaining their data and last status. The time below is an editable example; saving activates the definition."}
        </p>
      )}
      {snapshot && (
        <p className="callout">
          {ar ? "تاريخ يوم الزيارات الجاري: " : "Current visit date: "}
          <bdi dir="ltr">{snapshot.day}</bdi>
          {ar ? "؛ موعد إغلاق زياراته المحفوظ: " : "; saved closure: "}
          {boundary}.
        </p>
      )}
      {readError && (
        <p role="alert" className="callout">
          {readError}
        </p>
      )}
      <CommandForm
        editFirst={!!stored}
        editKey={`workday:${confirmed._versions?.schedule ?? 0}`}
        reset={false}
        disabled={!maySave || refreshing || !!readError || uncertain}
        onCancel={() => setDraft(cutoffDefinition(stored))}
        onSubmit={async () => {
          if (!maySave) return;
          if (!validDefinition(draft))
            throw Error(
              ar
                ? "أدخل موعد إغلاق صحيحًا."
                : "Enter a valid visit closure time.",
            );
          try {
            await api("/staff/settings/schedule", "PUT", {
              version: confirmed._versions?.schedule ?? 0,
              value: { ...schedule, workday: draft },
            });
          } catch (error) {
            if (error instanceof ApiError && error.httpStatus === 409) reload();
            throw error;
          }
          // Read the authoritative schedule and saved boundaries before another edit.
          setUncertain(true);
          try {
            const saved = await api<Row>("/staff/settings");
            setConfirmed(saved);
            setDraft(cutoffDefinition(saved.schedule.workday));
            setUncertain(false);
            reload();
          } catch (error) {
            reload();
            throw error;
          }
        }}
      >
        <AdministrationSection
          className="wide administration-settings-group"
          title={ar ? "موعد الإغلاق" : "Closure schedule"}
        >
          <Field
            name="closesAt"
            type="time"
            label={ar ? "موعد إغلاق الزيارات" : "Visit closure time"}
            defaultValue={draft.closesAt}
            onValue={(closesAt) => setDraft({ ...draft, closesAt })}
            required
          />
          <Field
            name="closureDay"
            label={ar ? "يوم الإغلاق" : "Closure day"}
            defaultValue={draft.closesNextDay ? "next" : "same"}
            onValue={(value) =>
              setDraft({ ...draft, closesNextDay: value === "next" })
            }
            options={[
              { value: "same", label: ar ? "نفس اليوم" : "Same day" },
              { value: "next", label: ar ? "اليوم التالي" : "Next day" },
            ]}
          />
        </AdministrationSection>
        <div className="wide" aria-live="polite">
          <p>
            {ar
              ? "المعاينة: تُغلق زيارات تاريخ الحجز تلقائيًا الساعة "
              : "Preview: visits for the booking date close automatically at "}
            <bdi dir="ltr">{draft.closesAt}</bdi>
            {draft.closesNextDay
              ? ar
                ? " في اليوم التالي"
                : " the next day"
              : ar
                ? " في نفس اليوم"
                : " the same day"}
            {ar
              ? ". يمكن تسجيل حضور حجوزات ذلك التاريخ حتى هذا الموعد؛ وعنده تُغلق الزيارات المفتوحة."
              : ". Attendance for that booking date is available until this instant, when its open visits close."}
          </p>
          {stored && (
            <p className="callout">
              {ar
                ? "يسري موعد الإغلاق الجديد على يوم الزيارات الجاري فور الحفظ. إذا كان الموعد الجديد قد مضى، تُغلق زياراته المفتوحة فورًا وتخرج من قائمة الانتظار، مع بقائها محفوظة في سجل المريض."
                : "Saving applies the new cutoff to the current visit date. If the new time has already passed, its open visits close immediately and leave the waiting list, while remaining in patient history."}
            </p>
          )}
        </div>
      </CommandForm>
    </Card>
  );
}

function validDefinition(value: WorkdayDefinition) {
  const validTime = (time: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
  return validTime(value.closesAt);
}

function cairoDateTime(value: string, lang: string) {
  const time = new Date(value);
  if (!Number.isFinite(time.getTime())) return "—";
  return new Intl.DateTimeFormat(displayLocale(lang === "ar" ? "ar" : "en"), {
    timeZone: "Africa/Cairo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(time);
}

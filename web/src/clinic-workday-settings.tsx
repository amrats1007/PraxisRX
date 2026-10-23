import { useState } from "react";
import { api, ApiError, type Row } from "./api";
import { hasOperation } from "./permissions";
import { displayLocale } from "./i18n";
import { Card, CommandForm, Field, useApp } from "./ui";

type WorkdayDefinition = {
  startsAt: string;
  endsAt: string;
  endsNextDay: boolean;
};

const initialDefinition: WorkdayDefinition = {
  startsAt: "12:00",
  endsAt: "22:00",
  endsNextDay: false,
};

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
  const { actor, lang, navigate } = useApp();
  const ar = lang === "ar";
  const [confirmed, setConfirmed] = useState(values);
  const schedule = confirmed.schedule || {};
  const stored = schedule.workday as WorkdayDefinition | undefined;
  const [draft, setDraft] = useState<WorkdayDefinition>(() => ({
    ...(stored || initialDefinition),
  }));
  const [uncertain, setUncertain] = useState(false);
  const maySave = hasOperation(
    actor,
    stored ? "settings.manage" : "settings.create",
  );
  const snapshot = confirmed._workday as Row | undefined;
  const changed = !!stored && JSON.stringify(draft) !== JSON.stringify(stored);
  const editedStart = !!stored && draft.startsAt !== stored.startsAt;
  const pendingStart =
    !!stored &&
    !!snapshot &&
    draft.startsAt !== cairoClock(snapshot.startsAt) &&
    draft.startsAt !== cairoClock(snapshot.nextDayAt);
  const startChanged =
    snapshot && editedStart
      ? draft.startsAt !== cairoClock(snapshot.nextDayAt)
      : editedStart || pendingStart;
  const boundary = snapshot?.nextDayAt
    ? cairoDateTime(snapshot.nextDayAt, lang)
    : "";
  return (
    <Card
      className="clinic-workday-settings"
      title={ar ? "تعريف يوم عمل العيادة" : "Clinic workday definition"}
    >
      <p className="muted">
        {ar
          ? "تعريف مركزي للعيادة يستخدمه الطبيب والاستقبال تلقائيًا بتوقيت القاهرة. تُغلق الزيارات عند بداية يوم التشغيل التالي، وتبقى قابلة للتعديل من سجل زيارات المريض."
          : "One clinic definition applies automatically to doctors and reception in Cairo time. Visits close at the next workday start and remain editable from the patient's visit history."}
      </p>
      {!stored && (
        <p className="callout">
          {ar
            ? "لم يُفعّل يوم العمل بعد. سيغلق التفعيل الزيارات السابقة لبداية يوم التشغيل الجاري، مع حفظ بياناتها وآخر حالاتها. الأوقات أدناه مثال قابل للتعديل؛ الحفظ يفعّل التعريف."
            : "The workday is not activated yet. Activation will close visits from before the current workday start, retaining their data and last status. The times below are an editable example; saving activates the definition."}
        </p>
      )}
      {snapshot && (
        <p className="callout">
          {ar ? "يوم التشغيل الجاري: " : "Current workday: "}
          {cairoDateTime(snapshot.startsAt, lang)}
          {ar ? "؛ نهاية ساعات العمل: " : "; working hours end: "}
          {cairoDateTime(snapshot.endsAt, lang)}
          {ar ? "؛ إغلاق زياراته تلقائيًا: " : "; automatic visit closure: "}
          {boundary}.
        </p>
      )}
      {readError && (
        <p role="alert" className="callout">
          {readError}
        </p>
      )}
      <CommandForm
        editFirst
        editKey={`workday:${confirmed._versions?.schedule ?? 0}`}
        reset={false}
        disabled={!maySave || refreshing || !!readError || uncertain}
        onCancel={() => navigate?.("hours")}
        onSubmit={async () => {
          if (!maySave) return;
          if (!validDefinition(draft))
            throw Error(
              ar
                ? "يجب أن تكون نهاية ساعات العمل بعد البداية وبحد أقصى بداية اليوم التالي."
                : "Working hours must end after the start and no later than the next day's start.",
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
            setDraft({ ...saved.schedule.workday });
            setUncertain(false);
            reload();
          } catch (error) {
            reload();
            throw error;
          }
        }}
      >
        <Field
          name="startsAt"
          type="time"
          label={ar ? "بداية يوم العمل" : "Workday start"}
          defaultValue={draft.startsAt}
          onValue={(startsAt) => setDraft({ ...draft, startsAt })}
          required
        />
        <Field
          name="endsAt"
          type="time"
          label={ar ? "نهاية ساعات العمل" : "Working hours end"}
          defaultValue={draft.endsAt}
          onValue={(endsAt) => setDraft({ ...draft, endsAt })}
          required
        />
        <Field
          name="endDay"
          label={ar ? "يوم النهاية" : "End day"}
          defaultValue={draft.endsNextDay ? "next" : "same"}
          onValue={(value) =>
            setDraft({ ...draft, endsNextDay: value === "next" })
          }
          options={[
            { value: "same", label: ar ? "نفس اليوم" : "Same day" },
            { value: "next", label: ar ? "اليوم التالي" : "Next day" },
          ]}
        />
        <div className="wide" aria-live="polite">
          <p>
            {ar
              ? "المعاينة: يبدأ يوم العمل الساعة "
              : "Preview: the workday starts at "}
            <bdi dir="ltr">{draft.startsAt}</bdi>
            {ar ? "؛ تنتهي ساعات العمل الساعة " : "; working hours end at "}
            <bdi dir="ltr">{draft.endsAt}</bdi>
            {draft.endsNextDay
              ? ar
                ? " في اليوم التالي"
                : " the next day"
              : ar
                ? " في نفس اليوم"
                : " the same day"}
            {ar ? "؛ تُغلق زياراته عند " : "; its visits close at "}
            <bdi dir="ltr">{draft.startsAt}</bdi>
            {ar
              ? " في اليوم التالي، وليس عند نهاية ساعات العمل."
              : " the next day, at the next workday start."}
          </p>
          {(changed || pendingStart) && (
            <p className="callout">
              {startChanged
                ? ar
                  ? `يبقى اليوم الجاري حتى موعد إغلاقه المحفوظ${boundary ? ": " + boundary : ""}. يبدأ عنده يوم انتقالي وينتهي الساعة ${draft.startsAt} في التاريخ التالي؛ وقد يكون أقصر أو أطول من المعتاد. يحتفظ اليوم الانتقالي بساعات العمل السابقة حتى حده الجديد؛ ثم يسري التعريف الجديد كاملًا.`
                  : `The current workday keeps its saved closure${boundary ? ": " + boundary : ""}. A transition workday starts then and ends at ${draft.startsAt} on the following calendar date; it may be shorter or longer than usual. It keeps the previous working hours, capped at its new boundary. The full new definition applies after that.`
                : ar
                  ? `تظل حدود اليوم الجاري ثابتة. تُطبق نهاية ساعات العمل الجديدة على أيام التشغيل اللاحقة${boundary ? " التي تبدأ عند " + boundary : ""}.`
                  : `The current workday boundaries stay fixed. The new working hours end applies to subsequent workdays${boundary ? " starting at " + boundary : ""}.`}
            </p>
          )}
        </div>
      </CommandForm>
    </Card>
  );
}

function validDefinition(value: WorkdayDefinition) {
  const validTime = (time: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
  if (!validTime(value.startsAt) || !validTime(value.endsAt)) return false;
  return value.endsNextDay
    ? value.endsAt <= value.startsAt
    : value.endsAt > value.startsAt;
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

function cairoClock(value: string) {
  const time = new Date(value);
  if (!Number.isFinite(time.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Cairo",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(time);
}

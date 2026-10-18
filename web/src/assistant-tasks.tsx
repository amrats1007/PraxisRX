import { useEffect, useState } from "react";
import type { ReceptionDraft } from "./reception-state";
import { parse, type Row } from "./api";
import { Badge, Card, State, More, date, useApp, useResource } from "./ui";
import { TaskCompletion } from "./clinical";
import { RegistrationDialog } from "./registration-dialog";
import Modal from "./modal";
import { PatientIdentity } from "./patient-search";
import { PatientName } from "./patient-name";
import {
  AppointmentSchedule,
  LinkedAppointmentSchedule,
} from "./appointment-schedule";
import {
  receptionCapabilities,
  receptionLabel,
  receptionPatientReference,
  type AssistantTask,
} from "./reception-model";
import "./reception-apps.css";
function taskStatusLabel(value: string, ar: boolean) {
  return value === "cancelled"
    ? ar
      ? "أُلغيت المهمة"
      : "Cancelled"
    : taskLabel(value, ar);
}
function taskLabel(value: string, ar: boolean) {
  const labels: Record<string, string[]> = {
    pending: ["تحتاج التنفيذ", "Pending work"],
    completed: ["تم التنفيذ", "Completed"],
    vaccine: ["تطعيم", "Vaccination"],
    vaccination: ["تطعيم", "Vaccination"],
    administer_vaccine: ["إعطاء تطعيم", "Administer vaccine"],
    call: ["اتصال بالأسرة", "Call family"],
    followup: ["حجز متابعة", "Follow-up booking"],
    followup_review: ["مراجعة حجز المتابعة", "Follow-up booking review"],
    created: ["توصية مُعتمدة", "Released recommendation"],
    booked: ["تم الحجز", "Booked"],
    cancelled: ["أُلغي الحجز", "Booking cancelled"],
    reopened: ["أعيد فتح المهمة", "Task reopened"],
    source_review: ["تغيّرت توصية الطبيب", "Recommendation changed"],
    declined: ["اعتذار عن التنفيذ", "Declined"],
    task_cancelled: ["أُلغيت المهمة", "Task cancelled"],
  };
  return labels[value]?.[ar ? 0 : 1] || value;
}
export function AssistantTasks({ clinic }: { clinic: Row }) {
  const {
      actor,
      lang,
      workflowContext,
      receptionAccessPending,
      receptionDrafts,
      t,
    } = useApp(),
    ar = lang === "ar",
    c = receptionCapabilities(actor);
  const [filterDraft] = useState(
    () =>
      receptionDrafts.current["tasks:filters"] ||
      (receptionDrafts.current["tasks:filters"] = {
        key: "tasks:filters",
        context: {},
        completedStages: [],
        versions: {},
        sections: { taskFilters: {} },
        attempts: {},
      }),
  );
  const storedFilters = filterDraft.sections.taskFilters || {};
  const [kind, setKind] = useState(storedFilters.kind || ""),
    [status, setStatus] = useState(storedFilters.status ?? "pending"),
    [due, setDue] = useState(storedFilters.due || ""),
    [childOnly, setChildOnly] = useState(
      storedFilters.childOnly ?? !!workflowContext?.patientId,
    ),
    [selected, setSelected] = useState<AssistantTask | null>(null),
    [completion, setCompletion] = useState<AssistantTask | null>(null),
    [historyTask, setHistory] = useState(""),
    [notice, setNotice] = useState("");
  useEffect(() => {
    if (c.tasks && receptionDrafts.current["tasks:filters"] === filterDraft)
      filterDraft.sections.taskFilters = { kind, status, due, childOnly };
  }, [kind, status, due, childOnly, c.tasks]);
  const query = new URLSearchParams({ limit: "25" });
  if (kind) query.set("kind", kind);
  if (status) query.set("status", status);
  if (due) query.set("due", due);
  if (childOnly && workflowContext?.patientId)
    query.set("patientId", workflowContext.patientId);
  const tasks = useResource<AssistantTask[]>(
    c.tasks && !receptionAccessPending ? "/staff/tasks?" + query : null,
    "page",
  );
  const history = useResource<Row[]>(
    c.tasks && !receptionAccessPending && historyTask
      ? `/staff/tasks/${historyTask}/history?limit=25`
      : null,
  );
  const stock = useResource<Row>(
    c.tasks &&
      ["clinical.write", "vaccinations.administer", "stock.manage"].some((p) =>
        actor?.permissions.some((v) => v === "*" || v === p),
      )
      ? "/staff/vaccine-options"
      : null,
  );
  const completionTask = completion
    ? tasks.data?.find((task) => task.id === completion.id) || completion
    : null;
  useEffect(() => {
    if (
      !completion ||
      !tasks.data ||
      tasks.loading ||
      tasks.fetching ||
      tasks.error
    )
      return;
    const current = tasks.data.find((task) => task.id === completion.id);
    if (!current || current.status !== "pending") setCompletion(null);
  }, [completion?.id, tasks.data, tasks.loading, tasks.fetching, tasks.error]);
  if (!c.tasks || actor?.mustChangePassword)
    return (
      <p role="status">
        {ar ? "يلزم إذن إدارة المهام" : "Task management access is required"}
      </p>
    );
  return (
    <section className="assistant-tasks reception-app-panel">
      <div className="toolbar">
        <label className="field">
          <span>{ar ? "نوع المهمة" : "Task kind"}</span>
          <select
            aria-label={ar ? "نوع المهمة" : "Task kind"}
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            <option value="">{ar ? "جميع الأنواع" : "All kinds"}</option>
            {Array.from(
              new Set([
                "followup",
                "followup_review",
                "vaccine",
                "call",
                ...(tasks.data || []).map((task) => task.kind),
              ]),
            ).map((value) => (
              <option key={value} value={value}>
                {taskLabel(value, ar)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{ar ? "حالة المهمة" : "Task status"}</span>
          <select
            aria-label={ar ? "حالة المهمة" : "Task status"}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">
              {ar ? "سجل جميع المهام" : "All task history"}
            </option>
            {["pending", "completed", "declined", "cancelled"].map((value) => (
              <option key={value} value={value}>
                {taskStatusLabel(value, ar)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{ar ? "الاستحقاق" : "Due date"}</span>
          <select
            aria-label={ar ? "الاستحقاق" : "Due date"}
            value={due}
            onChange={(e) => setDue(e.target.value)}
          >
            <option value="">{ar ? "كل المواعيد" : "All dates"}</option>
            <option value="overdue">{ar ? "متأخرة" : "Overdue"}</option>
            <option value="today">{ar ? "مستحقة اليوم" : "Due today"}</option>
            <option value="upcoming">{ar ? "قادمة" : "Upcoming"}</option>
          </select>
        </label>
        {workflowContext?.patientId && (
          <label>
            <input
              type="checkbox"
              checked={childOnly}
              onChange={(e) => setChildOnly(e.target.checked)}
            />
            {ar ? "الطفل المحدد فقط" : "Selected child only"}
          </label>
        )}
        <button onClick={() => tasks.reload()}>
          {ar ? "تحديث المهام" : "Refresh tasks"}
        </button>
      </div>
      {notice && <p role="status">{notice}</p>}
      <State
        resource={{
          loading: tasks.loading,
          error: tasks.error,
          reload: tasks.reload,
        }}
      >
        {(tasks.data || []).map((task) => {
          const body = parse(task.body) || {},
            source = task.source || body,
            coordination = ["followup", "followup_review"].includes(task.kind);
          return (
            <Card
              key={task.id}
              title={task.title}
              className="reception-task-row"
              aside={
                <span className="reception-app-pill" data-status={task.status}>
                  {taskStatusLabel(task.status, ar)}
                </span>
              }
            >
              <strong className="reception-task-patient">
                <PatientName>
                  {task.patientName || receptionPatientReference(task)}
                </PatientName>
              </strong>
              <p className="reception-task-instructions">{body.instructions}</p>
              <div className="reception-app-status">
                <Badge>{taskLabel(task.kind, ar)}</Badge>
                {task.visitId && (
                  <Badge>{ar ? "من زيارة سابقة" : "From a prior visit"}</Badge>
                )}
              </div>
              {coordination && (
                <div className="task-source">
                  <span>{taskLabel(task.kind, ar)}</span>
                  {source.doctorName && (
                    <span>
                      {ar ? "الطبيب: " : "Doctor: "}
                      {source.doctorName}
                    </span>
                  )}
                  {task.visitId && (
                    <span>
                      {ar ? "الزيارة الأصلية: " : "Source visit: "}
                      {task.visitId}
                    </span>
                  )}
                  {source.targetDate ? (
                    <span>
                      {ar ? "التاريخ المطلوب: " : "Target date: "}
                      {source.targetDate}
                    </span>
                  ) : (
                    <span>
                      {ar ? "الوصف الزمني: " : "Timeframe: "}
                      {source.timeframe || "—"}
                    </span>
                  )}
                </div>
              )}
              {task.activeAppointment && (
                <p className="callout">
                  {ar ? "الموعد المرتبط: " : "Linked appointment: "}
                  <AppointmentSchedule
                    appointment={task.activeAppointment}
                    lang={lang}
                  />{" "}
                  ·{" "}
                  <Badge status={task.activeAppointment.status}>
                    {receptionLabel(task.activeAppointment.status, lang)}
                  </Badge>
                </p>
              )}
              {coordination && (
                <button
                  disabled={receptionAccessPending}
                  onClick={() => setHistory(task.id)}
                >
                  {ar ? "مراجعة سجل المهمة" : "Review task history"}
                </button>
              )}
              {task.kind === "followup" &&
                task.status === "pending" &&
                !task.activeAppointment &&
                (c.booking && task.source && task.bookingEligible !== false ? (
                  <button
                    disabled={receptionAccessPending}
                    onClick={() => {
                      setNotice("");
                      setSelected(task);
                    }}
                  >
                    {ar ? "حجز متابعة" : "Book follow-up"}
                  </button>
                ) : (
                  <p className="muted">
                    {!c.booking
                      ? ar
                        ? "يلزم إذن إدارة المواعيد لحجز هذه المتابعة"
                        : "Appointment management access is required to book this follow-up"
                      : ar
                        ? "تحتاج المهمة مراجعة مصدر توصية الطبيب قبل الحجز"
                        : "Review the doctor's released source before booking this task"}
                  </p>
                ))}
              {task.status === "pending" && (
                <button
                  disabled={receptionAccessPending}
                  onClick={() => setCompletion(task)}
                >
                  {ar ? "استكمال المهمة" : "Complete task"}
                </button>
              )}
            </Card>
          );
        })}
        {tasks.data?.length === 0 && (
          <p className="reception-app-empty">
            {ar ? "لا توجد مهام تطابق الفلاتر" : "No tasks match these filters"}
          </p>
        )}
      </State>
      <div className="pagination">
        <button
          disabled={!tasks.hasPrevious || tasks.loading}
          onClick={tasks.previousPage}
        >
          {ar ? "السابق" : "Previous"}
        </button>
        <span>
          {ar ? "صفحة " : "Page "}
          {tasks.page}
        </span>
        <button
          disabled={!tasks.hasMore || tasks.loadingMore}
          onClick={tasks.loadMore}
        >
          {ar ? "التالي" : "Next"}
        </button>
      </div>
      {historyTask && (
        <Card
          title={ar ? "سجل تنسيق المتابعة" : "Follow-up coordination history"}
          className="reception-task-history"
          aside={
            <button onClick={() => setHistory("")}>
              {ar ? "إغلاق السجل" : "Close history"}
            </button>
          }
        >
          <State resource={history}>
            {(history.data || []).map((row) => (
              <div key={row.id} className="task-history-row">
                <strong>{taskLabel(row.event, ar)}</strong>
                <span>{date(row.createdAt, lang)}</span>
                {row.reason && <p>{row.reason}</p>}
                {row.appointmentId && (
                  <p>
                    {ar ? "الموعد: " : "Appointment: "}
                    {row.appointmentId} ·{" "}
                    <LinkedAppointmentSchedule appointment={row} lang={lang} />{" "}
                    ·{" "}
                    <Badge status={row.appointmentStatus}>
                      {receptionLabel(row.appointmentStatus, lang)}
                    </Badge>
                  </p>
                )}
              </div>
            ))}
            {history.data?.length === 0 && (
              <p>
                {ar
                  ? "لا يوجد سجل حجز لهذه المهمة"
                  : "No booking history for this task"}
              </p>
            )}
          </State>
          <More resource={history} />
        </Card>
      )}
      {selected && (
        <RegistrationDialog
          clinic={clinic}
          followupTask={selected}
          initialMode="booking"
          onClose={() => setSelected(null)}
          onSaved={() => {
            setSelected(null);
            setNotice(ar ? "تم حجز المتابعة" : "Follow-up booking confirmed");
            tasks.reload();
          }}
        />
      )}
      {completionTask && !receptionAccessPending && (
        <Modal
          id="reception-task-completion-dialog"
          title={ar ? "استكمال المهمة" : "Complete task"}
          subtitle={
            parse(completionTask.body)?.instructions || completionTask.title
          }
          closeLabel={t("close")}
          onClose={() => setCompletion(null)}
        >
          <div className="reception-registration-identity">
            <PatientIdentity
              patient={{
                id: completionTask.patientId,
                name: completionTask.patientName,
              }}
            />
          </div>
          <AssistantTaskCompletion
            key={completionTask.id}
            task={completionTask}
            stock={stock.data || {}}
          />
          <div className="reception-dialog-footer">
            <button type="button" onClick={() => setCompletion(null)}>
              {ar ? "العودة للمهام" : "Back to tasks"}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}

function AssistantTaskCompletion({
  task,
  stock,
}: {
  task: AssistantTask;
  stock: Row;
}) {
  const { receptionDrafts, receptionAccessPending, lang } = useApp(),
    ar = lang === "ar",
    key = `task-completion:${task.id}`;
  const [saved] = useState<ReceptionDraft>(
    () =>
      receptionDrafts.current[key] ||
      (receptionDrafts.current[key] = {
        key,
        context: {
          taskId: task.id,
          patientId: task.patientId,
          patientName: task.patientName,
          visitId: task.visitId,
        },
        completedStages: [],
        versions: { task: task.version },
        sections: { taskReview: { task }, taskCompletion: {} },
        attempts: {},
      }),
  );
  const [, render] = useState(0),
    snapshot = saved.sections.taskReview?.task || task,
    fields = saved.sections.taskCompletion || {},
    stale = task.version !== saved.versions.task;
  return (
    <>
      {stale && (
        <p className="callout">
          {ar
            ? "تغيّرت المهمة؛ راجع تعليماتها الحالية قبل تسجيل التنفيذ"
            : "The task changed; review its current instructions before recording completion"}
          <button
            disabled={receptionAccessPending}
            onClick={() => {
              saved.sections.taskReview = { task };
              saved.versions.task = task.version;
              render((v) => v + 1);
            }}
          >
            {ar
              ? "مراجعة تعليمات التنفيذ الحالية"
              : "Review updated completion task"}
          </button>
        </p>
      )}
      <fieldset disabled={stale || receptionAccessPending}>
        <TaskCompletion
          key={`${task.id}:${saved.versions.task}`}
          task={snapshot}
          stock={stock}
          allowComplete={task.kind !== "followup"}
          requireReason={task.kind === "followup_review"}
          statusLabel={(value) => taskStatusLabel(value, ar)}
          draft={fields}
          onDraft={(value) => {
            if (receptionDrafts.current[key] === saved)
              saved.sections.taskCompletion = value;
          }}
        />
      </fieldset>
    </>
  );
}

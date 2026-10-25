import { useEffect, useState } from "react";
import { ApplicationScope, useApplicationMutation } from "./application-access";
import { FamilyMessageComposer } from "./family-message-composer";
import { PatientNationalIdBadge } from "./patient-national-id-badge";
import { PatientName } from "./patient-name";
import { hasPermission } from "./workspace-model";
import { useActiveWorkspaceRole } from "./active-workspace";
import { api, download, field, list, children, type Row } from "./api";
import {
  Action,
  Badge,
  Card,
  CommandForm,
  date,
  day,
  Empty,
  Field,
  money,
  Rows,
  SelectPatient,
  State,
  useApp,
  useResource,
} from "./ui";
function ReactMetric({ label, value }: { label: string; value: any }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value ?? "—"}</dd>
    </div>
  );
}
export function Chat({ guardian = false }: { guardian?: boolean }) {
  const applicationWritable = useApplicationMutation("chat");
  const { t, lang, actor, accessRevision } = useApp();
  const prefix = guardian ? "/guardian" : "/staff";
  const lookup = (permission: string) =>
    guardian || hasPermission(actor, permission);
  const [selected, setSelected] = useState<Row | null>(null);
  const [newPatient, setNewPatient] = useState("");
  const [threadSearch, setThreadSearch] = useState("");
  useEffect(() => {
    setSelected(null);
    setNewPatient("");
  }, [accessRevision]);
  const threads = useResource<Row[]>(prefix + "/chat");

  const patients = useResource<any>(
    guardian
      ? "/guardian/children"
      : lookup("patients.read")
        ? "/staff/patients?search="
        : null,
  );
  const guardians = useResource<Row[]>(
    guardian || !lookup("guardians.manage") ? null : "/staff/guardians?search=",
  );
  const users = useResource<Row[]>(
    guardian || !lookup("users.manage") ? null : "/staff/users",
  );
  const recipients = useResource<Row[]>(
    guardian && newPatient
      ? "/guardian/chat/recipients?patientId=" + newPatient
      : null,
  );
  const [create, setCreate] = useState(false);
  const role = useActiveWorkspaceRole();
  const doctor = !guardian && role === "doctor";
  const newConversation = (guardian || hasPermission(actor, "chat.create")) &&
    (!guardian || children(patients.data).length > 0) && (
      <button
        className="primary"
        disabled={!applicationWritable}
        aria-expanded={create}
        onClick={() => setCreate(!create)}
      >
        {t("new")} {lang === "ar" ? "محادثة" : "thread"}
      </button>
    );
  return (
    <div className={doctor ? "doctor-chat" : ""}>
      {!doctor && <div className="toolbar">{newConversation}</div>}
      {create && (
        <Card title={lang === "ar" ? "محادثة جديدة" : "New conversation"}>
          <CommandForm
            onSubmit={async (v, form) => {
              const memberIds = new FormData(form).getAll("memberIds");
              const data = await api(prefix + "/chat", "POST", {
                title: v.title,
                patientId: guardian ? newPatient : v.patientId || undefined,
                ...(!guardian ? { guardianId: v.guardianId || undefined } : {}),
                memberIds,
              });
              setSelected({ ...data, title: v.title });
              setCreate(false);
            }}
          >
            <Field name="title" label={t("title")} required />
            <Field
              name="patientId"
              label={t("patient")}
              required={guardian}
              onValue={setNewPatient}
              options={children(patients.data).map((p) => ({
                value: p.id,
                label: p.name,
              }))}
            />
            {!guardian && (
              <Field
                name="guardianId"
                label={t("guardian")}
                options={(guardians.data || []).map((g) => ({
                  value: g.id,
                  label: g.name,
                }))}
              />
            )}
            <div className="wide">
              <p>{lang === "ar" ? "أعضاء الفريق" : "Staff members"}</p>
              <State resource={guardian ? recipients : users}>
                {(guardian ? recipients.data : users.data || [])
                  ?.filter(
                    (u) =>
                      guardian || (u.portal === "staff" && u.id !== actor!.id),
                  )
                  .map((u) => (
                    <label className="check" key={u.id}>
                      <input name="memberIds" type="checkbox" value={u.id} />
                      {u.name}
                    </label>
                  ))}
              </State>
            </div>
          </CommandForm>
        </Card>
      )}
      {guardian && !children(patients.data).length && (
        <p className="callout">
          {lang === "ar"
            ? "يمكن بدء محادثة بعد التحقق من صلة القرابة في العيادة وربط المريض بحسابك."
            : "New conversations are available after the clinic verifies your relationship and links the patient to your account."}
        </p>
      )}
      <div className="chat-layout">
        <Card title={t("chat")}>
          {doctor && (
            <>
              <div className="toolbar">{newConversation}</div>
              <label className="field thread-search">
                <span>
                  {lang === "ar"
                    ? "البحث في المحادثات"
                    : "Search conversations"}
                </span>
                <input
                  type="search"
                  value={threadSearch}
                  onChange={(e) => setThreadSearch(e.target.value)}
                />
              </label>
            </>
          )}
          <State resource={threads}>
            {(threads.data || [])
              .filter(
                (thread) =>
                  !doctor ||
                  String(thread.title || "")
                    .toLocaleLowerCase()
                    .includes(threadSearch.toLocaleLowerCase()),
              )
              .map((thread) => (
                <button
                  key={thread.id}
                  className={
                    "thread " + (selected?.id === thread.id ? "active" : "")
                  }
                  aria-pressed={selected?.id === thread.id}
                  onClick={() => setSelected(thread)}
                >
                  <strong>{thread.title}</strong>
                  <small>{date(field(thread, "createdAt"), lang)}</small>
                </button>
              ))}
            {!(threads.data || []).filter(
              (thread) =>
                !doctor ||
                String(thread.title || "")
                  .toLocaleLowerCase()
                  .includes(threadSearch.toLocaleLowerCase()),
            ).length && (
              <Empty
                context={
                  doctor && threadSearch
                    ? "messageThreadSearch"
                    : "messageThreads"
                }
              />
            )}
          </State>
        </Card>
        {selected ? (
          <Conversation
            key={selected.id}
            thread={{
              ...selected,
              patientName:
                children(patients.data).find(
                  (patient) => patient.id === selected.patientId,
                )?.name || selected.patientName,
            }}
            guardian={guardian}
          />
        ) : (
          <Card className="conversation-card" title={t("chat")}>
            <p className="muted">
              {lang === "ar"
                ? "اختر محادثة لعرض الرسائل والمرفقات."
                : "Select a conversation to view messages and attachments."}
            </p>
          </Card>
        )}
      </div>
    </div>
  );
}
export function Conversation({
  thread,
  patientId,
  guardian = false,
  reception = false,
}: {
  thread: Row;
  patientId?: string;
  guardian?: boolean;
  reception?: boolean;
}) {
  const { actor, lang, t } = useApp(),
    prefix = guardian ? "/guardian" : "/staff";
  const messages = useResource<Row[]>(
    `${prefix}/chat/${encodeURIComponent(thread.id)}/messages`,
  );
  return (
    <Card className="conversation-card" title={thread.title || t("chat")}>
      <>
        {!guardian && !reception && thread.patientName && (
          <p className="conversation-context">
            {t("patient")}: <PatientName>{thread.patientName}</PatientName>
          </p>
        )}
        <State resource={messages}>
          <div className="messages">
            {(messages.data || []).map((m) => (
              <article
                key={m.id}
                className={
                  "message " + (field(m, "actorId") === actor!.id ? "own" : "")
                }
              >
                <p>{m.body}</p>
                <small>{date(field(m, "createdAt"), lang)}</small>
                {!guardian && hasPermission(actor, "clinical.create") && (
                  <details>
                    <summary>
                      {lang === "ar"
                        ? "حفظ كمصدر سريري"
                        : "Save as clinical source"}
                    </summary>
                    <CommandForm
                      onSubmit={(v) =>
                        api(
                          "/staff/chat/" + thread.id + "/save-clinical",
                          "POST",
                          {
                            messageId: m.id,
                            kind: v.kind,
                            visitId: v.visitId || undefined,
                          },
                        )
                      }
                    >
                      <Field
                        name="kind"
                        label={lang === "ar" ? "نوع السجل" : "Record kind"}
                        required
                        options={[
                          { value: "note", label: t("clinicalNote") },
                          { value: "followup", label: t("followup") },
                        ]}
                      />
                      <Field
                        name="visitId"
                        label={
                          lang === "ar"
                            ? "رقم الزيارة إن وجد"
                            : "Visit ID, if applicable"
                        }
                      />
                    </CommandForm>
                  </details>
                )}
              </article>
            ))}
          </div>
        </State>
        {reception ? (
          <FamilyMessageComposer thread={thread} />
        ) : (
          <CommandForm
            disabled={!guardian && !hasPermission(actor, "chat.create")}
            submitLabel={t("send")}
            onSubmit={(v) =>
              api(prefix + "/chat/" + thread.id + "/messages", "POST", v)
            }
          >
            <Field name="body" label={t("chat")} type="textarea" required />
          </CommandForm>
        )}
        <Attachments
          patientId={field(thread, "patientId")}
          threadId={thread.id}
          guardian={guardian}
          readOnly={reception && !hasPermission(actor, "attachments.upload")}
        />
      </>
    </Card>
  );
}
export function Attachments({
  patientId,
  recordId,
  testOrderId,
  threadId,
  guardian = false,
  readOnly = false,
}: {
  patientId: string;
  recordId?: string;
  testOrderId?: string;
  threadId?: string;
  guardian?: boolean;
  readOnly?: boolean;
}) {
  const applicationWritable = useApplicationMutation("attachments");
  const { t, lang } = useApp();
  const prefix = guardian ? "/guardian" : "/staff";
  const r = useResource<Row[]>(
    patientId
      ? prefix +
          "/attachments?patientId=" +
          encodeURIComponent(patientId) +
          (recordId ? "&recordId=" + encodeURIComponent(recordId) : "") +
          (testOrderId
            ? "&testOrderId=" + encodeURIComponent(testOrderId)
            : "") +
          (threadId ? "&threadId=" + encodeURIComponent(threadId) : "")
      : null,
  );
  if (!patientId) return null;
  return (
    <details>
      <summary>
        {readOnly ? (lang === "ar" ? "المرفقات" : "Attachments") : t("upload")}
      </summary>
      <State resource={r}>
        <Rows
          emptyContext="attachmentFiles"
          rows={(r.data || []).filter((file) =>
            recordId
              ? file.recordId === recordId
              : testOrderId
                ? file.testOrderId === testOrderId
                : threadId
                  ? file.threadId === threadId
                  : !file.recordId && !file.testOrderId && !file.threadId,
          )}
          columns={[
            { key: "name", title: t("name") },
            {
              key: "id",
              title: lang === "ar" ? "رقم المرفق" : "Attachment ID",
            },
            {
              key: "actions",
              title: t("actions"),
              render: (r) => (
                <button
                  onClick={() =>
                    download(prefix + "/attachments/" + r.id, r.name)
                  }
                >
                  {lang === "ar" ? "تنزيل" : "Download"}
                </button>
              ),
            },
          ]}
        />
      </State>
      {!readOnly && (
        <CommandForm
          disabled={!applicationWritable}
          submitLabel={t("upload")}
          onSubmit={async (v, form) => {
            const input = form.elements.namedItem("file") as HTMLInputElement;
            const file = input.files?.[0];
            if (!file) throw new Error("Select file");
            const data = new FormData();
            data.append("file", file);
            data.append("patientId", patientId);
            if (recordId) data.append("recordId", recordId);
            if (testOrderId) data.append("testOrderId", testOrderId);
            if (testOrderId && v.reason) data.append("reason", v.reason);
            if (threadId) data.append("threadId", threadId);
            return api(prefix + "/attachments", "POST", data);
          }}
        >
          <Field
            name="file"
            label={lang === "ar" ? "ملف المرفق" : "Attachment file"}
            type="file"
            required
          />
          {testOrderId && (
            <Field
              name="reason"
              label={
                lang === "ar"
                  ? "سبب إضافة أو تصحيح مستند النتيجة"
                  : "Additional/revised result-document reason"
              }
              type="textarea"
              help={
                lang === "ar"
                  ? "مطلوب عند رفع مستند إضافي أو نتيجة مصححة؛ يعاد انتظار مراجعة الطبيب."
                  : "Required for additional or corrected documents. Physician review is required again."
              }
            />
          )}
        </CommandForm>
      )}
    </details>
  );
}
export function Reports({
  view,
}: {
  view?: "visits" | "queue" | "finance" | "clinical" | "stock";
}) {
  const { t, lang, notify, actor } = useApp();
  const [from, setFrom] = useState(day());
  const [to, setTo] = useState(day());
  const permitted = actor?.permissions.some(
    (permission) => permission === "*" || permission === "reports.read",
  );
  const r = useResource<Row>(
    !view || permitted ? "/staff/reports?from=" + from + "&to=" + to : null,
  );
  const show = (section: typeof view) => !view || view === section;
  const metricKeys = [
    ...(show("visits") ? ["visits", "noShows"] : []),
    ...(show("queue") ? ["roomMinutes"] : []),
    ...(show("finance") ? ["receiptsMinor", "refundsMinor", "netMinor"] : []),
  ];
  const exportOptions: [string, string][] = !view
    ? ["appointments", "payments", "charges", "visits"].map((key) => [
        key,
        t(key),
      ])
    : (
        {
          visits: [
            ["appointments", lang === "ar" ? "المواعيد" : "Appointments"],
            ["no-shows", lang === "ar" ? "عدم الحضور" : "No shows"],
            ["visits", lang === "ar" ? "الزيارات" : "Visits"],
            ["patient-volume", lang === "ar" ? "حجم المرضى" : "Patient volume"],
          ],
          queue: [
            [
              "queue",
              lang === "ar"
                ? "الانتظار واستخدام الغرفة"
                : "Queue and room occupancy",
            ],
          ],
          finance: [
            [
              "financial",
              lang === "ar" ? "الملخص المالي" : "Financial summary",
            ],
            ["payments", lang === "ar" ? "المدفوعات" : "Payments"],
            ["charges", lang === "ar" ? "الرسوم" : "Charges"],
            [
              "refunds",
              lang === "ar" ? "الاستردادات المنفذة" : "Executed refunds",
            ],
            [
              "outstanding",
              lang === "ar" ? "المستحقات المتبقية" : "Outstanding charges",
            ],
            [
              "allocations",
              lang === "ar" ? "تخصيصات المدفوعات" : "Payment allocations",
            ],
          ],
          clinical: [
            ["diagnoses", lang === "ar" ? "التشخيصات" : "Diagnoses"],
            ["workload", lang === "ar" ? "عمل الأطباء" : "Physician workload"],
            ["vaccinations", lang === "ar" ? "التطعيمات" : "Vaccinations"],
          ],
          stock: [
            [
              "inventory",
              lang === "ar" ? "المخزون الحالي" : "Current inventory",
            ],
            [
              "stock-movements",
              lang === "ar" ? "حركة المخزون" : "Inventory movements",
            ],
            [
              "stock-flow",
              lang === "ar" ? "حركة وحدات المخزون" : "Inventory unit flow",
            ],
            [
              "discrepancies",
              lang === "ar" ? "فروق المخزون" : "Stock discrepancies",
            ],
          ],
        } satisfies Record<NonNullable<typeof view>, [string, string][]>
      )[view];
  return (
    <>
      <div className="toolbar">
        <label className="field">
          <span>{lang === "ar" ? "من" : "From"}</span>
          <input
            type="date"
            lang="en"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label className="field">
          <span>{lang === "ar" ? "إلى" : "To"}</span>
          <input
            type="date"
            lang="en"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
      </div>
      <State resource={r}>
        {metricKeys.length > 0 && (
          <div className="metrics">
            {metricKeys.map((k) => (
              <Card key={k}>
                <p>
                  {
                    (
                      {
                        visits: lang === "ar" ? "عدد الزيارات" : "Visits",
                        noShows: lang === "ar" ? "عدم الحضور" : "No shows",
                        roomMinutes:
                          lang === "ar"
                            ? "دقائق استخدام الغرفة"
                            : "Room minutes",
                        receiptsMinor: lang === "ar" ? "المقبوضات" : "Receipts",
                        refundsMinor: lang === "ar" ? "الاستردادات" : "Refunds",
                        netMinor:
                          lang === "ar" ? "صافي المقبوضات" : "Net receipts",
                      } as Row
                    )[k]
                  }
                </p>
                <strong>
                  {k.endsWith("Minor")
                    ? money(r.data?.[k], lang)
                    : (r.data?.[k] ?? "—")}
                </strong>
              </Card>
            ))}
          </div>
        )}
        <div className="grid two">
          {show("queue") && (
            <Card
              title={
                lang === "ar"
                  ? "الانتظار واستخدام الغرفة"
                  : "Queue and room occupancy"
              }
            >
              <dl className="details">
                {[
                  ["enteredCount", "دخل الغرفة", "Entered"],
                  ["completedCount", "خرج من الغرفة", "Exited"],
                  ["waitingCount", "ينتظر", "Waiting"],
                  [
                    "averageWaitMinutes",
                    "متوسط الانتظار بالدقائق",
                    "Average wait minutes",
                  ],
                  [
                    "p95WaitMinutes",
                    "المئين 95 للانتظار",
                    "95th percentile wait",
                  ],
                  ["invalidIntervals", "فترات غير صحيحة", "Invalid intervals"],
                ].map(([key, ar, en]) => (
                  <ReactMetric
                    key={key}
                    label={lang === "ar" ? ar : en}
                    value={r.data?.queue?.[key]}
                  />
                ))}
              </dl>
            </Card>
          )}
          {show("finance") && (
            <Card
              title={
                lang === "ar"
                  ? "الرسوم والرصيد المقدم"
                  : "Charges and advance credits"
              }
            >
              <dl className="details">
                {[
                  ["netAllocatedMinor", "مخصص للرسوم", "Allocated to charges"],
                  ["unallocatedMinor", "رصيد مقدم", "Advance credit"],
                  ["outstandingMinor", "رسوم غير مسددة", "Outstanding charges"],
                  ["accountBalanceMinor", "رصيد الحساب", "Account balance"],
                ].map(([key, ar, en]) => (
                  <ReactMetric
                    key={key}
                    label={lang === "ar" ? ar : en}
                    value={
                      r.data?.financial
                        ? money(r.data.financial[key], lang)
                        : "—"
                    }
                  />
                ))}
              </dl>
              <p className="muted">
                {lang === "ar"
                  ? "الأرصدة لقطة حالية وقت التقرير؛ حركة المقبوضات والاسترداد ضمن الفترة المختارة."
                  : "Balances are a current snapshot; receipts and refunds use the selected period."}{" "}
                {date(r.data?.asOf, lang)}
              </p>
            </Card>
          )}
          {show("clinical") && (
            <Card
              title={lang === "ar" ? "التشخيصات المسجلة" : "Saved diagnoses"}
            >
              <Rows
                emptyContext="reportDiagnoses"
                rows={list(r.data?.diagnoses)}
                columns={[
                  { key: "label", title: t("diagnosis") },
                  { key: "stage", title: lang === "ar" ? "المرحلة" : "Stage" },
                  {
                    key: "count",
                    title: lang === "ar" ? "عدد الزيارات" : "Visit count",
                  },
                ]}
              />
            </Card>
          )}
          {show("clinical") && (
            <Card title={lang === "ar" ? "عمل الأطباء" : "Physician workload"}>
              <Rows
                emptyContext="reportDoctorWorkload"
                rows={list(r.data?.doctorWorkload)}
                columns={[
                  { key: "actorName", title: t("name") },
                  {
                    key: "finishedVisits",
                    title:
                      lang === "ar" ? "كشوف منتهية" : "Finished consultations",
                  },
                  {
                    key: "savedRecords",
                    title: lang === "ar" ? "سجلات محفوظة" : "Saved records",
                  },
                ]}
              />
            </Card>
          )}
          {show("clinical") && (
            <Card
              title={
                lang === "ar"
                  ? "التطعيمات المنفذة في العيادة"
                  : "Clinic vaccinations"
              }
            >
              <Rows
                emptyContext="reportVaccinations"
                rows={list(r.data?.vaccinations?.byProduct)}
                columns={[
                  { key: "productName", title: t("name") },
                  {
                    key: "administrations",
                    title: lang === "ar" ? "مرات التطعيم" : "Administrations",
                  },
                  { key: "units", title: lang === "ar" ? "الوحدات" : "Units" },
                ]}
              />
              <p className="muted">
                {lang === "ar" ? "سجلات تاريخية" : "Historical entries"}:{" "}
                {r.data?.vaccinations?.historyEntries ?? "—"}
              </p>
            </Card>
          )}
          {show("stock") && (
            <Card
              title={
                lang === "ar" ? "حركة وحدات المخزون" : "Inventory unit flow"
              }
            >
              <Rows
                emptyContext="reportStockFlow"
                rows={list(r.data?.stockFlow)}
                columns={[
                  { key: "productName", title: t("name") },
                  { key: "unit", title: t("unit") },
                  {
                    key: "receipts",
                    title: lang === "ar" ? "مستلم" : "Received",
                  },
                  { key: "used", title: lang === "ar" ? "مستخدم" : "Used" },
                  { key: "wasted", title: lang === "ar" ? "هالك" : "Wasted" },
                  {
                    key: "adjusted",
                    title: lang === "ar" ? "تسوية" : "Adjusted",
                  },
                ]}
              />
            </Card>
          )}
        </div>
        {show("stock") && (
          <Card title={lang === "ar" ? "حركة المخزون" : "Inventory movements"}>
            <Rows
              emptyContext="reportInventory"
              rows={list(r.data?.inventory)}
              columns={[
                { key: "name", title: t("name") },
                {
                  key: "totalBalance",
                  title: lang === "ar" ? "الرصيد الفعلي" : "Physical balance",
                },
                {
                  key: "balance",
                  title: lang === "ar" ? "متاح للاستخدام" : "Usable balance",
                },
                { key: "unit", title: t("unit") },
              ]}
            />
          </Card>
        )}
      </State>
      <Card title={lang === "ar" ? "تصدير التقرير" : "Export report"}>
        <CommandForm
          key={view || "all"}
          submitLabel={lang === "ar" ? "تنزيل" : "Download"}
          onSubmit={async (v) => {
            await download(
              "/staff/reports/export?format=" +
                v.format +
                "&report=" +
                v.report +
                "&from=" +
                from +
                "&to=" +
                to,
              `PraxisRX-${v.report}-${from}.${v.format}`,
            );
            notify(t("success"));
          }}
        >
          <Field
            name="report"
            label={t("reports")}
            required
            options={exportOptions.map(([value, label]) => ({ value, label }))}
          />
          <Field
            name="format"
            label={lang === "ar" ? "صيغة الملف" : "File format"}
            required
            options={["pdf", "docx", "xlsx"].map((k) => ({
              value: k,
              label: k.toUpperCase(),
            }))}
          />
        </CommandForm>
      </Card>
    </>
  );
}
export function GuardianChildren() {
  const { t, lang, navigate, workflowContext } = useApp();
  const r = useResource<any>("/guardian/children");
  const [selected, setSelected] = useState<Row | null>(
    workflowContext?.patientId ? { id: workflowContext.patientId } : null,
  );
  const patient = children(r.data).find((child) => child.id === selected?.id);
  return (
    <>
      <Card title={t("children")}>
        <State
          resource={r}
          moreLabel={
            lang === "ar" ? "تحميل مرضى إضافيين" : "Load more patients"
          }
        >
          <Rows
            emptyContext="linkedChildrenAndRequests"
            rows={[...children(r.data), ...list(r.data?.requests)]}
            onSelect={(row) =>
              setSelected(
                children(r.data).some((child) => child.id === row.id)
                  ? row
                  : null,
              )
            }
            columns={[
              {
                key: "name",
                title: t("name"),
                render: (child) => (
                  <span className="patient-name-with-badges">
                    <PatientName>{child.name}</PatientName>
                    <PatientNationalIdBadge patient={child} />
                  </span>
                ),
              },
              { key: "dob", title: t("dob") },
              { key: "relationship", title: t("relationship") },
              {
                key: "status",
                title: t("status"),
                render: (r) => <Badge>{field(r, "status", "verified")}</Badge>,
              },
              ...(navigate
                ? [
                    {
                      key: "actions",
                      title: t("actions"),
                      render: (row: Row) =>
                        children(r.data).some(
                          (child) => child.id === row.id,
                        ) && (
                          <div className="row-actions">
                            {[
                              ["records", t("records")],
                              ["appointments", t("book")],
                              ["finance", t("finance")],
                            ].map(([page, label]) => (
                              <button
                                key={page}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  navigate(page, {
                                    patientId: row.id,
                                    patientName: row.name,
                                  });
                                }}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        ),
                    },
                  ]
                : []),
            ]}
          />
        </State>
      </Card>
      {patient && (
        <ApplicationScope id="patients">
          <Card
            title={
              lang === "ar"
                ? "تحديث بيانات التواصل للمريض"
                : "Update patient contact information"
            }
          >
            <CommandForm
              editFirst
              editKey={patient.id + ":" + patient.version}
              key={patient.id + "|" + patient.version}
              reset={false}
              onSubmit={(values) =>
                api(
                  "/guardian/children/" + patient.id + "/demographics",
                  "PUT",
                  {
                    version: patient.version,
                    phone: values.phone,
                    address: values.address,
                  },
                )
              }
            >
              <Field
                name="phone"
                label={t("phone")}
                type="tel"
                defaultValue={patient.phone}
              />
              <Field
                name="address"
                label={t("address")}
                type="textarea"
                defaultValue={patient.address}
              />
            </CommandForm>
          </Card>
        </ApplicationScope>
      )}
      <Card title={t("requestChild")}>
        <p className="callout">
          {lang === "ar"
            ? "يراجع الفريق الهوية وصلة القرابة قبل إتاحة الحجز والسجلات."
            : "Staff verify identity and relationship before records and booking become available."}
        </p>
        <CommandForm onSubmit={(v) => api("/guardian/children", "POST", v)}>
          <Field name="name" label={t("name")} required />
          <Field name="dob" label={t("dob")} type="date" required />
          <Field
            name="gender"
            label={t("gender")}
            required
            options={["male", "female"].map((k) => ({ value: k, label: t(k) }))}
          />
          <Field name="relationship" label={t("relationship")} required />
        </CommandForm>
      </Card>
    </>
  );
}
export function Profile() {
  const { t, actor } = useApp();
  const r = useResource<Row>("/guardian/profile");
  return (
    <Card title={t("profile")}>
      <State resource={r}>
        <CommandForm
          editFirst
          editKey={actor?.id + ":" + r.data?.version}
          reset={false}
          onSubmit={(v) =>
            api("/guardian/profile", "PUT", {
              name: v.name,
              phone: v.phone,
              address: v.address,
            })
          }
        >
          <Field
            name="name"
            label={t("name")}
            required
            defaultValue={r.data?.name || actor?.name}
          />
          <Field
            name="phone"
            label={t("phone")}
            required
            defaultValue={r.data?.phone}
          />
          <Field
            name="address"
            label={t("address")}
            type="textarea"
            defaultValue={r.data?.address}
          />
        </CommandForm>
      </State>
    </Card>
  );
}

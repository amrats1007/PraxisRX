import { fieldPlaceholder } from "./field-placeholder";
import { useEffect, useState } from "react";
import {
  ApplicationScope,
  useApplicationAccess,
  useApplicationMutation,
} from "./application-access";
import { FamilyMessageComposer } from "./family-message-composer";
import { AccountProfile } from "./account-profile";
import { GuardianPatientSummary } from "./guardian-patient-context";
import { PatientNationalIdBadge } from "./patient-national-id-badge";
import { PatientName } from "./patient-name";
import { hasPermission } from "./workspace-model";
import { guardianPageAccess } from "./guardian-permissions";
import { useActiveWorkspaceRole } from "./active-workspace";
import { api, download, field, list, children, type Row } from "./api";
import "./administration-operations.css";
import "./guardian-chat.css";
import {
  Action,
  Badge,
  Card,
  CommandForm,
  date,
  Empty,
  Field,
  Rows,
  SelectPatient,
  State,
  useApp,
  useResource,
} from "./ui";
export function Chat({ guardian = false }: { guardian?: boolean }) {
  const applicationWritable = useApplicationMutation("chat");
  const {
    t,
    lang,
    actor,
    accessRevision,
    applicationScope,
    workflowContext,
    updateWorkflowContext,
  } = useApp();
  const prefix = guardian ? "/guardian" : "/staff";
  const lookup = (permission: string) =>
    guardian || hasPermission(actor, permission);
  const [selected, setSelected] = useState<Row | null>(null);
  const [newPatient, setNewPatient] = useState(
    guardian ? workflowContext?.patientId || "" : "",
  );
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [threadSearch, setThreadSearch] = useState("");
  useEffect(() => {
    setSelected(null);
    setNewPatient(guardian ? workflowContext?.patientId || "" : "");
    setMemberIds([]);
  }, [accessRevision]);
  useEffect(() => {
    if (guardian) {
      setNewPatient(workflowContext?.patientId || "");
      setMemberIds([]);
    }
  }, [guardian, workflowContext?.patientId]);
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
  const users = useResource<Row[]>(guardian ? null : "/staff/chat/staff");
  const linkedPatients = children(patients.data);
  const chosenPatient = linkedPatients.find(
    (patient) => patient.id === newPatient,
  );
  const missingPatient = [newPatient, selected?.patientId].find(
    (id) => id && !linkedPatients.some((patient) => patient.id === id),
  );
  const patientReady = !!chosenPatient && !patients.loading && !patients.error;
  useEffect(() => {
    // A context identity may be beyond the first page. Validate it against the
    // current links before offering recipients or allowing creation.
    if (
      guardian &&
      missingPatient &&
      patients.hasMore &&
      !patients.loading &&
      !patients.fetching &&
      !patients.error
    )
      patients.loadMore();
  }, [
    guardian,
    missingPatient,
    patients.hasMore,
    patients.loading,
    patients.fetching,
    patients.error,
  ]);
  const recipients = useResource<Row[]>(
    guardian && patientReady
      ? "/guardian/chat/recipients?patientId=" + encodeURIComponent(newPatient)
      : null,
  );
  const [create, setCreate] = useState(false);
  const role = useActiveWorkspaceRole();
  const doctor = !guardian && role === "doctor";
  const searchable = doctor || guardian;
  const matchingThreads = (threads.data || []).filter(
    (thread) =>
      !searchable ||
      String(thread.title || "")
        .toLocaleLowerCase()
        .includes(threadSearch.trim().toLocaleLowerCase()),
  );
  const newConversation = (guardian || hasPermission(actor, "chat.create")) &&
    (!guardian || children(patients.data).length > 0) && (
      <button
        className="primary"
        disabled={!applicationWritable}
        aria-expanded={create}
        onClick={() => {
          setCreate(!create);
          setMemberIds([]);
        }}
      >
        {t("new")} {lang === "ar" ? "محادثة" : "thread"}
      </button>
    );
  return (
    <div className={guardian ? "guardian-chat" : doctor ? "doctor-chat" : ""}>
      {guardian ? (
        <State
          resource={patients}
          moreLabel={
            lang === "ar" ? "تحميل مرضى إضافيين" : "Load more patients"
          }
        >
          <div className="toolbar">{newConversation}</div>
          {!linkedPatients.length && (
            <p className="callout">
              {lang === "ar"
                ? "يمكن بدء محادثة بعد التحقق من صلة القرابة في العيادة وربط المريض بحسابك."
                : "New conversations are available after the clinic verifies your relationship and links the patient to your account."}
            </p>
          )}
        </State>
      ) : (
        !doctor && <div className="toolbar">{newConversation}</div>
      )}
      {create && (
        <Card title={lang === "ar" ? "محادثة جديدة" : "New conversation"}>
          <CommandForm
            reset={false}
            onSubmit={async (v, form) => {
              const submittedMembers = guardian
                ? memberIds
                : new FormData(form).getAll("memberIds");
              if (
                guardian &&
                (!patientReady ||
                  recipients.loading ||
                  !!recipients.error ||
                  !submittedMembers.length ||
                  submittedMembers.some(
                    (id) =>
                      !(recipients.data || []).some(
                        (recipient) => recipient.id === id,
                      ),
                  ))
              )
                throw new Error(
                  lang === "ar"
                    ? "اختر مستلمًا واحدًا على الأقل من أعضاء الفريق."
                    : "Select at least one staff recipient.",
                );
              const data = await api(
                prefix + "/chat",
                "POST",
                {
                  title: v.title,
                  patientId: guardian ? newPatient : v.patientId || undefined,
                  ...(!guardian
                    ? { guardianId: v.guardianId || undefined }
                    : {}),
                  memberIds: submittedMembers,
                },
                undefined,
                undefined,
                { applicationScope },
              );
              setSelected({
                ...data,
                title: v.title,
                patientId: guardian
                  ? newPatient
                  : v.patientId || data.patientId,
                patientName: chosenPatient?.name || data.patientName,
              });
              setCreate(false);
            }}
          >
            <Field name="title" label={t("title")} required />
            {guardian ? (
              <label className="field">
                <span>
                  {t("patient")}{" "}
                  <b className="required" aria-hidden="true">
                    *
                  </b>
                </span>
                <select
                  name="patientId"
                  required
                  value={patientReady ? newPatient : ""}
                  onChange={(event) => {
                    const id = event.target.value;
                    setNewPatient(id);
                    setMemberIds([]);
                    const patient = linkedPatients.find((row) => row.id === id);
                    updateWorkflowContext?.(
                      patient
                        ? { patientId: id, patientName: patient.name }
                        : null,
                    );
                  }}
                >
                  <option value="">
                    {lang === "ar" ? "اختر المريض" : "Choose a patient"}
                  </option>
                  {linkedPatients.map((patient) => (
                    <option key={patient.id} value={patient.id}>
                      {patient.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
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
            )}
            {guardian && (
              <div className="wide">
                <GuardianPatientSummary
                  patient={patientReady ? chosenPatient : undefined}
                />
                {newPatient &&
                  !patients.loading &&
                  !patients.error &&
                  !patients.hasMore &&
                  !chosenPatient && (
                    <p className="callout" role="status">
                      {lang === "ar"
                        ? "المريض المحدد غير متاح ضمن الروابط الحالية. اختر مريضًا مرتبطًا بحسابك."
                        : "The selected patient is unavailable in your current links. Choose a patient linked to your account."}
                    </p>
                  )}
              </div>
            )}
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
              {guardian && !patientReady ? (
                <p className="muted">
                  {lang === "ar"
                    ? "اختر المريض لعرض المستلمين المتاحين."
                    : "Choose a patient to see available recipients."}
                </p>
              ) : (
                <State
                  resource={
                    guardian ? { ...recipients, hasMore: false } : users
                  }
                >
                  {(guardian ? recipients.data : users.data || [])
                    ?.filter((u) => guardian || u.id !== actor!.id)
                    .map((u) => (
                      <label
                        className="check"
                        key={(guardian ? newPatient + ":" : "") + u.id}
                      >
                        <input
                          name="memberIds"
                          type="checkbox"
                          value={u.id}
                          {...(guardian
                            ? {
                                checked: memberIds.includes(u.id),
                                onChange: (
                                  event: React.ChangeEvent<HTMLInputElement>,
                                ) =>
                                  setMemberIds((current) =>
                                    event.target.checked
                                      ? [...current, u.id]
                                      : current.filter((id) => id !== u.id),
                                  ),
                              }
                            : {})}
                        />
                        <bdi>{u.name}</bdi>
                      </label>
                    ))}
                  {guardian && !(recipients.data || []).length && (
                    <p className="callout" role="status">
                      {lang === "ar"
                        ? "لا يوجد مستلم متاح لهذا المريض حاليًا."
                        : "No staff recipient is currently available for this patient."}
                    </p>
                  )}
                  {guardian && recipients.hasMore && (
                    <button
                      type="button"
                      disabled={recipients.loadingMore || recipients.fetching}
                      onClick={recipients.loadMore}
                    >
                      {lang === "ar"
                        ? "تحميل مستلمين إضافيين"
                        : "Load more recipients"}
                    </button>
                  )}
                </State>
              )}
            </div>
          </CommandForm>
        </Card>
      )}
      <div className="chat-layout">
        <Card title={t("chat")}>
          {searchable && (
            <>
              {doctor && <div className="toolbar">{newConversation}</div>}
              <label className="field thread-search">
                <span>
                  {lang === "ar"
                    ? "البحث في المحادثات"
                    : "Search conversations"}
                </span>
                <input
                  placeholder={fieldPlaceholder(
                    lang === "ar"
                      ? "البحث في المحادثات"
                      : "Search conversations",
                    "search",
                  )}
                  type="search"
                  value={threadSearch}
                  onChange={(e) => setThreadSearch(e.target.value)}
                />
              </label>
            </>
          )}
          <State resource={threads}>
            {matchingThreads.map((thread) => (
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
            {!matchingThreads.length && (
              <Empty
                context={
                  searchable && threadSearch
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
              patient: linkedPatients.find(
                (patient) => patient.id === selected.patientId,
              ),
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
  const { actor, lang, t, applicationScope } = useApp(),
    prefix = guardian ? "/guardian" : "/staff";
  const messages = useResource<Row[]>(
    `${prefix}/chat/${encodeURIComponent(thread.id)}/messages`,
  );
  return (
    <Card className="conversation-card" title={thread.title || t("chat")}>
      <>
        {guardian && (
          <GuardianPatientSummary
            patient={
              thread.patient ||
              (thread.patientName
                ? {
                    id: thread.patientId || patientId,
                    name: thread.patientName,
                  }
                : undefined)
            }
          />
        )}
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
                          undefined,
                          undefined,
                          { applicationScope },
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
            submitAction="send"
            disabled={!guardian && !hasPermission(actor, "chat.create")}
            submitLabel={t("send")}
            onSubmit={(v) =>
              api(
                prefix + "/chat/" + thread.id + "/messages",
                "POST",
                v,
                undefined,
                undefined,
                { applicationScope },
              )
            }
          >
            <Field name="body" label={t("chat")} type="textarea" required />
          </CommandForm>
        )}
        <Attachments
          patientId={field(thread, "patientId")}
          threadId={thread.id}
          guardian={guardian}
          readOnly={false}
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
  expanded = false,
}: {
  patientId: string;
  recordId?: string;
  testOrderId?: string;
  threadId?: string;
  guardian?: boolean;
  readOnly?: boolean;
  expanded?: boolean;
}) {
  const attachmentWritable = useApplicationMutation("attachments");
  const messagingWritable = useApplicationMutation("chat");
  const attachmentAccess = useApplicationAccess("attachments");
  const applicationWritable = threadId
    ? messagingWritable &&
      !attachmentAccess.pending &&
      !attachmentAccess.error &&
      !attachmentAccess.state?.closed
    : attachmentWritable;
  const { t, lang, applicationScope } = useApp();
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
    <details open={expanded || undefined}>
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
                    download(
                      prefix + "/attachments/" + r.id,
                      r.name,
                      applicationScope,
                    )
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
          submitAction="upload"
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
            return api(
              prefix + "/attachments",
              "POST",
              data,
              undefined,
              undefined,
              { applicationScope },
            );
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
export { Reports } from "./reports";
export function GuardianChildren() {
  const { t, lang, actor, navigate, workflowContext } = useApp();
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
              {
                key: "dob",
                title: t("dob"),
              },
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
                            ]
                              .filter(([page]) =>
                                guardianPageAccess(actor, page),
                              )
                              .map(([page, label]) => (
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
export function Profile({
  workspace,
  onUpdated,
  onAuthUpdated,
}: {
  workspace?: string;
  onUpdated?: (profile: Row) => void;
  onAuthUpdated?: (result: Row) => void;
} = {}) {
  const { lang } = useApp();
  return (
    <AccountProfile
      workspace={
        workspace || (lang === "ar" ? "مساحة العائلة" : "Family workspace")
      }
      onUpdated={onUpdated || (() => {})}
      onAuthUpdated={onAuthUpdated || (() => {})}
    />
  );
}

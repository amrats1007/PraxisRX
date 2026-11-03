import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, ApiError, children, field, type Row } from "./api";
import {
  ApplicationMutationBoundary,
  useApplicationMutation,
} from "./application-access";
import { DataLockControl, useDataLock } from "./data-lock";
import { Attachments } from "./communication";
import { FamilyMessageComposer } from "./family-message-composer";
import { GuardianPatientSummary } from "./guardian-patient-context";
import { PatientName } from "./patient-name";
import { hasPermission } from "./workspace-model";
import { useActiveWorkspaceRole } from "./active-workspace";
import { fieldPlaceholder } from "./field-placeholder";
import type { ReceptionDraft } from "./reception-state";
import {
  Card,
  CommandForm,
  date,
  Empty,
  Field,
  SelectPatient,
  State,
  useApp,
  useResource,
} from "./ui";
import "./unified-chat.css";

type SendAttempt = { key: string; payload: Row };
const invalidDraft = (error: unknown) =>
  error instanceof ApiError && [400, 413, 422].includes(error.httpStatus || 0);
const creationSignature = (payload: Row) =>
  JSON.stringify({
    title: payload.title || "",
    patientId: payload.patientId || "",
    guardianId: payload.guardianId || "",
    destinationKind: payload.destinationKind || "private",
    destinationRoleId: payload.destinationRoleId || "",
    memberIds: [...(payload.memberIds || [])].sort(),
  });
const destinationName = (row: Row, ar: boolean) =>
  field(row, ar ? "destinationNameAr" : "destinationNameEn") ||
  field(row, ar ? "destinationNameEn" : "destinationNameAr") ||
  (field(row, "destinationKind", "private") === "clinic"
    ? ar
      ? "فريق العيادة"
      : "Clinic team"
    : field(row, "destinationKind", "private") === "role"
      ? field(row, "destinationRoleId")
      : ar
        ? "أشخاص محددون"
        : "Named people");

export function Chat({ guardian = false }: { guardian?: boolean }) {
  const writable = useApplicationMutation("chat");
  const {
    actor,
    lang,
    t,
    accessRevision,
    applicationScope,
    workflowContext,
    updateWorkflowContext,
    receptionDrafts,
  } = useApp();
  const ar = lang === "ar",
    prefix = guardian ? "/guardian" : "/staff";
  const role = useActiveWorkspaceRole();
  const owner = useRef(actor?.id).current;
  const creationKey = `unified-chat:create:${actor?.portal}:${owner}`;
  const [creationDraft] = useState<ReceptionDraft>(
    () =>
      receptionDrafts.current[creationKey] ||
      (receptionDrafts.current[creationKey] = {
        key: creationKey,
        context: {},
        completedStages: [],
        versions: {},
        sections: {},
        attempts: {},
      }),
  );
  const savedCreation = creationDraft.attempts["chat.create"];
  const creationFields =
    creationDraft.sections.familyThread?.editedDraft?.payload ||
    savedCreation?.body ||
    creationDraft.sections.familyThread?.payload;
  const [selected, setSelected] = useState<Row | null>(null);
  const [create, setCreate] = useState(!!creationFields);
  const [family, setFamily] = useState(guardian || !!creationFields?.patientId);
  const [newPatient, setNewPatient] = useState(
    creationFields?.patientId ||
      (guardian ? workflowContext?.patientId || "" : ""),
  );
  const [guardianId, setGuardianId] = useState(
    creationFields?.guardianId || "",
  );
  const [memberIds, setMemberIds] = useState<string[]>(
    creationFields?.memberIds || [],
  );
  const [kind, setKind] = useState(
    creationFields?.destinationKind || "private",
  );
  const [roleId, setRoleId] = useState(creationFields?.destinationRoleId || "");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [attempt, setAttempt] = useState<SendAttempt | null>(
    savedCreation
      ? { key: savedCreation.idempotencyKey, payload: savedCreation.body }
      : null,
  );
  const canChoosePatient = guardian || hasPermission(actor, "patients.read");
  const threadQuery = new URLSearchParams();
  if (search.trim()) threadQuery.set("search", search.trim());
  if (filter !== "all") threadQuery.set("filter", filter);
  const threads = useResource<Row[]>(
    prefix + "/chat" + (threadQuery.size ? "?" + threadQuery : ""),
  );
  const patients = useResource<any>(
    guardian
      ? "/guardian/children"
      : canChoosePatient
        ? "/staff/patients?search="
        : null,
  );
  const linkedPatients = children(patients.data);
  const chosenPatient = linkedPatients.find(
    (patient) => patient.id === newPatient,
  );
  // Search-selected staff patients can be outside the first loaded directory page.
  const [searchedPatient, setSearchedPatient] = useState<Row | null>(null);
  const patientReady =
    !!newPatient &&
    (guardian
      ? !!chosenPatient && !patients.loading && !patients.error
      : canChoosePatient);
  const users = useResource<Row[]>(
    !guardian && create && kind === "private" ? "/staff/chat/staff" : null,
  );
  const recipients = useResource<Row[]>(
    guardian && patientReady
      ? "/guardian/chat/recipients?patientId=" + encodeURIComponent(newPatient)
      : null,
  );
  const guardians = useResource<Row[]>(
    !guardian && family && patientReady
      ? "/staff/chat/recipients?patientId=" + encodeURIComponent(newPatient)
      : null,
  );
  const destinations = useResource<Row[]>(
    create && (!family || patientReady)
      ? prefix +
          "/chat/destinations" +
          (family ? "?patientId=" + encodeURIComponent(newPatient) : "")
      : null,
  );
  const missingPatient = [newPatient, field(selected || {}, "patientId")].find(
    (id) => id && !linkedPatients.some((patient) => patient.id === id),
  );
  useEffect(() => {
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
  useEffect(() => {
    setSelected(null);
    const saved = creationDraft.attempts["chat.create"];
    const savedFields =
      creationDraft.sections.familyThread?.editedDraft?.payload ||
      saved?.body ||
      creationDraft.sections.familyThread?.payload;
    setCreate(!!savedFields);
    setAttempt(
      saved ? { key: saved.idempotencyKey, payload: saved.body } : null,
    );
    setFamily(guardian || !!savedFields?.patientId);
    setNewPatient(
      savedFields?.patientId ||
        (guardian ? workflowContext?.patientId || "" : ""),
    );
    setGuardianId(savedFields?.guardianId || "");
    setMemberIds(savedFields?.memberIds || []);
    setKind(savedFields?.destinationKind || "private");
    setRoleId(savedFields?.destinationRoleId || "");
  }, [accessRevision]);
  useEffect(() => {
    if (guardian && !attempt) {
      setNewPatient(workflowContext?.patientId || "");
      setMemberIds([]);
    }
  }, [guardian, workflowContext?.patientId]);
  const choosePatient = (id: string) => {
    setNewPatient(id);
    setGuardianId("");
    setMemberIds([]);
    setSearchedPatient(null);
    if (guardian) {
      const patient = linkedPatients.find((row) => row.id === id);
      updateWorkflowContext?.(
        patient ? { patientId: id, patientName: patient.name } : null,
      );
    }
  };
  const eligibleDestinations = (destinations.data || []).filter(
    (row) => Number(row.memberCount) > 0,
  );
  const selectableStaff = (guardian ? recipients.data : users.data || []) || [];
  const syncCreationFields = (form: HTMLFormElement) => {
    const metadata = creationDraft.sections.familyThread;
    const payload =
      metadata?.editedDraft?.payload ||
      creationDraft.attempts["chat.create"]?.body ||
      metadata?.payload;
    setCreate(!!payload);
    if (!payload) return;
    setFamily(guardian || !!payload.patientId);
    setNewPatient(payload.patientId || "");
    setGuardianId(payload.guardianId || "");
    setMemberIds(payload.memberIds || []);
    setKind(payload.destinationKind || "private");
    setRoleId(payload.destinationRoleId || "");
    const title = form.elements.namedItem("title");
    if (title instanceof HTMLInputElement) title.value = payload.title || "";
  };
  const matching = (threads.data || [])
    .filter((thread) => {
      const shared = field(thread, "destinationKind", "private") !== "private";
      if (filter === "unread" && !Number(field(thread, "unreadCount", 0)))
        return false;
      if (
        filter === "mine" &&
        shared &&
        field(thread, "createdBy") !== actor?.id
      )
        return false;
      if (filter === "team" && !shared) return false;
      const last = field(thread, "lastMessage", null);
      return [
        thread.title,
        field(thread, "patientName"),
        destinationName(thread, ar),
        last?.body,
        last?.actorName,
        ...(thread.members || []).map((row: Row) => row.name),
      ]
        .join(" ")
        .toLocaleLowerCase()
        .includes(search.trim().toLocaleLowerCase());
    })
    .sort((a, b) =>
      String(field(b, "lastActivityAt", field(b, "createdAt"))).localeCompare(
        String(field(a, "lastActivityAt", field(a, "createdAt"))),
      ),
    );
  const selectedThread =
    (selected && (threads.data || []).find((row) => row.id === selected.id)) ||
    selected;
  const newConversation = (guardian || hasPermission(actor, "chat.create")) &&
    (!guardian || linkedPatients.length > 0) && (
      <button
        className="primary"
        disabled={!writable || !!attempt}
        aria-expanded={create}
        onClick={() => {
          setCreate(!create);
          setMemberIds([]);
          setGuardianId("");
        }}
      >
        {t("new")} {ar ? "محادثة" : "thread"}
      </button>
    );
  return (
    <div
      className={`unified-chat ${guardian ? "guardian-chat" : role === "doctor" ? "doctor-chat" : "staff-chat"}`}
    >
      {guardian ? (
        <State
          resource={patients}
          moreLabel={ar ? "تحميل مرضى إضافيين" : "Load more patients"}
        >
          <div className="toolbar">{newConversation}</div>
          {!linkedPatients.length && (
            <p className="callout">
              {ar
                ? "يمكن بدء محادثة بعد التحقق من صلة القرابة في العيادة وربط المريض بحسابك."
                : "New conversations are available after the clinic verifies your relationship and links the patient to your account."}
            </p>
          )}
        </State>
      ) : (
        <div className="toolbar">{newConversation}</div>
      )}
      {create && (
        <Card title={ar ? "محادثة جديدة" : "New conversation"}>
          <CommandForm
            reset={false}
            disabled={!writable}
            submitLabel={
              attempt
                ? ar
                  ? "إعادة إنشاء المحادثة الأصلية"
                  : "Retry original creation"
                : undefined
            }
            onSubmit={async (values, form) => {
              if (actor?.id !== owner || actor?.mustChangePassword) return;
              const currentPayload = {
                title: values.title,
                destinationKind: kind,
                ...(kind === "role" ? { destinationRoleId: roleId } : {}),
                ...(family
                  ? {
                      patientId: newPatient,
                      ...(!guardian ? { guardianId } : {}),
                    }
                  : {}),
                memberIds: kind === "private" ? memberIds : [],
              };
              const stored = creationDraft.attempts["chat.create"];
              if (!stored && attempt) {
                setAttempt(null);
                syncCreationFields(form);
                throw new Error(
                  ar
                    ? "حُسمت المحاولة السابقة في نافذة أخرى. راجع المحادثة والمسودة قبل إرسال طلب جديد."
                    : "The previous creation attempt settled in another view. Review the conversation and draft before submitting again.",
                );
              }
              let next = stored
                ? { key: stored.idempotencyKey, payload: stored.body }
                : null;
              if (stored && attempt && stored.idempotencyKey !== attempt.key) {
                setAttempt(next);
                throw new Error(
                  ar
                    ? "توجد محاولة إنشاء أخرى بانتظار التأكيد. راجع المحاولة الأصلية الظاهرة ثم أعد محاولتها."
                    : "Another creation attempt is awaiting confirmation. Review the original attempt below before retrying it.",
                );
              }
              if (stored && stored.idempotencyKey !== attempt?.key) {
                setAttempt(next);
                if (
                  creationSignature(currentPayload) !==
                  creationSignature(stored.body)
                ) {
                  creationDraft.sections.familyThread ||= {
                    payload: stored.body,
                    title: stored.body.title,
                  };
                  creationDraft.sections.familyThread.editedDraft = {
                    payload: currentPayload,
                    title: values.title,
                    patientName: chosenPatient?.name || "",
                  };
                  throw new Error(
                    ar
                      ? "توجد محاولة إنشاء سابقة بانتظار التأكيد. احتُفظ بمسودتك المعدلة؛ راجع المحادثة الأصلية الظاهرة ثم أعد محاولتها."
                      : "A previous conversation creation is awaiting confirmation. Your edited draft is retained; review the original creation below and retry it.",
                  );
                }
              }
              if (!next) {
                if (new TextEncoder().encode(values.title).length > 200)
                  throw new Error(
                    ar
                      ? "عنوان المحادثة طويل جدًا. اختصره ثم أعد الإرسال."
                      : "The conversation title is too long. Shorten it and try again.",
                  );
                if (family && !patientReady)
                  throw new Error(
                    ar ? "اختر مريضًا متاحًا." : "Choose an available patient.",
                  );
                if (
                  !guardian &&
                  family &&
                  (!guardianId ||
                    guardians.loading ||
                    guardians.error ||
                    !(guardians.data || []).some(
                      (row) => row.id === guardianId,
                    ))
                )
                  throw new Error(
                    ar
                      ? "اختر ولي أمر موثقًا للمريض المحدد."
                      : "Choose a verified guardian for the selected patient.",
                  );
                if (
                  kind === "private" &&
                  (((guardian || !family) && !memberIds.length) ||
                    memberIds.some(
                      (id) => !selectableStaff.some((row) => row.id === id),
                    ))
                )
                  throw new Error(
                    ar
                      ? "اختر مستلمًا واحدًا على الأقل من أعضاء الفريق."
                      : "Select at least one staff recipient.",
                  );
                if (
                  kind !== "private" &&
                  (destinations.loading ||
                    destinations.error ||
                    !eligibleDestinations.some(
                      (row) =>
                        row.kind === kind &&
                        (kind !== "role" || row.roleId === roleId),
                    ))
                )
                  throw new Error(
                    ar
                      ? "الجهة المحددة غير متاحة حاليًا. اختر جهة تضم مستلمًا."
                      : "This inbox is currently unavailable. Choose an inbox with a recipient.",
                  );
                next = {
                  key: crypto.randomUUID(),
                  payload: currentPayload,
                };
                setAttempt(next);
                const option = (
                  form.elements.namedItem(
                    "patientId",
                  ) as HTMLSelectElement | null
                )?.selectedOptions?.[0];
                if (option && newPatient)
                  setSearchedPatient({
                    id: newPatient,
                    name: option.textContent,
                  });
                const destination = eligibleDestinations.find(
                  (row) =>
                    row.kind === kind &&
                    (kind !== "role" || row.roleId === roleId),
                );
                creationDraft.context = {
                  patientId: next.payload.patientId || "",
                  guardianId: next.payload.guardianId || "",
                };
                creationDraft.sections.familyThread = {
                  payload: next.payload,
                  title: values.title,
                  patientName: chosenPatient?.name || option?.textContent || "",
                  members: [
                    actor,
                    ...selectableStaff.filter((row) =>
                      memberIds.includes(row.id),
                    ),
                    ...(guardians.data || []).filter(
                      (row) => row.id === guardianId,
                    ),
                  ].filter(Boolean),
                  destinationNameAr: destination?.nameAr,
                  destinationNameEn: destination?.nameEn,
                };
                receptionDrafts.current[creationKey] = creationDraft;
                creationDraft.attempts["chat.create"] = {
                  idempotencyKey: next.key,
                  path: prefix + "/chat",
                  method: "POST",
                  body: next.payload,
                  status: "pending",
                };
              }
              let data: Row;
              const requestContext = structuredClone(
                creationDraft.sections.familyThread || {},
              );
              try {
                data = await api(
                  prefix + "/chat",
                  "POST",
                  next.payload,
                  { "Idempotency-Key": next.key },
                  undefined,
                  { applicationScope },
                );
              } catch (error) {
                if (
                  invalidDraft(error) &&
                  creationDraft.attempts["chat.create"]?.idempotencyKey ===
                    next.key
                ) {
                  delete creationDraft.attempts["chat.create"];
                  const edited =
                    creationDraft.sections.familyThread?.editedDraft;
                  if (edited) creationDraft.sections.familyThread = edited;
                  setAttempt(null);
                  syncCreationFields(form);
                } else if (
                  creationDraft.attempts["chat.create"]?.idempotencyKey ===
                  next.key
                )
                  creationDraft.attempts["chat.create"].status = "uncertain";
                throw error;
              }
              const retained = requestContext;
              setSelected({
                ...next.payload,
                ...data,
                members:
                  data.members ||
                  retained.members ||
                  [
                    actor,
                    ...selectableStaff.filter((row) =>
                      next.payload.memberIds.includes(row.id),
                    ),
                    ...(guardians.data || []).filter(
                      (row) => row.id === next.payload.guardianId,
                    ),
                  ].filter(Boolean),
                destinationNameAr:
                  data.destinationNameAr ||
                  retained.destinationNameAr ||
                  eligibleDestinations.find(
                    (row) =>
                      row.kind === next.payload.destinationKind &&
                      (row.kind !== "role" ||
                        row.roleId === next.payload.destinationRoleId),
                  )?.nameAr,
                destinationNameEn:
                  data.destinationNameEn ||
                  retained.destinationNameEn ||
                  eligibleDestinations.find(
                    (row) =>
                      row.kind === next.payload.destinationKind &&
                      (row.kind !== "role" ||
                        row.roleId === next.payload.destinationRoleId),
                  )?.nameEn,
                patientName:
                  retained.patientName ||
                  chosenPatient?.name ||
                  searchedPatient?.name ||
                  data.patientName,
              });
              if (
                creationDraft.attempts["chat.create"]?.idempotencyKey ===
                next.key
              ) {
                delete creationDraft.attempts["chat.create"];
                const edited = creationDraft.sections.familyThread?.editedDraft;
                if (edited) creationDraft.sections.familyThread = edited;
                else delete creationDraft.sections.familyThread;
                setAttempt(null);
                setCreate(!!edited);
              } else {
                const current = creationDraft.attempts["chat.create"];
                setAttempt(
                  current
                    ? { key: current.idempotencyKey, payload: current.body }
                    : null,
                );
                syncCreationFields(form);
              }
            }}
          >
            <fieldset className="chat-compose-fields wide" disabled={!!attempt}>
              {!guardian && (
                <label className="field">
                  <span>{ar ? "نوع المحادثة" : "Conversation type"}</span>
                  <select
                    value={family ? "family" : "staff"}
                    onChange={(event) => {
                      setFamily(event.target.value === "family");
                      choosePatient("");
                      setKind("private");
                    }}
                  >
                    <option value="staff">
                      {ar ? "داخل فريق العيادة" : "Staff conversation"}
                    </option>
                    <option value="family" disabled={!canChoosePatient}>
                      {ar ? "مع ولي أمر بشأن مريض" : "Guardian about a patient"}
                    </option>
                  </select>
                </label>
              )}
              <Field
                name="title"
                label={t("title")}
                required
                maxLength={200}
                defaultValue={
                  creationDraft.sections.familyThread?.editedDraft?.title ||
                  attempt?.payload.title ||
                  creationDraft.sections.familyThread?.title ||
                  ""
                }
              />
              {family && (
                <>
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
                        onChange={(event) => choosePatient(event.target.value)}
                      >
                        <option value="">
                          {ar ? "اختر المريض" : "Choose a patient"}
                        </option>
                        {linkedPatients.map((patient) => (
                          <option key={patient.id} value={patient.id}>
                            {patient.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <State resource={{ ...patients, hasMore: false }}>
                      <SelectPatient
                        patients={linkedPatients}
                        value={newPatient}
                        onChange={choosePatient}
                        name="patientId"
                        required
                      />
                      {patients.hasMore && (
                        <button
                          type="button"
                          disabled={patients.fetching}
                          onClick={patients.loadMore}
                        >
                          {ar ? "تحميل مرضى إضافيين" : "Load more patients"}
                        </button>
                      )}
                    </State>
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
                            {ar
                              ? "المريض المحدد غير متاح ضمن الروابط الحالية. اختر مريضًا مرتبطًا بحسابك."
                              : "The selected patient is unavailable in your current links. Choose a patient linked to your account."}
                          </p>
                        )}
                    </div>
                  )}
                  {!guardian &&
                    (patientReady ? (
                      <State
                        resource={guardians}
                        moreLabel={
                          ar
                            ? "تحميل أولياء أمور إضافيين"
                            : "Load more guardians"
                        }
                      >
                        <label className="field">
                          <span>
                            {ar ? "ولي الأمر" : "Guardian"}{" "}
                            <b className="required" aria-hidden="true">
                              *
                            </b>
                          </span>
                          <select
                            name="guardianId"
                            required
                            value={guardianId}
                            onChange={(event) =>
                              setGuardianId(event.target.value)
                            }
                          >
                            <option value="">
                              {ar ? "اختر ولي الأمر" : "Choose a guardian"}
                            </option>
                            {(guardians.data || []).map((row) => (
                              <option key={row.id} value={row.id}>
                                {row.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        {!(guardians.data || []).length && (
                          <p className="callout" role="status">
                            {ar
                              ? "لا يوجد ولي أمر موثق متاح لهذا المريض حاليًا."
                              : "No verified guardian is currently available for this patient."}
                          </p>
                        )}
                      </State>
                    ) : (
                      <p className="muted">
                        {ar
                          ? "اختر المريض لعرض أولياء الأمور الموثقين."
                          : "Choose a patient to see verified guardians."}
                      </p>
                    ))}
                </>
              )}
              <label className="field">
                <span>{ar ? "الإرسال إلى" : "Send to"}</span>
                <select
                  value={kind}
                  onChange={(event) => {
                    setKind(event.target.value);
                    setMemberIds([]);
                    setRoleId("");
                  }}
                >
                  <option value="private">
                    {ar ? "أشخاص محددون" : "Named people"}
                  </option>
                  <option value="clinic">
                    {ar ? "فريق العيادة" : "Clinic team"}
                  </option>
                  <option value="role">
                    {ar ? "صندوق حسب الدور" : "Role inbox"}
                  </option>
                </select>
              </label>
              {kind === "private" ? (
                <div className="wide chat-recipient-picker">
                  <p>{ar ? "أعضاء الفريق" : "Staff members"}</p>
                  {guardian && !patientReady ? (
                    <p className="muted">
                      {ar
                        ? "اختر المريض لعرض المستلمين المتاحين."
                        : "Choose a patient to see available recipients."}
                    </p>
                  ) : (
                    <State
                      resource={guardian ? recipients : users}
                      moreLabel={
                        ar ? "تحميل مستلمين إضافيين" : "Load more recipients"
                      }
                    >
                      {selectableStaff
                        .filter((row) => row.id !== actor?.id)
                        .map((row) => (
                          <label
                            className="check"
                            key={(guardian ? newPatient + ":" : "") + row.id}
                          >
                            <input
                              name="memberIds"
                              type="checkbox"
                              value={row.id}
                              checked={memberIds.includes(row.id)}
                              onChange={(event) =>
                                setMemberIds((current) =>
                                  event.target.checked
                                    ? [...current, row.id]
                                    : current.filter((id) => id !== row.id),
                                )
                              }
                            />
                            <bdi>{row.name}</bdi>
                          </label>
                        ))}
                      {!selectableStaff.length && (
                        <p className="callout" role="status">
                          {ar
                            ? "لا يوجد مستلم متاح لهذا المريض حاليًا."
                            : "No staff recipient is currently available for this patient."}
                        </p>
                      )}
                    </State>
                  )}
                </div>
              ) : (
                <div className="wide">
                  {family && !patientReady ? (
                    <p className="muted">
                      {ar
                        ? "اختر المريض لعرض الجهات المتاحة."
                        : "Choose a patient to see available inboxes."}
                    </p>
                  ) : (
                    <State
                      resource={destinations}
                      moreLabel={ar ? "تحميل جهات إضافية" : "Load more inboxes"}
                    >
                      {kind === "role" && (
                        <label className="field">
                          <span>{ar ? "صندوق الدور" : "Role inbox"}</span>
                          <select
                            required
                            value={roleId}
                            onChange={(event) => setRoleId(event.target.value)}
                          >
                            <option value="">
                              {ar ? "اختر الدور" : "Choose a role"}
                            </option>
                            {eligibleDestinations
                              .filter((row) => row.kind === "role")
                              .map((row) => (
                                <option key={row.id} value={row.roleId}>
                                  {(ar ? row.nameAr : row.nameEn) ||
                                    row.nameEn ||
                                    row.nameAr}
                                </option>
                              ))}
                          </select>
                        </label>
                      )}
                      {!eligibleDestinations.some(
                        (row) => row.kind === kind,
                      ) && (
                        <p className="callout" role="status">
                          {ar
                            ? "لا يوجد صندوق متاح يضم مستلمًا حاليًا."
                            : "No inbox with an eligible recipient is currently available."}
                        </p>
                      )}
                      {kind === "clinic" &&
                        eligibleDestinations.some(
                          (row) => row.kind === "clinic",
                        ) && (
                          <p className="callout">
                            {ar
                              ? "يرى أعضاء فريق العيادة الحاليون هذه المحادثة ويمكنهم الرد بأسمائهم."
                              : "Current clinic team members can view this conversation and reply in their own names."}
                          </p>
                        )}
                    </State>
                  )}
                </div>
              )}
            </fieldset>
            {attempt && (
              <p className="callout wide" role="status">
                {ar
                  ? "احتُفظ بالمحادثة والمتلقين. أعد نفس المحاولة لتأكيد إنشائها."
                  : "Conversation and recipients retained. Submit again to confirm the same creation attempt."}
                <strong dir="auto"> {attempt.payload.title}</strong>
                {creationDraft.sections.familyThread?.patientName && (
                  <span>
                    {" "}
                    ·{" "}
                    <bdi>{creationDraft.sections.familyThread.patientName}</bdi>
                  </span>
                )}
                {(creationDraft.sections.familyThread?.members || [])
                  .filter((member: Row) => member.id !== actor?.id)
                  .map((member: Row) => (
                    <span key={member.id}>
                      {" "}
                      · <bdi>{member.name}</bdi>
                    </span>
                  ))}
              </p>
            )}
          </CommandForm>
        </Card>
      )}
      <div className="chat-layout">
        <Card title={t("chat")}>
          <label className="field thread-search">
            <span>{ar ? "البحث في المحادثات" : "Search conversations"}</span>
            <input
              type="search"
              placeholder={fieldPlaceholder(
                ar ? "البحث في المحادثات" : "Search conversations",
                "search",
              )}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <div
            className="chat-filters"
            aria-label={ar ? "تصفية المحادثات" : "Conversation filters"}
          >
            {[
              ["all", ar ? "الكل" : "All"],
              ["unread", ar ? "غير المقروءة" : "Unread"],
              ["mine", ar ? "محادثاتي" : "My conversations"],
              ["team", ar ? "صناديق الفريق" : "Team inboxes"],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={filter === id}
                onClick={() => setFilter(id)}
              >
                {label}
              </button>
            ))}
          </div>
          <State
            resource={threads}
            moreLabel={ar ? "تحميل محادثات إضافية" : "Load more conversations"}
          >
            {matching.map((thread) => {
              const last = field(thread, "lastMessage", null),
                unread = Number(field(thread, "unreadCount", 0));
              return (
                <button
                  key={thread.id}
                  className={
                    "thread " + (selected?.id === thread.id ? "active" : "")
                  }
                  aria-pressed={selected?.id === thread.id}
                  onClick={() => setSelected(thread)}
                >
                  <span className="chat-thread-heading">
                    <strong>{thread.title}</strong>
                    {unread > 0 && (
                      <span
                        className="chat-thread-unread"
                        aria-label={`${unread} ${ar ? "رسائل غير مقروءة" : "unread messages"}`}
                      >
                        {unread}
                      </span>
                    )}
                  </span>
                  <span className="chat-thread-kind">
                    {destinationName(thread, ar)}
                  </span>
                  {field(thread, "patientName") && (
                    <span className="chat-thread-patient">
                      <PatientName>{field(thread, "patientName")}</PatientName>
                    </span>
                  )}
                  {last && (
                    <span className="chat-thread-preview" dir="auto">
                      {last.actorName && <bdi>{last.actorName}: </bdi>}
                      {last.body}
                    </span>
                  )}
                  <small>
                    {date(
                      field(
                        thread,
                        "lastActivityAt",
                        field(thread, "createdAt"),
                      ),
                      lang,
                    )}
                  </small>
                </button>
              );
            })}
            {!matching.length && (
              <Empty
                context={search ? "messageThreadSearch" : "messageThreads"}
              />
            )}
          </State>
        </Card>
        {selectedThread ? (
          <Conversation
            key={selectedThread.id}
            thread={{
              ...selectedThread,
              patient: linkedPatients.find(
                (patient) => patient.id === field(selectedThread, "patientId"),
              ),
              patientName:
                linkedPatients.find(
                  (patient) =>
                    patient.id === field(selectedThread, "patientId"),
                )?.name || selectedThread.patientName,
            }}
            guardian={guardian}
            onRead={threads.reload}
          />
        ) : (
          <Card className="conversation-card" title={t("chat")}>
            <p className="muted">
              {ar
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
  onRead,
}: {
  thread: Row;
  patientId?: string;
  guardian?: boolean;
  reception?: boolean;
  onRead?: () => void;
}) {
  const { actor, lang, t, applicationScope, receptionDrafts } = useApp();
  const writable = useApplicationMutation("chat");
  const lock = useDataLock(
    guardian
      ? null
      : {
          applicationId: "chat",
          resourceType: "thread",
          resourceId: thread.id,
        },
  );
  const ar = lang === "ar",
    prefix = guardian ? "/guardian" : "/staff",
    path = `${prefix}/chat/${encodeURIComponent(thread.id)}`;
  const messages = useResource<Row[]>(path + "/messages");
  const rows = [...(messages.data || [])].sort((a, b) => {
    if (Number(a.sequence) && Number(b.sequence))
      return Number(a.sequence) - Number(b.sequence);
    return (
      String(field(a, "createdAt")).localeCompare(
        String(field(b, "createdAt")),
      ) || String(a.id).localeCompare(String(b.id))
    );
  });
  const panel = useRef<HTMLDivElement>(null);
  const scroll = useRef<{ height: number; top: number } | null>(null);
  const bottom = useRef(true);
  const initialized = useRef(false);
  const lastRead = useRef(0),
    reading = useRef(false);
  const scheduleLatestRead = useRef<(() => void) | null>(null);
  const onReadRef = useRef(onRead);
  onReadRef.current = onRead;
  const [readError, setReadError] = useState("");
  const draftKey = `family-message:${thread.id}`;
  const [savedDraft] = useState<ReceptionDraft>(
    () =>
      receptionDrafts.current[draftKey] ||
      (receptionDrafts.current[draftKey] = {
        key: draftKey,
        context: {
          threadId: thread.id,
          patientId: field(thread, "patientId", patientId || ""),
          guardianId: field(thread, "guardianId"),
        },
        completedStages: [],
        versions: {},
        sections: { messageDraft: { text: "" } },
        attempts: {},
      }),
  );
  const [draft, setDraft] = useState(
    savedDraft.sections.messageDraft?.deferredText ??
      savedDraft.sections.messageDraft?.text ??
      "",
  );
  const [attempt, setAttempt] = useState<SendAttempt | null>(() => {
    const saved = savedDraft.attempts["chat.message"];
    return saved ? { key: saved.idempotencyKey, payload: saved.body } : null;
  });
  useLayoutEffect(() => {
    const element = panel.current;
    if (!element || messages.loading || messages.fetching) return;
    if (scroll.current) {
      element.scrollTop =
        scroll.current.top + element.scrollHeight - scroll.current.height;
      scroll.current = null;
    } else if (!initialized.current || bottom.current)
      element.scrollTop = element.scrollHeight;
    initialized.current = true;
  }, [messages.data, messages.loading, messages.fetching]);
  useEffect(() => {
    const element = panel.current;
    if (!element || messages.loading || messages.error) return;
    let active = true,
      timer: ReturnType<typeof setTimeout> | undefined;
    const acknowledge = async () => {
      if (
        !active ||
        reading.current ||
        document.visibilityState !== "visible" ||
        !document.hasFocus() ||
        !element.isConnected ||
        !element.getClientRects().length
      )
        return;
      const bounds = element.getBoundingClientRect();
      let visible: HTMLElement | undefined;
      for (const node of element.querySelectorAll<HTMLElement>(
        "[data-message-sequence]",
      )) {
        const rect = node.getBoundingClientRect(),
          sequence = Number(node.dataset.messageSequence);
        if (
          sequence > lastRead.current &&
          rect.bottom > Math.max(bounds.top, 0) &&
          rect.top < Math.min(bounds.bottom, window.innerHeight) &&
          rect.right > 0 &&
          rect.left < window.innerWidth &&
          (!visible || sequence > Number(visible.dataset.messageSequence))
        )
          visible = node;
      }
      if (!visible) return;
      const sequence = Number(visible.dataset.messageSequence),
        messageId = visible.dataset.messageId;
      reading.current = true;
      let confirmed = false;
      try {
        await api(path + "/read", "POST", { messageId }, undefined, undefined, {
          applicationScope,
          background: true,
        });
        confirmed = true;
        lastRead.current = Math.max(lastRead.current, sequence);
        if (!active) return;
        setReadError("");
        onReadRef.current?.();
        window.dispatchEvent(
          new CustomEvent("praxisrx-chat-read", {
            detail: {
              userId: actor?.id,
              portal: guardian ? "guardian" : "staff",
            },
          }),
        );
      } catch (error) {
        if (active) setReadError((error as Error).message);
      } finally {
        reading.current = false;
        // A live refresh may replace this effect while its request is in flight.
        // Recheck the latest rendered head after success, without refreshing epochs.
        if (confirmed) scheduleLatestRead.current?.();
      }
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void acknowledge(), 150);
    };
    scheduleLatestRead.current = schedule;
    const observer = new IntersectionObserver(schedule, { root: element });
    for (const node of element.querySelectorAll("[data-message-id]"))
      observer.observe(node);
    element.addEventListener("scroll", schedule);
    window.addEventListener("focus", schedule);
    document.addEventListener("visibilitychange", schedule);
    schedule();
    return () => {
      active = false;
      if (scheduleLatestRead.current === schedule)
        scheduleLatestRead.current = null;
      clearTimeout(timer);
      observer.disconnect();
      element.removeEventListener("scroll", schedule);
      window.removeEventListener("focus", schedule);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [
    messages.data,
    messages.loading,
    messages.error,
    path,
    actor?.id,
    applicationScope,
  ]);
  return (
    <Card className="conversation-card" title={thread.title || t("chat")}>
      <p className="chat-conversation-destination">
        {destinationName(thread, ar)}
      </p>
      {(thread.members || []).some(
        (member: Row) => member.id !== actor?.id,
      ) && (
        <p className="chat-conversation-participants">
          <span>{ar ? "المشاركون:" : "Participants:"}</span>{" "}
          {(thread.members || [])
            .filter((member: Row) => member.id !== actor?.id)
            .map((member: Row, index: number) => (
              <span key={member.id}>
                {index > 0 && (ar ? "، " : ", ")}
                <bdi>{member.name}</bdi>
              </span>
            ))}
        </p>
      )}
      {thread.destinationAvailable === false && (
        <p className="callout" role="status">
          {ar
            ? "لا يوجد مستلم مؤهل في هذا الصندوق حاليًا. يبقى سجل المحادثة محفوظًا."
            : "This inbox currently has no eligible recipient. Its history is retained."}
        </p>
      )}
      {guardian && (
        <GuardianPatientSummary
          patient={
            thread.patient ||
            (thread.patientName
              ? {
                  id: field(thread, "patientId") || patientId,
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
      <State resource={{ ...messages, hasMore: false }}>
        {(messages.hasMore || messages.page > 1) && (
          <button
            type="button"
            className="chat-older"
            disabled={
              !messages.hasMore || messages.fetching || messages.loadingMore
            }
            style={{ visibility: messages.hasMore ? undefined : "hidden" }}
            aria-hidden={!messages.hasMore || undefined}
            tabIndex={messages.hasMore ? undefined : -1}
            onClick={() => {
              if (panel.current)
                scroll.current = {
                  height: panel.current.scrollHeight,
                  top: panel.current.scrollTop,
                };
              messages.loadMore();
            }}
          >
            {ar ? "تحميل رسائل أقدم" : "Load older messages"}
          </button>
        )}
        <div
          className="messages"
          ref={panel}
          role="region"
          aria-label={ar ? "سجل الرسائل" : "Message history"}
          tabIndex={0}
          onScroll={() => {
            const element = panel.current;
            if (element)
              bottom.current =
                element.scrollHeight -
                  element.scrollTop -
                  element.clientHeight <
                40;
          }}
        >
          {rows.map((message) => (
            <article
              key={message.id}
              data-message-id={message.id}
              data-message-sequence={Number(message.sequence) || undefined}
              className={
                "message " +
                (field(message, "actorId") === actor?.id ? "own" : "")
              }
            >
              <strong className="chat-message-sender">
                <bdi>
                  {field(message, "actorName") ||
                    (field(message, "actorId") === actor?.id
                      ? actor?.name
                      : ar
                        ? "عضو المحادثة"
                        : "Conversation member")}
                </bdi>
              </strong>
              <p dir="auto">{message.body}</p>
              <small>{date(field(message, "createdAt"), lang)}</small>
              {!guardian &&
                field(thread, "patientId", patientId) &&
                hasPermission(actor, "clinical.create") && (
                  <details>
                    <summary>
                      {ar ? "حفظ كمصدر سريري" : "Save as clinical source"}
                    </summary>
                    <CommandForm
                      onSubmit={(values) =>
                        api(
                          path + "/save-clinical",
                          "POST",
                          {
                            messageId: message.id,
                            kind: values.kind,
                            visitId: values.visitId || undefined,
                          },
                          undefined,
                          undefined,
                          { applicationScope },
                        )
                      }
                    >
                      <Field
                        name="kind"
                        label={ar ? "نوع السجل" : "Record kind"}
                        required
                        options={[
                          { value: "note", label: t("clinicalNote") },
                          { value: "followup", label: t("followup") },
                        ]}
                      />
                      <Field
                        name="visitId"
                        label={
                          ar ? "رقم الزيارة إن وجد" : "Visit ID, if applicable"
                        }
                      />
                    </CommandForm>
                  </details>
                )}
            </article>
          ))}
          {!rows.length && (
            <p className="muted">
              {ar
                ? "لا توجد رسائل بعد. ابدأ المحادثة برسالة."
                : "No messages yet. Start the conversation with a message."}
            </p>
          )}
        </div>
      </State>
      {readError && (
        <p className="muted" role="status">
          {ar ? "تعذر تحديث حالة القراءة." : "Could not update read status."}{" "}
          {readError}
        </p>
      )}
      {!guardian &&
        (lock.error ||
          lock.state?.closed ||
          lock.state?.canClose ||
          lock.state?.canOpen) && (
          <DataLockControl
            lock={lock}
            scopeLabel={ar ? "حالة المحادثة" : "Conversation state"}
          />
        )}
      <ApplicationMutationBoundary
        writable={lock.writable && thread.destinationAvailable !== false}
      >
        {reception ? (
          <FamilyMessageComposer thread={thread} />
        ) : (
          <CommandForm
            reset={false}
            submitAction="send"
            submitLabel={
              attempt
                ? ar
                  ? "إعادة نفس الإرسال"
                  : "Retry same send"
                : t("send")
            }
            disabled={
              !writable || (!guardian && !hasPermission(actor, "chat.create"))
            }
            onSubmit={async () => {
              const stored = savedDraft.attempts["chat.message"];
              if (!stored && attempt) {
                setAttempt(null);
                setDraft(savedDraft.sections.messageDraft?.text || "");
                throw new Error(
                  ar
                    ? "حُسمت محاولة الرسالة السابقة في نافذة أخرى. راجع المحادثة والمسودة قبل إرسال رسالة جديدة."
                    : "The previous message attempt settled in another view. Review the conversation and draft before sending again.",
                );
              }
              let retained = stored
                ? { key: stored.idempotencyKey, payload: stored.body }
                : null;
              if (stored && attempt && stored.idempotencyKey !== attempt.key) {
                setAttempt(retained);
                throw new Error(
                  ar
                    ? "توجد رسالة أخرى بانتظار التأكيد. راجع الرسالة الأصلية الظاهرة ثم أعد نفس الإرسال."
                    : "Another message is awaiting confirmation. Review the original message below before retrying it.",
                );
              }
              if (stored && stored.idempotencyKey !== attempt?.key) {
                setAttempt(retained);
                if (draft !== stored.body.body) {
                  savedDraft.sections.messageDraft = {
                    text: draft,
                    deferredText: draft,
                  };
                  throw new Error(
                    ar
                      ? "توجد رسالة سابقة بانتظار التأكيد. احتُفظ بمسودتك المعدلة؛ راجع الرسالة الأصلية الظاهرة ثم أعد نفس الإرسال."
                      : "A previous message is awaiting confirmation. Your edited draft is retained; review the original message below and retry the same send.",
                  );
                }
              }
              if (!retained && new TextEncoder().encode(draft).length > 20000)
                throw new Error(
                  ar
                    ? "الرسالة طويلة جدًا. اختصرها ثم أعد الإرسال."
                    : "The message is too long. Shorten it and try again.",
                );
              const next = retained || {
                key: crypto.randomUUID(),
                payload: { body: draft },
              };
              if (!String(next.payload.body).trim()) return;
              setAttempt(next);
              savedDraft.attempts["chat.message"] = {
                idempotencyKey: next.key,
                path: path + "/messages",
                method: "POST",
                body: next.payload,
                status: "pending",
              };
              try {
                await api(
                  path + "/messages",
                  "POST",
                  next.payload,
                  { "Idempotency-Key": next.key },
                  undefined,
                  { applicationScope },
                );
              } catch (error) {
                if (
                  invalidDraft(error) &&
                  savedDraft.attempts["chat.message"]?.idempotencyKey ===
                    next.key
                ) {
                  delete savedDraft.attempts["chat.message"];
                  delete savedDraft.sections.messageDraft.deferredText;
                  setAttempt(null);
                } else if (
                  savedDraft.attempts["chat.message"]?.idempotencyKey ===
                  next.key
                )
                  savedDraft.attempts["chat.message"].status = "uncertain";
                throw error;
              }
              if (
                savedDraft.attempts["chat.message"]?.idempotencyKey === next.key
              ) {
                delete savedDraft.attempts["chat.message"];
                const nextDraft =
                  savedDraft.sections.messageDraft?.deferredText ?? "";
                savedDraft.sections.messageDraft = { text: nextDraft };
                setAttempt(null);
                setDraft(nextDraft);
              } else {
                const current = savedDraft.attempts["chat.message"];
                setAttempt(
                  current
                    ? { key: current.idempotencyKey, payload: current.body }
                    : null,
                );
                setDraft(
                  savedDraft.sections.messageDraft?.deferredText ??
                    savedDraft.sections.messageDraft?.text ??
                    "",
                );
              }
              bottom.current = true;
            }}
          >
            <label className="field wide">
              <span>
                {t("chat")}{" "}
                <b className="required" aria-hidden="true">
                  *
                </b>
              </span>
              <textarea
                name="body"
                required
                maxLength={20000}
                dir="auto"
                placeholder={ar ? "اكتب رسالتك…" : "Write your message…"}
                value={draft}
                disabled={!!attempt}
                onChange={(event) => {
                  savedDraft.sections.messageDraft = {
                    text: event.target.value,
                  };
                  setDraft(event.target.value);
                }}
              />
            </label>
            {attempt && (
              <p className="callout wide" role="status">
                {ar
                  ? "المسودة محفوظة. إعادة المحاولة ترسل نفس الرسالة إلى نفس المحادثة."
                  : "Draft retained. Retrying sends the same message to this conversation."}
                {draft !== attempt.payload.body && (
                  <span className="chat-retained-message" dir="auto">
                    {" "}
                    {attempt.payload.body}
                  </span>
                )}
              </p>
            )}
          </CommandForm>
        )}
        <Attachments
          patientId={field(thread, "patientId", patientId || "")}
          threadId={thread.id}
          guardian={guardian}
          readOnly={false}
        />
      </ApplicationMutationBoundary>
    </Card>
  );
}

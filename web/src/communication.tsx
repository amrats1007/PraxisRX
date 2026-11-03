import { useState } from "react";
import {
  ApplicationScope,
  useApplicationAccess,
  useApplicationMutation,
} from "./application-access";
import { AccountProfile } from "./account-profile";
import { PatientNationalIdBadge } from "./patient-national-id-badge";
import { PatientName } from "./patient-name";
import { guardianPageAccess } from "./guardian-permissions";
import { api, download, field, list, children, type Row } from "./api";
import "./administration-operations.css";
import "./guardian-chat.css";
import {
  Badge,
  Card,
  CommandForm,
  Field,
  Rows,
  State,
  useApp,
  useResource,
} from "./ui";
export { Chat, Conversation } from "./unified-chat";
export function Attachments({
  patientId,
  recordId,
  testOrderId,
  threadId,
  guardian = false,
  readOnly = false,
  expanded = false,
}: {
  patientId?: string;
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
  const query = new URLSearchParams();
  if (patientId) query.set("patientId", patientId);
  if (recordId) query.set("recordId", recordId);
  if (testOrderId) query.set("testOrderId", testOrderId);
  if (threadId) query.set("threadId", threadId);
  const r = useResource<Row[]>(
    patientId || threadId ? prefix + "/attachments?" + query.toString() : null,
  );
  if (!patientId && !threadId) return null;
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
            if (patientId) data.append("patientId", patientId);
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

import { useApplicationMutation } from "../access/application-access";
import { AccountProfile } from "../accounts/account-profile";
import { api, download, type Row } from "../shared/api";
import "../administration/administration-operations.css";
import { CommandForm, Field, Rows, State, useApp, useResource } from "../shared/ui";
export function Attachments({
  patientId,
  recordId,
  testOrderId,
  guardian = false,
  readOnly = false,
  expanded = false,
  hideWhenEmpty = false,
}: {
  patientId?: string;
  recordId?: string;
  testOrderId?: string;
  guardian?: boolean;
  readOnly?: boolean;
  expanded?: boolean;
  hideWhenEmpty?: boolean;
}) {
  const applicationWritable = useApplicationMutation("attachments");
  const { t, lang, applicationScope } = useApp();
  const prefix = guardian ? "/guardian" : "/staff";
  const query = new URLSearchParams();
  if (patientId) query.set("patientId", patientId);
  if (recordId) query.set("recordId", recordId);
  if (testOrderId) query.set("testOrderId", testOrderId);
  const r = useResource<Row[]>(
    patientId ? prefix + "/attachments?" + query.toString() : null,
  );
  const rows = (r.data || []).filter((file) =>
    recordId
      ? file.recordId === recordId
      : testOrderId
        ? file.testOrderId === testOrderId
        : !file.recordId && !file.testOrderId,
  );
  if (!patientId) return null;
  if (hideWhenEmpty && readOnly && !r.error && !rows.length) return null;
  return (
    <details open={expanded || undefined}>
      <summary>
        {readOnly ? (lang === "ar" ? "المرفقات" : "Attachments") : t("upload")}
      </summary>
      <State resource={r}>
        <Rows
          emptyContext="attachmentFiles"
          rows={rows}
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
            label={lang === "ar" ? "ملف المرفق" : "Attachment File"}
            type="file"
            required
          />
          {testOrderId && (
            <Field
              name="reason"
              label={
                lang === "ar"
                  ? "سبب إضافة أو تصحيح مستند النتيجة"
                  : "Additional/Revised Result-Document Reason"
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
export { Reports } from "../reports/reports";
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
        workspace || (lang === "ar" ? "مساحة ولي الأمر" : "Guardian Workspace")
      }
      onUpdated={onUpdated || (() => {})}
      onAuthUpdated={onAuthUpdated || (() => {})}
    />
  );
}

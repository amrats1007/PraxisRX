import { api, parse, type Row } from "./api";
import { Attachments } from "./communication";
import { hasPermission } from "./workspace-model";
import { Badge, Card, CommandForm, Field, useApp } from "./ui";
import { resultStatusLabel } from "./result-history-card";

export function ClinicalTestOrder({
  test,
  patientId,
  guardian = false,
  onSaved,
  stale = false,
}: {
  test: Row;
  patientId: string;
  guardian?: boolean;
  onSaved?: () => void;
  stale?: boolean;
}) {
  const { actor, lang } = useApp(),
    ar = lang === "ar";
  const can = (permission: string) => hasPermission(actor, permission);
  const result = parse(test.result);
  const text = result?.text || (result ? JSON.stringify(result, null, 2) : "");
  const capture =
    !guardian &&
    (test.status === "ordered"
      ? can("clinical.create") || can("results.create")
      : can("clinical.write") || can("results.capture")) &&
    test.status !== "cancelled";
  return (
    <Card
      title={test.name}
      aside={
        test.status !== "ordered" ? (
          <Badge>{resultStatusLabel(test.status, ar)}</Badge>
        ) : undefined
      }
    >
      {test.instructions && <p>{test.instructions}</p>}
      {text && <p className="preserve-lines clinical-result-text">{text}</p>}
      {(guardian ||
        can("results.read") ||
        can("results.create") ||
        can("attachments.upload") ||
        can("clinical.read") ||
        can("results.capture")) && (
        <Attachments
          patientId={test.patientId || patientId}
          testOrderId={test.id}
          guardian={guardian}
          readOnly={guardian || !can("attachments.upload")}
        />
      )}
      {capture && (
        <CommandForm
          className="clinical-test-result-form"
          editFirst={!!result}
          editKey={test.id + ":" + test.version}
          disabled={stale}
          reset={false}
          submitLabel={ar ? "حفظ النتيجة" : "Save result"}
          onSubmit={async (values) => {
            await api(
              "/staff/test-orders/" + encodeURIComponent(test.id) + "/result",
              "POST",
              {
                version: test.version,
                result: { text: values.text },
                ...(values.reason ? { reason: values.reason } : {}),
              },
            );
            onSaved?.();
          }}
        >
          <Field
            name="text"
            label={ar ? "النتيجة المستلمة" : "Received result"}
            type="textarea"
            defaultValue={result?.text || ""}
            required
          />
          {test.status !== "ordered" && (
            <Field
              name="reason"
              label={ar ? "سبب تصحيح النتيجة" : "Result correction reason"}
              type="textarea"
            />
          )}
        </CommandForm>
      )}
      {!guardian && can("clinical.restrict") && test.status === "resulted" && (
        <CommandForm
          editFirst
          editKey={test.id + ":" + test.version}
          disabled={stale}
          submitLabel={ar ? "حفظ الرؤية" : "Save visibility"}
          onSubmit={async (values) => {
            await api(
              "/staff/test-orders/" + encodeURIComponent(test.id) + "/restrict",
              "POST",
              {
                version: test.version,
                restricted: values.restricted === "true",
              },
            );
            onSaved?.();
          }}
        >
          <Field
            name="restricted"
            label={ar ? "رؤية النتيجة" : "Result visibility"}
            defaultValue={String(!!test.restricted)}
            options={[
              { value: "false", label: ar ? "متاحة" : "Visible" },
              { value: "true", label: ar ? "مقيدة" : "Restricted" },
            ]}
          />
        </CommandForm>
      )}
    </Card>
  );
}

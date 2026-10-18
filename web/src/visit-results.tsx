import { useState } from "react";
import { api, field, parse, type Row } from "./api";
import { Field, State, More, useApp, useResource } from "./ui";
import { PreparationForm } from "./visit-preparation-form";
import {
  ExternalResultForm,
  ExternalResultCard,
  ResultUpload,
  type ExternalResult,
} from "./external-result-form";
import { Attachments } from "./communication";
export function VisitResults({
  patientId,
  visitId,
  draftKey,
}: {
  patientId: string;
  visitId?: string;
  draftKey: string;
}) {
  const { actor, lang, receptionAccessPending } = useApp(),
    ar = lang === "ar",
    can = (p: string) =>
      !receptionAccessPending &&
      actor?.permissions.some((x) => x === "*" || x === p),
    allowed =
      can("results.capture") || can("clinical.read") || can("clinical.sign");
  const query =
    "?patientId=" +
    encodeURIComponent(patientId) +
    (visitId ? "&visitId=" + encodeURIComponent(visitId) : "");
  const tests = useResource<Row[]>(
      can("clinical.read") || can("clinical.write") || can("results.capture")
        ? "/staff/test-orders" + query
        : null,
    ),
    external = useResource<ExternalResult[]>(
      allowed ? "/staff/external-results" + query : null,
    ),
    [create, setCreate] = useState(false);
  if (!allowed) return null;
  return (
    <section>
      <h3>
        {ar ? "الفحوص والنتائج الخارجية" : "Ordered tests and external results"}
      </h3>
      <p>
        {ar
          ? "النتائج اختيارية ولا تمنع دخول الغرفة. اعتماد الطبيب منفصل عن التسجيل."
          : "Results are optional and never block room entry. Physician review is separate from capture."}
      </p>
      <State resource={tests}>
        {(tests.data || []).map((test) => (
          <article className="card" key={test.id}>
            <h4>{test.name}</h4>
            <p>
              {test.status} · {test.instructions}
            </p>
            <p>{parse(test.result)?.text}</p>
            {can("results.capture") && test.status !== "cancelled" && (
              <PreparationForm
                editFirst={test.status !== "ordered"}
                draftKey={draftKey + ":test:" + test.id}
                stage="result.capture"
                recoveryReview={{
                  scope: [
                    patientId,
                    visitId,
                    test.id,
                    test.patientId,
                    test.visitId,
                  ].join("|"),
                  read: async (id) => {
                    if (id !== test.id)
                      throw new Error(
                        "Result must retain its exact original order",
                      );
                    const current = await api<Row>(
                      "/staff/test-orders/" + encodeURIComponent(id),
                    );
                    if (
                      current.id !== test.id ||
                      field(current, "patientId") !==
                        (test.patientId || patientId) ||
                      (field(current, "visitId") || "") !==
                        (field(test, "visitId") || visitId || "") ||
                      !(Number(current.version) > 0)
                    )
                      throw new Error(
                        "Original order context/version mismatch",
                      );
                    return current;
                  },
                  onAdopt: () => tests.reload(),
                }}
                section="results"
                version={test.version}
                initial={{ text: parse(test.result)?.text || "" }}
                path={"/staff/test-orders/" + test.id + "/result"}
                label={ar ? "حفظ النتيجة المستلمة" : "Save received result"}
                body={(v) => ({
                  version: v.__version,
                  result: { text: v.text },
                  reason: v.reason || undefined,
                })}
                onSaved={() => tests.reload()}
              >
                <Field
                  name="text"
                  label={ar ? "النتيجة المستلمة" : "Received result"}
                  type="textarea"
                  required
                />
                {test.status !== "ordered" && (
                  <Field
                    name="reason"
                    label={
                      ar ? "سبب تصحيح النتيجة" : "Result correction reason"
                    }
                    required
                  />
                )}
              </PreparationForm>
            )}
            {can("attachments.upload") && can("results.capture") && (
              <ResultUpload
                patientId={test.patientId || patientId}
                visitId={field(test, "visitId") || visitId}
                testOrderId={test.id}
                onSaved={() => tests.reload()}
              />
            )}
            {can("attachments.upload") && (
              <Attachments
                patientId={test.patientId || patientId}
                testOrderId={test.id}
                readOnly
              />
            )}
          </article>
        ))}
        <More resource={tests} />
      </State>
      {can("results.capture") && (
        <button onClick={() => setCreate((v) => !v)}>
          {ar ? "تسجيل نتيجة خارجية" : "Capture external result"}
        </button>
      )}
      {create && can("results.capture") && (
        <ExternalResultForm
          patientId={patientId}
          visitId={visitId}
          onSaved={() => {
            setCreate(false);
            external.reload();
          }}
        />
      )}
      <State resource={external}>
        {(external.data || []).map((x) => (
          <ExternalResultCard key={x.id} id={x.id} />
        ))}
      </State>
    </section>
  );
}

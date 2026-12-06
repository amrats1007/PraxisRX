import type { ReactNode } from "react";
import { parse } from "../shared/api";
import { useApp } from "../shared/ui";

export function GuardianTestResult({ result }: { result: unknown }) {
  const { lang, t } = useApp();
  const ar = lang === "ar";
  const labels: Record<string, [string, string]> = {
    text: ["النتيجة", "Result"],
    value: ["القيمة", "Value"],
    unit: ["الوحدة", "Unit"],
    referenceRange: ["النطاق المرجعي", "Reference Range"],
    referenceLow: ["الحد المرجعي الأدنى", "Lower Reference Limit"],
    referenceHigh: ["الحد المرجعي الأعلى", "Upper Reference Limit"],
    comment: ["ملاحظات", "Comment"],
    notes: ["ملاحظات", "Notes"],
    interpretation: ["التفسير المسجل", "Recorded Interpretation"],
    name: ["الفحص", "Test"],
    status: ["الحالة", "Status"],
  };
  const label = (key: string) =>
    labels[key]?.[ar ? 0 : 1] ||
    (t(key) !== key
      ? t(key)
      : key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]/g, " "));
  const render = (value: unknown): ReactNode => {
    if (value == null || value === "") return "—";
    if (typeof value === "boolean")
      return value ? (ar ? "نعم" : "Yes") : ar ? "لا" : "No";
    if (Array.isArray(value))
      return (
        <ul>
          {value.map((item, index) => (
            <li key={index}>{render(item)}</li>
          ))}
        </ul>
      );
    if (typeof value === "object")
      return (
        <dl className="guardian-result-fields">
          {Object.entries(value).map(([key, item]) => (
            <div key={key}>
              <dt>{label(key)}</dt>
              <dd dir="auto">{render(item)}</dd>
            </div>
          ))}
        </dl>
      );
    return String(value);
  };
  const parsed = parse(result);
  const textOnly = typeof parsed !== "object" || parsed == null;
  return (
    <section
      className="guardian-test-result"
      aria-label={ar ? "النتيجة" : "Result"}
    >
      <h3>{ar ? "النتيجة" : "Result"}</h3>
      {textOnly ? <p dir="auto">{render(parsed)}</p> : render(parsed)}
    </section>
  );
}

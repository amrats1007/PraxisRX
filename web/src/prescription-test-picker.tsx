import { useId } from "react";
import { FlaskConical } from "lucide-react";
import type { Row } from "./api";
import { useApp } from "./ui";

export function PrescriptionTestPicker({
  tests,
  selectedTestOrderIds,
  onChange,
}: {
  tests: Row[];
  selectedTestOrderIds?: string[];
  onChange: (ids: string[]) => void;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const headingId = useId();
  return (
    <section
      className="prescription-test-picker wide"
      role="group"
      aria-labelledby={headingId}
    >
      <h3 id={headingId}>
        <FlaskConical size={18} aria-hidden="true" />
        {ar ? "الفحوصات المطلوبة" : "Requested tests"}
      </h3>
      {tests.length ? (
        <>
          <div className="prescription-test-options">
            {tests.map((test) => (
              <label className="prescription-test-option" key={test.id}>
                <input
                  type="checkbox"
                  aria-label={test.name}
                  checked={
                    selectedTestOrderIds === undefined ||
                    selectedTestOrderIds.includes(test.id)
                  }
                  onChange={(event) => {
                    const selected = new Set(
                      selectedTestOrderIds ?? tests.map((test) => test.id),
                    );
                    if (event.target.checked) selected.add(test.id);
                    else selected.delete(test.id);
                    onChange([...selected]);
                  }}
                />
                <span>
                  <strong dir="auto">{test.name}</strong>
                  {test.instructions && (
                    <small className="muted" dir="auto">
                      {test.instructions}
                    </small>
                  )}
                </span>
              </label>
            ))}
          </div>
        </>
      ) : (
        <p className="muted">
          {ar
            ? "لا توجد فحوصات مطلوبة في هذه الزيارة."
            : "No tests requested for this visit."}
        </p>
      )}
    </section>
  );
}

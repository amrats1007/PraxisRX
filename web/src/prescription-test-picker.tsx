import { useId } from "react";
import { FlaskConical } from "lucide-react";
import type { Row } from "./api";
import { useApp } from "./ui";
import {
  PrescriptionRowChoice,
  type PrescriptionTestPrintOverride,
  type PrescriptionTestPrintOverrides,
} from "./prescription-print-options";

export function PrescriptionTestPicker({
  tests,
  selectedTestOrderIds,
  onChange,
  printOverrides = {},
  onPrintOverridesChange,
}: {
  tests: Row[];
  selectedTestOrderIds?: string[];
  onChange: (ids: string[]) => void;
  printOverrides?: PrescriptionTestPrintOverrides;
  onPrintOverridesChange?: (overrides: PrescriptionTestPrintOverrides) => void;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const headingId = useId();
  const selectedTests = tests.filter(
    (test) =>
      selectedTestOrderIds === undefined ||
      selectedTestOrderIds.includes(test.id),
  );
  const updateOverride = (id: string, next: PrescriptionTestPrintOverride) => {
    const overrides = { ...printOverrides };
    if (next.rowLayout || next.showInstructions !== undefined)
      overrides[id] = next;
    else delete overrides[id];
    onPrintOverridesChange?.(overrides);
  };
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
            {tests.map((test) => {
              const selectedIndex = selectedTests.findIndex(
                (item) => item.id === test.id,
              );
              const selected = selectedIndex >= 0;
              const override = printOverrides[test.id] || {};
              return (
                <div className="prescription-test-option" key={test.id}>
                  <label className="prescription-test-selection">
                    <input
                      type="checkbox"
                      aria-label={test.name}
                      checked={selected}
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
                  {onPrintOverridesChange && (
                    <div className="prescription-item-print-controls">
                      <PrescriptionRowChoice
                        itemName={test.name}
                        value={override.rowLayout}
                        disabled={!selected}
                        withPreviousDisabled={
                          selectedIndex <= 0 ||
                          printOverrides[selectedTests[selectedIndex - 1]?.id]
                            ?.rowLayout === "alone"
                        }
                        onChange={(rowLayout) => {
                          const next = { ...override };
                          if (rowLayout) next.rowLayout = rowLayout;
                          else delete next.rowLayout;
                          updateOverride(test.id, next);
                        }}
                      />
                      {String(test.instructions || "").trim() && (
                        <label
                          className="prescription-print-choice"
                          data-print-choice="instructions"
                        >
                          <span>{ar ? "عرض الملاحظات" : "Show notes"}</span>
                          <select
                            aria-label={
                              (ar ? "عرض ملاحظات " : "Show notes for ") +
                              test.name
                            }
                            value={
                              override.showInstructions === undefined
                                ? ""
                                : override.showInstructions
                                  ? "show"
                                  : "hide"
                            }
                            disabled={!selected}
                            onChange={(event) => {
                              const next = { ...override };
                              if (event.target.value)
                                next.showInstructions =
                                  event.target.value === "show";
                              else delete next.showInstructions;
                              updateOverride(test.id, next);
                            }}
                          >
                            <option value="">
                              {ar ? "حسب القالب" : "Template default"}
                            </option>
                            <option value="show">
                              {ar ? "إظهار" : "Show"}
                            </option>
                            <option value="hide">
                              {ar ? "إخفاء" : "Hide"}
                            </option>
                          </select>
                        </label>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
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

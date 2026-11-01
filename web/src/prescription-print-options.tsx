import { useApp } from "./ui";

export type PrescriptionRowLayout = "" | "with_previous" | "alone";
export type PrescriptionTestPrintOverride = {
  rowLayout?: PrescriptionRowLayout;
  showInstructions?: boolean;
};
export type PrescriptionTestPrintOverrides = Record<
  string,
  PrescriptionTestPrintOverride
>;

export function PrescriptionRowChoice({
  itemName,
  value,
  onChange,
  disabled = false,
  withPreviousDisabled = false,
}: {
  itemName: string;
  value?: PrescriptionRowLayout;
  onChange: (value: PrescriptionRowLayout) => void;
  disabled?: boolean;
  withPreviousDisabled?: boolean;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  return (
    <label className="prescription-print-choice" data-print-choice="row">
      <span>{ar ? "الصف" : "Row"}</span>
      <select
        aria-label={(ar ? "صف " : "Row for ") + itemName}
        value={value || ""}
        disabled={disabled}
        onChange={(event) =>
          onChange(event.target.value as PrescriptionRowLayout)
        }
      >
        <option value="">{ar ? "حسب القالب" : "Template default"}</option>
        <option value="with_previous" disabled={withPreviousDisabled}>
          {ar ? "مع السابق" : "With previous"}
        </option>
        <option value="alone">{ar ? "صف مستقل" : "Own row"}</option>
      </select>
    </label>
  );
}

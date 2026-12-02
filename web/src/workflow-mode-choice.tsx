import { Stethoscope, UsersRound } from "lucide-react";
import "./workflow-mode.css";

export type WorkflowModeValue = "separate" | "combined";

export function workflowModeOptions(ar: boolean) {
  return [
    {
      id: "separate" as const,
      Icon: UsersRound,
      title: ar
        ? "مساحتا الطبيب والاستقبال"
        : "Doctor and Reception Workspaces",
      help: ar
        ? "مساحة للطبيب ومساحة للاستقبال، يدخلهما حسابات الطبيب والاستقبال. يمر المريض بقائمة الانتظار والاستكمال قبل الكشف."
        : "A doctor workspace and a reception workspace, used by doctor and reception accounts. Patients go through the waiting list and pre-examination intake.",
    },
    {
      id: "combined" as const,
      Icon: Stethoscope,
      title: ar ? "مساحة العيادة المدمجة" : "Combined Clinic Workspace",
      help: ar
        ? "مساحة واحدة يجتمع فيها الحجز والتسجيل والكشف، ويُسجَّل المريض في غرفة الكشف مباشرة. يدخلها حسابات «طبيب واستقبال» فقط إلى جانب المدير."
        : "One workspace for booking, registration and examination, where patients can be registered straight into the exam room. Only Doctor & Reception accounts and administrators sign in.",
    },
  ];
}

/** The clinic's choice between separate doctor and reception workspaces and
 * the combined clinic workspace. */
export function WorkflowModeChoice({
  value,
  onChange,
  ar,
  disabled = false,
}: {
  value: WorkflowModeValue;
  onChange: (value: WorkflowModeValue) => void;
  ar: boolean;
  disabled?: boolean;
}) {
  return (
    <fieldset className="workflow-mode-choice wide" disabled={disabled}>
      <legend className="visually-hidden">
        {ar ? "طريقة العمل" : "Workflow Mode"}
      </legend>
      {workflowModeOptions(ar).map(({ id, Icon, title, help }) => (
        <label
          key={id}
          className="workflow-mode-option"
          data-selected={value === id || undefined}
        >
          <input
            type="radio"
            name="workflowMode"
            value={id}
            checked={value === id}
            onChange={() => onChange(id)}
          />
          <Icon size={22} aria-hidden="true" />
          <span>
            <strong>{title}</strong>
            <small className="muted">{help}</small>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

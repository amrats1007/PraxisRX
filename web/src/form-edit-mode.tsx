import { useState } from "react";
import { ActionButton } from "./action-button";
import {
  useApplicationMutation,
  useApplicationMinimum,
} from "./application-access";
import { useFormRecordState } from "./form-record-state";

// Edit permission belongs to this record and authority, never to its neighbour.
export function useFormEditMode(
  required: boolean,
  scope: string,
  applicationId?: string | null,
  recordScope = true,
) {
  const applicationWritable = useApplicationMutation(applicationId);
  const record = useFormRecordState();
  if (recordScope) required = record?.saved ?? required;
  const [state, setState] = useState({ scope, editing: false });
  if (
    state.scope !== scope ||
    (state.editing && !applicationWritable)
  )
    setState({ scope, editing: false });
  return {
    saved: required,
    locked:
      !applicationWritable ||
      (required && (state.scope !== scope || !state.editing)),
    editing: required && state.scope === scope && state.editing,
    begin: () => {
      if (applicationWritable) setState({ scope, editing: true });
    },
    end: () => setState({ scope, editing: false }),
  };
}

export function FormEditButton({
  lang,
  onClick,
  disabled,
  className = "primary",
  minimumLevel = 3,
}: {
  lang: string;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  minimumLevel?: number;
}) {
  const applicationWritable = useApplicationMinimum(minimumLevel);
  return (
    <ActionButton
      action="edit"
      type="button"
      className={className}
      disabled={disabled || !applicationWritable}
      onClick={onClick}
    >
      {lang === "ar" ? "تعديل" : "Edit"}
    </ActionButton>
  );
}

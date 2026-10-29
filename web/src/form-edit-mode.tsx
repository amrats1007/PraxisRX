import { useState } from "react";
import { ActionButton } from "./action-button";
import {
  useApplicationMutation,
  useApplicationMinimum,
  useApplicationAccess,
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
  const application = useApplicationAccess(applicationId);
  const record = useFormRecordState();
  if (recordScope) required = record?.saved ?? required;
  const closed = !!record?.closed || !!application.state?.closed;
  const [state, setState] = useState({ scope, editing: false });
  if (
    state.scope !== scope ||
    (state.editing && (!applicationWritable || closed))
  )
    setState({ scope, editing: false });
  return {
    saved: required,
    closed,
    locked:
      closed ||
      !applicationWritable ||
      (required && (state.scope !== scope || !state.editing)),
    editing: required && state.scope === scope && state.editing,
    begin: () => {
      if (applicationWritable && !closed) setState({ scope, editing: true });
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
  const application = useApplicationAccess();
  const record = useFormRecordState();
  if (record?.closed || application.state?.closed) return null;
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

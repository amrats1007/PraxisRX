import { useState } from "react";
import { Pencil } from "lucide-react";
import {
  useApplicationMutation,
  useApplicationMinimum,
} from "./application-access";

// Edit permission belongs to this record and authority, never to its neighbour.
export function useFormEditMode(
  required: boolean,
  scope: string,
  applicationId?: string | null,
) {
  const applicationWritable = useApplicationMutation(applicationId);
  const [state, setState] = useState({ scope, editing: false });
  if (state.scope !== scope) setState({ scope, editing: false });
  return {
    locked:
      !applicationWritable ||
      (required && (state.scope !== scope || !state.editing)),
    begin: () => setState({ scope, editing: true }),
    end: () => setState({ scope, editing: false }),
  };
}

export function FormEditButton({
  lang,
  onClick,
  disabled,
  className = "primary",
}: {
  lang: string;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
}) {
  const applicationWritable = useApplicationMinimum(3);
  return (
    <button
      type="button"
      className={className}
      disabled={disabled || !applicationWritable}
      onClick={onClick}
    >
      <Pencil size={17} aria-hidden="true" /> {lang === "ar" ? "تعديل" : "Edit"}
    </button>
  );
}

import { useState } from "react";
import { ActionButton } from "./action-button";
import {
  useApplicationMutation,
  useApplicationMinimum,
} from "../access/application-access";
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

// Edit mode for one item of a list editor: only the item being edited is
// unlocked, so Edit, Save and Cancel belong to that item and not to the
// whole application. A new scope (another account, a saved version) ends it.
export function useItemEditMode(
  required: boolean,
  scope: string,
  itemId?: string,
  applicationId?: string | null,
) {
  const applicationWritable = useApplicationMutation(applicationId);
  const [state, setState] = useState<{ scope: string; id?: string }>({
    scope,
  });
  if (state.scope !== scope || (state.id && !applicationWritable))
    setState({ scope });
  const current = state.scope === scope ? state.id : undefined;
  const editing = !!itemId && current === itemId;
  return {
    saved: required,
    /** The selected item is being edited. */
    editing,
    /** Some item, maybe not the selected one, is being edited. */
    active: required && !!current,
    locked: !applicationWritable || (required && !editing),
    begin: (id = itemId) => {
      if (applicationWritable && id) setState({ scope, id });
    },
    end: () => setState({ scope }),
  };
}

/** Edit, or Save and Cancel, at the foot of the selected item's details. */
export function ItemEditActions({
  lang,
  edit,
  busy,
  disabled,
  canEdit = true,
  onBegin,
  onCancel,
  labels = {},
  applicationId,
}: {
  lang: string;
  edit: ReturnType<typeof useItemEditMode>;
  busy: boolean;
  disabled: boolean;
  canEdit?: boolean;
  onBegin?: () => void;
  onCancel: () => void;
  /** Accessible names naming the item, e.g. "Edit Medicine". */
  labels?: { edit?: string; save?: string; cancel?: string };
  applicationId?: string | null;
}) {
  const ar = lang === "ar";
  const applicationWritable = useApplicationMinimum(3, applicationId);
  return (
    <div className="form-actions admin-form-actions item-edit-actions">
      {edit.locked ? (
        canEdit && (
          <ActionButton
            action="edit"
            type="button"
            className="primary"
            aria-label={labels.edit}
            disabled={busy || disabled || !applicationWritable}
            onClick={() => {
              onBegin?.();
              edit.begin();
            }}
          >
            {ar ? "تعديل" : "Edit"}
          </ActionButton>
        )
      ) : (
        <>
          <ActionButton
            action="save"
            className="primary"
            type="submit"
            aria-label={labels.save}
            disabled={busy || disabled}
          >
            {ar ? "حفظ" : "Save"}
          </ActionButton>
          {edit.saved && (
            <ActionButton
              action="cancel"
              type="button"
              aria-label={labels.cancel}
              disabled={busy}
              onClick={onCancel}
            >
              {ar ? "إلغاء" : "Cancel"}
            </ActionButton>
          )}
        </>
      )}
    </div>
  );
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

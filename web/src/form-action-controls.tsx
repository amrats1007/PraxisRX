import { createContext, useContext, type ReactNode } from "react";
import { useFormRecordState } from "./form-record-state";

const FormActionControlsContext = createContext<ReactNode>(null);

// Keeps record controls in the owning form's action row without coupling them
// to that form's disabled editing fieldset.
export const FormActionControlsProvider = FormActionControlsContext.Provider;
export const useFormActionControls = () =>
  useContext(FormActionControlsContext);
export function FormActionControls({
  editing = false,
  saved = true,
}: {
  editing?: boolean;
  saved?: boolean;
}) {
  const controls = useFormActionControls();
  const record = useFormRecordState();
  return record?.closed || (saved && !editing) ? controls : null;
}

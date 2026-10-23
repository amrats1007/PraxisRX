import { createContext, useContext, type ReactNode } from "react";

const FormActionControlsContext = createContext<ReactNode>(null);

// Keeps record controls in the owning form's action row without coupling them
// to that form's disabled editing fieldset.
export const FormActionControlsProvider = FormActionControlsContext.Provider;
export const useFormActionControls = () =>
  useContext(FormActionControlsContext);
export function FormActionControls() {
  return useFormActionControls();
}

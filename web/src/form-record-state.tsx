import { createContext, useContext } from "react";

export type FormRecordState = {
  saved: boolean;
  closed: boolean;
  cancel: () => void;
};
const RecordContext = createContext<FormRecordState | null>(null);
export const FormRecordStateProvider = RecordContext.Provider;
export const useFormRecordState = () => useContext(RecordContext);
export const FormEditingContext = createContext(false);

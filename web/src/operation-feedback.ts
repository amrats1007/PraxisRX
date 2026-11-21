import { useCallback, useRef, useState } from "react";
import { useApp } from "./ui";
import {
  notifyOperationError,
  operationErrorMessage,
} from "./operation-errors";

/**
 * Keep errors needed by command guards while reserving inline text for
 * validation. With `toastOnly`, validation and guard messages are announced as
 * a toast too, so the surface shows no inline error text at all.
 */
export function useOperationFeedback({ toastOnly = false } = {}) {
  const { notify } = useApp();
  const currentNotify = useRef(notify);
  currentNotify.current = notify;
  const [state, setState] = useState({ message: "", operation: false });
  const setError = useCallback(
    (message: string) => {
      setState({ message, operation: toastOnly });
      if (toastOnly && message) currentNotify.current(message, true);
    },
    [toastOnly],
  );
  const reportError = useCallback((failure: unknown) => {
    setState({ message: operationErrorMessage(failure), operation: true });
    notifyOperationError(currentNotify.current, failure);
  }, []);
  return [
    state.message,
    setError,
    reportError,
    state.operation ? "" : state.message,
  ] as const;
}

/** Outcome notices have one destination; clearing a notice does not dismiss a newer toast. */
export function useOperationNotice() {
  const { notify } = useApp();
  const currentNotify = useRef(notify);
  currentNotify.current = notify;
  return useCallback((message: string) => {
    if (message) currentNotify.current(message);
  }, []);
}

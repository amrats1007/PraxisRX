import { loadingDataText } from "./i18n";
import { useContext, useEffect, useRef, useState } from "react";
import { FormEditingContext } from "./form-record-state";
import { api } from "./api";
import { useApp, useResource } from "./ui";
export type DataResource = {
  applicationId: string;
  resourceType: string;
  resourceId: string;
  itemKey?: string;
};
export type DataLockState = DataResource & {
  closed: boolean;
  version: number;
  closedBy?: string;
  closedAt?: string;
  canClose: boolean;
  canOpen: boolean;
};
export function useDataLock(target: DataResource | null) {
  const query = target
    ? new URLSearchParams(
        Object.entries(target).filter(([, value]) => value !== undefined) as [
          string,
          string,
        ][],
      ).toString()
    : "";
  const resource = useResource<DataLockState>(
    target ? `/staff/data-access?${query}` : null,
  );
  const { epochs, changed } = useApp();
  const epoch = epochs["data-access"] || 0;
  const reload = useRef(resource.reload);
  reload.current = resource.reload;
  useEffect(() => {
    if (target) resource.reload();
  }, [epoch]);
  useEffect(() => {
    if (!target) return;
    const refresh = () => reload.current();
    const visible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", refresh);
    window.addEventListener("praxisrx-data-closed", refresh);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("praxisrx-data-closed", refresh);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [query]);
  const [busy, setBusy] = useState(false);
  const state = resource.data;
  return {
    ...resource,
    state,
    busy,
    writable:
      !target ||
      (!!state &&
        typeof state.closed === "boolean" &&
        !state.closed &&
        !resource.error &&
        !busy &&
        !resource.fetching),
    async setClosed(closed: boolean) {
      if (!target || !state || busy) return;
      setBusy(true);
      try {
        await api("/staff/data-access", "POST", {
          ...target,
          version: state.version,
          closed,
        });
        changed();
      } finally {
        resource.reload();
        setBusy(false);
      }
    },
  };
}
export function DataLockControl({
  lock,
  scopeLabel,
  editing = false,
}: {
  lock: ReturnType<typeof useDataLock>;
  scopeLabel?: string;
  editing?: boolean;
}) {
  const { lang, online, notify } = useApp();
  const ar = lang === "ar";
  const formEditing = useContext(FormEditingContext);
  const state = lock.state;
  if (!state?.closed && (editing || formEditing)) return null;
  if (lock.error)
    return (
      <div className="data-lock-state callout" role="status">
        <span>{lock.error}</span>
        <button type="button" onClick={lock.reload}>
          {ar ? "تحديث الحالة" : "Refresh state"}
        </button>
      </div>
    );
  if (!state || typeof state.closed !== "boolean")
    return (
      <p className="muted" role="status">
        {loadingDataText(ar)}
      </p>
    );
  return (
    <div
      className="data-lock-state"
      data-closed={state.closed}
      role="group"
      aria-label={scopeLabel || (ar ? "حالة البيانات" : "Data state")}
    >
      {scopeLabel && <span className="data-lock-label">{scopeLabel}</span>}
      {(state.closed ? state.canOpen : state.canClose) && (
        <button
          type="button"
          aria-label={
            scopeLabel
              ? `${state.closed ? (ar ? "فتح" : "Reopen") : ar ? "إغلاق" : "Close"} ${scopeLabel}`
              : undefined
          }
          disabled={!online || lock.busy || lock.fetching}
          onClick={async () => {
            try {
              await lock.setClosed(!state.closed);
            } catch (e) {
              notify((e as Error).message, true);
            }
          }}
        >
          {state.closed ? (ar ? "فتح" : "Reopen") : ar ? "إغلاق" : "Close"}
        </button>
      )}
    </div>
  );
}

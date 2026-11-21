import { loadingDataText } from "./i18n";
import { ActionButton } from "./action-button";
import { ResourceLoadingText } from "./resource-loading-boundary";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { FormEditingContext } from "./form-record-state";
import { api } from "./api";
import { useApp, useResource } from "./ui";
import "./data-lock.css";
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
  const { epochs, changed, accessRevision } = useApp();
  const epoch = epochs["data-access"] || 0;
  const verificationKey = JSON.stringify([query, epoch, accessRevision]);
  const [verifiedKey, setVerifiedKey] = useState<string | null>(null);
  const state = resource.data;
  useEffect(() => {
    if (resource.error) setVerifiedKey(null);
    else if (!resource.fetching && state && typeof state.closed === "boolean")
      setVerifiedKey(verificationKey);
  }, [resource.error, resource.fetching, state, verificationKey]);
  // Routine focus checks retain confirmed state. Known changes, failed reads
  // and new records still require fresh confirmation before edits or closing.
  const pending =
    !!target &&
    resource.fetching &&
    (!state || verifiedKey !== verificationKey);
  const reload = useRef(resource.reload);
  reload.current = resource.reload;
  const invalidate = useCallback(() => {
    setVerifiedKey(null);
    reload.current();
  }, []);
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
    window.addEventListener("praxisrx-data-closed", invalidate);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("praxisrx-data-closed", invalidate);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [query, invalidate]);
  const [busy, setBusy] = useState(false);
  return {
    ...resource,
    state,
    busy,
    pending,
    reload: invalidate,
    writable:
      !target ||
      (!!state &&
        typeof state.closed === "boolean" &&
        !state.closed &&
        !resource.error &&
        !busy &&
        !pending),
    async setClosed(closed: boolean) {
      if (!target || !state || busy || pending || resource.error) return;
      setBusy(true);
      setVerifiedKey(null);
      try {
        await api("/staff/data-access", "POST", {
          ...target,
          version: state.version,
          closed,
        });
        changed();
      } finally {
        invalidate();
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
          {ar ? "تحديث الحالة" : "Refresh State"}
        </button>
      </div>
    );
  if (!state || typeof state.closed !== "boolean")
    return (
      <p className="data-lock-state muted" aria-busy="true">
        <ResourceLoadingText>{loadingDataText(ar)}</ResourceLoadingText>
      </p>
    );
  return (
    <div
      className="data-lock-state"
      data-closed={state.closed}
      role="group"
      aria-label={scopeLabel || (ar ? "حالة البيانات" : "Data State")}
    >
      {scopeLabel && <span className="data-lock-label">{scopeLabel}</span>}
      {(state.closed ? state.canOpen : state.canClose) && (
        <ActionButton
          action={state.closed ? "unlock" : "lock"}
          type="button"
          aria-label={
            scopeLabel
              ? `${state.closed ? (ar ? "فتح" : "Reopen") : ar ? "إغلاق" : "Close"} ${scopeLabel}`
              : undefined
          }
          disabled={!online || lock.busy || lock.pending}
          onClick={async () => {
            try {
              await lock.setClosed(!state.closed);
            } catch (e) {
              notify((e as Error).message, true);
            }
          }}
        >
          {state.closed ? (ar ? "فتح" : "Reopen") : ar ? "إغلاق" : "Close"}
        </ActionButton>
      )}
    </div>
  );
}

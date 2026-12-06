import { useEffect, useRef, useState } from "react";
import { api, ApiError, type Row } from "../shared/api";
import { useApp } from "../shared/ui";
import { comparisonVisits } from "./measurement-comparison-model";

export function useMeasurementComparisonData(
  patientId: string,
  revision: number,
) {
  const { actor, accessRevision, epochs, refresh, lang } = useApp();
  const scope = JSON.stringify([
    actor?.id,
    actor?.portal,
    actor?.permissions,
    accessRevision,
    patientId,
  ]);
  const [retry, setRetry] = useState(0);
  const [focus, setFocus] = useState(0);
  const key = JSON.stringify([
    scope,
    revision,
    refresh,
    epochs?.visits,
    epochs?.reception,
    focus,
  ]);
  const pending = useRef({
    key: "",
    rows: [] as Row[],
    offset: 0,
    limit: 200,
    more: true,
  });
  const [state, setState] = useState({
    scope: "",
    rows: [] as Row[],
    loading: true,
    done: false,
    error: "",
    denied: false,
    authorized: false,
  });
  useEffect(() => {
    const update = () => setFocus((value) => value + 1);
    const visible = () => {
      if (document.visibilityState === "visible") update();
    };
    window.addEventListener("focus", update);
    window.addEventListener("online", update);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener("focus", update);
      window.removeEventListener("online", update);
      document.removeEventListener("visibilitychange", visible);
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    if (pending.current.key !== key)
      pending.current = { key, rows: [], offset: 0, limit: 200, more: true };
    const batch = pending.current;
    setState((old) => ({
      ...old,
      scope,
      rows: old.scope === scope ? old.rows : [],
      loading: true,
      done: false,
      error: "",
      denied: old.scope === scope && old.denied,
      authorized: old.scope === scope && old.authorized,
    }));
    void (async () => {
      try {
        while (batch.more && active) {
          let more = false,
            limit = batch.limit;
          const query = new URLSearchParams({
            patientId,
            limit: String(batch.limit),
            ...(batch.offset ? { offset: String(batch.offset) } : {}),
          });
          const rows = await api<Row[]>(
            "/staff/visits?" + query,
            "GET",
            undefined,
            undefined,
            (response) => {
              more = response.headers.get("X-Has-More") === "true";
              limit = Number(
                response.headers.get("X-Page-Limit") || batch.limit,
              );
            },
            { signal: controller.signal },
          );
          if (!active) return;
          if (
            !Array.isArray(rows) ||
            !Number.isInteger(limit) ||
            limit <= 0 ||
            (more && !rows.length)
          )
            throw new Error(
              lang === "ar"
                ? "تعذّر استكمال صفحات سجل الزيارات."
                : "Visit history pagination could not be completed.",
            );
          batch.rows = comparisonVisits([...batch.rows, ...rows]);
          batch.offset += limit;
          batch.limit = limit;
          batch.more = more;
          // Commit a complete history together; keep the last saved view
          // visible while subsequent pages are being refreshed.
          if (!more)
            setState({
              scope,
              rows: batch.rows,
              loading: false,
              done: true,
              error: "",
              denied: false,
              authorized: true,
            });
        }
      } catch (error) {
        if (!active || controller.signal.aborted) return;
        const denied =
          error instanceof ApiError &&
          [401, 403].includes(error.httpStatus || 0);
        if (denied) {
          batch.rows = [];
          batch.offset = 0;
          batch.limit = 200;
          batch.more = true;
        }
        setState((old) => ({
          scope,
          rows:
            denied || (old.scope === scope && old.denied)
              ? []
              : batch.rows.length
                ? batch.rows
                : old.scope === scope
                  ? old.rows
                  : [],
          loading: false,
          done: false,
          error: error instanceof Error ? error.message : String(error),
          denied: denied || (old.scope === scope && old.denied),
          authorized:
            !denied &&
            (batch.rows.length > 0 || (old.scope === scope && old.authorized)),
        }));
      }
    })();
    return () => {
      active = false;
      controller.abort();
    };
  }, [key, retry]);
  return {
    ...(state.scope === scope
      ? state
      : {
          rows: [],
          loading: true,
          done: false,
          error: "",
          denied: false,
          authorized: false,
        }),
    retry: () => setRetry((value) => value + 1),
  };
}

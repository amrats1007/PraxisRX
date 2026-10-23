import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import {
  activeDataLoadingPresentation,
  registerLoadingPresentation,
  subscribeDataLoading,
  type LoadingPresentation,
} from "./data-loading";

export function useLoadingPresentation(
  kind: LoadingPresentation,
  enabled = true,
) {
  const owner = useRef({}).current;
  useLayoutEffect(() => {
    if (enabled) return registerLoadingPresentation(owner, kind);
  }, [owner, kind, enabled]);
  const active = useSyncExternalStore(
    subscribeDataLoading,
    activeDataLoadingPresentation,
  );
  return enabled && active === owner;
}

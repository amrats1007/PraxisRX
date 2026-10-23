import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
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
  const eligible = enabled && active === owner;
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!eligible) {
      setVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setVisible(true), 200);
    return () => window.clearTimeout(timer);
  }, [eligible]);
  return eligible && visible;
}

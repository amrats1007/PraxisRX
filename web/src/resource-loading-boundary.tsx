import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

type ReportLoading = (resource: object, loading: boolean) => void;
const LoadingContext = createContext<ReportLoading | null>(null);
const LoadingTextContext = createContext(true);

export function useLoadingTextVisibility() {
  return useContext(LoadingTextContext);
}

export function ResourceLoadingText({ children }: { children: ReactNode }) {
  return useLoadingTextVisibility() ? <>{children}</> : null;
}

export function useResourceLoading(loading: boolean) {
  const report = useContext(LoadingContext);
  const resource = useRef({}).current;
  // Register child reads before the boundary checks readiness and before paint.
  useLayoutEffect(() => {
    report?.(resource, loading);
    return () => report?.(resource, false);
  }, [report, resource, loading]);
}

/** Report when the visible subtree has finished its initial resource reads. */
export function ResourceLoadingBoundary({
  transitionKey,
  onReady,
  children,
  showLoadingText = true,
}: {
  transitionKey: string;
  onReady: () => void;
  children: ReactNode;
  showLoadingText?: boolean;
}) {
  const inheritedLoadingText = useLoadingTextVisibility();
  const pending = useRef(new Set<object>());
  const [revision, setRevision] = useState(0);
  const report = useCallback<ReportLoading>((resource, loading) => {
    if (pending.current.has(resource) === loading) return;
    if (loading) pending.current.add(resource);
    else pending.current.delete(resource);
    setRevision((value) => value + 1);
  }, []);
  useLayoutEffect(() => {
    if (!pending.current.size) onReady();
  }, [transitionKey, revision, onReady]);
  return (
    <LoadingTextContext.Provider
      value={inheritedLoadingText && showLoadingText}
    >
      <LoadingContext.Provider value={report}>
        {children}
      </LoadingContext.Provider>
    </LoadingTextContext.Provider>
  );
}

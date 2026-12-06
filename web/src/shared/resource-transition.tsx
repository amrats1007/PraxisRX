import {
  createContext,
  startTransition,
  Suspense,
  useCallback,
  useContext,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
import { api, type ApiError } from "./api";

export function resourceRequestKey(
  path: string | null,
  refresh: number,
  reload: number,
  epoch: number,
  accessRevision: number,
  pages: number,
  mode: string,
  applicationScope?: string | null,
) {
  return JSON.stringify([
    path,
    refresh,
    reload,
    epoch,
    accessRevision,
    pages,
    mode,
    applicationScope,
  ]);
}

export type ResourcePage = {
  data?: unknown;
  more: boolean;
  limit: number;
  nextCursor?: string | null;
  error?: string;
  errorCode?: string;
};

function createResourceCache(preparing = true) {
  const pages = new Map<string, Promise<ResourcePage>>();
  return {
    preparing,
    pages,
    read(
      key: string,
      path: string,
      prewarmedKey = key,
      applicationScope?: string | null,
      mergeAllPages?: (pages: unknown[]) => unknown,
    ) {
      let page = pages.get(key) || pages.get(prewarmedKey);
      if (!page) {
        page = (async (): Promise<ResourcePage> => {
          const readPage = async (url: string): Promise<ResourcePage> => {
            let more = false;
            let limit = 200;
            let nextCursor: string | null = null;
            const data = await api(
              url,
              "GET",
              undefined,
              undefined,
              (response) => {
                more = response.headers.get("X-Has-More") === "true";
                nextCursor = response.headers.get("X-Next-Cursor");
                limit = Number(
                  response.headers.get("X-Page-Limit") ||
                    new URL(url, "http://clinic").searchParams.get("limit") ||
                    200,
                );
              },
              { applicationScope },
            );
            return { data, more, limit, nextCursor };
          };
          try {
            const first = await readPage(path);
            if (!mergeAllPages) return first;
            const result = [first];
            while (result[result.length - 1].more) {
              const url = new URL(path, "http://clinic");
              url.searchParams.set("limit", String(first.limit));
              url.searchParams.set(
                "offset",
                String(
                  Number(url.searchParams.get("offset") || 0) +
                    result.length * first.limit,
                ),
              );
              result.push(await readPage(url.pathname + url.search));
            }
            return {
              ...result[result.length - 1],
              data: mergeAllPages(result.map((item) => item.data)),
            };
          } catch (error) {
            return {
              error: (error as Error).message,
              errorCode: (error as ApiError).code || undefined,
              more: false,
              limit: 200,
            };
          }
        })();
        pages.set(key, page);
      }
      // A hook can retain a retry counter across identities. Its new patient
      // read can still reuse this transition's fresh prewarmed request.
      pages.set(key, page);
      return page;
    },
  };
}

export const ResourceTransitionCache = createContext<ReturnType<
  typeof createResourceCache
> | null>(null);
const ResourceTransitionContext = createContext({
  pending: false,
  run: (update: () => void) => update(),
});
export const useResourceTransition = () =>
  useContext(ResourceTransitionContext);

function CommitResources({
  cache,
  onCommit,
}: {
  cache: ReturnType<typeof createResourceCache>;
  onCommit: (cache: ReturnType<typeof createResourceCache>) => void;
}) {
  useLayoutEffect(() => {
    cache.preparing = false;
    onCommit(cache);
  }, [cache, onCommit]);
  return null;
}

/** Prepare the next identity offscreen; commit its forms and data together. */
export function ResourceTransitionBoundary({
  children,
  prepareInitial = true,
}: {
  children: ReactNode;
  prepareInitial?: boolean;
}) {
  const [cache, setCache] = useState(() => createResourceCache(prepareInitial));
  const [requested, setRequested] = useState<ReturnType<
    typeof createResourceCache
  > | null>(null);
  const committed = useCallback(
    (ready: ReturnType<typeof createResourceCache>) => {
      setRequested((latest) => (latest === ready ? null : latest));
    },
    [],
  );
  const run = useCallback((update: () => void) => {
    const next = createResourceCache();
    setRequested(next);
    startTransition(() => {
      setCache(next);
      update();
    });
  }, []);
  return (
    <ResourceTransitionContext.Provider
      value={{ pending: requested !== null, run }}
    >
      <ResourceTransitionCache.Provider value={cache}>
        <Suspense
          fallback={
            <div className="clinical-empty-tab-panel" aria-busy="true" />
          }
        >
          {children}
          <CommitResources cache={cache} onCommit={committed} />
        </Suspense>
      </ResourceTransitionCache.Provider>
    </ResourceTransitionContext.Provider>
  );
}

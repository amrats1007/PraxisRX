let pending = 0;
const listeners = new Set<() => void>();
let pendingNotification = false;

function notifyPendingLoads() {
  if (pendingNotification) return;
  pendingNotification = true;
  // A Suspense resource can start a read during render. Publish the counter
  // after that stack unwinds instead of updating another component mid-render.
  queueMicrotask(() => {
    pendingNotification = false;
    listeners.forEach((listener) => listener());
  });
}
export type LoadingPresentation = "inline" | "page" | "dialog";
const presentations = new Map<object, LoadingPresentation>();
const presentationPriority = { inline: 0, page: 1, dialog: 2 };

/** A single visible presenter owns loading, with the latest dialog preferred. */
export function activeDataLoadingPresentation() {
  let owner: object | null = null;
  let priority = -1;
  let inlinePending = false;
  for (const [candidate, kind] of presentations) {
    if (kind === "inline") inlinePending = true;
    if (presentationPriority[kind] >= priority) {
      owner = candidate;
      priority = presentationPriority[kind];
    }
  }
  return pending || inlinePending ? owner : null;
}

export function registerLoadingPresentation(
  owner: object,
  kind: LoadingPresentation,
) {
  presentations.set(owner, kind);
  listeners.forEach((listener) => listener());
  return () => {
    presentations.delete(owner);
    listeners.forEach((listener) => listener());
  };
}

export const pendingDataLoads = () => pending;
export function subscribeDataLoading(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Includes reading the response body, and always settles on error or abort. */
export async function withDataLoading<T>(load: () => Promise<T>): Promise<T> {
  pending++;
  notifyPendingLoads();
  try {
    return await load();
  } finally {
    pending--;
    notifyPendingLoads();
  }
}

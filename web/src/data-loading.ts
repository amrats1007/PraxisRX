let pending = 0;
const listeners = new Set<() => void>();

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
  listeners.forEach((listener) => listener());
  try {
    return await load();
  } finally {
    pending--;
    listeners.forEach((listener) => listener());
  }
}

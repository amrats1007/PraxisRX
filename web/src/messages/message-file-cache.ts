// In-tab cache of decrypted message files, so reopening a conversation does not
// download every image again. Files stay `no-store` over HTTP (clinical data);
// this cache lives only in this tab's memory and is cleared on sign-out.
type Entry = {
  url: string;
  size: number;
  users: number;
  used: number;
};

const maxEntries = 60;
const maxBytes = 64 * 1024 * 1024;
const entries = new Map<string, Entry>();
const pending = new Map<string, Promise<string>>();
let totalBytes = 0;
let generation = 0;
let clock = 0;

function evict() {
  if (entries.size <= maxEntries && totalBytes <= maxBytes) return;
  // Least recently used first; a file still shown on screen is never revoked.
  const idle = [...entries.entries()]
    .filter(([, entry]) => entry.users === 0)
    .sort((a, b) => a[1].used - b[1].used);
  for (const [key, entry] of idle) {
    if (entries.size <= maxEntries && totalBytes <= maxBytes) return;
    entries.delete(key);
    totalBytes -= entry.size;
    URL.revokeObjectURL(entry.url);
  }
}

function load(key: string, fetchBlob: () => Promise<Blob>) {
  let loading = pending.get(key);
  if (loading) return loading;
  const owner = generation;
  loading = fetchBlob()
    .then((blob) => {
      const created = URL.createObjectURL(blob);
      if (owner !== generation) {
        // Signed out while loading: never keep it.
        URL.revokeObjectURL(created);
        throw new Error("message_file_cache_cleared");
      }
      entries.set(key, {
        url: created,
        size: blob.size,
        users: 0,
        used: ++clock,
      });
      totalBytes += blob.size;
      return created;
    })
    .finally(() => pending.delete(key));
  pending.set(key, loading);
  return loading;
}

/**
 * Resolves an object URL for `key`, fetching it at most once while cached.
 * The URL stays valid until `release` is called; call it exactly when the
 * caller stops showing the file (calling it more than once is harmless).
 */
export function acquireMessageFile(
  key: string,
  fetchBlob: () => Promise<Blob>,
): { url: Promise<string>; release: () => void } {
  let released = false;
  let holding: Entry | null = null;
  const hold = () => {
    const entry = entries.get(key);
    if (!entry) throw new Error("message_file_cache_cleared");
    if (!released) {
      entry.users++;
      entry.used = ++clock;
      holding = entry;
    }
    return entry.url;
  };
  const url = entries.has(key)
    ? Promise.resolve(hold())
    : load(key, fetchBlob).then(() => {
        const created = hold();
        evict();
        return created;
      });
  return {
    url,
    release: () => {
      if (released) return;
      released = true;
      if (holding) {
        holding.users = Math.max(0, holding.users - 1);
        holding = null;
        evict();
      }
    },
  };
}

/** Revokes every cached file; called when the account signs out. */
export function clearMessageFileCache() {
  generation++;
  for (const entry of entries.values()) URL.revokeObjectURL(entry.url);
  entries.clear();
  totalBytes = 0;
}

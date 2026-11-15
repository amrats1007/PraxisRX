export type DraftKeyResponse = {
  version: 1;
  userId: string;
  keyId: string;
  key: string;
};
export type DraftEnvelope = {
  id: string;
  version: 1;
  ownerId: string;
  keyId: string;
  updatedAt: number;
  iv: Uint8Array;
  ciphertext: ArrayBuffer;
};
const lifetime = 24 * 60 * 60 * 1000;
const maxBytes = 2 * 1024 * 1024;
const maxRecords = 32;
const encoder = new TextEncoder();
const identityValid = (
  value: Pick<DraftEnvelope, "id" | "ownerId" | "keyId" | "updatedAt">,
) =>
  typeof value.id === "string" &&
  value.id.length > 0 &&
  value.id.length <= 128 &&
  typeof value.ownerId === "string" &&
  value.ownerId.length > 0 &&
  value.ownerId.length <= 128 &&
  /^[A-Za-z0-9_-]{16}$/.test(value.keyId) &&
  Number.isFinite(value.updatedAt) &&
  value.updatedAt > 0;
function aad(
  value: Pick<DraftEnvelope, "id" | "ownerId" | "keyId" | "updatedAt">,
) {
  return encoder.encode(
    JSON.stringify([1, value.id, value.ownerId, value.keyId, value.updatedAt]),
  );
}
function envelopeValid(value: DraftEnvelope, now = Date.now()) {
  return (
    value &&
    identityValid(value) &&
    value.version === 1 &&
    value.iv instanceof Uint8Array &&
    value.iv.byteLength === 12 &&
    value.ciphertext instanceof ArrayBuffer &&
    value.ciphertext.byteLength >= 16 &&
    value.ciphertext.byteLength <= maxBytes &&
    value.updatedAt <= now + 60_000 &&
    now - value.updatedAt <= lifetime
  );
}
export async function importDraftKey(
  response: DraftKeyResponse,
  ownerId: string,
) {
  if (
    !response ||
    response.version !== 1 ||
    response.userId !== ownerId ||
    !/^[A-Za-z0-9_-]{43}$/.test(response.key) ||
    !/^[A-Za-z0-9_-]{16}$/.test(response.keyId)
  )
    throw new Error("draft_key_invalid");
  const raw = Uint8Array.from(
    atob(response.key.replace(/-/g, "+").replace(/_/g, "/") + "="),
    (c) => c.charCodeAt(0),
  );
  try {
    return await crypto.subtle.importKey("raw", raw, "AES-GCM", false, [
      "encrypt",
      "decrypt",
    ]);
  } finally {
    raw.fill(0);
  }
}
export async function encryptDraft(
  key: CryptoKey,
  identity: Omit<DraftEnvelope, "iv" | "ciphertext" | "version">,
  value: unknown,
): Promise<DraftEnvelope> {
  if (!identityValid(identity)) throw new Error("draft_invalid");
  const text = JSON.stringify(value, (_name, entry) => {
    if (entry instanceof Blob) throw new Error("draft_file_not_restorable");
    return entry;
  });
  const bytes = encoder.encode(text);
  if (bytes.byteLength + 16 > maxBytes) {
    bytes.fill(0);
    throw new Error("draft_limit");
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  try {
    const ciphertext = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: aad(identity) },
      key,
      bytes,
    );
    return { ...identity, version: 1, iv, ciphertext };
  } finally {
    bytes.fill(0);
  }
}
export async function decryptDraft<T>(
  key: CryptoKey,
  envelope: DraftEnvelope,
  ownerId: string,
  keyId: string,
  now = Date.now(),
): Promise<T> {
  if (
    !envelopeValid(envelope, now) ||
    envelope.ownerId !== ownerId ||
    envelope.keyId !== keyId
  )
    throw new Error("draft_unavailable");
  const bytes = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: new Uint8Array(envelope.iv),
      additionalData: aad(envelope),
    },
    key,
    envelope.ciphertext,
  );
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } finally {
    new Uint8Array(bytes).fill(0);
  }
}

async function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    let rejected = false;
    const request = indexedDB.open("praxisrx-protected-drafts-v1", 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore("snapshots", { keyPath: "id" });
    request.onsuccess = () => {
      if (rejected) {
        request.result.close();
        return;
      }
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = request.onblocked = () => {
      rejected = true;
      reject(new Error("draft_storage_unavailable"));
    };
  });
}
async function transaction<T>(
  mode: IDBTransactionMode,
  work: (
    store: IDBObjectStore,
    result: (value: T) => void,
    fail: (error: Error) => void,
  ) => void,
): Promise<T> {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction("snapshots", mode);
      let value: T, failure: Error | undefined;
      tx.oncomplete = () => resolve(value);
      tx.onabort = () =>
        reject(failure || new Error("draft_storage_unavailable"));
      const fail = (error: Error) => {
        failure = error;
        tx.abort();
      };
      try {
        work(
          tx.objectStore("snapshots"),
          (result) => {
            value = result;
          },
          fail,
        );
      } catch (error) {
        fail(
          error instanceof Error
            ? error
            : new Error("draft_storage_unavailable"),
        );
      }
    });
  } finally {
    db.close();
  }
}
function liveRows(store: IDBObjectStore, rows: DraftEnvelope[], now: number) {
  return rows.filter((row) => {
    if (envelopeValid(row, now)) return true;
    // Metadata is not trusted until validated. A malformed entry is never used.
    if (row && (typeof row.id === "string" || typeof row.id === "number"))
      store.delete(row.id);
    return false;
  });
}
export async function storedDrafts(ownerId: string): Promise<DraftEnvelope[]> {
  return transaction("readwrite", (store, result, fail) => {
    const request = store.getAll();
    request.onsuccess = () => {
      try {
        const sorted = liveRows(store, request.result, Date.now()).sort(
          (a, b) => b.updatedAt - a.updatedAt,
        );
        for (const old of sorted.slice(maxRecords)) store.delete(old.id);
        result(
          sorted.slice(0, maxRecords).filter((row) => row.ownerId === ownerId),
        );
      } catch {
        fail(new Error("draft_storage_unavailable"));
      }
    };
  });
}
export async function storeDraft(value: DraftEnvelope) {
  if (!envelopeValid(value)) throw new Error("draft_unavailable");
  await transaction<void>("readwrite", (store, result, fail) => {
    const request = store.getAll();
    request.onsuccess = () => {
      try {
        const retained = liveRows(store, request.result, Date.now()).filter(
          (row) => row.id !== value.id,
        );
        const bytes =
          retained.reduce(
            (sum, row) =>
              sum +
              row.ciphertext.byteLength +
              row.iv.byteLength +
              aad(row).byteLength,
            0,
          ) +
          value.ciphertext.byteLength +
          value.iv.byteLength +
          aad(value).byteLength;
        if (retained.length >= maxRecords || bytes > maxBytes) {
          fail(new Error("draft_limit"));
          return;
        }
        store.put(value);
        result(undefined);
      } catch {
        fail(new Error("draft_storage_unavailable"));
      }
    };
  });
}
export async function removeDraft(id: string) {
  await transaction<void>("readwrite", (store, result) => {
    store.delete(id);
    result(undefined);
  });
}

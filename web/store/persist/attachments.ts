// IndexedDB-backed blob store for input file attachments.
//
// The Redux state — persisted to localStorage by `persist.ts` — holds
// only lightweight `FileRef` metadata (id, name, type, size). The file
// *bytes* live here in IndexedDB, whose multi-hundred-MB quota
// comfortably holds the supporting documents (ISO certificates,
// Modello 231, …) that would blow localStorage's shared ~5-10 MB.
//
// Everything is best-effort: IndexedDB can be unavailable (private
// mode, disabled storage, ancient browser) and the app must keep
// working without it — an attachment simply can't be stored or read.
// Uses no library; the `idb`-style ergonomics are a thin hand-rolled
// Promise wrapper, consistent with the project's zero-runtime-deps rule.

import type { FileRef } from "../slices/metricsSlice";

const DB_NAME = "sostenibilita-attachments";
const DB_VERSION = 1;
const STORE = "files";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        // Out-of-line keys: the FileRef id is supplied on every put.
        db.createObjectStore(STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(req.error ?? new Error("IndexedDB open failed"));
  });
}

// Run one request inside its own transaction. Resolves on transaction
// *completion* (not just request success) so a write is durably
// committed before the promise settles — the caller dispatches the
// FileRef into Redux only after this resolves, keeping state and store
// in lockstep. The connection is opened and closed per call: wasteful
// in theory, irrelevant for the handful of documents a metric carries.
function tx<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        let result: T;
        const transaction = db.transaction(STORE, mode);
        const req = run(transaction.objectStore(STORE));
        req.onsuccess = () => {
          result = req.result;
        };
        req.onerror = () => reject(req.error);
        transaction.oncomplete = () => {
          db.close();
          resolve(result);
        };
        transaction.onerror = () => {
          db.close();
          reject(transaction.error);
        };
        transaction.onabort = () => {
          db.close();
          reject(transaction.error);
        };
      }),
  );
}

// Fresh random key for a new attachment. `crypto.randomUUID` on modern
// browsers; on older runtimes (or SSR-degenerate paths) a millisecond
// timestamp + 32-bit random suffix is unique enough — the id only
// needs to be collision-free *within a single browser's IndexedDB*,
// not globally. Lives in this module (not at the call site) so the
// impure `Date.now()` / `Math.random()` invocations stay outside any
// component body, satisfying react-hooks/purity for callers.
export function newAttachmentId(): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

// Store (or replace) the bytes for an attachment id. Throws if
// IndexedDB is unavailable — the caller must not record a FileRef in
// Redux when the bytes failed to land.
export async function putAttachment(id: string, blob: Blob): Promise<void> {
  await tx("readwrite", (store) => store.put(blob, id));
}

// Read an attachment's bytes back, or null when the id isn't stored
// (or IndexedDB is unavailable — read failures collapse to "missing").
// Exposed so consumers that need the raw Blob — the Reporting CSRD's
// inline image preview, the JSON-export bundler — can read directly
// without going through the open/download click handlers.
export async function getAttachment(id: string): Promise<Blob | null> {
  try {
    const blob = await tx<Blob | undefined>("readonly", (store) =>
      store.get(id),
    );
    return blob ?? null;
  } catch {
    return null;
  }
}

// Delete one attachment's bytes. Best-effort — a failed delete just
// leaves an orphan for the next `gcAttachments` sweep to collect.
export async function deleteAttachment(id: string): Promise<void> {
  try {
    await tx("readwrite", (store) => store.delete(id));
  } catch {
    /* best-effort */
  }
}

// Drop every stored blob whose id isn't in `referenced` — orphans left
// behind by removed inputs, replaced uploads, or metric resets (the
// reducers are synchronous and can't touch IndexedDB, so cleanup is
// deferred to this sweep). Run once after hydration; failures are
// swallowed because GC is housekeeping, not correctness-critical.
export async function gcAttachments(
  referenced: Iterable<string>,
): Promise<void> {
  try {
    const keep = new Set(referenced);
    const ids = await tx<IDBValidKey[]>("readonly", (store) =>
      store.getAllKeys(),
    );
    await Promise.all(
      ids
        .filter((id): id is string => typeof id === "string" && !keep.has(id))
        .map((id) => deleteAttachment(id)),
    );
  } catch {
    /* best-effort */
  }
}

// Human-readable file size — shared by the metric editor's evidence
// tooltip and the report's "Supporting documents" appendix so the two
// format identically.
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

// Open an attachment in a new browser tab. PDFs and images render
// inline via the browser's built-in viewer; types without an inline
// renderer (DOCX, ZIP, …) degrade to a download triggered by the
// browser based on the blob's Content-Type. No-op when the bytes
// aren't there (IndexedDB unavailable, or the blob was GC'd).
//
// Paired with `downloadAttachment` below: clicking the filename
// opens (for preview), clicking the dedicated download-icon button
// next to it forces a save. The two intents are split so a user
// who just wants to look at a PDF doesn't have to dig the file out
// of their Downloads folder afterwards.
//
// `URL.revokeObjectURL` runs on a 60-second delay because the new
// tab needs the URL to stay resolvable until it loads. Without the
// delay, revoking immediately after `a.click()` would break the tab
// before it could fetch the bytes.
export async function openAttachment(ref: FileRef): Promise<void> {
  const blob = await getAttachment(ref.id);
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// Read every attachment listed in `refs` and return a map
// `id → data URL` (`data:<mime>;base64,<payload>`) suitable for
// inclusion in the JSON export envelope. Skips entries whose
// bytes are no longer in IndexedDB (the metadata stayed but the
// blob was GC'd or the user cleared site data) — the exported
// JSON only carries what the runtime can actually round-trip.
//
// Encoded as full data URLs (rather than the raw base64 payload)
// because that's the shape `fetch(dataUrl).then(r => r.blob())`
// in `applyAttachments` consumes — no need to remember the MIME
// type on the side. The size cost vs. raw base64 is the ~50-byte
// `data:<type>;base64,` prefix per file, which is rounding noise
// compared to the file content itself.
export async function serializeAttachments(
  refs: FileRef[],
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const ref of refs) {
    const blob = await getAttachment(ref.id);
    if (!blob) continue;
    const dataUrl = await blobToDataUrl(blob);
    if (dataUrl) out[ref.id] = dataUrl;
  }
  return out;
}

function blobToDataUrl(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const r = reader.result;
      resolve(typeof r === "string" ? r : null);
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

// Companion to `serializeAttachments` — takes a map of data URLs
// (as produced by an earlier export) and writes each one back to
// IndexedDB under its original id. Used during JSON import so the
// `documents[]` FileRefs that arrive with the persisted state
// resolve to real bytes when the user clicks Open / Download
// afterwards. Best-effort per entry: a single failed decode (a
// corrupt data URL) doesn't abort the import.
export async function applyAttachments(
  map: Record<string, string>,
): Promise<void> {
  for (const [id, dataUrl] of Object.entries(map)) {
    try {
      const blob = await dataUrlToBlob(dataUrl);
      if (!blob) continue;
      await putAttachment(id, blob);
    } catch {
      /* skip this entry — the FileRef stays in metric state but
         clicking Open will be a no-op until the user re-uploads. */
    }
  }
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob | null> {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:")) {
    return null;
  }
  // `fetch(dataUrl)` is the canonical browser-supported decode — it
  // parses the prefix, decodes the base64 payload, and returns a
  // Blob with the original MIME type. Works in every browser that
  // supports `fetch` (which is every browser this app targets).
  const res = await fetch(dataUrl);
  return await res.blob();
}

// Force a download of an attachment to the user's Downloads folder,
// regardless of whether the browser could render the file inline.
// Companion to `openAttachment` — the filename in the UI opens for
// preview; the small download-icon button next to it dispatches
// this to keep a copy locally.
//
// `a.download = ref.name` is the lever: it tells the browser to
// treat the link as a save-to-disk action even when the
// Content-Type would otherwise be inline-rendered (PDF, image,
// text). The blob URL can be revoked immediately because the click
// is synchronous and the browser captures the bytes before
// returning — no new tab needs to keep the URL alive.
export async function downloadAttachment(ref: FileRef): Promise<void> {
  const blob = await getAttachment(ref.id);
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = ref.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

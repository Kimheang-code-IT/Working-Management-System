import { ApiHttpError } from "@/lib/api/http-client";

/** Contents of uploaded files, kept in this browser (IndexedDB; memory where that is not available). */

const memory = new Map<string, Blob>();

function open(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    const request = indexedDB.open("wms_mock_files", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("files");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  const database = await open();
  if (!database) return undefined;
  return new Promise((resolve, reject) => {
    const request = work(database.transaction("files", mode).objectStore("files"));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new ApiHttpError(507, "storage_full", "This browser has no room left for the file."));
  });
}

export async function putFile(id: string, file: Blob): Promise<void> {
  memory.set(id, file);
  await run("readwrite", (store) => store.put(file, id));
}

export async function getFile(id: string): Promise<Blob | undefined> {
  return memory.get(id) ?? (await run<Blob>("readonly", (store) => store.get(id) as IDBRequest<Blob>));
}

export async function deleteFile(id: string): Promise<void> {
  memory.delete(id);
  await run("readwrite", (store) => store.delete(id));
}

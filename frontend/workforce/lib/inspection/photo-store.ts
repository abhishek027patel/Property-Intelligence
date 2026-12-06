"use client";

/**
 * Full-size photos waiting to upload, kept in IndexedDB on the device (SSOT 71, 141.3: offline queue).
 * localStorage is far too small for camera photos; IndexedDB holds them until the server confirms them.
 */

const DB = "pi-inspector";
const STORE = "photos";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB unavailable"));
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error ?? new Error("Device storage error"));
      tx.onabort = () => reject(tx.error ?? new Error("Device storage is full"));
    });
  } finally {
    db.close();
  }
}

export type PendingPhoto = { blob: Blob; jobId: string; itemId: string; name: string };

export const putPhoto = (id: string, photo: PendingPhoto) => run("readwrite", (s) => s.put(photo, id)).then(() => undefined);
export const getPhoto = (id: string) => run<PendingPhoto | undefined>("readonly", (s) => s.get(id) as IDBRequest<PendingPhoto | undefined>);
export const deletePhoto = (id: string) => run("readwrite", (s) => s.delete(id)).then(() => undefined);

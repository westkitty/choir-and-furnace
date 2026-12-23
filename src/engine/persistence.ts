import type { WorldState } from "../types.ts";

const DB_NAME = "choir-and-furnace-db";
const DB_VERSION = 1;
const STORE_NAME = "world";
const PRIMARY_KEY = "primary";

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
}

export async function saveWorldToIDB(state: WorldState): Promise<void> {
  const db = await openDB();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(structuredClone(state), PRIMARY_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB save failed"));
    });
  } finally {
    db.close();
  }
}

export async function loadWorldFromIDB(): Promise<WorldState | null> {
  const db = await openDB();
  try {
    return await new Promise<WorldState | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(PRIMARY_KEY);
      req.onsuccess = () => {
        const val = req.result as WorldState | undefined;
        resolve(val && typeof val.version === "number" ? val : null);
      };
      req.onerror = () => reject(req.error ?? new Error("IndexedDB load failed"));
    });
  } finally {
    db.close();
  }
}

export async function clearWorldIDB(): Promise<void> {
  const db = await openDB();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(PRIMARY_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB clear failed"));
    });
  } finally {
    db.close();
  }
}

export function exportWorldJSON(state: WorldState): string {
  return JSON.stringify(state, null, 2);
}

export function importWorldJSON(raw: string): WorldState {
  const parsed = JSON.parse(raw) as Partial<WorldState>;
  if (
    !parsed ||
    typeof parsed.version !== "number" ||
    !Array.isArray(parsed.vaults) ||
    !Array.isArray(parsed.entities) ||
    !Array.isArray(parsed.buildings) ||
    !Array.isArray(parsed.bookEntries) ||
    !Array.isArray(parsed.riftScars) ||
    !Array.isArray(parsed.blindingSanctums) ||
    !Array.isArray(parsed.tyrants)
  ) {
    throw new Error("Invalid Choir & Furnace save JSON.");
  }
  return parsed as WorldState;
}

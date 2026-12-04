export type TakeMeta = {
  id: string;
  projectId: string;
  name: string;
  createdAt: number;
  duration: number;
};

type StoredTake = TakeMeta & { wav: ArrayBuffer };

const DB_NAME = "engineer-takes";
const DB_VERSION = 1;
const STORE = "takes";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open takes"));
  });
}

function exec<T>(mode: IDBTransactionMode, make: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const request = make(tx.objectStore(STORE));
        tx.oncomplete = () => {
          db.close();
          resolve(request.result);
        };
        tx.onabort = () => {
          db.close();
          reject(tx.error ?? request.error ?? new Error("Takes request aborted"));
        };
      }),
  );
}

export async function saveTake(meta: TakeMeta, wav: ArrayBuffer): Promise<void> {
  const record: StoredTake = { ...meta, wav };
  await exec("readwrite", (store) => store.put(record));
}

export async function listTakes(projectId: string): Promise<TakeMeta[]> {
  const rows = await exec("readonly", (store) => store.getAll() as IDBRequest<StoredTake[]>);
  return rows
    .filter((row) => row.projectId === projectId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((row) => ({
      id: row.id,
      projectId: row.projectId,
      name: row.name,
      createdAt: row.createdAt,
      duration: row.duration,
    }));
}

export async function loadTakeWav(id: string): Promise<ArrayBuffer | null> {
  const row = await exec(
    "readonly",
    (store) => store.get(id) as IDBRequest<StoredTake | undefined>,
  );
  return row?.wav ?? null;
}

export async function deleteTake(id: string): Promise<void> {
  await exec("readwrite", (store) => store.delete(id));
}

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Operation } from '../domain';

/** База и store журнала операций в IndexedDB. */
export const LEDGER_DB_NAME = 'shop-game';
export const LEDGER_DB_VERSION = 1;
export const LEDGER_STORE_NAME = 'operations';

export const LEDGER_INDEXES = ['day', 'type', 'storeId', 'origin'] as const;

interface LedgerDB extends DBSchema {
  operations: {
    key: number;
    value: Operation;
    indexes: {
      day: number;
      type: string;
      storeId: string;
      origin: string;
    };
  };
}

let dbPromise: Promise<IDBPDatabase<LedgerDB>> | null = null;

function getDb(): Promise<IDBPDatabase<LedgerDB>> {
  if (!dbPromise) {
    dbPromise = openDB<LedgerDB>(LEDGER_DB_NAME, LEDGER_DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(LEDGER_STORE_NAME)) {
          const store = db.createObjectStore(LEDGER_STORE_NAME, { keyPath: 'seq' });
          store.createIndex('day', 'day');
          store.createIndex('type', 'type');
          store.createIndex('storeId', 'storeId');
          store.createIndex('origin', 'origin');
        }
      },
    }).catch((error: unknown) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}

/** Все операции журнала в порядке возрастания seq. */
export async function loadAll(): Promise<Operation[]> {
  const db = await getDb();
  const all = await db.getAll(LEDGER_STORE_NAME);
  return all.sort((a, b) => a.seq - b.seq);
}

/** Пакетная запись операций в одной транзакции (идемпотентно по seq). */
export async function appendBatch(operations: readonly Operation[]): Promise<void> {
  if (operations.length === 0) return;
  const db = await getDb();
  const tx = db.transaction(LEDGER_STORE_NAME, 'readwrite');
  const store = tx.objectStore(LEDGER_STORE_NAME);
  for (const op of operations) {
    void store.put(op);
  }
  await tx.done;
}

/** Удаляет все операции с seq > заданного; возвращает число удалённых. */
export async function truncateAfter(seq: number): Promise<number> {
  const db = await getDb();
  const tx = db.transaction(LEDGER_STORE_NAME, 'readwrite');
  const store = tx.objectStore(LEDGER_STORE_NAME);
  const keys = await store.getAllKeys();
  let deleted = 0;
  for (const key of keys) {
    if (Number(key) > seq) {
      await store.delete(key);
      deleted += 1;
    }
  }
  await tx.done;
  return deleted;
}

/** Полностью очищает журнал. */
export async function clear(): Promise<void> {
  const db = await getDb();
  await db.clear(LEDGER_STORE_NAME);
}

/** Число операций в журнале. */
export async function count(): Promise<number> {
  const db = await getDb();
  return db.count(LEDGER_STORE_NAME);
}

/** Закрывает соединение (используется при пересоздании стора/в тестах). */
export async function closeLedgerDb(): Promise<void> {
  if (!dbPromise) return;
  const pending = dbPromise;
  dbPromise = null;
  try {
    const db = await pending;
    db.close();
  } catch {
    // соединение не открылось — закрывать нечего
  }
}

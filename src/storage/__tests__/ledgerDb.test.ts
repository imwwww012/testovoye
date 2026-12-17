import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDB } from 'idb';
import type { Operation } from '../../domain';
import * as ledgerDb from '../ledgerDb';
import { LEDGER_DB_NAME, LEDGER_INDEXES, LEDGER_STORE_NAME } from '../ledgerDb';

function makeOp(seq: number, overrides: Partial<Operation> = {}): Operation {
  return {
    seq,
    id: `op-${seq}`,
    day: Math.ceil(seq / 3),
    timestamp: 1_700_000_000_000 + seq,
    type: 'SALE',
    storeId: 'store-1',
    lines: [{ productId: 'bread', qty: 1, unitPrice: 4_500, unitCost: 3_000 }],
    cashDelta: 4_500,
    stockDeltas: { bread: -1 },
    cashBefore: 1_000_000,
    cashAfter: 1_004_500,
    origin: 'manual',
    note: `op ${seq}`,
    ...overrides,
  };
}

async function resetDb(): Promise<void> {
  await ledgerDb.closeLedgerDb();
  try {
    await ledgerDb.clear();
  } catch {
    // база могла ещё не создаваться
  }
  await ledgerDb.closeLedgerDb();
}

describe('ledgerDb: IndexedDB-журнал операций', () => {
  beforeEach(resetDb);
  afterEach(resetDb);

  it('appendBatch + loadAll возвращает те же операции в том же порядке', async () => {
    expect(await ledgerDb.count()).toBe(0);
    expect(await ledgerDb.loadAll()).toEqual([]);

    const ops = [
      makeOp(1, { type: 'PURCHASE', origin: 'manual', cashDelta: -30_000 }),
      makeOp(2, { type: 'SALE', origin: 'auto' }),
      makeOp(3, { type: 'MISSED_SALE', origin: 'generated', cashDelta: 0 }),
      makeOp(4, { type: 'EXPENSE', origin: 'auto', expenseKind: 'rent', cashDelta: -30_000 }),
      makeOp(5, { type: 'WITHDRAWAL', origin: 'manual', cashDelta: -10_000, storeId: 'store-2' }),
    ];

    await ledgerDb.appendBatch(ops.slice(0, 3));
    await ledgerDb.appendBatch(ops.slice(3));
    const loaded = await ledgerDb.loadAll();
    expect(loaded).toEqual(ops);
    expect(loaded.map((o) => o.seq)).toEqual([1, 2, 3, 4, 5]);
    expect(await ledgerDb.count()).toBe(5);

    // даже если пакет пришёл в произвольном порядке, loadAll сортирует по seq
    await ledgerDb.clear();
    await ledgerDb.appendBatch([makeOp(2), makeOp(1)]);
    expect((await ledgerDb.loadAll()).map((o) => o.seq)).toEqual([1, 2]);
  });

  it('appendBatch пишет пакет одной транзакцией и идемпотентен по seq', async () => {
    const ops = [makeOp(1), makeOp(2), makeOp(3)];
    await ledgerDb.appendBatch(ops);
    // повторная запись тех же seq не создаёт дублей
    await ledgerDb.appendBatch([makeOp(2, { note: 'обновлённая' }), makeOp(4)]);
    const loaded = await ledgerDb.loadAll();
    expect(loaded.map((o) => o.seq)).toEqual([1, 2, 3, 4]);
    expect(loaded.find((o) => o.seq === 2)!.note).toBe('обновлённая');
    expect(await ledgerDb.count()).toBe(4);

    // пустой пакет безопасен
    await ledgerDb.appendBatch([]);
    expect(await ledgerDb.count()).toBe(4);
  });

  it('truncateAfter удаляет только операции с seq > заданного', async () => {
    await ledgerDb.appendBatch([makeOp(1), makeOp(2), makeOp(3), makeOp(4), makeOp(5)]);
    expect(await ledgerDb.truncateAfter(3)).toBe(2);
    expect((await ledgerDb.loadAll()).map((o) => o.seq)).toEqual([1, 2, 3]);
    expect(await ledgerDb.count()).toBe(3);

    expect(await ledgerDb.truncateAfter(10)).toBe(0);
    expect(await ledgerDb.count()).toBe(3);

    expect(await ledgerDb.truncateAfter(0)).toBe(3);
    expect(await ledgerDb.count()).toBe(0);
    expect(await ledgerDb.loadAll()).toEqual([]);
  });

  it('clear полностью очищает журнал', async () => {
    await ledgerDb.appendBatch([makeOp(1), makeOp(2)]);
    expect(await ledgerDb.count()).toBe(2);
    await ledgerDb.clear();
    expect(await ledgerDb.count()).toBe(0);
    expect(await ledgerDb.loadAll()).toEqual([]);
  });

  it('база shop-game, store operations с keyPath seq и индексами day/type/storeId/origin', async () => {
    await ledgerDb.appendBatch([
      makeOp(1, { type: 'PURCHASE', origin: 'manual', day: 1, storeId: 'store-1' }),
      makeOp(2, { type: 'SALE', origin: 'auto', day: 1, storeId: 'store-1' }),
      makeOp(3, { type: 'SALE', origin: 'generated', day: 2, storeId: 'store-2' }),
      makeOp(4, { type: 'EXPENSE', origin: 'auto', day: 2, storeId: 'store-2' }),
    ]);
    // закрываем соединение модуля, чтобы открыть отдельное для инспекции схемы
    await ledgerDb.closeLedgerDb();
    const db = await openDB(LEDGER_DB_NAME);
    try {
      expect(db.objectStoreNames.contains(LEDGER_STORE_NAME)).toBe(true);
      const tx = db.transaction(LEDGER_STORE_NAME, 'readonly');
      const store = tx.store;
      expect(store.keyPath).toBe('seq');
      const indexNames = Array.from(store.indexNames).sort();
      expect(indexNames).toEqual([...LEDGER_INDEXES].sort());

      const sales = await tx.store.index('type').getAll('SALE');
      expect(sales.map((o) => o.seq)).toEqual([2, 3]);
      const byDay = await tx.store.index('day').getAll(2);
      expect(byDay.map((o) => o.seq)).toEqual([3, 4]);
      const byStore = await tx.store.index('storeId').getAll('store-2');
      expect(byStore.map((o) => o.seq)).toEqual([3, 4]);
      const byOrigin = await tx.store.index('origin').getAll('generated');
      expect(byOrigin.map((o) => o.seq)).toEqual([3]);
      await tx.done;
    } finally {
      db.close();
    }
  });
});

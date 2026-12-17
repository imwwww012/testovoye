import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SEED,
  PRIMARY_STORE_ID,
  STAGES,
  STARTING_CAPITAL,
  computeReport,
  createInitialState,
  purchase as domainPurchase,
  reconcile,
} from '../../domain';
import type { Operation, Store } from '../../domain';

const hoisted = vi.hoisted(() => ({
  actual: null as typeof import('../../storage/ledgerDb') | null,
}));

vi.mock('../../storage/ledgerDb', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../storage/ledgerDb')>();
  hoisted.actual = actual;
  return {
    ...actual,
    appendBatch: vi.fn((ops: readonly Operation[]) => actual.appendBatch(ops)),
    loadAll: vi.fn(() => actual.loadAll()),
  };
});

import * as ledgerDb from '../../storage/ledgerDb';
import {
  createGameStore,
  migrateSnapshot,
  snapshotOfStore,
  toDomainState,
} from '../gameStore';
import { SNAPSHOT_STORAGE_KEY, SNAPSHOT_VERSION } from '../snapshotStorage';

type GameStoreInstance = ReturnType<typeof createGameStore>;

function actualLedger() {
  if (!hoisted.actual) throw new Error('actual ledgerDb is not captured');
  return hoisted.actual;
}

function appendMock() {
  return vi.mocked(ledgerDb.appendBatch);
}

function loadAllMock() {
  return vi.mocked(ledgerDb.loadAll);
}

function readPersisted(): { state: Record<string, unknown>; version: number } {
  const raw = localStorage.getItem(SNAPSHOT_STORAGE_KEY);
  if (!raw) throw new Error('Снимок в localStorage отсутствует');
  return JSON.parse(raw) as { state: Record<string, unknown>; version: number };
}

/** Создаёт «как после перезагрузки страницы»: persist читает localStorage, затем hydrate читает IDB. */
async function bootStore(): Promise<GameStoreInstance> {
  const store = createGameStore();
  await store.getState().hydrate();
  return store;
}

const BREAD_ORDER = {
  storeId: PRIMARY_STORE_ID,
  items: [{ productId: 'bread', qty: 20 }],
};

beforeEach(async () => {
  localStorage.clear();
  const actual = actualLedger();
  appendMock()
    .mockReset()
    .mockImplementation((ops) => actual.appendBatch(ops));
  loadAllMock()
    .mockReset()
    .mockImplementation(() => actual.loadAll());
  await actual.clear();
});

describe('Zustand-стор + persist: снимок в localStorage, журнал в IndexedDB', () => {
  it('действие игрока: операции в памяти и IDB, снимок в localStorage без operations', async () => {
    const store = await bootStore();
    expect(store.getState().persistence.ledger).toBe('ready');
    expect(store.getState().persistence.warning).toBeNull();

    const res = await store.getState().purchase(BREAD_ORDER);
    expect(res.ok).toBe(true);
    expect(res.code).toBe('OK');
    expect(res.created).toHaveLength(1);

    const state = store.getState();
    expect(state.operations).toHaveLength(1);
    expect(state.operations[0]!.seq).toBe(1);
    expect(state.lastSeq).toBe(1);
    expect(state.stores[0]!.cash).toBe(STARTING_CAPITAL - 60_000);
    expect(state.stores[0]!.inventory.bread).toEqual({ qty: 20, avgCost: 3_000, price: 4_500 });

    // журнал — в IDB
    expect(await ledgerDb.count()).toBe(1);
    expect(await ledgerDb.loadAll()).toEqual(state.operations);

    // снимок — в localStorage, без журнала и runtime-полей
    const raw = readPersisted();
    expect(raw.version).toBe(SNAPSHOT_VERSION);
    expect(raw.state.lastSeq).toBe(1);
    expect(raw.state.operations).toBeUndefined();
    expect(raw.state.persistence).toBeUndefined();
    expect(raw.state.hydrate).toBeUndefined();
    expect((raw.state.stores as Store[])[0]!.cash).toBe(STARTING_CAPITAL - 60_000);
    expect(raw.state.day).toBe(0);
    expect(localStorage.getItem(SNAPSHOT_STORAGE_KEY)).not.toContain('"operations"');
  });

  it('порядок записи: сначала операции в IDB, и только потом снимок в localStorage', async () => {
    const store = await bootStore();
    await store.getState().purchase(BREAD_ORDER); // seq 1
    const cashBefore = store.getState().stores[0]!.cash;

    let snapshotDuringAppend: Record<string, unknown> | null = null;
    appendMock().mockImplementationOnce(async (ops) => {
      // В момент записи операций в IDB снимок ещё старый (lastSeq=1, прежняя касса)
      snapshotDuringAppend = readPersisted().state;
      await actualLedger().appendBatch(ops);
    });

    const res = await store.getState().sell({
      storeId: PRIMARY_STORE_ID,
      productId: 'bread',
      qty: 2,
    });
    expect(res.ok).toBe(true);

    expect(snapshotDuringAppend).not.toBeNull();
    expect(snapshotDuringAppend!.lastSeq).toBe(1);
    expect((snapshotDuringAppend!.stores as Store[])[0]!.cash).toBe(cashBefore);

    // после успешной записи в IDB снимок обновился
    const after = readPersisted().state;
    expect(after.lastSeq).toBe(2);
    expect((after.stores as Store[])[0]!.cash).toBe(cashBefore + 9_000);
    expect(store.getState().operations.map((o) => o.seq)).toEqual([1, 2]);
    expect(await ledgerDb.count()).toBe(2);
  });

  it('изменения без операций (цена, отказ по вместимости) не пишут журнал, но сохраняются в снимок', async () => {
    const store = await bootStore();
    const price = await store.getState().setStorePrice({
      storeId: PRIMARY_STORE_ID,
      productId: 'bread',
      price: 5_000,
    });
    expect(price.ok).toBe(true);
    expect(store.getState().stores[0]!.inventory.bread!.price).toBe(5_000);
    expect(store.getState().lastSeq).toBe(0);
    expect(await ledgerDb.count()).toBe(0);
    expect(appendMock()).not.toHaveBeenCalled();
    const persisted = readPersisted().state;
    expect(persisted.operations).toBeUndefined();
    expect((persisted.stores as Store[])[0]!.inventory.bread!.price).toBe(5_000);

    const failed = await store.getState().purchase({
      storeId: PRIMARY_STORE_ID,
      items: [{ productId: 'bread', qty: 121 }],
    });
    expect(failed.ok).toBe(false);
    expect(failed.code).toBe('CAPACITY_EXCEEDED');
    expect(store.getState().operations).toHaveLength(0);
    expect(await ledgerDb.count()).toBe(0);
    expect(appendMock()).not.toHaveBeenCalled();
  });
});

describe('Согласованность снимка и журнала при загрузке', () => {
  it('сбой между записью журнала и снимка: осиротевшие операции удаляются при загрузке', async () => {
    const store = await bootStore();
    await store.getState().purchase(BREAD_ORDER); // seq 1, снимок lastSeq=1
    const stateBefore = snapshotOfStore(store.getState());

    // «Сбой»: вторая операция успела попасть в IDB, а снимок остался прежним
    const second = domainPurchase(toDomainState(store.getState()), {
      storeId: PRIMARY_STORE_ID,
      items: [{ productId: 'milk', qty: 5 }],
    });
    expect(second.ok).toBe(true);
    expect(second.created[0]!.seq).toBe(2);
    await actualLedger().appendBatch(second.created);
    expect(await actualLedger().count()).toBe(2);
    expect(readPersisted().state.lastSeq).toBe(1);

    // «Перезагрузка»: новый стор читает старый снимок и журнал с осиротевшей операцией
    const reloaded = createGameStore();
    await reloaded.getState().hydrate();
    const st = reloaded.getState();

    expect(st.persistence.ledger).toBe('ready');
    expect(st.persistence.notice).toContain('осиротевшие');
    expect(st.persistence.notice).toContain('1');
    expect(st.persistence.warning).toBeNull();
    // состояние осталось согласованным со снимком
    expect(st.operations.map((o) => o.seq)).toEqual([1]);
    expect(snapshotOfStore(st)).toEqual(stateBefore);
    expect(await actualLedger().count()).toBe(1);
    expect(await actualLedger().loadAll()).toEqual(st.operations);
    const rec = reconcile(toDomainState(st));
    expect(rec.ok).toBe(true);
    expect(rec.issues).toEqual([]);
    // касса не включает отклонённую «осиротевшую» закупку
    expect(st.stores[0]!.inventory.milk!.qty).toBe(0);

    // уведомление разовое и закрывается
    st.dismissNotice();
    expect(reloaded.getState().persistence.notice).toBeNull();
  });

  it('журнал неполный (в IDB меньше операций, чем по lastSeq): предупреждение и расхождение в сверке', async () => {
    const store = await bootStore();
    await store.getState().purchase(BREAD_ORDER);
    await store.getState().advanceDay();
    await store.getState().advanceDay();
    const lastSeq = store.getState().lastSeq;
    expect(lastSeq).toBeGreaterThan(3);

    // Имитируем потерю/повреждение журнала: в IDB осталась только первая операция
    const all = await actualLedger().loadAll();
    await actualLedger().clear();
    await actualLedger().appendBatch(all.slice(0, 1));

    const reloaded = createGameStore();
    await reloaded.getState().hydrate();
    const st = reloaded.getState();

    expect(st.persistence.ledger).toBe('ready');
    expect(st.persistence.warning).toContain('Журнал неполный');
    expect(st.operations).toHaveLength(1);
    expect(st.lastSeq).toBe(lastSeq);
    // игра не падает: снимок на месте, доступны отчёт и сверка
    expect(st.day).toBe(2);
    expect(st.stores[0]!.inventory.bread).toBeDefined();
    expect(computeReport(st.operations).operationCount).toBe(1);

    const rec = reconcile(toDomainState(st));
    expect(rec.ok).toBe(false);
    expect(rec.issues.some((i) => i.kind === 'journal')).toBe(true);
    expect(rec.issues.some((i) => i.kind === 'cash')).toBe(true);
    expect(rec.expectedLastSeq).toBe(lastSeq);
    expect(rec.actualLastSeq).toBe(1);
  });

  it('после перезагрузки пересчёт по журналу == снимок', async () => {
    const store1 = await bootStore();
    await store1.getState().purchase({
      storeId: PRIMARY_STORE_ID,
      items: [
        { productId: 'bread', qty: 30 },
        { productId: 'milk', qty: 20 },
      ],
    });
    await store1.getState().advanceDay();
    await store1.getState().advanceDay();
    const sale = await store1.getState().sell({
      storeId: PRIMARY_STORE_ID,
      productId: 'bread',
      qty: 2,
    });
    expect(sale.ok).toBe(true);
    const wd = await store1.getState().withdraw({ storeId: PRIMARY_STORE_ID, amount: 10_000 });
    expect(wd.ok).toBe(true);

    const before = snapshotOfStore(store1.getState());
    const opsBefore = store1.getState().operations;
    const reportBefore = computeReport(opsBefore);
    expect(before.day).toBe(2);
    expect(before.lastSeq).toBe(opsBefore.length);

    // «Перезагрузка страницы»: новый экземпляр стора читает localStorage + IDB
    const store2 = createGameStore();
    // снимок восстановлен синхронно из localStorage
    expect(store2.getState().day).toBe(before.day);
    expect(store2.getState().lastSeq).toBe(before.lastSeq);
    expect(store2.getState().stores[0]!.cash).toBe(before.stores[0]!.cash);
    expect(store2.getState().operations).toEqual([]); // журнал ещё не загружен
    expect(store2.getState().persistence.ledger).toBe('loading');

    await store2.getState().hydrate();
    const st2 = store2.getState();
    expect(st2.persistence.ledger).toBe('ready');
    expect(st2.persistence.warning).toBeNull();
    expect(st2.persistence.notice).toBeNull();
    expect(st2.operations).toEqual(opsBefore);
    expect(snapshotOfStore(st2)).toEqual(before);

    // пересчёт по журналу совпадает со снимком
    const rec = reconcile(toDomainState(st2));
    expect(rec.ok).toBe(true);
    expect(rec.issues).toEqual([]);
    expect(rec.expected.stores).toHaveLength(rec.actual.stores.length);
    for (const actualStore of rec.actual.stores) {
      const expectedStore = rec.expected.stores.find((s) => s.id === actualStore.id)!;
      expect(expectedStore.cash).toBe(actualStore.cash);
      for (const [productId, item] of Object.entries(actualStore.inventory)) {
        expect(item.qty).toBe(expectedStore.inventory[productId]?.qty ?? 0);
        expect(item.avgCost).toBe(expectedStore.inventory[productId]?.avgCost ?? 0);
      }
    }
    expect(rec.expected.cashWithdrawn).toBe(before.player.cashWithdrawn);
    expect(computeReport(st2.operations)).toEqual(reportBefore);
  });

  it('сбой записи в IDB: игра работает без сохранения журнала, «Повторить» перезагружает журнал', async () => {
    const store = await bootStore();

    appendMock().mockRejectedValueOnce(new Error('QuotaExceededError'));
    const res = await store.getState().purchase(BREAD_ORDER);
    expect(res.ok).toBe(true);

    let st = store.getState();
    expect(st.persistence.ledger).toBe('unavailable');
    expect(st.persistence.error).toContain('QuotaExceededError');
    expect(st.persistence.warning).toContain('IndexedDB');
    // действие применено в памяти, снимок сохранён
    expect(st.operations).toHaveLength(1);
    expect(st.stores[0]!.cash).toBe(STARTING_CAPITAL - 60_000);
    expect(st.lastSeq).toBe(1);
    expect(await actualLedger().count()).toBe(0);
    expect(readPersisted().state.lastSeq).toBe(1);

    // последующие действия не пытаются писать в IDB
    const calls = appendMock().mock.calls.length;
    const second = await store.getState().purchase({
      storeId: PRIMARY_STORE_ID,
      items: [{ productId: 'milk', qty: 5 }],
    });
    expect(second.ok).toBe(true);
    expect(appendMock().mock.calls.length).toBe(calls);
    st = store.getState();
    expect(st.operations).toHaveLength(2);
    expect(st.lastSeq).toBe(2);
    expect(await actualLedger().count()).toBe(0);

    // «Повторить»: первая попытка снова неудачна
    loadAllMock().mockRejectedValueOnce(new Error('IDB закрыта'));
    await store.getState().retryLoad();
    expect(store.getState().persistence.ledger).toBe('unavailable');
    expect(store.getState().persistence.warning).toContain('IDB закрыта');

    // «Повторить»: IDB доступна → журнал загружается (в нём 0 операций при lastSeq=2)
    await store.getState().retryLoad();
    st = store.getState();
    expect(st.persistence.ledger).toBe('ready');
    expect(st.persistence.error).toBeNull();
    expect(st.operations).toHaveLength(0);
    expect(st.persistence.warning).toContain('Журнал неполный');
    const rec = reconcile(toDomainState(st));
    expect(rec.ok).toBe(false);
  });
});

describe('Сброс и миграция', () => {
  it('«Новая игра» очищает и снимок, и журнал; после перезагрузки — чистое состояние', async () => {
    const store = await bootStore();
    await store.getState().purchase(BREAD_ORDER);
    await store.getState().advanceDay();
    await store.getState().withdraw({ storeId: PRIMARY_STORE_ID, amount: 1_000 });
    expect(store.getState().lastSeq).toBeGreaterThan(2);
    expect(await actualLedger().count()).toBe(store.getState().operations.length);

    const res = await store.getState().newGame({ seed: 555 });
    expect(res.ok).toBe(true);

    const st = store.getState();
    expect(st.operations).toEqual([]);
    expect(st.day).toBe(0);
    expect(st.seed).toBe(555);
    expect(st.lastSeq).toBe(0);
    expect(st.stores).toHaveLength(1);
    expect(st.stores[0]!.stage).toBe('kiosk');
    expect(st.stores[0]!.cash).toBe(STARTING_CAPITAL);
    expect(st.stores[0]!.inventory.bread!.qty).toBe(0);
    expect(st.player.cashWithdrawn).toBe(0);
    expect(st.automationRules).toEqual([]);
    expect(st.persistence.ledger).toBe('ready');
    expect(st.persistence.warning).toBeNull();

    // IDB-журнал пуст
    expect(await actualLedger().count()).toBe(0);
    expect(await actualLedger().loadAll()).toEqual([]);

    // в localStorage — свежий снимок без старых данных
    const raw = readPersisted();
    expect(raw.state.lastSeq).toBe(0);
    expect(raw.state.day).toBe(0);
    expect(raw.state.seed).toBe(555);
    expect(raw.state.operations).toBeUndefined();
    expect(raw.state.player).toEqual({ cashWithdrawn: 0 });
    expect(reconcile(toDomainState(st)).ok).toBe(true);

    // чистое состояние переживает перезагрузку
    const reloaded = createGameStore();
    await reloaded.getState().hydrate();
    const st2 = reloaded.getState();
    expect(st2.seed).toBe(555);
    expect(st2.day).toBe(0);
    expect(st2.lastSeq).toBe(0);
    expect(st2.stores[0]!.cash).toBe(STARTING_CAPITAL);
    expect(st2.operations).toEqual([]);
    expect(st2.persistence.warning).toBeNull();
  });

  it('снимок версии 0 с operations мигрирует: журнал отбрасывается, поля сохраняются', async () => {
    const oldState = createInitialState(314);
    oldState.day = 7;
    oldState.stores[0]!.cash = 777_000;
    oldState.player.cashWithdrawn = 123_000;
    oldState.lastSeq = 3;
    const legacy = {
      ...oldState,
      operations: [{ seq: 1, type: 'SALE' }, { seq: 2, type: 'SALE' }],
      persistence: { ledger: 'ready' },
    };
    localStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify({ state: legacy, version: 0 }));

    const store = createGameStore();
    const st = store.getState();
    expect(st.day).toBe(7);
    expect(st.seed).toBe(314);
    expect(st.stores[0]!.cash).toBe(777_000);
    expect(st.player.cashWithdrawn).toBe(123_000);
    expect(st.lastSeq).toBe(3);
    // operations из старого снимка не попали в стор
    expect(st.operations).toEqual([]);
    expect(st.persistence.ledger).toBe('loading');
  });

  it('migrateSnapshot заполняет пропуски и отбрасывает мусор', () => {
    const base = migrateSnapshot(null, 0);
    expect(base.seed).toBe(DEFAULT_SEED);
    expect(base.day).toBe(0);
    expect(base.lastSeq).toBe(0);
    expect(base.stores[0]!.cash).toBe(STARTING_CAPITAL);
    expect('operations' in (base as unknown as Record<string, unknown>)).toBe(false);

    const migrated = migrateSnapshot(
      {
        day: -5,
        seed: 'не число',
        stores: [],
        player: { cashWithdrawn: -10 },
        lastSeq: 2.9,
        operations: [{ seq: 1 }],
        settings: { currency: 'USD' },
      },
      0,
    );
    expect(migrated.day).toBe(0);
    expect(migrated.seed).toBe(DEFAULT_SEED);
    expect(migrated.stores[0]!.cash).toBe(STARTING_CAPITAL);
    expect(migrated.player.cashWithdrawn).toBe(0);
    expect(migrated.lastSeq).toBe(2);
    expect(migrated.settings.currency).toBe('RUB');
    expect('operations' in (migrated as unknown as Record<string, unknown>)).toBe(false);
  });
});

describe('Симуляция через стор', () => {
  it('симуляция 90 дней: все операции попали в IDB (count == длина массива в памяти)', async () => {
    const store = await bootStore();
    await store.getState().purchase({
      storeId: PRIMARY_STORE_ID,
      items: [
        { productId: 'bread', qty: 50 },
        { productId: 'milk', qty: 30 },
        { productId: 'eggs', qty: 20 },
        { productId: 'tea', qty: 15 },
      ],
    });
    const opsBefore = store.getState().operations.length;

    const res = await store.getState().simulateDays(90);
    expect(res.ok).toBe(true);
    expect(res.data?.days).toBe(90);
    expect(res.created.length).toBeGreaterThan(1000);
    expect(res.created.every((o) => o.origin === 'generated')).toBe(true);

    const st = store.getState();
    expect(st.day).toBe(90);
    expect(st.persistence.simulation).toBeNull();
    expect(st.persistence.warning).toBeNull();
    expect(st.persistence.ledger).toBe('ready');
    expect(st.operations.length).toBe(opsBefore + res.created.length);
    expect(st.lastSeq).toBe(st.operations.length);

    // все операции — в IDB, в том же порядке
    expect(await ledgerDb.count()).toBe(st.operations.length);
    const fromDb = await ledgerDb.loadAll();
    expect(fromDb).toEqual(st.operations);
    expect(fromDb.map((o) => o.seq)).toEqual(st.operations.map((_, i) => i + 1));
    expect(readPersisted().state.lastSeq).toBe(st.lastSeq);
    expect(readPersisted().state.operations).toBeUndefined();

    const rec = reconcile(toDomainState(st));
    expect(rec.ok).toBe(true);
    expect(rec.issues).toEqual([]);

    // и перезагрузка не теряет журнал
    const reloaded = createGameStore();
    await reloaded.getState().hydrate();
    expect(reloaded.getState().operations.length).toBe(st.operations.length);
    expect(reloaded.getState().persistence.warning).toBeNull();
    expect(reconcile(toDomainState(reloaded.getState())).ok).toBe(true);
  });

  it('некорректное число дней симуляции отклоняется без изменений', async () => {
    const store = await bootStore();
    const before = snapshotOfStore(store.getState());
    for (const bad of [0, 91, 1.5, -3]) {
      const res = await store.getState().simulateDays(bad);
      expect(res.ok).toBe(false);
      expect(res.code).toBe('INVALID_INPUT');
      expect(res.created).toHaveLength(0);
    }
    expect(snapshotOfStore(store.getState())).toEqual(before);
    expect(store.getState().operations).toEqual([]);
    expect(await actualLedger().count()).toBe(0);
  });
});

describe('Автоматизация через стор', () => {
  it('правила живут в снимке, не пишут журнал и срабатывают в симуляции', async () => {
    const store = await bootStore();
    const locked = await store.getState().addRule({
      storeId: PRIMARY_STORE_ID,
      productId: 'bread',
      threshold: 10,
      orderQty: 20,
    });
    expect(locked.ok).toBe(false);
    expect(locked.code).toBe('STAGE_LOCKED');
    expect(store.getState().automationRules).toHaveLength(0);

    // Переводим магазин на этап «shop» (в игре это делает этап роста).
    const base = store.getState();
    store.setState({
      stores: [
        { ...base.stores[0]!, stage: 'shop', capacity: STAGES.shop.capacity },
      ],
      stageProgress: {
        currentStage: 'shop',
        reached: ['kiosk', 'shop'],
        upgradedAt: { kiosk: 0, shop: 0 },
      },
    });

    appendMock().mockClear();
    const added = await store.getState().addRule({
      storeId: PRIMARY_STORE_ID,
      productId: 'bread',
      threshold: 10,
      orderQty: 20,
    });
    expect(added.ok).toBe(true);
    expect(appendMock()).not.toHaveBeenCalled();
    expect(store.getState().lastSeq).toBe(0);
    expect(store.getState().operations).toHaveLength(0);
    expect(readPersisted().state.automationRules).toHaveLength(1);

    // Перезагрузка поднимает правило из снимка.
    const reloaded = createGameStore();
    await reloaded.getState().hydrate();
    expect(reloaded.getState().automationRules).toHaveLength(1);
    expect(reloaded.getState().automationRules[0]).toMatchObject({
      storeId: PRIMARY_STORE_ID,
      productId: 'bread',
      threshold: 10,
      orderQty: 20,
      enabled: true,
    });

    // Симуляция применяет правило, операции получают origin='generated' и ruleId.
    const sim = await reloaded.getState().simulateDays(3);
    expect(sim.ok).toBe(true);
    const state = reloaded.getState();
    const triggers = state.operations.filter((operation) => operation.ruleId === 'rule-1');
    expect(triggers.length).toBeGreaterThan(0);
    expect(triggers.every((operation) => operation.origin === 'generated')).toBe(true);
    expect(triggers.some((operation) => operation.type === 'PURCHASE')).toBe(true);
    expect(await ledgerDb.count()).toBe(state.operations.length);
    expect(reconcile(toDomainState(state)).ok).toBe(true);
  });
});

describe('Сброс адаптации через стор', () => {
  it('возвращает коэффициенты к начальным, не меняя журнал и деньги', async () => {
    const store = await bootStore();
    await store.getState().purchase({
      storeId: PRIMARY_STORE_ID,
      items: [
        { productId: 'bread', qty: 60 },
        { productId: 'milk', qty: 40 },
      ],
    });
    const day = await store.getState().advanceDay();
    expect(day.ok).toBe(true);

    const before = store.getState();
    expect(
      Object.values(before.adaptation.products).some((product) => product.history.length > 0),
    ).toBe(true);

    const operations = before.operations;
    const cash = before.stores[0]!.cash;
    const lastSeq = before.lastSeq;
    const persistedOpsCount = await ledgerDb.count();
    const appendCalls = appendMock().mock.calls.length;

    const res = await store.getState().resetAdaptation();
    expect(res.ok).toBe(true);
    expect(appendMock().mock.calls.length).toBe(appendCalls);

    const after = store.getState();
    expect(after.operations).toBe(operations);
    expect(after.stores[0]!.cash).toBe(cash);
    expect(after.lastSeq).toBe(lastSeq);
    expect(after.day).toBe(before.day);
    expect(await ledgerDb.count()).toBe(persistedOpsCount);
    expect(after.adaptation.lastUpdatedDay).toBe(0);
    for (const product of Object.values(after.adaptation.products)) {
      expect(product.coefficient).toBe(1);
      expect(product.ema).toBe(1);
      expect(product.history).toEqual([]);
      expect(product.totalSold).toBe(0);
      expect(product.totalMissed).toBe(0);
    }

    const persisted = readPersisted().state.adaptation as {
      products: Record<string, { coefficient: number; history: unknown[] }>;
    };
    expect(
      Object.values(persisted.products).every(
        (product) => product.coefficient === 1 && product.history.length === 0,
      ),
    ).toBe(true);
    expect(reconcile(toDomainState(after)).ok).toBe(true);
  });
});

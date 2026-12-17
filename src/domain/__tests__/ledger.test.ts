import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SEED,
  PRIMARY_STORE_ID,
  STARTING_CAPITAL,
  addRule,
  advanceDay,
  computeReport,
  createInitialState,
  purchase,
  reconcile,
  simulateDays,
} from '../index';
import type { GameState, Operation } from '../index';
import { addRevenue, buyOrThrow, makeStageState, makeState } from './helpers';

const SHOP_PRODUCTS = [
  'bread',
  'milk',
  'eggs',
  'tea',
  'coffee',
  'chocolate',
  'cookies',
  'juice',
  'sausage',
];

function makeSimShop(seed: number): GameState {
  let state = makeStageState('shop', { seed, day: 10 });
  state = addRevenue(state, PRIMARY_STORE_ID, 6_000_000);
  for (const productId of SHOP_PRODUCTS) {
    const res = addRule(state, {
      storeId: PRIMARY_STORE_ID,
      productId,
      threshold: 15,
      orderQty: 35,
    });
    if (!res.ok) throw new Error(res.message);
    state = res.state;
  }
  return state;
}

function checkOperationChain(state: GameState): void {
  // seq строго 1..N
  expect(state.operations.map((o) => o.seq)).toEqual(
    state.operations.map((_, i) => i + 1),
  );
  expect(state.lastSeq).toBe(state.operations.length);
  // для каждого магазина cashBefore = прошлый cashAfter, cashAfter = cashBefore + cashDelta
  const lastCash = new Map<string, number>();
  lastCash.set(PRIMARY_STORE_ID, STARTING_CAPITAL);
  for (const op of state.operations) {
    if (op.fundedStore) lastCash.set(op.fundedStore.storeId, 0);
    const before = lastCash.get(op.storeId) ?? 0;
    expect(op.cashBefore).toBe(before);
    expect(op.cashAfter).toBe(op.cashBefore + op.cashDelta);
    lastCash.set(op.storeId, op.cashAfter);
    if (op.fundedStore) {
      lastCash.set(
        op.fundedStore.storeId,
        (lastCash.get(op.fundedStore.storeId) ?? 0) + op.fundedStore.cash,
      );
    }
  }
  for (const store of state.stores) {
    expect(store.cash).toBe(lastCash.get(store.id) ?? 0);
  }
}

describe('Детерминизм', () => {
  it('один seed → одинаковый результат симуляции 90 дней', () => {
    const a = simulateDays(createInitialState(777), 90);
    const b = simulateDays(createInitialState(777), 90);
    expect(a.ok).toBe(true);
    expect(a.state).toEqual(b.state);
    expect(a.created).toEqual(b.created);
    expect(a.state.day).toBe(90);
  });

  it('разные seed → разные операции', () => {
    const a = simulateDays(createInitialState(777), 15);
    const b = simulateDays(createInitialState(778), 15);
    expect(a.state.operations).not.toEqual(b.state.operations);
    expect(a.state.adaptation).not.toEqual(b.state.adaptation);
  });

  it('seed по умолчанию используется, если не передан', () => {
    expect(createInitialState().seed).toBe(DEFAULT_SEED);
  });
});

describe('Симуляция больших потоков', () => {
  it('90 дней с пустого ларька создают тысячи операций, все с origin=generated', () => {
    const sim = simulateDays(createInitialState(99), 90);
    expect(sim.ok).toBe(true);
    expect(sim.created.length).toBeGreaterThan(1000);
    expect(sim.state.operations.length).toBe(sim.created.length);
    expect(sim.state.operations.every((o) => o.origin === 'generated')).toBe(true);
    expect(sim.state.day).toBe(90);
  });

  it('симуляция 1–90: границы валидируются', () => {
    const state = createInitialState();
    expect(simulateDays(state, 0).code).toBe('INVALID_INPUT');
    expect(simulateDays(state, 91).code).toBe('INVALID_INPUT');
    expect(simulateDays(state, 1.5).code).toBe('INVALID_INPUT');
    expect(simulateDays(state, 1).ok).toBe(true);
  });

  it('симуляция 90 дней в магазине с правилами: тысячи операций, сверка сходится', () => {
    const sim = simulateDays(makeSimShop(777), 90);
    expect(sim.ok).toBe(true);
    expect(sim.state.day).toBe(100);
    expect(sim.created.length).toBeGreaterThan(1000);
    expect(sim.created.every((o) => o.origin === 'generated')).toBe(true);
    expect(sim.state.operations.length).toBe(sim.created.length + 1); // + тестовая выручка
    expect(sim.created.some((o) => o.ruleId && o.type === 'PURCHASE')).toBe(true);
    expect(sim.created.some((o) => o.ruleId && o.type === 'PURCHASE_REJECTED')).toBe(false);

    const rec = reconcile(sim.state);
    expect(rec.ok).toBe(true);
    expect(rec.issues).toEqual([]);
    expect(rec.expected.stores).toHaveLength(rec.actual.stores.length);
    for (const actualStore of rec.actual.stores) {
      const expectedStore = rec.expected.stores.find((s) => s.id === actualStore.id)!;
      expect(expectedStore.cash).toBe(actualStore.cash);
      for (const [pid, item] of Object.entries(actualStore.inventory)) {
        expect(item.qty).toBe(expectedStore.inventory[pid]?.qty ?? 0);
      }
    }
    expect(rec.expected.cashWithdrawn).toBe(sim.state.player.cashWithdrawn);
    checkOperationChain(sim.state);
  });
});

describe('Свойство-инвариант: пересчёт по журналу == состояние', () => {
  it('после симуляции 90 дней (ларек с остатками и ручными действиями) всё сходится', () => {
    let state = createInitialState(2026);
    state = buyOrThrow(state, PRIMARY_STORE_ID, [
      { productId: 'bread', qty: 50 },
      { productId: 'milk', qty: 30 },
      { productId: 'eggs', qty: 20 },
      { productId: 'tea', qty: 15 },
    ]);
    const sim = simulateDays(state, 90);
    expect(sim.ok).toBe(true);
    const rec = reconcile(sim.state);
    expect(rec.ok).toBe(true);
    expect(rec.issues).toEqual([]);
    expect(rec.checkedOperations).toBe(sim.state.operations.length);
    expect(rec.expectedLastSeq).toBe(rec.actualLastSeq);
    checkOperationChain(sim.state);

    // деньги, остатки и изъятое совпадают с независимым пересчётом по журналу
    expect(rec.expected.totalCash).toBe(rec.actual.totalCash);
    expect(rec.expected.cashWithdrawn).toBe(rec.actual.cashWithdrawn);
    for (const store of rec.actual.stores) {
      const exp = rec.expected.stores.find((s) => s.id === store.id)!;
      expect(store.cash).toBe(exp.cash);
      for (const [pid, item] of Object.entries(store.inventory)) {
        expect(item.qty).toBe(exp.inventory[pid]?.qty ?? 0);
      }
    }
  });

  it('деньги магазинов + изъятое = стартовый капитал + денежная прибыль после 90 дней', () => {
    let state = makeSimShop(321);
    state = simulateDays(state, 90).state;
    const report = computeReport(state.operations);
    const storeCash = state.stores.reduce((sum, s) => sum + s.cash, 0);
    expect(storeCash + state.player.cashWithdrawn).toBe(
      STARTING_CAPITAL + report.cashProfit,
    );
    expect(storeCash).toBe(reconcile(state).expected.totalCash);
  });

  it('сверка ловит расхождения в деньгах, остатках и изъятом', () => {
    let state = makeState(5);
    state = buyOrThrow(state, PRIMARY_STORE_ID, [{ productId: 'bread', qty: 10 }]);
    state = advanceDay(state).state;
    expect(reconcile(state).ok).toBe(true);

    const broken: GameState = structuredClone(state);
    broken.stores[0]!.cash += 1;
    broken.stores[0]!.inventory.bread!.qty += 2;
    broken.stores[0]!.inventory.bread!.avgCost += 5;
    broken.player.cashWithdrawn += 7;
    const rec = reconcile(broken);
    expect(rec.ok).toBe(false);
    const kinds = new Set(rec.issues.map((i) => i.kind));
    expect(kinds).toContain('cash');
    expect(kinds).toContain('stock');
    expect(kinds).toContain('avgCost');
    expect(kinds).toContain('withdrawn');
    expect(rec.issues.find((i) => i.kind === 'cash')!.message).toContain('Деньги');
  });

  it('потеря или повреждение журнала: «журнал неполный» и расхождение в сверке, без падения', () => {
    let state = makeState(5);
    state = buyOrThrow(state, PRIMARY_STORE_ID, [{ productId: 'bread', qty: 20 }]);
    state = advanceDay(state).state;

    // удалили операцию из середины журнала, lastSeq снимка остался прежним
    const saleIndex = state.operations.findIndex((o) => o.type === 'SALE');
    const withoutSale: GameState = {
      ...state,
      operations: state.operations.filter((_, i) => i !== saleIndex),
    };
    const rec = reconcile(withoutSale);
    expect(rec.ok).toBe(false);
    const journalIssues = rec.issues.filter((i) => i.kind === 'journal');
    expect(journalIssues.length).toBeGreaterThan(0);
    expect(journalIssues.some((i) => i.message.includes('Журнал неполный'))).toBe(true);
    expect(journalIssues.some((i) => i.message.includes('пропущены операции'))).toBe(true);
    expect(rec.expectedLastSeq).toBe(state.lastSeq);
    // расхождение по деньгам тоже видно
    expect(rec.issues.some((i) => i.kind === 'cash')).toBe(true);

    // журнал обрезан целиком
    const truncated: GameState = { ...state, operations: state.operations.slice(0, 1) };
    const rec2 = reconcile(truncated);
    expect(rec2.ok).toBe(false);
    expect(rec2.actualLastSeq).toBeLessThan(state.lastSeq);
    expect(rec2.issues.some((i) => i.kind === 'journal' && i.message.includes('Журнал неполный'))).toBe(true);
  });

  it('операции новее снимка (осиротевшие) обнаруживаются сверкой', () => {
    let state = makeState(5);
    const first = purchase(state, {
      storeId: PRIMARY_STORE_ID,
      items: [{ productId: 'bread', qty: 5 }],
    }).state;
    // снимок «старый»: откатываем кассу/остаток, но операции оставляем
    const stale: GameState = {
      ...first,
      stores: state.stores,
      lastSeq: 0,
    };
    const rec = reconcile(stale);
    expect(rec.ok).toBe(false);
    expect(rec.issues.some((i) => i.kind === 'journal' && i.message.includes('новее снимка'))).toBe(true);
    expect(rec.issues.some((i) => i.kind === 'cash')).toBe(true);
  });
});

describe('Отчёт: формула и разбивка по видам расходов', () => {
  it('операционные расходы включают аренду, зарплату и расширение, но не opening-перевод', () => {
    let state = makeSimShop(12);
    state = simulateDays(state, 2).state;
    const report = computeReport(state.operations);
    expect(report.expensesByKind.rent).toBe(80_000 * 2);
    expect(report.expensesByKind.salary).toBe(60_000 * 2);
    expect(report.operatingExpenses).toBe(
      report.expensesByKind.rent +
        report.expensesByKind.salary +
        report.expensesByKind.expansion +
        report.expensesByKind.other,
    );
    expect(report.expensesByKind.opening).toBe(0);
    expect(report.result).toBe(report.revenue - report.cogs - report.operatingExpenses);
    const ops: Operation[] = state.operations;
    expect(report.operationCount).toBe(ops.length);
    expect(report.missedUnits).toBeGreaterThanOrEqual(0);
  });
});

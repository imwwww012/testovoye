import { describe, expect, it } from 'vitest';
import {
  PRIMARY_STORE_ID,
  STARTING_CAPITAL,
  advanceDay,
  computeReport,
  purchase,
  sell,
  withdraw,
} from '../index';
import { buyOrThrow, makeState } from './helpers';

describe('Изъятие игроком (WITHDRAWAL)', () => {
  it('уменьшает кассу магазина и увеличивает «забрано игроком», не попадая в выручку/расходы', () => {
    let state = makeState();
    state = buyOrThrow(state, PRIMARY_STORE_ID, [{ productId: 'bread', qty: 20 }]);
    state = buyOrThrow(state, PRIMARY_STORE_ID, [{ productId: 'milk', qty: 10 }]);
    state = sell(state, { storeId: PRIMARY_STORE_ID, productId: 'bread', qty: 5 }).state;
    state = sell(state, { storeId: PRIMARY_STORE_ID, productId: 'milk', qty: 4 }).state;

    const reportBefore = computeReport(state.operations);
    const cashBefore = state.stores[0]!.cash;
    const res = withdraw(state, { storeId: PRIMARY_STORE_ID, amount: 50_000 });
    expect(res.ok).toBe(true);
    expect(res.created).toHaveLength(1);
    const op = res.created[0]!;
    expect(op.type).toBe('WITHDRAWAL');
    expect(op.origin).toBe('manual');
    expect(op.cashDelta).toBe(-50_000);
    expect(op.cashBefore).toBe(cashBefore);
    expect(op.cashAfter).toBe(cashBefore - 50_000);
    expect(op.stockDeltas).toEqual({});

    const next = res.state;
    expect(next.stores[0]!.cash).toBe(cashBefore - 50_000);
    expect(next.player.cashWithdrawn).toBe(50_000);

    const report = computeReport(next.operations);
    expect(report.revenue).toBe(reportBefore.revenue);
    expect(report.operatingExpenses).toBe(reportBefore.operatingExpenses);
    expect(report.cogs).toBe(reportBefore.cogs);
    expect(report.withdrawals).toBe(50_000);
    expect(report.revenue).toBe(54_500);
    expect(report.cogs).toBe(37_000);
  });

  it('нельзя забрать больше текущего остатка (состояние не меняется)', () => {
    const state = makeState();
    const cash = state.stores[0]!.cash;
    const res = withdraw(state, { storeId: PRIMARY_STORE_ID, amount: cash + 1 });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('EXCEEDS_BALANCE');
    expect(res.state).toBe(state);
    expect(res.created).toHaveLength(0);
    expect(state.player.cashWithdrawn).toBe(0);

    expect(withdraw(state, { storeId: PRIMARY_STORE_ID, amount: 0 }).code).toBe('INVALID_INPUT');
    expect(withdraw(state, { storeId: PRIMARY_STORE_ID, amount: -100 }).code).toBe('INVALID_INPUT');
    expect(withdraw(state, { storeId: PRIMARY_STORE_ID, amount: 10.5 }).code).toBe('INVALID_INPUT');
    expect(withdraw(state, { storeId: 'nope', amount: 100 }).code).toBe('STORE_NOT_FOUND');
  });

  it('инвариант денег: деньги магазинов + изъятое = стартовый капитал + денежная прибыль', () => {
    let state = makeState();
    state = buyOrThrow(state, PRIMARY_STORE_ID, [{ productId: 'bread', qty: 20 }]);
    state = buyOrThrow(state, PRIMARY_STORE_ID, [{ productId: 'milk', qty: 10 }]);
    state = sell(state, { storeId: PRIMARY_STORE_ID, productId: 'bread', qty: 5 }).state;
    state = sell(state, { storeId: PRIMARY_STORE_ID, productId: 'milk', qty: 4 }).state;
    state = withdraw(state, { storeId: PRIMARY_STORE_ID, amount: 50_000 }).state;

    const report = computeReport(state.operations);
    const storeCash = state.stores.reduce((sum, s) => sum + s.cash, 0);
    expect(storeCash + state.player.cashWithdrawn).toBe(
      STARTING_CAPITAL + report.cashProfit,
    );
    // с учётом остатка на складе по средней себестоимости сходится и итог периода
    const inventoryValue = state.stores.reduce(
      (sum, store) =>
        sum +
        Object.values(store.inventory).reduce((v, item) => v + item.qty * item.avgCost, 0),
      0,
    );
    expect(storeCash + state.player.cashWithdrawn + inventoryValue).toBe(
      STARTING_CAPITAL + report.result,
    );
  });
});

describe('Отчёт за период', () => {
  it('итог = выручка − себестоимость проданного − операционные расходы', () => {
    let state = makeState(42);
    state = buyOrThrow(state, PRIMARY_STORE_ID, [
      { productId: 'bread', qty: 50 },
      { productId: 'milk', qty: 30 },
    ]);
    state = advanceDay(state).state;
    const report = computeReport(state.operations);
    expect(report.revenue).toBeGreaterThan(0);
    expect(report.cogs).toBeGreaterThan(0);
    expect(report.operatingExpenses).toBe(30_000); // аренда ларька 300 ₽
    expect(report.expensesByKind.rent).toBe(30_000);
    expect(report.expensesByKind.salary).toBe(0);
    expect(report.result).toBe(report.revenue - report.cogs - report.operatingExpenses);
    expect(report.cashProfit).toBe(report.revenue - report.purchases - report.operatingExpenses);
    expect(report.withdrawals).toBe(0);
    expect(report.operationCount).toBe(state.operations.length);
  });

  it('фильтры по дню и магазину работают, а дневные отчёты складываются в общий', () => {
    let state = makeState(11);
    state = buyOrThrow(state, PRIMARY_STORE_ID, [
      { productId: 'bread', qty: 60 },
      { productId: 'milk', qty: 40 },
    ]);
    state = advanceDay(state).state;
    state = advanceDay(state).state;
    const period = computeReport(state.operations, { fromDay: 1, toDay: 2 });
    const day1 = computeReport(state.operations, { fromDay: 1, toDay: 1 });
    const day2 = computeReport(state.operations, { fromDay: 2, toDay: 2 });
    expect(day1.operationCount + day2.operationCount).toBe(period.operationCount);
    expect(day1.revenue + day2.revenue).toBe(period.revenue);
    expect(day1.cogs + day2.cogs).toBe(period.cogs);
    expect(day1.operatingExpenses + day2.operatingExpenses).toBe(period.operatingExpenses);
    expect(period.operationCount).toBeLessThanOrEqual(state.operations.length);
    const otherStore = computeReport(state.operations, { storeId: 'store-404' });
    expect(otherStore.operationCount).toBe(0);
    expect(otherStore.result).toBe(0);
  });

  it('отклонённая поставка не попадает в расходы и закупки', () => {
    const state = makeState();
    const rejected = purchase(state, {
      storeId: PRIMARY_STORE_ID,
      items: [{ productId: 'tea', qty: 120 }],
    });
    const report = computeReport(rejected.state.operations);
    expect(report.purchases).toBe(0);
    expect(report.operatingExpenses).toBe(0);
    expect(report.result).toBe(0);
    expect(report.operationCount).toBe(1);
  });
});

import { describe, expect, it } from 'vitest';
import {
  PRIMARY_STORE_ID,
  STAGES,
  STARTING_CAPITAL,
  addRule,
  advanceDay,
  computeReport,
  getGrowthStatus,
  openNewStore,
  reconcile,
  upgradeStage,
} from '../index';
import type { GameState } from '../index';
import { KIOSK_TARGETS, addRevenue, makeStageState, makeState, topUpToTargets } from './helpers';

function playKioskDays(days: number, seed = 42): GameState {
  let state = makeState(seed);
  for (let i = 0; i < days; i += 1) {
    state = topUpToTargets(state, PRIMARY_STORE_ID, KIOSK_TARGETS);
    const res = advanceDay(state);
    if (!res.ok) throw new Error(res.message);
    state = res.state;
  }
  return state;
}

describe('Рост: ларёк → магазин → сеть', () => {
  it('переход с ларька на магазин требует прибыль, дни и деньги; до готовности заблокирован', () => {
    let state = playKioskDays(4);
    const early = getGrowthStatus(state);
    expect(early.currentStage).toBe('kiosk');
    expect(early.nextStage).toBe('shop');
    expect(early.canUpgrade).toBe(false);
    expect(early.blockers.length).toBeGreaterThan(0);
    expect(early.progress.profit).toBeGreaterThan(0);
    expect(early.progress.days).toBeLessThan(1);

    const blocked = upgradeStage(state);
    expect(blocked.ok).toBe(false);
    expect(blocked.code).toBe('REQUIREMENTS_NOT_MET');
    expect(blocked.state).toBe(state);
    expect(blocked.created).toHaveLength(0);
    expect(state.stageProgress.currentStage).toBe('kiosk');

    // доигрываем до 10 дней
    state = playKioskDays(10);
    const status = getGrowthStatus(state);
    expect(status.day).toBe(10);
    expect(status.requiredDays).toBe(STAGES.kiosk.requiredDays);
    expect(status.cumulativeProfit).toBeGreaterThanOrEqual(STAGES.kiosk.requiredProfit!);
    expect(status.primaryStoreCash).toBeGreaterThanOrEqual(STAGES.kiosk.upgradeCost!);
    expect(status.canUpgrade).toBe(true);
    expect(status.blockers).toEqual([]);
    expect(status.progress.profit).toBe(1);
    expect(status.progress.days).toBe(1);

    const cashBefore = state.stores[0]!.cash;
    const profitBefore = computeReport(state.operations).result;
    const upgraded = upgradeStage(state);
    expect(upgraded.ok).toBe(true);
    expect(upgraded.code).toBe('OK');
    expect(upgraded.created).toHaveLength(1);
    const op = upgraded.created[0]!;
    expect(op.type).toBe('EXPENSE');
    expect(op.expenseKind).toBe('expansion');
    expect(op.cashDelta).toBe(-STAGES.kiosk.upgradeCost!);
    expect(op.origin).toBe('manual');

    const next = upgraded.state;
    const store = next.stores[0]!;
    expect(store.stage).toBe('shop');
    expect(store.capacity).toBe(STAGES.shop.capacity);
    expect(store.cash).toBe(cashBefore - STAGES.kiosk.upgradeCost!);
    expect(next.stageProgress.currentStage).toBe('shop');
    expect(next.stageProgress.reached).toEqual(['kiosk', 'shop']);
    expect(next.stageProgress.upgradedAt.shop).toBe(10);
    // расширение вошло в расходы периода
    const profitAfter = computeReport(next.operations).result;
    expect(profitAfter).toBe(profitBefore - STAGES.kiosk.upgradeCost!);
    expect(reconcile(next).ok).toBe(true);
    // на этапе магазина открываются правила автоматизации и новые товары
    const rule = addRule(next, {
      storeId: PRIMARY_STORE_ID,
      productId: 'coffee',
      threshold: 5,
      orderQty: 10,
    });
    expect(rule.ok).toBe(true);
  });

  it('максимальный этап «Сеть» дальше не расширяется', () => {
    const chain = makeStageState('chain', { day: 50 });
    const res = upgradeStage(chain);
    expect(res.ok).toBe(false);
    expect(res.code).toBe('LIMIT_REACHED');
    expect(res.state).toBe(chain);
  });

  it('переход магазин → сеть срабатывает при выполнении условий', () => {
    let state = makeStageState('shop', { day: 30, seed: 3 });
    state = addRevenue(state, PRIMARY_STORE_ID, 2_600_000);
    const status = getGrowthStatus(state);
    expect(status.nextStage).toBe('chain');
    expect(status.cumulativeProfit).toBeGreaterThanOrEqual(status.requiredProfit!);
    expect(status.canUpgrade).toBe(true);

    const res = upgradeStage(state);
    expect(res.ok).toBe(true);
    const store = res.state.stores[0]!;
    expect(store.stage).toBe('chain');
    expect(store.capacity).toBe(STAGES.chain.capacity);
    expect(store.cash).toBe(STARTING_CAPITAL + 2_600_000 - STAGES.shop.upgradeCost!);
    expect(res.state.stageProgress.currentStage).toBe('chain');
    expect([...res.state.stageProgress.reached]).toEqual(['kiosk', 'shop', 'chain']);
    expect(getGrowthStatus(res.state).nextStage).toBeNull();
    expect(reconcile(res.state).ok).toBe(true);
  });
});

describe('Сеть: открытие новых магазинов', () => {
  it('новый магазин нельзя открыть до этапа «Сеть»', () => {
    expect(openNewStore(makeState()).code).toBe('STAGE_LOCKED');
    expect(openNewStore(makeStageState('shop')).code).toBe('STAGE_LOCKED');
  });

  it('открытие переводит деньги из основного магазина в кассу нового, не меняя итог периода', () => {
    let state = makeStageState('chain', { day: 45, seed: 8 });
    state = addRevenue(state, PRIMARY_STORE_ID, 2_000_000); // касса: 10 000 ₽ + 20 000 ₽ = 30 000 ₽
    const cashBefore = state.stores[0]!.cash;
    const reportBefore = computeReport(state.operations);
    const cost = STAGES.chain.newStoreCost!;

    const res = openNewStore(state, 'Магазин на Ленина');
    expect(res.ok).toBe(true);
    expect(res.state.stores).toHaveLength(2);
    const primary = res.state.stores.find((s) => s.id === PRIMARY_STORE_ID)!;
    const created = res.state.stores.find((s) => s.id === 'store-2')!;
    expect(created.name).toBe('Магазин на Ленина');
    expect(created.stage).toBe('chain');
    expect(created.capacity).toBe(STAGES.chain.capacity);
    expect(created.cash).toBe(cost);
    expect(primary.cash).toBe(cashBefore - cost);
    expect(created.inventory.bread).toEqual({ qty: 0, avgCost: 0, price: 4_500 });

    expect(res.created).toHaveLength(1);
    const op = res.created[0]!;
    expect(op.type).toBe('EXPENSE');
    expect(op.expenseKind).toBe('opening');
    expect(op.storeId).toBe(PRIMARY_STORE_ID);
    expect(op.cashDelta).toBe(-cost);
    expect(op.fundedStore).toEqual({
      storeId: 'store-2',
      name: 'Магазин на Ленина',
      stage: 'chain',
      cash: cost,
    });

    const reportAfter = computeReport(res.state.operations);
    expect(reportAfter.expensesByKind.opening).toBe(cost);
    expect(reportAfter.operatingExpenses).toBe(reportBefore.operatingExpenses);
    expect(reportAfter.result).toBe(reportBefore.result);
    // общая касса сети не изменилась (перевод между магазинами)
    const totalBefore = state.stores.reduce((s, st) => s + st.cash, 0);
    const totalAfter = res.state.stores.reduce((s, st) => s + st.cash, 0);
    expect(totalAfter).toBe(totalBefore);

    const rec = reconcile(res.state);
    expect(rec.ok).toBe(true);
    expect(rec.expected.stores.find((s) => s.id === 'store-2')!.cash).toBe(cost);
  });

  it('не хватает денег → отказ без изменений; лимит магазинов соблюдается', () => {
    const chain = makeStageState('chain', { day: 45 });
    const poor = openNewStore(chain);
    expect(poor.ok).toBe(false);
    expect(poor.code).toBe('INSUFFICIENT_FUNDS');
    expect(poor.state).toBe(chain);
    expect(poor.created).toHaveLength(0);

    let rich = makeStageState('chain', { day: 60, seed: 2 });
    rich = addRevenue(rich, PRIMARY_STORE_ID, 10_000_000);
    let count = 1;
    for (let i = 0; i < STAGES.chain.maxStores - 1; i += 1) {
      const res = openNewStore(rich);
      expect(res.ok).toBe(true);
      rich = res.state;
      count += 1;
    }
    expect(rich.stores.map((s) => s.id)).toEqual(['store-1', 'store-2', 'store-3', 'store-4']);
    const limit = openNewStore(rich);
    expect(limit.ok).toBe(false);
    expect(limit.code).toBe('LIMIT_REACHED');
    expect(limit.state).toBe(rich);
    expect(getGrowthStatus(rich).chain.canOpenStore).toBe(false);
    expect(reconcile(rich).ok).toBe(true);
  });

  it('в сети у каждого магазина свои остатки, деньги и операции', () => {
    let state = makeStageState('chain', { day: 45, seed: 8 });
    state = addRevenue(state, PRIMARY_STORE_ID, 5_000_000);
    state = openNewStore(state).state;
    // день в сети: оба магазина платят расходы и торгуют по своим остаткам
    const day = advanceDay(state);
    const store2Ops = day.created.filter((o) => o.storeId === 'store-2');
    expect(store2Ops.length).toBeGreaterThan(0);
    expect(store2Ops.every((o) => o.storeId === 'store-2')).toBe(true);
    const store2 = day.state.stores.find((s) => s.id === 'store-2')!;
    expect(store2.cash).toBe(STAGES.chain.newStoreCost! - STAGES.chain.dailyRent - STAGES.chain.dailySalary);
    expect(reconcile(day.state).ok).toBe(true);
  });
});

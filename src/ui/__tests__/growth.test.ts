import { describe, expect, it } from 'vitest';
import {
  PRIMARY_STORE_ID,
  STAGES,
  addRule,
  createInitialState,
  getGrowthStatus,
  openNewStore,
} from '../../domain';
import { makeStageState } from '../../domain/__tests__/helpers';
import {
  buildGrowthRequirements,
  buildNetworkRows,
  buildStageCards,
  formatProductList,
  summarizeNetwork,
} from '../growth';

describe('Данные вкладки «Рост»', () => {
  it('строит условия перехода для ларька: прибыль, дни и касса', () => {
    const state = createInitialState(1);
    const status = getGrowthStatus(state);
    const requirements = buildGrowthRequirements(status);

    expect(requirements.map((item) => item.key)).toEqual(['profit', 'days', 'cash']);
    const profit = requirements.find((item) => item.key === 'profit')!;
    expect(profit.target).toBe(STAGES.kiosk.requiredProfit);
    expect(profit.current).toBe(status.cumulativeProfit);
    expect(profit.done).toBe(false);
    expect(profit.progress).toBe(0);

    const days = requirements.find((item) => item.key === 'days')!;
    expect(days.current).toBe(0);
    expect(days.target).toBe(STAGES.kiosk.requiredDays);
    expect(days.done).toBe(false);

    // Стартовой кассы хватает на расширение, а прибыли и дней — ещё нет.
    const cash = requirements.find((item) => item.key === 'cash')!;
    expect(cash.current).toBe(status.primaryStoreCash);
    expect(cash.target).toBe(STAGES.kiosk.upgradeCost);
    expect(cash.done).toBe(true);
    expect(cash.progress).toBe(1);
  });

  it('на максимальном этапе условий перехода нет', () => {
    const status = getGrowthStatus(makeStageState('chain', { day: 60 }));
    expect(status.nextStage).toBeNull();
    expect(buildGrowthRequirements(status)).toEqual([]);
  });

  it('отмечает пройденные, текущий, следующий и закрытые этапы', () => {
    const state = makeStageState('shop', { day: 30 });
    state.stageProgress.upgradedAt = { kiosk: 0, shop: 12 };
    const status = getGrowthStatus(state);
    const cards = buildStageCards(status, state.stageProgress.upgradedAt);

    expect(cards.map((card) => card.stage)).toEqual(['kiosk', 'shop', 'chain']);
    expect(cards.map((card) => card.status)).toEqual(['reached', 'current', 'next']);
    expect(cards.map((card) => card.productCount)).toEqual([4, 9, 12]);
    expect(cards.map((card) => card.newProducts.length)).toEqual([4, 5, 3]);
    expect(cards[0]!.reachedDay).toBe(0);
    expect(cards[1]!.reachedDay).toBe(12);
    expect(cards[2]!.reachedDay).toBeNull();
    expect(cards[2]!.capacity).toBe(STAGES.chain.capacity);
  });

  it('на этапе сети текущий этап последний, новых условий нет', () => {
    const state = makeStageState('chain', { day: 60 });
    const cards = buildStageCards(getGrowthStatus(state), state.stageProgress.upgradedAt);
    expect(cards.map((card) => card.status)).toEqual(['reached', 'reached', 'current']);
    expect(buildGrowthRequirements(getGrowthStatus(state))).toEqual([]);
  });

  it('собирает строки магазинов и общую сводку сети', () => {
    let state = makeStageState('chain', { day: 45, cash: 3_000_000 });
    const opened = openNewStore(state, 'Филиал на Ленина');
    expect(opened.ok).toBe(true);
    state = opened.state;

    const withRule = addRule(state, {
      storeId: 'store-2',
      productId: 'bread',
      threshold: 5,
      orderQty: 10,
    });
    expect(withRule.ok).toBe(true);
    state = withRule.state;

    const rows = buildNetworkRows(state.stores, state.operations, state.automationRules);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      isPrimary: true,
      stock: 0,
      inventoryValue: 0,
      operationCount: 1,
      ruleCount: 0,
    });
    expect(rows[0]!.store.id).toBe(PRIMARY_STORE_ID);
    expect(rows[1]).toMatchObject({
      isPrimary: false,
      stock: 0,
      inventoryValue: 0,
      operationCount: 0,
      ruleCount: 1,
    });
    expect(rows[1]!.store.name).toBe('Филиал на Ленина');

    const summary = summarizeNetwork(rows);
    expect(summary.storeCount).toBe(2);
    expect(summary.totalCash).toBe(3_000_000);
    expect(summary.totalStock).toBe(0);
    expect(summary.totalCapacity).toBe(STAGES.chain.capacity * 2);
    expect(summary.inventoryValue).toBe(0);
    expect(summary.businessValue).toBe(3_000_000);
    expect(summary.operationCount).toBe(1);
    expect(summary.ruleCount).toBe(1);
  });

  it('форматирует список товаров этапа', () => {
    expect(formatProductList([])).toBe('—');
    expect(
      formatProductList([
        {
          id: 'test',
          name: 'Тест',
          emoji: '🧪',
          category: 'Тест',
          defaultPurchasePrice: 100,
          baseRetailPrice: 200,
          baseDemandPerDay: 1,
          minStage: 'kiosk',
        },
      ]),
    ).toBe('🧪 Тест');
  });
});

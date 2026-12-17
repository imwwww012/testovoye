import { describe, expect, it } from 'vitest';
import {
  PRIMARY_STORE_ID,
  addRule,
  advanceDay,
  simulateDays,
} from '../../domain';
import { makeStageState } from '../../domain/__tests__/helpers';
import {
  isRuleTrigger,
  lastTriggerByRule,
  listRuleTriggers,
  ruleParamsFromNote,
  summarizeRuleTriggers,
} from '../automation';

function stateWithRule(seed = 9, cash = 5_000_000) {
  const state = makeStageState('shop', { seed, cash });
  return addRule(state, {
    storeId: PRIMARY_STORE_ID,
    productId: 'bread',
    threshold: 20,
    orderQty: 30,
  }).state;
}

describe('Лента срабатываний автоматизации', () => {
  it('находит закупки и отказы только с ruleId', () => {
    const state = stateWithRule();
    const sim = simulateDays(state, 3);
    const triggers = listRuleTriggers(sim.created);

    expect(triggers.length).toBeGreaterThan(0);
    expect(triggers.every(isRuleTrigger)).toBe(true);
    expect(triggers.every((operation) => operation.ruleId === 'rule-1')).toBe(true);
    for (let index = 1; index < triggers.length; index += 1) {
      expect(triggers[index - 1].seq).toBeGreaterThanOrEqual(triggers[index].seq);
    }

    // Обычные продажи и расходы в ленту не попадают
    expect(triggers.some((operation) => operation.type === 'SALE')).toBe(false);
    expect(triggers.some((operation) => operation.type === 'EXPENSE')).toBe(false);
  });

  it('считает сводку по закупкам и отказам', () => {
    const successful = simulateDays(stateWithRule(), 3);
    const successStats = summarizeRuleTriggers(successful.created);
    expect(successStats.total).toBe(successStats.purchases + successStats.rejected);
    expect(successStats.purchases).toBeGreaterThan(0);
    expect(successStats.units).toBe(successStats.purchases * 30);
    expect(successStats.spent).toBe(successStats.purchases * 30 * 3_000);

    const poor = addRule(makeStageState('shop', { seed: 5, cash: 1_000 }), {
      storeId: PRIMARY_STORE_ID,
      productId: 'bread',
      threshold: 20,
      orderQty: 30,
    }).state;
    const rejected = advanceDay(poor);
    const rejectedOps = listRuleTriggers(rejected.created);
    expect(rejectedOps).toHaveLength(1);
    expect(rejectedOps[0].type).toBe('PURCHASE_REJECTED');
    const rejectStats = summarizeRuleTriggers(rejected.created);
    expect(rejectStats).toMatchObject({
      total: 1,
      purchases: 0,
      rejected: 1,
      units: 0,
      spent: 0,
    });
  });

  it('запоминает последнее срабатывание каждого правила', () => {
    const sim = simulateDays(stateWithRule(11), 5);
    const latest = lastTriggerByRule(sim.created);
    const trigger = latest.get('rule-1');
    expect(trigger).toBeDefined();
    const maxSeq = Math.max(
      ...listRuleTriggers(sim.created)
        .filter((operation) => operation.ruleId === 'rule-1')
        .map((operation) => operation.seq),
    );
    expect(trigger!.seq).toBe(maxSeq);
    expect(latest.has('rule-404')).toBe(false);
  });

  it('пустой журнал даёт пустую ленту и нулевую сводку', () => {
    expect(listRuleTriggers([])).toEqual([]);
    expect(summarizeRuleTriggers([])).toEqual({
      total: 0,
      purchases: 0,
      rejected: 0,
      units: 0,
      spent: 0,
    });
    expect(lastTriggerByRule([]).size).toBe(0);
  });

  it('восстанавливает параметры правила из note срабатывания', () => {
    expect(
      ruleParamsFromNote('Правило rule-1 «Хлеб: < 10 → 20 шт.»: Поставка: 20× Хлеб'),
    ).toEqual({ threshold: 10, orderQty: 20 });
    expect(ruleParamsFromNote('Правило rule-2 «Чай: <15→ 5 шт.»: отказ')).toEqual({
      threshold: 15,
      orderQty: 5,
    });
    expect(ruleParamsFromNote('Обычная операция без правила')).toBeNull();
  });
});

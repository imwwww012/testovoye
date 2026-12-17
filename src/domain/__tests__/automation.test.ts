import { describe, expect, it } from 'vitest';
import {
  PRIMARY_STORE_ID,
  addRule,
  advanceDay,
  removeRule,
  simulateDays,
  toggleRule,
  updateRule,
} from '../index';
import { buyOrThrow, makeStageState } from './helpers';

describe('Правила автоматизации', () => {
  it('на этапе ларька правила недоступны', () => {
    const state = makeStageState('kiosk');
    const res = addRule(state, {
      storeId: PRIMARY_STORE_ID,
      productId: 'bread',
      threshold: 10,
      orderQty: 5,
    });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('STAGE_LOCKED');
    expect(res.state).toBe(state);
  });

  it('срабатывает, когда остаток ниже порога: PURCHASE с origin=auto и ruleId', () => {
    let state = makeStageState('shop', { seed: 5 });
    const added = addRule(state, {
      storeId: PRIMARY_STORE_ID,
      productId: 'bread',
      threshold: 10,
      orderQty: 5,
    });
    expect(added.ok).toBe(true);
    const rule = added.data!.rule;
    expect(rule).toMatchObject({
      id: 'rule-1',
      storeId: PRIMARY_STORE_ID,
      productId: 'bread',
      threshold: 10,
      orderQty: 5,
      enabled: true,
    });
    state = added.state;
    const cashBefore = state.stores[0]!.cash;

    const day = advanceDay(state);
    expect(day.ok).toBe(true);
    expect(day.data!.autoPurchases).toBe(1);
    const autoOps = day.created.filter((o) => o.ruleId === rule.id);
    expect(autoOps).toHaveLength(1);
    const op = autoOps[0]!;
    expect(op.type).toBe('PURCHASE');
    expect(op.origin).toBe('auto');
    expect(op.ruleId).toBe('rule-1');
    expect(op.stockDeltas).toEqual({ bread: 5 });
    expect(op.cashDelta).toBe(-15_000);
    expect(op.storeId).toBe(PRIMARY_STORE_ID);
    expect(op.note).toContain('rule-1');
    const store = day.state.stores[0]!;
    expect(store.inventory.bread!.qty).toBe(5);
    // касса: -15 000 за автозакупку и -140 000 аренда+зарплата
    expect(store.cash).toBe(cashBefore - 15_000 - 140_000);
  });

  it('не срабатывает, когда остаток выше порога', () => {
    let state = makeStageState('shop', { seed: 5 });
    state = buyOrThrow(state, PRIMARY_STORE_ID, [{ productId: 'bread', qty: 100 }]);
    state = addRule(state, {
      storeId: PRIMARY_STORE_ID,
      productId: 'bread',
      threshold: 10,
      orderQty: 5,
    }).state;

    const day = advanceDay(state);
    expect(day.data!.autoPurchases).toBe(0);
    expect(day.created.some((o) => o.ruleId)).toBe(false);
    expect(day.created.some((o) => o.type === 'PURCHASE')).toBe(false);
    // покупатели купили часть, но остаток всё ещё выше порога
    expect(day.state.stores[0]!.inventory.bread!.qty).toBeGreaterThan(10);
  });

  it('если денег не хватило — PURCHASE_REJECTED с объяснением и ruleId, остатки не меняются', () => {
    let state = makeStageState('shop', { seed: 5, cash: 1_000 });
    state = addRule(state, {
      storeId: PRIMARY_STORE_ID,
      productId: 'bread',
      threshold: 10,
      orderQty: 5,
    }).state;

    const day = advanceDay(state);
    expect(day.data!.autoRejected).toBe(1);
    expect(day.data!.autoPurchases).toBe(0);
    const rejected = day.created.filter((o) => o.ruleId === 'rule-1');
    expect(rejected).toHaveLength(1);
    const op = rejected[0]!;
    expect(op.type).toBe('PURCHASE_REJECTED');
    expect(op.origin).toBe('auto');
    expect(op.ruleId).toBe('rule-1');
    expect(op.cashDelta).toBe(0);
    expect(op.stockDeltas).toEqual({});
    expect(op.cashBefore).toBe(1_000);
    expect(op.cashAfter).toBe(1_000);
    expect(op.note).toContain('Не хватает денег');
    expect(op.note).toContain('rule-1');
    // остаток не изменился (закупки не было), касса ушла в минус только на расходы
    expect(day.state.stores[0]!.inventory.bread!.qty).toBe(0);
    expect(day.state.stores[0]!.cash).toBe(1_000 - 140_000);
  });

  it('правило можно выключить, изменить, удалить; выключенное не срабатывает', () => {
    let state = makeStageState('shop', { seed: 5 });
    state = addRule(state, {
      storeId: PRIMARY_STORE_ID,
      productId: 'bread',
      threshold: 10,
      orderQty: 5,
    }).state;

    // выключаем
    state = toggleRule(state, 'rule-1').state;
    expect(state.automationRules[0]!.enabled).toBe(false);
    const offDay = advanceDay(state);
    expect(offDay.created.some((o) => o.ruleId === 'rule-1')).toBe(false);
    expect(offDay.data!.autoPurchases).toBe(0);
    state = offDay.state;

    // включаем и меняем параметры
    const updated = updateRule(state, 'rule-1', { enabled: true, threshold: 40, orderQty: 25 });
    expect(updated.ok).toBe(true);
    expect(updated.data!.rule).toMatchObject({ enabled: true, threshold: 40, orderQty: 25 });
    state = updated.state;
    const onDay = advanceDay(state);
    const autoOp = onDay.created.find((o) => o.ruleId === 'rule-1');
    expect(autoOp?.type).toBe('PURCHASE');
    expect(autoOp?.stockDeltas).toEqual({ bread: 25 });
    expect(onDay.data!.autoPurchases).toBe(1);
    state = onDay.state;

    // удаляем
    const removed = removeRule(state, 'rule-1');
    expect(removed.ok).toBe(true);
    expect(removed.state.automationRules).toHaveLength(0);
    expect(removeRule(removed.state, 'rule-1').code).toBe('RULE_NOT_FOUND');
  });

  it('валидирует параметры правила', () => {
    const state = makeStageState('shop');
    const base = { storeId: PRIMARY_STORE_ID, productId: 'bread', threshold: 10, orderQty: 5 };
    expect(addRule(state, { ...base, threshold: 0 }).code).toBe('INVALID_INPUT');
    expect(addRule(state, { ...base, threshold: 1.5 }).code).toBe('INVALID_INPUT');
    expect(addRule(state, { ...base, orderQty: 0 }).code).toBe('INVALID_INPUT');
    expect(addRule(state, { ...base, orderQty: 1000 }).code).toBe('INVALID_INPUT');
    expect(addRule(state, { ...base, productId: 'coffee' }).ok).toBe(true);
    expect(addRule(state, { ...base, productId: 'coffee', storeId: 'nope' }).code).toBe(
      'STORE_NOT_FOUND',
    );
    expect(updateRule(state, 'rule-404', { threshold: 5 }).code).toBe('RULE_NOT_FOUND');
  });

  it('при симуляции срабатывания правил получают origin=generated и ruleId', () => {
    let state = makeStageState('shop', { seed: 9, cash: 5_000_000 });
    state = addRule(state, {
      storeId: PRIMARY_STORE_ID,
      productId: 'bread',
      threshold: 20,
      orderQty: 30,
    }).state;
    const sim = simulateDays(state, 3);
    expect(sim.ok).toBe(true);
    const autoOps = sim.created.filter((o) => o.ruleId === 'rule-1');
    expect(autoOps.length).toBeGreaterThan(0);
    for (const op of autoOps) {
      expect(op.origin).toBe('generated');
      expect(['PURCHASE', 'PURCHASE_REJECTED']).toContain(op.type);
    }
    expect(sim.created.every((o) => o.origin === 'generated')).toBe(true);
  });
});

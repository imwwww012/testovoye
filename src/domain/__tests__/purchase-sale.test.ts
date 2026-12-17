import { describe, expect, it } from 'vitest';
import {
  PRIMARY_STORE_ID,
  STARTING_CAPITAL,
  computeNewAvgCost,
  maxAffordableOrder,
  purchase,
  sell,
  setStorePrice,
} from '../index';
import { buyOrThrow, makeState } from './helpers';

describe('Поставка (PURCHASE)', () => {
  it('увеличивает запас, уменьшает деньги и пишет корректную операцию', () => {
    const state = makeState();
    const res = purchase(state, {
      storeId: PRIMARY_STORE_ID,
      items: [{ productId: 'bread', qty: 20 }],
    });
    expect(res.ok).toBe(true);
    expect(res.code).toBe('OK');
    expect(res.created).toHaveLength(1);
    const op = res.created[0]!;
    expect(op.type).toBe('PURCHASE');
    expect(op.origin).toBe('manual');
    expect(op.seq).toBe(1);
    expect(op.day).toBe(0);
    expect(op.lines).toEqual([{ productId: 'bread', qty: 20, unitPrice: 3_000 }]);
    expect(op.cashDelta).toBe(-60_000);
    expect(op.cashBefore).toBe(STARTING_CAPITAL);
    expect(op.cashAfter).toBe(STARTING_CAPITAL - 60_000);
    expect(op.stockDeltas).toEqual({ bread: 20 });

    const store = res.state.stores[0]!;
    expect(store.cash).toBe(STARTING_CAPITAL - 60_000);
    expect(store.inventory.bread).toEqual({ qty: 20, avgCost: 3_000, price: 4_500 });
    expect(res.state.lastSeq).toBe(1);
    expect(res.state.operations).toHaveLength(1);
    // исходное состояние не мутировано
    expect(state.stores[0]!.cash).toBe(STARTING_CAPITAL);
    expect(state.stores[0]!.inventory.bread!.qty).toBe(0);
    expect(state.operations).toHaveLength(0);
  });

  it('пересчитывает среднюю себестоимость по методу средней цены', () => {
    expect(computeNewAvgCost(0, 0, 10, 3_000)).toBe(3_000);
    expect(computeNewAvgCost(10, 3_000, 10, 4_000)).toBe(3_500);
    expect(computeNewAvgCost(3, 100, 1, 101)).toBe(100); // округление до копейки
    expect(computeNewAvgCost(10, 3_000, 0, 5_000)).toBe(3_000);
  });

  it('отклоняется целиком при нехватке денег: остатки и деньги не меняются', () => {
    const state = makeState();
    // 120 × 90 ₽ = 10 800 ₽ > 10 000 ₽
    const res = purchase(state, {
      storeId: PRIMARY_STORE_ID,
      items: [{ productId: 'tea', qty: 120 }],
    });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('INSUFFICIENT_FUNDS');
    expect(res.message).toContain('Не хватает денег');
    expect(res.data).toMatchObject({ needed: 1_080_000, available: STARTING_CAPITAL, shortfall: 80_000 });
    const store = res.state.stores[0]!;
    expect(store.cash).toBe(STARTING_CAPITAL);
    expect(store.inventory.tea!.qty).toBe(0);
    expect(store.inventory.tea!.avgCost).toBe(0);
    expect(res.created).toHaveLength(1);
    const op = res.created[0]!;
    expect(op.type).toBe('PURCHASE_REJECTED');
    expect(op.cashDelta).toBe(0);
    expect(op.cashBefore).toBe(STARTING_CAPITAL);
    expect(op.cashAfter).toBe(STARTING_CAPITAL);
    expect(op.stockDeltas).toEqual({});
    expect(op.lines).toEqual([{ productId: 'tea', qty: 120, unitPrice: 9_000 }]);
    expect(res.state.operations).toHaveLength(1);
  });

  it('отклоняется при нехватке места (вместимость ларька 120 шт.)', () => {
    const state = makeState();
    const res = purchase(state, {
      storeId: PRIMARY_STORE_ID,
      items: [{ productId: 'bread', qty: 121 }],
    });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('CAPACITY_EXCEEDED');
    expect(res.state).toBe(state);
    expect(res.created).toHaveLength(0);
    expect(res.state.stores[0]!.cash).toBe(STARTING_CAPITAL);
  });

  it('нельзя купить товар, недоступный на этапе ларька', () => {
    const state = makeState();
    const res = purchase(state, {
      storeId: PRIMARY_STORE_ID,
      items: [{ productId: 'coffee', qty: 1 }],
    });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('PRODUCT_LOCKED');
    expect(res.state).toBe(state);
  });

  it('отклоняет некорректные заказы', () => {
    const state = makeState();
    expect(purchase(state, { storeId: PRIMARY_STORE_ID, items: [] }).code).toBe('INVALID_ORDER');
    expect(
      purchase(state, { storeId: PRIMARY_STORE_ID, items: [{ productId: 'bread', qty: 0 }] }).code,
    ).toBe('INVALID_ORDER');
    expect(
      purchase(state, { storeId: PRIMARY_STORE_ID, items: [{ productId: 'bread', qty: 1.5 }] }).code,
    ).toBe('INVALID_ORDER');
    expect(
      purchase(state, { storeId: PRIMARY_STORE_ID, items: [{ productId: 'unknown', qty: 1 }] }).code,
    ).toBe('PRODUCT_NOT_FOUND');
    expect(purchase(state, { storeId: 'nope', items: [{ productId: 'bread', qty: 1 }] }).code).toBe(
      'STORE_NOT_FOUND',
    );
    expect(
      purchase(state, {
        storeId: PRIMARY_STORE_ID,
        items: [
          { productId: 'bread', qty: 1 },
          { productId: 'bread', qty: 2 },
        ],
      }).code,
    ).toBe('INVALID_ORDER');
  });

  it('maxAffordableOrder подбирает максимум на доступную сумму и позволяет его купить', () => {
    const state = makeState();
    const order = [{ productId: 'tea', qty: 120 }];
    const max = maxAffordableOrder(state, PRIMARY_STORE_ID, order);
    expect(max.items).toEqual([{ productId: 'tea', qty: 111 }]); // 111 × 90 ₽ = 9 990 ₽
    expect(max.totalCost).toBe(999_000);
    const res = purchase(state, { storeId: PRIMARY_STORE_ID, items: max.items });
    expect(res.ok).toBe(true);
    expect(res.state.stores[0]!.cash).toBe(1_000);
    expect(res.state.stores[0]!.inventory.tea!.qty).toBe(111);
  });
});

describe('Продажа (SALE / MISSED_SALE)', () => {
  it('уменьшает запас, увеличивает деньги; себестоимость проданного — по средней цене', () => {
    let state = makeState();
    state = buyOrThrow(state, PRIMARY_STORE_ID, [{ productId: 'bread', qty: 20 }]);
    const cashBefore = state.stores[0]!.cash;
    const res = sell(state, { storeId: PRIMARY_STORE_ID, productId: 'bread', qty: 5 });
    expect(res.ok).toBe(true);
    expect(res.data).toEqual({ sold: 5, missed: 0, revenue: 22_500 });
    expect(res.created).toHaveLength(1);
    const op = res.created[0]!;
    expect(op.type).toBe('SALE');
    expect(op.origin).toBe('manual');
    expect(op.lines).toEqual([
      { productId: 'bread', qty: 5, unitPrice: 4_500, unitCost: 3_000 },
    ]);
    expect(op.cashDelta).toBe(22_500);
    expect(op.cashBefore).toBe(cashBefore);
    expect(op.cashAfter).toBe(cashBefore + 22_500);
    expect(op.stockDeltas).toEqual({ bread: -5 });
    const store = res.state.stores[0]!;
    expect(store.cash).toBe(cashBefore + 22_500);
    expect(store.inventory.bread).toEqual({ qty: 15, avgCost: 3_000, price: 4_500 });
  });

  it('продажа без остатка → MISSED_SALE, остатки и деньги не изменились', () => {
    const state = makeState();
    const before = structuredClone(state.stores);
    const res = sell(state, { storeId: PRIMARY_STORE_ID, productId: 'milk', qty: 3 });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('OUT_OF_STOCK');
    expect(res.created).toHaveLength(1);
    const op = res.created[0]!;
    expect(op.type).toBe('MISSED_SALE');
    expect(op.lines).toEqual([{ productId: 'milk', qty: 3, unitPrice: 8_000 }]);
    expect(op.cashDelta).toBe(0);
    expect(op.cashBefore).toBe(STARTING_CAPITAL);
    expect(op.cashAfter).toBe(STARTING_CAPITAL);
    expect(op.stockDeltas).toEqual({});
    expect(res.state.stores).toEqual(before);
    expect(res.state.player).toEqual(state.player);
    expect(res.state.operations).toHaveLength(1);
  });

  it('частичная продажа фиксирует и SALE, и MISSED_SALE', () => {
    let state = makeState();
    state = buyOrThrow(state, PRIMARY_STORE_ID, [{ productId: 'eggs', qty: 2 }]);
    const res = sell(state, { storeId: PRIMARY_STORE_ID, productId: 'eggs', qty: 5 });
    expect(res.ok).toBe(true);
    expect(res.data).toEqual({ sold: 2, missed: 3, revenue: 21_000 });
    expect(res.created.map((o) => o.type)).toEqual(['SALE', 'MISSED_SALE']);
    expect(res.state.stores[0]!.inventory.eggs).toEqual({ qty: 0, avgCost: 0, price: 10_500 });
  });

  it('изменение розничной цены влияет на выручку следующих продаж', () => {
    let state = makeState();
    state = buyOrThrow(state, PRIMARY_STORE_ID, [{ productId: 'bread', qty: 5 }]);
    const priced = setStorePrice(state, {
      storeId: PRIMARY_STORE_ID,
      productId: 'bread',
      price: 5_000,
    });
    expect(priced.ok).toBe(true);
    expect(priced.state.operations).toHaveLength(state.operations.length);
    const res = sell(priced.state, { storeId: PRIMARY_STORE_ID, productId: 'bread', qty: 1 });
    expect(res.data?.revenue).toBe(5_000);
    expect(res.created[0]!.lines[0]!.unitPrice).toBe(5_000);
  });
});

import { describe, expect, it } from 'vitest';
import {
  INITIAL_ADAPTATION_PARAMS,
  INITIAL_COEFFICIENT,
  PRIMARY_STORE_ID,
  advanceDay,
  createInitialAdaptation,
  resetAdaptation,
  updateAdaptationForDay,
} from '../index';
import { buyOrThrow, makeState } from './helpers';
import type { AdaptationState } from '../index';

function obs(sold: number, missed = 0) {
  return { bread: { sold, missed } };
}

describe('Адаптация спроса', () => {
  it('коэффициент меняется после накопления продаж по EMA', () => {
    const initial = createInitialAdaptation();
    expect(initial.params).toEqual(INITIAL_ADAPTATION_PARAMS);
    expect(initial.products.bread!.coefficient).toBe(INITIAL_COEFFICIENT);

    // базовый спрос хлеба 14: наблюдаемый 20 → ratio ≈ 1.4286
    const after = updateAdaptationForDay(initial, 1, obs(20, 0));
    const expectedEma =
      INITIAL_ADAPTATION_PARAMS.alpha * (20 / 14) +
      (1 - INITIAL_ADAPTATION_PARAMS.alpha) * INITIAL_COEFFICIENT;
    expect(after.products.bread!.coefficient).toBeCloseTo(expectedEma, 10);
    expect(after.products.bread!.coefficient).toBeGreaterThan(1);
    expect(after.products.bread!.history).toHaveLength(1);
    expect(after.products.bread!.history[0]).toMatchObject({
      day: 1,
      sold: 20,
      missed: 0,
      ratio: 20 / 14,
    });
    expect(after.products.bread!.totalSold).toBe(20);
    expect(after.lastUpdatedDay).toBe(1);
    // исходное состояние не мутировано
    expect(initial.products.bread!.coefficient).toBe(1);
    expect(initial.products.bread!.history).toHaveLength(0);
  });

  it('учитывает и продажи, и MISSED_SALE', () => {
    const initial = createInitialAdaptation();
    const after = updateAdaptationForDay(initial, 1, obs(6, 12));
    const ratio = (6 + 12) / 14;
    expect(after.products.bread!.history[0]!.ratio).toBeCloseTo(ratio, 10);
    expect(after.products.bread!.totalMissed).toBe(12);
    const alpha = INITIAL_ADAPTATION_PARAMS.alpha;
    expect(after.products.bread!.coefficient).toBeCloseTo(alpha * ratio + (1 - alpha), 10);
  });

  it('коэффициент остаётся в границах [0.5; 2.0] и история ограничена окном', () => {
    let state: AdaptationState = createInitialAdaptation();
    for (let day = 1; day <= 30; day += 1) {
      state = updateAdaptationForDay(state, day, obs(500, 0));
      expect(state.products.bread!.coefficient).toBeLessThanOrEqual(2);
      expect(state.products.bread!.coefficient).toBeGreaterThanOrEqual(0.5);
    }
    expect(state.products.bread!.coefficient).toBe(2);
    expect(state.products.bread!.history).toHaveLength(INITIAL_ADAPTATION_PARAMS.windowDays);
    expect(state.products.bread!.history.map((h) => h.day)).toEqual([24, 25, 26, 27, 28, 29, 30]);

    for (let day = 31; day <= 80; day += 1) {
      state = updateAdaptationForDay(state, day, obs(0, 0));
      expect(state.products.bread!.coefficient).toBeGreaterThanOrEqual(0.5);
      expect(state.products.bread!.coefficient).toBeLessThanOrEqual(2);
    }
    expect(state.products.bread!.coefficient).toBe(0.5);
  });

  it('ход дня обновляет коэффициент по фактическим продажам и упущенным продажам', () => {
    let state = makeState(7);
    state = buyOrThrow(state, PRIMARY_STORE_ID, [{ productId: 'bread', qty: 100 }]);
    // alpha=1 делает коэффициент равным наблюдаемому спросу / базовому
    state.adaptation.params.alpha = 1;
    const day = advanceDay(state);
    const sold = day.created
      .filter((o) => o.type === 'SALE' && o.lines[0]!.productId === 'bread')
      .reduce((sum, o) => sum + o.lines[0]!.qty, 0);
    const missed = day.created
      .filter((o) => o.type === 'MISSED_SALE' && o.lines[0]!.productId === 'bread')
      .reduce((sum, o) => sum + o.lines[0]!.qty, 0);
    expect(sold).toBeGreaterThan(0);
    const expected = Math.min(2, Math.max(0.5, (sold + missed) / 14));
    expect(day.state.adaptation.products.bread!.coefficient).toBeCloseTo(expected, 10);
    expect(day.state.adaptation.products.bread!.lastSold).toBe(sold);
    expect(day.state.adaptation.lastUpdatedDay).toBe(1);
    // операции, созданные до обновления, не изменились
    expect(day.state.operations.slice(0, state.operations.length)).toEqual(state.operations);
  });

  it('адаптация влияет только на будущие дни и не меняет проведённые операции', () => {
    let state = makeState(21);
    state = buyOrThrow(state, PRIMARY_STORE_ID, [
      { productId: 'bread', qty: 60 },
      { productId: 'milk', qty: 30 },
    ]);
    const day1 = advanceDay(state);
    const opsAfterDay1 = day1.state.operations;
    // резко поднимаем коэффициент — прошлые операции должны остаться прежними
    const boosted: typeof state = {
      ...day1.state,
      adaptation: {
        ...day1.state.adaptation,
        products: {
          ...day1.state.adaptation.products,
          bread: { ...day1.state.adaptation.products.bread!, coefficient: 2 },
        },
      },
    };
    const day2 = advanceDay(boosted);
    expect(day2.state.operations.slice(0, opsAfterDay1.length)).toEqual(opsAfterDay1);
    const day2Sales = day2.created
      .filter((o) => o.type === 'SALE' && o.lines[0]!.productId === 'bread')
      .reduce((sum, o) => sum + o.lines[0]!.qty, 0);
    // при коэффициенте 2 продаж хлеба в среднем заметно больше базовых 14
    expect(day2Sales).toBeGreaterThan(14);
  });

  it('сброс возвращает начальные коэффициенты и параметры и не трогает журнал и деньги', () => {
    let state = makeState(7);
    state = buyOrThrow(state, PRIMARY_STORE_ID, [{ productId: 'bread', qty: 60 }]);
    for (let i = 0; i < 5; i += 1) state = advanceDay(state).state;
    state = {
      ...state,
      adaptation: {
        ...state.adaptation,
        params: { ...state.adaptation.params, alpha: 0.8, windowDays: 3 },
        products: {
          ...state.adaptation.products,
          bread: { ...state.adaptation.products.bread!, coefficient: 1.7, ema: 1.7 },
        },
      },
    };
    expect(state.adaptation.products.bread!.coefficient).not.toBe(1);

    const before = state;
    const reset = resetAdaptation(state);
    expect(reset.operations).toBe(before.operations);
    expect(reset.stores).toBe(before.stores);
    expect(reset.player).toBe(before.player);
    expect(reset.day).toBe(before.day);
    expect(reset.adaptation.params).toEqual(INITIAL_ADAPTATION_PARAMS);
    for (const product of Object.values(reset.adaptation.products)) {
      expect(product.coefficient).toBe(1);
      expect(product.ema).toBe(1);
      expect(product.history).toEqual([]);
      expect(product.totalSold).toBe(0);
      expect(product.totalMissed).toBe(0);
    }
    // журнал и деньги совпадают до копейки
    expect(reset.operations).toEqual(before.operations);
    expect(reset.stores.map((s) => s.cash)).toEqual(before.stores.map((s) => s.cash));
  });
});

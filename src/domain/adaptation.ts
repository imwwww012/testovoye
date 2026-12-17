import {
  INITIAL_COEFFICIENT,
  PRODUCTS_BY_ID,
  createInitialAdaptation,
} from './config';
import type {
  AdaptationProductState,
  AdaptationState,
  GameState,
} from './types';

export interface DailyProductObservation {
  sold: number;
  missed: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Обновляет коэффициенты адаптации по итогам дня.
 * Сигнал: (продажи + упущенные продажи) / базовый спрос.
 * EMA: ema' = alpha * ratio + (1 - alpha) * ema, с ограничением [min; max].
 * Прошлые операции не изменяются — обновление влияет только на будущие дни.
 */
export function updateAdaptationForDay(
  adaptation: AdaptationState,
  day: number,
  observations: Record<string, DailyProductObservation>,
): AdaptationState {
  const { alpha, windowDays, min, max } = adaptation.params;
  const products: Record<string, AdaptationProductState> = { ...adaptation.products };
  let changed = false;

  for (const [productId, observation] of Object.entries(observations)) {
    const product = PRODUCTS_BY_ID[productId];
    const prev = products[productId];
    if (!product || !prev) continue;
    changed = true;

    const base = product.baseDemandPerDay;
    const observed = observation.sold + observation.missed;
    const ratio = base > 0 ? observed / base : 1;
    const nextEma = clamp(alpha * ratio + (1 - alpha) * prev.ema, min, max);
    const coefficient = nextEma;
    const history = [
      ...prev.history,
      {
        day,
        sold: observation.sold,
        missed: observation.missed,
        ratio,
        ema: nextEma,
        coefficient,
      },
    ].slice(-windowDays);

    products[productId] = {
      ...prev,
      coefficient,
      ema: nextEma,
      history,
      totalSold: prev.totalSold + observation.sold,
      totalMissed: prev.totalMissed + observation.missed,
      lastSold: observation.sold,
      lastMissed: observation.missed,
      lastUpdatedDay: day,
    };
  }

  if (!changed) return adaptation;
  return { ...adaptation, products, lastUpdatedDay: day };
}

/** Сброс адаптации: коэффициенты и данные возвращаются к начальным. Журнал и деньги не трогаются. */
export function resetAdaptation(state: GameState): GameState {
  return {
    ...state,
    adaptation: createInitialAdaptation(),
  };
}

/** Суммарные продажи и упущенные продажи за окно, по которым видно влияние на коэффициент. */
export function adaptationWindowSummary(productState: AdaptationProductState): {
  sold: number;
  missed: number;
  days: number;
} {
  let sold = 0;
  let missed = 0;
  for (const record of productState.history) {
    sold += record.sold;
    missed += record.missed;
  }
  return { sold, missed, days: productState.history.length };
}

export function initialCoefficient(): number {
  return INITIAL_COEFFICIENT;
}

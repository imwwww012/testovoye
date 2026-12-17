import {
  INITIAL_COEFFICIENT,
  adaptationWindowSummary,
  type AdaptationProductState,
  type AdaptationState,
  type Product,
} from '../domain';

/** Строка таблицы адаптации по одному товару. */
export interface AdaptationRow {
  product: Product;
  state: AdaptationProductState;
  coefficient: number;
  /** Начальный коэффициент (1.0), от него считается «было → стало». */
  initialCoefficient: number;
  delta: number;
  windowSold: number;
  windowMissed: number;
  windowDays: number;
  lastSold: number;
  lastMissed: number;
  lastUpdatedDay: number;
  /** Были ли наблюдения (история не пуста). */
  hasData: boolean;
}

export interface AdaptationSummary {
  total: number;
  withData: number;
  raised: number;
  lowered: number;
  unchanged: number;
  windowSold: number;
  windowMissed: number;
}

const EPSILON = 1e-9;

function emptyProductState(): AdaptationProductState {
  return {
    coefficient: INITIAL_COEFFICIENT,
    ema: INITIAL_COEFFICIENT,
    history: [],
    totalSold: 0,
    totalMissed: 0,
    lastSold: 0,
    lastMissed: 0,
    lastUpdatedDay: 0,
  };
}

/** Собирает строки адаптации для товаров, доступных на текущем этапе. */
export function buildAdaptationRows(
  adaptation: AdaptationState,
  products: readonly Product[],
): AdaptationRow[] {
  return products.map((product) => {
    const state = adaptation.products[product.id] ?? emptyProductState();
    const window = adaptationWindowSummary(state);
    return {
      product,
      state,
      coefficient: state.coefficient,
      initialCoefficient: INITIAL_COEFFICIENT,
      delta: state.coefficient - INITIAL_COEFFICIENT,
      windowSold: window.sold,
      windowMissed: window.missed,
      windowDays: window.days,
      lastSold: state.lastSold,
      lastMissed: state.lastMissed,
      lastUpdatedDay: state.lastUpdatedDay,
      hasData: window.days > 0,
    };
  });
}

/** Сводка по коэффициентам: сколько выросло, снизилось и осталось на 1.0. */
export function summarizeAdaptation(rows: readonly AdaptationRow[]): AdaptationSummary {
  const summary: AdaptationSummary = {
    total: rows.length,
    withData: 0,
    raised: 0,
    lowered: 0,
    unchanged: 0,
    windowSold: 0,
    windowMissed: 0,
  };

  for (const row of rows) {
    if (row.hasData) summary.withData += 1;
    if (row.delta > EPSILON) summary.raised += 1;
    else if (row.delta < -EPSILON) summary.lowered += 1;
    else summary.unchanged += 1;
    summary.windowSold += row.windowSold;
    summary.windowMissed += row.windowMissed;
  }

  return summary;
}

/** Коэффициент с двумя знаками: 1.234 → «1,23». */
export function formatCoefficient(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return value.toFixed(2).replace('.', ',');
}

/** Изменение относительно 1.0 в процентах: 1.23 → «+23%», 0.8 → «−20%». */
export function formatCoefficientDelta(delta: number): string {
  if (!Number.isFinite(delta)) return '—';
  const percent = Math.round(delta * 100);
  if (percent === 0) return '0%';
  return `${percent > 0 ? '+' : '−'}${Math.abs(percent)}%`;
}

/** Направление изменения коэффициента для цвета интерфейса. */
export function coefficientDirection(row: AdaptationRow): 'up' | 'down' | 'flat' {
  if (row.delta > EPSILON) return 'up';
  if (row.delta < -EPSILON) return 'down';
  return 'flat';
}

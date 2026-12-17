import { describe, expect, it } from 'vitest';
import {
  PRODUCTS_BY_ID,
  createInitialAdaptation,
  getAvailableProducts,
  updateAdaptationForDay,
  type AdaptationState,
} from '../../domain';
import {
  buildAdaptationRows,
  coefficientDirection,
  formatCoefficient,
  formatCoefficientDelta,
  summarizeAdaptation,
} from '../adaptation';

function adaptationWithSignals(): AdaptationState {
  let adaptation = createInitialAdaptation();
  adaptation = updateAdaptationForDay(adaptation, 1, {
    bread: { sold: 20, missed: 0 },
    milk: { sold: 0, missed: 0 },
  });
  for (let day = 2; day <= 12; day += 1) {
    adaptation = updateAdaptationForDay(adaptation, day, {
      milk: { sold: 0, missed: 0 },
    });
  }
  return adaptation;
}

describe('Данные вкладки «Адаптация»', () => {
  it('строит строки только для доступных товаров и считает «за окно»', () => {
    const adaptation = adaptationWithSignals();
    const rows = buildAdaptationRows(adaptation, getAvailableProducts('kiosk'));

    expect(rows.map((row) => row.product.id)).toEqual(['bread', 'milk', 'eggs', 'tea']);

    const bread = rows.find((row) => row.product.id === 'bread')!;
    expect(bread.hasData).toBe(true);
    expect(bread.coefficient).toBeGreaterThan(1);
    expect(bread.windowSold).toBe(20);
    expect(bread.windowMissed).toBe(0);
    expect(bread.windowDays).toBe(1);
    expect(bread.lastSold).toBe(20);
    expect(bread.lastUpdatedDay).toBe(1);
    expect(bread.initialCoefficient).toBe(1);
    expect(bread.delta).toBeCloseTo(bread.coefficient - 1, 10);

    const milk = rows.find((row) => row.product.id === 'milk')!;
    expect(milk.hasData).toBe(true);
    expect(milk.coefficient).toBeCloseTo(0.5, 10);
    expect(milk.windowDays).toBe(7);
    expect(milk.windowSold + milk.windowMissed).toBe(0);

    const eggs = rows.find((row) => row.product.id === 'eggs')!;
    expect(eggs.hasData).toBe(false);
    expect(eggs.coefficient).toBe(1);
    expect(eggs.windowDays).toBe(0);
    expect(eggs.lastUpdatedDay).toBe(0);
  });

  it('сводка считает рост, снижение и товары без данных', () => {
    const rows = buildAdaptationRows(adaptationWithSignals(), getAvailableProducts('kiosk'));
    const summary = summarizeAdaptation(rows);
    expect(summary.total).toBe(4);
    expect(summary.withData).toBe(2);
    expect(summary.raised).toBe(1);
    expect(summary.lowered).toBe(1);
    expect(summary.unchanged).toBe(2);
    expect(summary.windowSold).toBe(20);
    expect(summary.windowMissed).toBe(0);
  });

  it('для отсутствующего состояния товара подставляет начальный коэффициент', () => {
    const adaptation = createInitialAdaptation();
    delete adaptation.products.eggs;
    const [row] = buildAdaptationRows(adaptation, [PRODUCTS_BY_ID.eggs!]);
    expect(row).toMatchObject({
      coefficient: 1,
      initialCoefficient: 1,
      hasData: false,
      windowDays: 0,
      lastUpdatedDay: 0,
    });
    expect(row!.state.history).toEqual([]);
  });

  it('определяет направление коэффициента', () => {
    const rows = buildAdaptationRows(adaptationWithSignals(), getAvailableProducts('kiosk'));
    const byId = new Map(rows.map((row) => [row.product.id, row]));
    expect(coefficientDirection(byId.get('bread')!)).toBe('up');
    expect(coefficientDirection(byId.get('milk')!)).toBe('down');
    expect(coefficientDirection(byId.get('eggs')!)).toBe('flat');
  });

  it('форматирует коэффициент и изменение в процентах', () => {
    expect(formatCoefficient(1.234)).toBe('1,23');
    expect(formatCoefficient(0.5)).toBe('0,50');
    expect(formatCoefficient(Number.NaN)).toBe('—');

    expect(formatCoefficientDelta(0.234)).toBe('+23%');
    expect(formatCoefficientDelta(-0.2)).toBe('−20%');
    expect(formatCoefficientDelta(0.004)).toBe('0%');
    expect(formatCoefficientDelta(-0.004)).toBe('0%');
    expect(formatCoefficientDelta(Number.NaN)).toBe('—');
  });
});

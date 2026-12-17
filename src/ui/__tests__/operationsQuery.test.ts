import { describe, expect, it } from 'vitest';
import {
  PRIMARY_STORE_ID,
  advanceDay,
  createInitialState,
  purchase,
  sell,
} from '../../domain';
import type { Operation } from '../../domain';
import {
  buildOperationDetails,
  filterOperations,
  paginate,
} from '../operationsQuery';

function buildOperations(): Operation[] {
  const initial = createInitialState(777);
  const bought = purchase(initial, {
    storeId: PRIMARY_STORE_ID,
    items: [
      { productId: 'bread', qty: 20 },
      { productId: 'milk', qty: 10 },
    ],
  });
  const sold = sell(bought.state, {
    storeId: PRIMARY_STORE_ID,
    productId: 'bread',
    qty: 5,
  });
  const day = advanceDay(sold.state, { origin: 'auto' });
  return day.state.operations;
}

describe('Журнал: фильтры, сортировка и пагинация', () => {
  it('фильтрует по типу, магазину, товару, дню и происхождению', () => {
    const operations = buildOperations();

    const purchases = filterOperations(operations, { type: 'PURCHASE' });
    expect(purchases.length).toBeGreaterThan(0);
    expect(purchases.every((operation) => operation.type === 'PURCHASE')).toBe(true);

    const milk = filterOperations(operations, { productId: 'milk' });
    expect(milk.length).toBeGreaterThan(0);
    expect(
      milk.every(
        (operation) =>
          operation.lines.some((line) => line.productId === 'milk') ||
          Object.prototype.hasOwnProperty.call(operation.stockDeltas, 'milk'),
      ),
    ).toBe(true);

    const dayOne = filterOperations(operations, { fromDay: 1 });
    expect(dayOne.every((operation) => operation.day >= 1)).toBe(true);

    const manual = filterOperations(operations, { origin: 'manual' });
    expect(manual.length).toBeGreaterThan(0);
    expect(manual.every((operation) => operation.origin === 'manual')).toBe(true);

    expect(filterOperations(operations, { storeId: 'unknown-store' })).toEqual([]);
    expect(filterOperations(operations, { type: 'WITHDRAWAL' })).toEqual([]);
  });

  it('ищет по названию товара, примечанию и типу, не меняя исходный массив', () => {
    const operations = buildOperations();
    const originalOrder = operations.map((operation) => operation.seq);

    const bread = filterOperations(operations, { search: 'хлеб' });
    expect(bread.length).toBeGreaterThan(0);
    expect(
      bread.every(
        (operation) =>
          operation.lines.some((line) => line.productId === 'bread') ||
          Object.prototype.hasOwnProperty.call(operation.stockDeltas, 'bread'),
      ),
    ).toBe(true);

    const expense = filterOperations(operations, { search: 'Аренда' });
    expect(expense.length).toBeGreaterThan(0);
    expect(expense.every((operation) => operation.type === 'EXPENSE')).toBe(true);

    expect(filterOperations(operations, { search: 'нет такого товара' })).toEqual([]);
    expect(operations.map((operation) => operation.seq)).toEqual(originalOrder);
  });

  it('сортирует по seq, дню и изменению кассы в обе стороны', () => {
    const operations = buildOperations();

    const bySeqAsc = filterOperations(operations, { sortKey: 'seq', sortDir: 'asc' });
    for (let index = 1; index < bySeqAsc.length; index += 1) {
      expect(bySeqAsc[index - 1].seq).toBeLessThanOrEqual(bySeqAsc[index].seq);
    }

    const bySeqDesc = filterOperations(operations, { sortKey: 'seq', sortDir: 'desc' });
    expect(bySeqDesc[0].seq).toBe(Math.max(...operations.map((operation) => operation.seq)));

    const byCashAsc = filterOperations(operations, { sortKey: 'cashDelta', sortDir: 'asc' });
    for (let index = 1; index < byCashAsc.length; index += 1) {
      expect(byCashAsc[index - 1].cashDelta).toBeLessThanOrEqual(byCashAsc[index].cashDelta);
    }

    const byDayDesc = filterOperations(operations, { sortKey: 'day', sortDir: 'desc' });
    expect(byDayDesc[0].day).toBe(Math.max(...operations.map((operation) => operation.day)));
  });
});

describe('Пагинация', () => {
  const items = Array.from({ length: 53 }, (_, index) => index + 1);

  it('делит список на страницы и сообщает границы', () => {
    const first = paginate(items, 1, 25);
    expect(first).toMatchObject({
      page: 1,
      pageCount: 3,
      pageSize: 25,
      total: 53,
      from: 1,
      to: 25,
    });
    expect(first.items).toHaveLength(25);

    const last = paginate(items, 3, 25);
    expect(last).toMatchObject({ page: 3, from: 51, to: 53 });
    expect(last.items).toEqual([51, 52, 53]);
  });

  it('безопасно ограничивает номер страницы и размер', () => {
    expect(paginate(items, 99, 25).page).toBe(3);
    expect(paginate(items, -5, 25).page).toBe(1);
    expect(paginate(items, 1, 0).pageSize).toBe(1);

    const empty = paginate([], 10, 25);
    expect(empty).toMatchObject({ page: 1, pageCount: 1, total: 0, from: 0, to: 0 });
    expect(empty.items).toEqual([]);
  });
});

describe('Детали операции: остатки до/после', () => {
  it('восстанавливает остатки по журналу для поставки и продажи', () => {
    const operations = buildOperations();
    const details = buildOperationDetails(operations);

    const purchaseOperation = operations.find((operation) => operation.type === 'PURCHASE');
    expect(purchaseOperation).toBeDefined();
    const purchaseDetail = details.get(purchaseOperation!.seq);
    expect(purchaseDetail).toBeDefined();
    expect(purchaseDetail!.stocks.find((movement) => movement.productId === 'bread')).toMatchObject({
      before: 0,
      after: 20,
      delta: 20,
    });
    expect(purchaseDetail!.stocks.find((movement) => movement.productId === 'milk')).toMatchObject({
      before: 0,
      after: 10,
      delta: 10,
    });

    const manualSale = operations.find(
      (operation) => operation.type === 'SALE' && operation.origin === 'manual',
    );
    expect(manualSale).toBeDefined();
    const saleDetail = details.get(manualSale!.seq);
    expect(saleDetail!.stocks).toEqual([
      { productId: 'bread', before: 20, after: 15, delta: -5 },
    ]);
  });

  it('для расходов без движения товара список остатков пуст', () => {
    const operations = buildOperations();
    const details = buildOperationDetails(operations);
    const expense = operations.find((operation) => operation.type === 'EXPENSE');
    expect(expense).toBeDefined();
    expect(details.get(expense!.seq)!.stocks).toEqual([]);
  });
});

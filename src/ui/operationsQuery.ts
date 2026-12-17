import { PRODUCTS_BY_ID } from '../domain';
import type { Operation, OperationOrigin, OperationType } from '../domain';
import { OPERATION_TYPE_LABELS } from './labels';

export type OperationSortKey = 'seq' | 'day' | 'cashDelta';
export type SortDirection = 'asc' | 'desc';

export interface OperationFilters {
  search?: string;
  type?: OperationType | 'all';
  storeId?: string | 'all';
  productId?: string | 'all';
  origin?: OperationOrigin | 'all';
  fromDay?: number | null;
  toDay?: number | null;
  sortKey?: OperationSortKey;
  sortDir?: SortDirection;
}

function searchableText(operation: Operation): string {
  const productNames = operation.lines
    .map((line) => PRODUCTS_BY_ID[line.productId]?.name ?? line.productId)
    .join(' ');
  return [
    operation.id,
    operation.note,
    operation.ruleId ?? '',
    operation.storeId,
    OPERATION_TYPE_LABELS[operation.type],
    operation.type,
    productNames,
    Object.keys(operation.stockDeltas).join(' '),
  ]
    .join(' ')
    .toLowerCase();
}

function containsProduct(operation: Operation, productId: string): boolean {
  return (
    operation.lines.some((line) => line.productId === productId) ||
    Object.prototype.hasOwnProperty.call(operation.stockDeltas, productId)
  );
}

/** Поиск, фильтрация и сортировка журнала. Возвращает новый массив. */
export function filterOperations(
  operations: readonly Operation[],
  filters: OperationFilters = {},
): Operation[] {
  const search = filters.search?.trim().toLowerCase() ?? '';
  const type = filters.type ?? 'all';
  const storeId = filters.storeId ?? 'all';
  const productId = filters.productId ?? 'all';
  const origin = filters.origin ?? 'all';
  const fromDay = filters.fromDay ?? null;
  const toDay = filters.toDay ?? null;

  const filtered = operations.filter((operation) => {
    if (type !== 'all' && operation.type !== type) return false;
    if (storeId !== 'all' && operation.storeId !== storeId) return false;
    if (origin !== 'all' && operation.origin !== origin) return false;
    if (productId !== 'all' && !containsProduct(operation, productId)) return false;
    if (fromDay !== null && operation.day < fromDay) return false;
    if (toDay !== null && operation.day > toDay) return false;
    if (search && !searchableText(operation).includes(search)) return false;
    return true;
  });

  const sortKey = filters.sortKey ?? 'seq';
  const direction = filters.sortDir ?? 'desc';
  const sign = direction === 'asc' ? 1 : -1;

  return filtered.sort((a, b) => {
    const left = a[sortKey];
    const right = b[sortKey];
    if (left !== right) return (left < right ? -1 : 1) * sign;
    return a.seq - b.seq;
  });
}

export interface PageResult<T> {
  items: T[];
  page: number;
  pageCount: number;
  pageSize: number;
  total: number;
  from: number;
  to: number;
}

/** Пагинация с безопасным номером страницы (пустой список → страница 1 из 1). */
export function paginate<T>(items: readonly T[], page: number, pageSize: number): PageResult<T> {
  const safeSize = Math.max(1, Math.trunc(pageSize) || 1);
  const total = items.length;
  const pageCount = Math.max(1, Math.ceil(total / safeSize));
  const safePage = Math.min(Math.max(1, Math.trunc(page) || 1), pageCount);
  const start = (safePage - 1) * safeSize;
  const end = Math.min(start + safeSize, total);
  return {
    items: items.slice(start, end),
    page: safePage,
    pageCount,
    pageSize: safeSize,
    total,
    from: total === 0 ? 0 : start + 1,
    to: end,
  };
}

export interface StockMovementDetail {
  productId: string;
  before: number;
  after: number;
  delta: number;
}

export interface OperationDetail {
  seq: number;
  cashBefore: number;
  cashAfter: number;
  stocks: StockMovementDetail[];
}

/**
 * Пересчитывает остатки по журналу и запоминает «до/после» для каждой операции.
 * Нужен для раскрытия строки журнала; деньги «до/после» уже хранятся в операции.
 */
export function buildOperationDetails(
  operations: readonly Operation[],
): Map<number, OperationDetail> {
  const sorted = [...operations].sort((a, b) => a.seq - b.seq);
  const stock = new Map<string, number>();
  const details = new Map<number, OperationDetail>();

  for (const operation of sorted) {
    const stocks: StockMovementDetail[] = [];
    for (const [productId, delta] of Object.entries(operation.stockDeltas)) {
      if (delta === 0) continue;
      const key = `${operation.storeId}:${productId}`;
      const before = stock.get(key) ?? 0;
      const after = Math.max(0, before + delta);
      stock.set(key, after);
      stocks.push({ productId, before, after, delta });
    }
    details.set(operation.seq, {
      seq: operation.seq,
      cashBefore: operation.cashBefore,
      cashAfter: operation.cashAfter,
      stocks,
    });
  }

  return details;
}

import {
  EXPENSE_KINDS,
  PRIMARY_STORE_ID,
  STARTING_CAPITAL,
  STAGES,
  stageIndex,
} from './config';
import { computeNewAvgCost } from './inventory';
import type {
  ExpenseKind,
  GameState,
  Operation,
  Stage,
  Store,
} from './types';

export interface LedgerMetrics {
  revenue: number;
  cogs: number;
  purchases: number;
  /** Расходы кроме opening-переводов: аренда, зарплата, расширение, прочее. */
  operatingExpenses: number;
  expensesByKind: Record<ExpenseKind, number>;
  withdrawals: number;
  salesUnits: number;
  missedUnits: number;
  operationCount: number;
}

export function createEmptyMetrics(): LedgerMetrics {
  return {
    revenue: 0,
    cogs: 0,
    purchases: 0,
    operatingExpenses: 0,
    expensesByKind: {
      rent: 0,
      salary: 0,
      expansion: 0,
      opening: 0,
      other: 0,
    },
    withdrawals: 0,
    salesUnits: 0,
    missedUnits: 0,
    operationCount: 0,
  };
}

export interface ReplayInventoryItem {
  qty: number;
  avgCost: number;
}

export interface ReplayStore {
  id: string;
  stage?: Stage;
  cash: number;
  inventory: Record<string, ReplayInventoryItem>;
}

export interface ReplayResult {
  stores: Record<string, ReplayStore>;
  cashWithdrawn: number;
  metrics: LedgerMetrics;
}

export interface ReportFilter {
  fromDay?: number;
  toDay?: number;
  storeId?: string;
}

export interface ReplayOptions {
  /** Начальная касса магазинов (для сверки). */
  initialCash?: Record<string, number>;
  /** Учитывать в метриках только операции, подходящие под фильтр. */
  filter?: ReportFilter;
}

function matchesFilter(op: Operation, filter?: ReportFilter): boolean {
  if (!filter) return true;
  if (filter.fromDay !== undefined && op.day < filter.fromDay) return false;
  if (filter.toDay !== undefined && op.day > filter.toDay) return false;
  if (filter.storeId !== undefined && op.storeId !== filter.storeId) return false;
  return true;
}

function getReplayStore(stores: Record<string, ReplayStore>, storeId: string): ReplayStore {
  let store = stores[storeId];
  if (!store) {
    store = { id: storeId, cash: 0, inventory: {} };
    stores[storeId] = store;
  }
  return store;
}

function getReplayItem(
  store: ReplayStore,
  productId: string,
): ReplayInventoryItem {
  let item = store.inventory[productId];
  if (!item) {
    item = { qty: 0, avgCost: 0 };
    store.inventory[productId] = item;
  }
  return item;
}

/**
 * Пересчитывает деньги, остатки, среднюю себестоимость и метрики
 * исключительно по журналу операций.
 */
export function replayLedger(operations: readonly Operation[], options: ReplayOptions = {}): ReplayResult {
  const stores: Record<string, ReplayStore> = {};
  if (options.initialCash) {
    for (const [storeId, cash] of Object.entries(options.initialCash)) {
      getReplayStore(stores, storeId).cash = cash;
    }
  }
  const metrics = createEmptyMetrics();
  let cashWithdrawn = 0;

  for (const op of operations) {
    const store = getReplayStore(stores, op.storeId);
    store.cash += op.cashDelta;

    if (op.type === 'WITHDRAWAL') {
      cashWithdrawn += -op.cashDelta;
    }

    if (op.type === 'SALE') {
      for (const line of op.lines) {
        const item = getReplayItem(store, line.productId);
        const cost = line.unitCost ?? item.avgCost;
        if (matchesFilter(op, options.filter)) {
          metrics.cogs += line.qty * cost;
          metrics.salesUnits += line.qty;
        }
      }
    }

    for (const [productId, delta] of Object.entries(op.stockDeltas)) {
      const item = getReplayItem(store, productId);
      const beforeQty = item.qty;
      if (op.type === 'PURCHASE' && delta > 0) {
        const line = op.lines.find((l) => l.productId === productId);
        const unitCost = line?.unitPrice ?? 0;
        item.avgCost = computeNewAvgCost(beforeQty, item.avgCost, delta, unitCost);
      }
      item.qty = beforeQty + delta;
      if (item.qty <= 0) {
        item.qty = Math.max(0, item.qty);
        item.avgCost = 0;
      }
    }

    if (op.fundedStore) {
      const created = getReplayStore(stores, op.fundedStore.storeId);
      created.cash += op.fundedStore.cash;
      created.stage = op.fundedStore.stage;
    }

    if (matchesFilter(op, options.filter)) {
      metrics.operationCount += 1;
      switch (op.type) {
        case 'PURCHASE':
          metrics.purchases += -op.cashDelta;
          break;
        case 'SALE':
          metrics.revenue += op.cashDelta;
          break;
        case 'EXPENSE': {
          const kind: ExpenseKind = op.expenseKind ?? 'other';
          const amount = -op.cashDelta;
          metrics.expensesByKind[kind] += amount;
          if (kind !== 'opening') metrics.operatingExpenses += amount;
          break;
        }
        case 'WITHDRAWAL':
          metrics.withdrawals += -op.cashDelta;
          break;
        case 'MISSED_SALE':
          for (const line of op.lines) metrics.missedUnits += line.qty;
          break;
        case 'PURCHASE_REJECTED':
          break;
      }
    }
  }

  return { stores, cashWithdrawn, metrics };
}

export interface ReportResult extends LedgerMetrics {
  /** Итог периода = выручка − себестоимость проданного − операционные расходы. */
  result: number;
  /** Денежный итог = выручка − закупки − операционные расходы (без учёта остатка на складе). */
  cashProfit: number;
}

/** Отчёт за период (дни включительно), считается по журналу. */
export function computeReport(
  operations: readonly Operation[],
  filter: ReportFilter = {},
): ReportResult {
  const { metrics } = replayLedger(operations, { filter });
  return {
    ...metrics,
    result: metrics.revenue - metrics.cogs - metrics.operatingExpenses,
    cashProfit: metrics.revenue - metrics.purchases - metrics.operatingExpenses,
  };
}

export interface ReconcileIssue {
  kind: 'cash' | 'stock' | 'avgCost' | 'withdrawn' | 'store' | 'journal';
  storeId?: string;
  productId?: string;
  expected?: number;
  actual?: number;
  message: string;
}

export interface ReconcileStoreState {
  id: string;
  cash: number;
  inventory: Record<string, { qty: number; avgCost: number }>;
}

export interface ReconciliationResult {
  ok: boolean;
  issues: ReconcileIssue[];
  checkedOperations: number;
  expectedLastSeq: number;
  actualLastSeq: number;
  expected: {
    stores: ReconcileStoreState[];
    cashWithdrawn: number;
    totalCash: number;
    inventoryValue: number;
  };
  actual: {
    stores: ReconcileStoreState[];
    cashWithdrawn: number;
    totalCash: number;
    inventoryValue: number;
  };
}

/** Сверка: пересчёт денег, остатков и изъятого по журналу и сравнение со снимком. */
export function reconcile(state: GameState): ReconciliationResult {
  const { stores: replayStores, cashWithdrawn } = replayLedger(state.operations, {
    initialCash: { [PRIMARY_STORE_ID]: STARTING_CAPITAL },
  });
  const issues: ReconcileIssue[] = [];

  // Полнота и целостность последовательности seq.
  let prevSeq = 0;
  const missingRanges: string[] = [];
  let actualLastSeq = 0;
  for (const op of state.operations) {
    if (op.seq <= prevSeq) {
      issues.push({
        kind: 'journal',
        message: `Нарушен порядок журнала: операция #${op.seq} идёт после #${prevSeq}`,
        expected: prevSeq + 1,
        actual: op.seq,
      });
    } else if (op.seq !== prevSeq + 1) {
      const first = prevSeq + 1;
      const last = op.seq - 1;
      missingRanges.push(first === last ? `#${first}` : `#${first}–#${last}`);
    }
    prevSeq = Math.max(prevSeq, op.seq);
    actualLastSeq = Math.max(actualLastSeq, op.seq);
  }
  if (missingRanges.length > 0) {
    issues.push({
      kind: 'journal',
      message: `Журнал неполный: пропущены операции ${missingRanges.join(', ')}`,
      expected: state.lastSeq,
      actual: actualLastSeq,
    });
  }
  if (state.lastSeq > actualLastSeq) {
    issues.push({
      kind: 'journal',
      message: `Журнал неполный: снимок ожидает операцию #${state.lastSeq}, в журнале только #${actualLastSeq}`,
      expected: state.lastSeq,
      actual: actualLastSeq,
    });
  } else if (state.lastSeq < actualLastSeq) {
    issues.push({
      kind: 'journal',
      message: `В журнале есть операции новее снимка: #${actualLastSeq} при lastSeq=${state.lastSeq}`,
      expected: state.lastSeq,
      actual: actualLastSeq,
    });
  }

  const expectedStores: ReconcileStoreState[] = Object.values(replayStores)
    .map((s) => ({
      id: s.id,
      cash: s.cash,
      inventory: Object.fromEntries(
        Object.entries(s.inventory).map(([pid, item]) => [
          pid,
          { qty: item.qty, avgCost: item.avgCost },
        ]),
      ),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

  const actualStores: ReconcileStoreState[] = state.stores
    .map((store) => ({
      id: store.id,
      cash: store.cash,
      inventory: Object.fromEntries(
        Object.entries(store.inventory).map(([pid, item]) => [
          pid,
          { qty: item.qty, avgCost: item.avgCost },
        ]),
      ),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

  const expectedById = new Map(expectedStores.map((s) => [s.id, s]));
  const actualById = new Map(actualStores.map((s) => [s.id, s]));
  const allStoreIds = new Set([...expectedById.keys(), ...actualById.keys()]);

  for (const storeId of allStoreIds) {
    const exp = expectedById.get(storeId);
    const act = actualById.get(storeId);
    if (!exp) {
      issues.push({
        kind: 'store',
        storeId,
        message: `Магазин «${storeId}» есть в снимке, но не подтверждается журналом`,
        expected: 0,
        actual: act?.cash ?? 0,
      });
    }
    if (!act) {
      issues.push({
        kind: 'store',
        storeId,
        message: `Магазин «${storeId}» есть в журнале, но отсутствует в снимке`,
        expected: exp?.cash ?? 0,
        actual: 0,
      });
      continue;
    }
    const expectedCash = exp?.cash ?? 0;
    if (expectedCash !== act.cash) {
      issues.push({
        kind: 'cash',
        storeId,
        message: `Деньги магазина «${storeId}» не совпадают с журналом`,
        expected: expectedCash,
        actual: act.cash,
      });
    }
    const expInv = exp?.inventory ?? {};
    const productIds = new Set([...Object.keys(expInv), ...Object.keys(act.inventory)]);
    for (const productId of productIds) {
      const e = expInv[productId] ?? { qty: 0, avgCost: 0 };
      const a = act.inventory[productId] ?? { qty: 0, avgCost: 0 };
      if (e.qty !== a.qty) {
        issues.push({
          kind: 'stock',
          storeId,
          productId,
          message: `Остаток «${productId}» в магазине «${storeId}» не совпадает с журналом`,
          expected: e.qty,
          actual: a.qty,
        });
      }
      if (e.avgCost !== a.avgCost && (e.qty > 0 || a.qty > 0 || e.avgCost > 0 || a.avgCost > 0)) {
        issues.push({
          kind: 'avgCost',
          storeId,
          productId,
          message: `Средняя себестоимость «${productId}» в магазине «${storeId}» не совпадает с журналом`,
          expected: e.avgCost,
          actual: a.avgCost,
        });
      }
    }
  }

  if (cashWithdrawn !== state.player.cashWithdrawn) {
    issues.push({
      kind: 'withdrawn',
      message: 'Сумма «Забрано игроком» не совпадает с журналом',
      expected: cashWithdrawn,
      actual: state.player.cashWithdrawn,
    });
  }

  const total = (stores: ReconcileStoreState[]) =>
    stores.reduce((sum, s) => sum + s.cash, 0);
  const invValue = (stores: ReconcileStoreState[]) =>
    stores.reduce(
      (sum, s) =>
        sum + Object.values(s.inventory).reduce((v, i) => v + i.qty * i.avgCost, 0),
      0,
    );

  return {
    ok: issues.length === 0,
    issues,
    checkedOperations: state.operations.length,
    expectedLastSeq: state.lastSeq,
    actualLastSeq,
    expected: {
      stores: expectedStores,
      cashWithdrawn,
      totalCash: total(expectedStores),
      inventoryValue: invValue(expectedStores),
    },
    actual: {
      stores: actualStores,
      cashWithdrawn: state.player.cashWithdrawn,
      totalCash: total(actualStores),
      inventoryValue: invValue(actualStores),
    },
  };
}

/** Кумулятивная накопленная прибыль (итог периода) по всему журналу. */
export function cumulativeProfit(state: GameState): number {
  return computeReport(state.operations).result;
}

export function storeStageRank(state: GameState): number {
  const primary = state.stores.find((s) => s.id === PRIMARY_STORE_ID) ?? state.stores[0];
  return primary ? stageIndex(primary.stage) : 0;
}

export function stageCapacity(stage: Stage): number {
  return STAGES[stage].capacity;
}

export function summarizeStore(store: Store): {
  totalQty: number;
  inventoryValue: number;
  retailValue: number;
} {
  let totalQty = 0;
  let inventoryValue = 0;
  let retailValue = 0;
  for (const item of Object.values(store.inventory)) {
    totalQty += item.qty;
    inventoryValue += item.qty * item.avgCost;
    retailValue += item.qty * item.price;
  }
  return { totalQty, inventoryValue, retailValue };
}

export { EXPENSE_KINDS };

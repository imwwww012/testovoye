import { BASE_TIMESTAMP, DAY_MS, PRODUCTS_BY_ID, isProductAvailableAtStage } from './config';
import { cloneInventory, computeNewAvgCost, totalStockQty } from './inventory';
import { formatMoney } from './money';
import type {
  ActionResultCode,
  GameState,
  Operation,
  OrderItem,
  Store,
} from './types';

export type NewOperationData = Pick<
  Operation,
  'type' | 'storeId' | 'lines' | 'cashDelta' | 'stockDeltas' | 'origin' | 'note'
> &
  Partial<Pick<Operation, 'ruleId' | 'expenseKind' | 'fundedStore'>>;

export interface Draft {
  stores: Store[];
  operations: Operation[];
  lastSeq: number;
  created: Operation[];
  pushOp(store: Store, day: number, data: NewOperationData): Operation;
}

/** Создаёт изменяемую рабочую копию состояния для одного чистого действия. */
export function beginDraft(state: GameState): Draft {
  const stores = state.stores.map((store) => ({
    ...store,
    inventory: cloneInventory(store.inventory),
  }));
  const draft: Draft = {
    stores,
    operations: state.operations.slice(),
    lastSeq: state.lastSeq,
    created: [],
    pushOp: (store, day, data) => {
      draft.lastSeq += 1;
      const seq = draft.lastSeq;
      const cashBefore = store.cash;
      const cashAfter = cashBefore + data.cashDelta;
      const op: Operation = {
        seq,
        id: `op-${seq}`,
        day,
        timestamp: BASE_TIMESTAMP + day * DAY_MS + seq,
        ...data,
        cashBefore,
        cashAfter,
      };
      store.cash = cashAfter;
      draft.operations.push(op);
      draft.created.push(op);
      return op;
    },
  };
  return draft;
}

export function finalizeDraft(state: GameState, draft: Draft): GameState {
  return {
    ...state,
    stores: draft.stores,
    operations: draft.operations,
    lastSeq: draft.lastSeq,
  };
}

export interface PurchaseAttempt {
  ok: boolean;
  code: ActionResultCode;
  message: string;
  needed: number;
  available: number;
  shortfall: number;
  operation?: Operation;
}

/**
 * Пытается выполнить поставку в draft: проверяет товары, место и деньги.
 * Успех — PURCHASE, нехватка денег — PURCHASE_REJECTED (без изменения остатков и денег).
 */
export function tryPurchase(
  draft: Draft,
  day: number,
  store: Store,
  items: OrderItem[],
  origin: Operation['origin'],
  options: { ruleId?: string; notePrefix?: string } = {},
): PurchaseAttempt {
  const prefix = options.notePrefix ?? '';
  if (items.length === 0) {
    return {
      ok: false,
      code: 'INVALID_ORDER',
      message: 'Заказ пуст: добавьте товары к поставке',
      needed: 0,
      available: store.cash,
      shortfall: 0,
    };
  }

  const seen = new Set<string>();
  const lines: Operation['lines'] = [];
  let totalCost = 0;
  let totalQty = 0;
  const names: string[] = [];

  for (const item of items) {
    if (!Number.isInteger(item.qty) || item.qty <= 0) {
      return {
        ok: false,
        code: 'INVALID_ORDER',
        message: 'Количество товара должно быть целым положительным числом',
        needed: 0,
        available: store.cash,
        shortfall: 0,
      };
    }
    const product = PRODUCTS_BY_ID[item.productId];
    if (!product) {
      return {
        ok: false,
        code: 'PRODUCT_NOT_FOUND',
        message: `Товар «${item.productId}» не найден`,
        needed: 0,
        available: store.cash,
        shortfall: 0,
      };
    }
    if (!isProductAvailableAtStage(product, store.stage)) {
      return {
        ok: false,
        code: 'PRODUCT_LOCKED',
        message: `Товар «${product.name}» ещё не доступен на этом этапе`,
        needed: 0,
        available: store.cash,
        shortfall: 0,
      };
    }
    if (seen.has(item.productId)) {
      return {
        ok: false,
        code: 'INVALID_ORDER',
        message: `Товар «${product.name}» указан в заказе дважды`,
        needed: 0,
        available: store.cash,
        shortfall: 0,
      };
    }
    seen.add(item.productId);
    totalCost += item.qty * product.defaultPurchasePrice;
    totalQty += item.qty;
    lines.push({ productId: item.productId, qty: item.qty, unitPrice: product.defaultPurchasePrice });
    names.push(`${item.qty}× ${product.name}`);
  }

  const freeSpace = store.capacity - totalStockQty(store);
  if (totalQty > freeSpace) {
    return {
      ok: false,
      code: 'CAPACITY_EXCEEDED',
      message: `${prefix}Не хватает места: свободно ${freeSpace} шт., в заказе ${totalQty} шт.`,
      needed: totalCost,
      available: store.cash,
      shortfall: 0,
    };
  }

  if (totalCost > store.cash) {
    const shortfall = totalCost - store.cash;
    const message = `${prefix}Не хватает денег: нужно ${formatMoney(totalCost)}, есть ${formatMoney(store.cash)} (не хватает ${formatMoney(shortfall)})`;
    const op = draft.pushOp(store, day, {
      type: 'PURCHASE_REJECTED',
      storeId: store.id,
      lines,
      cashDelta: 0,
      stockDeltas: {},
      origin,
      ruleId: options.ruleId,
      note: message,
    });
    return {
      ok: false,
      code: 'INSUFFICIENT_FUNDS',
      message,
      needed: totalCost,
      available: store.cash,
      shortfall,
      operation: op,
    };
  }

  const stockDeltas: Record<string, number> = {};
  for (const line of lines) {
    const product = PRODUCTS_BY_ID[line.productId]!;
    const inv = store.inventory[line.productId] ?? {
      qty: 0,
      avgCost: 0,
      price: product.baseRetailPrice,
    };
    const beforeQty = inv.qty;
    inv.avgCost = computeNewAvgCost(beforeQty, inv.avgCost, line.qty, line.unitPrice);
    inv.qty = beforeQty + line.qty;
    store.inventory[line.productId] = inv;
    stockDeltas[line.productId] = line.qty;
  }

  const message = `${prefix}Поставка принята: ${names.join(', ')}. Списано ${formatMoney(totalCost)}, осталось ${formatMoney(store.cash - totalCost)}`;
  const op = draft.pushOp(store, day, {
    type: 'PURCHASE',
    storeId: store.id,
    lines,
    cashDelta: -totalCost,
    stockDeltas,
    origin,
    ruleId: options.ruleId,
    note: `${prefix}Поставка: ${names.join(', ')}`,
  });
  return {
    ok: true,
    code: 'OK',
    message,
    needed: totalCost,
    available: store.cash,
    shortfall: 0,
    operation: op,
  };
}

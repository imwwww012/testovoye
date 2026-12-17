import { STAGES, STAGE_ORDER, createInitialState, purchase } from '../index';
import type { GameState, OrderItem, Stage } from '../index';

export function makeState(seed = 123): GameState {
  return createInitialState(seed);
}

export function buyOrThrow(
  state: GameState,
  storeId: string,
  items: OrderItem[],
): GameState {
  const result = purchase(state, { storeId, items });
  if (!result.ok) throw new Error(`buyOrThrow failed: ${result.message}`);
  return result.state;
}

/** Состояние с заданным этапом (для юнит-тестов, без прохождения экономики). */
export function makeStageState(
  stage: Stage,
  options: { seed?: number; day?: number; cash?: number; storeId?: string } = {},
): GameState {
  const base = createInitialState(options.seed ?? 123);
  const store = base.stores[0]!;
  store.stage = stage;
  store.capacity = STAGES[stage].capacity;
  if (options.cash !== undefined) store.cash = options.cash;
  const idx = STAGE_ORDER.indexOf(stage);
  base.day = options.day ?? 0;
  base.stageProgress = {
    currentStage: stage,
    reached: STAGE_ORDER.slice(0, idx + 1),
    upgradedAt: {},
  };
  return base;
}

/** Целевые остатки ларька (в сумме 115 <= 120) для прибыльной торговли. */
export const KIOSK_TARGETS: OrderItem[] = [
  { productId: 'bread', qty: 50 },
  { productId: 'milk', qty: 30 },
  { productId: 'eggs', qty: 20 },
  { productId: 'tea', qty: 15 },
];

export function topUpToTargets(
  state: GameState,
  storeId: string,
  targets: OrderItem[],
): GameState {
  const store = state.stores.find((s) => s.id === storeId);
  if (!store) throw new Error('store not found');
  const items: OrderItem[] = [];
  for (const target of targets) {
    const have = store.inventory[target.productId]?.qty ?? 0;
    const need = target.qty - have;
    if (need > 0) items.push({ productId: target.productId, qty: need });
  }
  if (items.length === 0) return state;
  return buyOrThrow(state, storeId, items);
}

/**
 * Тестовая помощь: добавляет в журнал корректную операцию SALE с заданной выручкой
 * (без изменения остатков) — чтобы получить кассу для сценариев без долгой игры.
 */
export function addRevenue(state: GameState, storeId: string, amount: number): GameState {
  const store = state.stores.find((s) => s.id === storeId);
  if (!store) throw new Error('store not found');
  const seq = state.lastSeq + 1;
  const op = {
    seq,
    id: `op-${seq}`,
    day: state.day,
    timestamp: 1_700_000_000_000 + seq,
    type: 'SALE' as const,
    storeId,
    lines: [{ productId: 'bread', qty: 1, unitPrice: amount, unitCost: 0 }],
    cashDelta: amount,
    stockDeltas: {},
    cashBefore: store.cash,
    cashAfter: store.cash + amount,
    origin: 'manual' as const,
    note: 'тестовая выручка',
  };
  return {
    ...state,
    stores: state.stores.map((s) =>
      s.id === storeId ? { ...s, cash: s.cash + amount } : s,
    ),
    operations: [...state.operations, op],
    lastSeq: seq,
  };
}

import { updateAdaptationForDay, type DailyProductObservation } from './adaptation';
import {
  DAY_MS,
  DEFAULT_SEED,
  DEMAND_NOISE,
  PRIMARY_STORE_ID,
  PRODUCTS,
  PRODUCTS_BY_ID,
  STAGES,
  STARTING_CAPITAL,
  createInitialAdaptation,
  isProductAvailableAtStage,
} from './config';
import { beginDraft, finalizeDraft, tryPurchase } from './draft';
import { createStore, totalStockQty } from './inventory';
import { formatMoney } from './money';
import { mixSeed, mulberry32 } from './rng';
import type {
  ActionResult,
  ActionResultCode,
  AutomationRule,
  GameState,
  OperationOrigin,
  OrderItem,
} from './types';

export function createInitialState(seed: number = DEFAULT_SEED): GameState {
  return {
    day: 0,
    seed,
    stores: [
      createStore(PRIMARY_STORE_ID, 'Ларёк у дома', 'kiosk', STARTING_CAPITAL, 0),
    ],
    player: { cashWithdrawn: 0 },
    stageProgress: {
      currentStage: 'kiosk',
      reached: ['kiosk'],
      upgradedAt: { kiosk: 0 },
    },
    automationRules: [],
    adaptation: createInitialAdaptation(),
    settings: { currency: 'RUB' },
    lastSeq: 0,
    operations: [],
  };
}

function fail<T>(
  state: GameState,
  code: ActionResultCode,
  message: string,
): ActionResult<T> {
  return { state, ok: false, code, message, created: [] };
}

function findStore(state: GameState, storeId: string) {
  return state.stores.find((s) => s.id === storeId);
}

export interface PurchaseData {
  totalCost: number;
  needed: number;
  available: number;
  shortfall: number;
}

/** Ручная поставка (по умолчанию origin='manual'). */
export function purchase(
  state: GameState,
  order: { storeId: string; items: OrderItem[] },
  options: { origin?: OperationOrigin } = {},
): ActionResult<PurchaseData> {
  const store = findStore(state, order.storeId);
  if (!store) return fail(state, 'STORE_NOT_FOUND', `Магазин «${order.storeId}» не найден`);
  const draft = beginDraft(state);
  const draftStore = draft.stores.find((s) => s.id === order.storeId)!;
  const attempt = tryPurchase(
    draft,
    state.day,
    draftStore,
    order.items,
    options.origin ?? 'manual',
  );
  const next = draft.created.length > 0 ? finalizeDraft(state, draft) : state;
  const available = attempt.ok ? store.cash : attempt.available;
  return {
    state: next,
    ok: attempt.ok,
    code: attempt.code,
    message: attempt.message,
    created: draft.created,
    data: {
      totalCost: attempt.needed,
      needed: attempt.needed,
      available,
      shortfall: attempt.shortfall,
    },
  };
}

/** Максимальный заказ на доступную сумму (и свободное место), в порядке позиций. */
export function maxAffordableOrder(
  state: GameState,
  storeId: string,
  items: OrderItem[],
): { items: OrderItem[]; totalCost: number } {
  const store = findStore(state, storeId);
  if (!store) return { items: [], totalCost: 0 };
  let cashLeft = Math.max(0, store.cash);
  let spaceLeft = Math.max(0, store.capacity - totalStockQty(store));
  const result: OrderItem[] = [];
  let totalCost = 0;
  for (const item of items) {
    const product = PRODUCTS_BY_ID[item.productId];
    if (!product || !Number.isInteger(item.qty) || item.qty <= 0) continue;
    if (!isProductAvailableAtStage(product, store.stage)) continue;
    const byCash = Math.floor(cashLeft / product.defaultPurchasePrice);
    const qty = Math.min(item.qty, byCash, spaceLeft);
    if (qty <= 0) continue;
    result.push({ productId: item.productId, qty });
    cashLeft -= qty * product.defaultPurchasePrice;
    spaceLeft -= qty;
    totalCost += qty * product.defaultPurchasePrice;
  }
  return { items: result, totalCost };
}

export interface SaleData {
  sold: number;
  missed: number;
  revenue: number;
}

/** Ручная продажа (одна операция SALE на проданное количество, остаток нехватки — MISSED_SALE). */
export function sell(
  state: GameState,
  order: { storeId: string; productId: string; qty: number },
  options: { origin?: OperationOrigin } = {},
): ActionResult<SaleData> {
  const store = findStore(state, order.storeId);
  if (!store) return fail(state, 'STORE_NOT_FOUND', `Магазин «${order.storeId}» не найден`);
  const product = PRODUCTS_BY_ID[order.productId];
  if (!product) return fail(state, 'PRODUCT_NOT_FOUND', `Товар «${order.productId}» не найден`);
  if (!isProductAvailableAtStage(product, store.stage)) {
    return fail(state, 'PRODUCT_LOCKED', `Товар «${product.name}» ещё не доступен на этом этапе`);
  }
  if (!Number.isInteger(order.qty) || order.qty <= 0) {
    return fail(state, 'INVALID_ORDER', 'Количество должно быть целым положительным числом');
  }

  const draft = beginDraft(state);
  const draftStore = draft.stores.find((s) => s.id === order.storeId)!;
  let inv = draftStore.inventory[order.productId];
  if (!inv) {
    inv = { qty: 0, avgCost: 0, price: product.baseRetailPrice };
    draftStore.inventory[order.productId] = inv;
  }
  const origin = options.origin ?? 'manual';
  const price = inv.price;
  const sold = Math.min(order.qty, inv.qty);
  const missed = order.qty - sold;
  let revenue = 0;

  if (sold > 0) {
    const unitCost = inv.avgCost;
    const cashDelta = sold * price;
    revenue = cashDelta;
    draft.pushOp(draftStore, state.day, {
      type: 'SALE',
      storeId: draftStore.id,
      lines: [{ productId: product.id, qty: sold, unitPrice: price, unitCost }],
      cashDelta,
      stockDeltas: { [product.id]: -sold },
      origin,
      note: `Продажа: ${sold}× ${product.name} по ${formatMoney(price)}`,
    });
    inv.qty -= sold;
    if (inv.qty <= 0) {
      inv.qty = 0;
      inv.avgCost = 0;
    }
  }

  if (missed > 0) {
    draft.pushOp(draftStore, state.day, {
      type: 'MISSED_SALE',
      storeId: draftStore.id,
      lines: [{ productId: product.id, qty: missed, unitPrice: price }],
      cashDelta: 0,
      stockDeltas: {},
      origin,
      note: `Упущенная продажа: ${missed}× ${product.name} — нет в наличии`,
    });
  }

  const next = finalizeDraft(state, draft);
  if (sold === 0) {
    return {
      state: next,
      ok: false,
      code: 'OUT_OF_STOCK',
      message: `Товара «${product.name}» нет в наличии — зафиксирована упущенная продажа (${missed} шт.)`,
      created: draft.created,
      data: { sold: 0, missed, revenue: 0 },
    };
  }
  const tail = missed > 0 ? ` Не хватило ${missed} шт. — зафиксирована упущенная продажа.` : '';
  return {
    state: next,
    ok: true,
    code: 'OK',
    message: `Продано ${sold}× ${product.name}. Получено ${formatMoney(revenue)}, осталось ${inv.qty} шт.${tail}`,
    created: draft.created,
    data: { sold, missed, revenue },
  };
}

/** Изъятие игроком: не больше остатка магазина, не входит в выручку/расходы. */
export function withdraw(
  state: GameState,
  order: { storeId: string; amount: number },
): ActionResult<{ amount: number; cashAfter: number }> {
  const store = findStore(state, order.storeId);
  if (!store) return fail(state, 'STORE_NOT_FOUND', `Магазин «${order.storeId}» не найден`);
  if (!Number.isInteger(order.amount) || order.amount <= 0) {
    return fail(state, 'INVALID_INPUT', 'Сумма изъятия должна быть целым положительным числом копеек');
  }
  if (order.amount > store.cash) {
    return fail(
      state,
      'EXCEEDS_BALANCE',
      `Нельзя забрать больше остатка: в кассе ${formatMoney(store.cash)}, запрошено ${formatMoney(order.amount)}`,
    );
  }
  const draft = beginDraft(state);
  const draftStore = draft.stores.find((s) => s.id === order.storeId)!;
  draft.pushOp(draftStore, state.day, {
    type: 'WITHDRAWAL',
    storeId: draftStore.id,
    lines: [],
    cashDelta: -order.amount,
    stockDeltas: {},
    origin: 'manual',
    note: `Игрок забрал ${formatMoney(order.amount)} из «${draftStore.name}»`,
  });
  const next: GameState = {
    ...finalizeDraft(state, draft),
    player: { cashWithdrawn: state.player.cashWithdrawn + order.amount },
  };
  return {
    state: next,
    ok: true,
    code: 'OK',
    message: `Забрано ${formatMoney(order.amount)}. В кассе осталось ${formatMoney(draftStore.cash)}. Всего забрано игроком: ${formatMoney(next.player.cashWithdrawn)}`,
    created: draft.created,
    data: { amount: order.amount, cashAfter: draftStore.cash },
  };
}

/** Изменение розничной цены (не операция журнала: деньги и остатки не меняются). */
export function setStorePrice(
  state: GameState,
  input: { storeId: string; productId: string; price: number },
): ActionResult {
  const store = findStore(state, input.storeId);
  if (!store) return fail(state, 'STORE_NOT_FOUND', `Магазин «${input.storeId}» не найден`);
  const product = PRODUCTS_BY_ID[input.productId];
  if (!product) return fail(state, 'PRODUCT_NOT_FOUND', `Товар «${input.productId}» не найден`);
  if (!isProductAvailableAtStage(product, store.stage)) {
    return fail(state, 'PRODUCT_LOCKED', `Товар «${product.name}» ещё не доступен на этом этапе`);
  }
  if (!Number.isInteger(input.price) || input.price <= 0) {
    return fail(state, 'INVALID_INPUT', 'Цена должна быть целым положительным числом копеек');
  }
  const draft = beginDraft(state);
  const draftStore = draft.stores.find((s) => s.id === input.storeId)!;
  const inv = draftStore.inventory[input.productId] ?? {
    qty: 0,
    avgCost: 0,
    price: product.baseRetailPrice,
  };
  inv.price = input.price;
  draftStore.inventory[input.productId] = inv;
  return {
    state: finalizeDraft(state, draft),
    ok: true,
    code: 'OK',
    message: `Цена «${product.name}» изменена на ${formatMoney(input.price)}`,
    created: [],
  };
}

// ---------------------------------------------------------------------------
// Автоматизация
// ---------------------------------------------------------------------------

function nextRuleId(rules: AutomationRule[]): string {
  let max = 0;
  for (const rule of rules) {
    const match = /^rule-(\d+)$/.exec(rule.id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `rule-${max + 1}`;
}

export interface RuleInput {
  storeId: string;
  productId: string;
  threshold: number;
  orderQty: number;
  enabled?: boolean;
}

function validateRuleFields(
  state: GameState,
  input: RuleInput,
): { ok: true } | { ok: false; code: ActionResultCode; message: string } {
  const store = findStore(state, input.storeId);
  if (!store) return { ok: false, code: 'STORE_NOT_FOUND', message: `Магазин «${input.storeId}» не найден` };
  const product = PRODUCTS_BY_ID[input.productId];
  if (!product) return { ok: false, code: 'PRODUCT_NOT_FOUND', message: `Товар «${input.productId}» не найден` };
  if (!isProductAvailableAtStage(product, store.stage)) {
    return { ok: false, code: 'PRODUCT_LOCKED', message: `Товар «${product.name}» ещё не доступен в этом магазине` };
  }
  if (store.stage === 'kiosk') {
    return {
      ok: false,
      code: 'STAGE_LOCKED',
      message: 'Правила автоматизации открываются на этапе «Магазин»',
    };
  }
  if (!Number.isInteger(input.threshold) || input.threshold < 1) {
    return { ok: false, code: 'INVALID_INPUT', message: 'Порог N должен быть целым числом ≥ 1' };
  }
  if (!Number.isInteger(input.orderQty) || input.orderQty < 1) {
    return { ok: false, code: 'INVALID_INPUT', message: 'Количество заказа M должно быть целым числом ≥ 1' };
  }
  if (input.orderQty > store.capacity) {
    return { ok: false, code: 'INVALID_INPUT', message: `Количество заказа не может превышать вместимость (${store.capacity} шт.)` };
  }
  return { ok: true };
}

export function addRule(state: GameState, input: RuleInput): ActionResult<{ rule: AutomationRule }> {
  const check = validateRuleFields(state, input);
  if (!check.ok) return fail(state, check.code, check.message);
  const rule: AutomationRule = {
    id: nextRuleId(state.automationRules),
    storeId: input.storeId,
    productId: input.productId,
    threshold: input.threshold,
    orderQty: input.orderQty,
    enabled: input.enabled ?? true,
    createdAtDay: state.day,
  };
  const next = { ...state, automationRules: [...state.automationRules, rule] };
  const product = PRODUCTS_BY_ID[input.productId]!;
  return {
    state: next,
    ok: true,
    code: 'OK',
    message: `Правило создано: если «${product.name}» < ${rule.threshold} — заказать ${rule.orderQty} шт.`,
    created: [],
    data: { rule },
  };
}

export type RulePatch = Partial<Pick<AutomationRule, 'storeId' | 'productId' | 'threshold' | 'orderQty' | 'enabled'>>;

export function updateRule(
  state: GameState,
  ruleId: string,
  patch: RulePatch,
): ActionResult<{ rule: AutomationRule }> {
  const index = state.automationRules.findIndex((r) => r.id === ruleId);
  if (index < 0) return fail(state, 'RULE_NOT_FOUND', `Правило «${ruleId}» не найдено`);
  const current = state.automationRules[index]!;
  const candidate: AutomationRule = { ...current, ...patch };
  const check = validateRuleFields(state, {
    storeId: candidate.storeId,
    productId: candidate.productId,
    threshold: candidate.threshold,
    orderQty: candidate.orderQty,
    enabled: candidate.enabled,
  });
  if (!check.ok) return fail(state, check.code, check.message);
  const rules = state.automationRules.slice();
  rules[index] = candidate;
  return {
    state: { ...state, automationRules: rules },
    ok: true,
    code: 'OK',
    message: `Правило ${ruleId} обновлено`,
    created: [],
    data: { rule: candidate },
  };
}

export function toggleRule(state: GameState, ruleId: string): ActionResult<{ rule: AutomationRule }> {
  const current = state.automationRules.find((r) => r.id === ruleId);
  if (!current) return fail(state, 'RULE_NOT_FOUND', `Правило «${ruleId}» не найдено`);
  return updateRule(state, ruleId, { enabled: !current.enabled });
}

export function removeRule(state: GameState, ruleId: string): ActionResult {
  if (!state.automationRules.some((r) => r.id === ruleId)) {
    return fail(state, 'RULE_NOT_FOUND', `Правило «${ruleId}» не найдено`);
  }
  return {
    state: { ...state, automationRules: state.automationRules.filter((r) => r.id !== ruleId) },
    ok: true,
    code: 'OK',
    message: `Правило ${ruleId} удалено`,
    created: [],
  };
}

// ---------------------------------------------------------------------------
// Ход времени
// ---------------------------------------------------------------------------

export function rollDemand(baseDemand: number, coefficient: number, rng: () => number): number {
  const noise = 1 - DEMAND_NOISE + rng() * (2 * DEMAND_NOISE);
  return Math.max(0, Math.round(baseDemand * coefficient * noise));
}

/**
 * Следующий игровой день: покупатели → правила автоматизации → ежедневные расходы → адаптация.
 * origin='auto' для обычного хода, 'generated' для симуляции.
 */
export function advanceDay(
  state: GameState,
  options: { origin?: 'auto' | 'generated' } = {},
): ActionResult<import('./types').DaySummary> {
  const origin: OperationOrigin = options.origin ?? 'auto';
  const day = state.day + 1;
  const draft = beginDraft(state);
  const rng = mulberry32(mixSeed(state.seed, day));

  const summary = {
    day,
    revenue: 0,
    unitsSold: 0,
    salesCount: 0,
    missedUnits: 0,
    missedCount: 0,
    expenseTotal: 0,
    autoPurchases: 0,
    autoRejected: 0,
  };
  const observations: Record<string, DailyProductObservation> = {};

  // 1. Покупатели: спрос = базовый × коэффициент адаптации × шум.
  for (const store of draft.stores) {
    for (const product of PRODUCTS) {
      if (!isProductAvailableAtStage(product, store.stage)) continue;
      const roll = rng();
      const inv = store.inventory[product.id];
      if (!inv) continue;
      const coefficient = state.adaptation.products[product.id]?.coefficient ?? 1;
      const noise = 1 - DEMAND_NOISE + roll * (2 * DEMAND_NOISE);
      const demand = Math.max(0, Math.round(product.baseDemandPerDay * coefficient * noise));
      const obs = (observations[product.id] ??= { sold: 0, missed: 0 });
      const sold = Math.min(demand, inv.qty);
      const missed = demand - sold;
      const price = inv.price;

      if (sold > 0) {
        const unitCost = inv.avgCost;
        for (let i = 0; i < sold; i += 1) {
          draft.pushOp(store, day, {
            type: 'SALE',
            storeId: store.id,
            lines: [{ productId: product.id, qty: 1, unitPrice: price, unitCost }],
            cashDelta: price,
            stockDeltas: { [product.id]: -1 },
            origin,
            note: `Продажа: ${product.name}`,
          });
        }
        inv.qty -= sold;
        if (inv.qty <= 0) {
          inv.qty = 0;
          inv.avgCost = 0;
        }
        summary.revenue += sold * price;
        summary.unitsSold += sold;
        summary.salesCount += sold;
        obs.sold += sold;
      }
      if (missed > 0) {
        for (let i = 0; i < missed; i += 1) {
          draft.pushOp(store, day, {
            type: 'MISSED_SALE',
            storeId: store.id,
            lines: [{ productId: product.id, qty: 1, unitPrice: price }],
            cashDelta: 0,
            stockDeltas: {},
            origin,
            note: `Упущенная продажа: ${product.name} — нет в наличии`,
          });
        }
        summary.missedUnits += missed;
        summary.missedCount += missed;
        obs.missed += missed;
      }
    }
  }

  // 2. Правила автоматизации: если остаток < N — заказать M штук.
  for (const rule of state.automationRules) {
    if (!rule.enabled) continue;
    const store = draft.stores.find((s) => s.id === rule.storeId);
    if (!store || store.stage === 'kiosk') continue;
    const product = PRODUCTS_BY_ID[rule.productId];
    if (!product || !isProductAvailableAtStage(product, store.stage)) continue;
    const stock = store.inventory[rule.productId]?.qty ?? 0;
    if (stock >= rule.threshold) continue;
    const prefix = `Правило ${rule.id} «${product.name}: < ${rule.threshold} → ${rule.orderQty} шт.»: `;
    const attempt = tryPurchase(
      draft,
      day,
      store,
      [{ productId: rule.productId, qty: rule.orderQty }],
      origin,
      { ruleId: rule.id, notePrefix: prefix },
    );
    if (attempt.ok) summary.autoPurchases += 1;
    else summary.autoRejected += 1;
  }

  // 3. Ежедневные расходы (аренда и зарплата). Касса может уйти в минус.
  for (const store of draft.stores) {
    const cfg = STAGES[store.stage];
    if (cfg.dailyRent > 0) {
      draft.pushOp(store, day, {
        type: 'EXPENSE',
        storeId: store.id,
        lines: [],
        cashDelta: -cfg.dailyRent,
        stockDeltas: {},
        origin,
        expenseKind: 'rent',
        note: `Аренда за день ${day}: ${store.name}`,
      });
      summary.expenseTotal += cfg.dailyRent;
    }
    if (cfg.dailySalary > 0) {
      draft.pushOp(store, day, {
        type: 'EXPENSE',
        storeId: store.id,
        lines: [],
        cashDelta: -cfg.dailySalary,
        stockDeltas: {},
        origin,
        expenseKind: 'salary',
        note: `Зарплата за день ${day}: ${store.name}`,
      });
      summary.expenseTotal += cfg.dailySalary;
    }
  }

  // 4. Адаптация: обновляется после дня и влияет только на будущие дни.
  const adaptation = updateAdaptationForDay(state.adaptation, day, observations);

  const next: GameState = {
    ...finalizeDraft(state, draft),
    day,
    adaptation,
  };

  const parts = [
    `День ${day}: продано ${summary.unitsSold} шт. на ${formatMoney(summary.revenue)}`,
    summary.missedUnits > 0 ? `упущено ${summary.missedUnits} шт.` : null,
    `расходы ${formatMoney(summary.expenseTotal)}`,
    summary.autoPurchases > 0 ? `автозакупок: ${summary.autoPurchases}` : null,
    summary.autoRejected > 0 ? `отклонено правил: ${summary.autoRejected}` : null,
  ].filter(Boolean);

  return {
    state: next,
    ok: true,
    code: 'OK',
    message: parts.join('; '),
    created: draft.created,
    data: summary,
  };
}

export interface SimulationSummary {
  days: number;
  operationsCreated: number;
  unitsSold: number;
  missedUnits: number;
  revenue: number;
  expenseTotal: number;
  autoPurchases: number;
  autoRejected: number;
}

/** Симуляция N дней подряд (1–90) через те же чистые функции; origin='generated'. */
export function simulateDays(
  state: GameState,
  days: number,
  options: { origin?: 'auto' | 'generated' } = {},
): ActionResult<SimulationSummary> {
  if (!Number.isInteger(days) || days < 1 || days > 90) {
    return fail(state, 'INVALID_INPUT', 'Число дней симуляции должно быть целым от 1 до 90');
  }
  const origin = options.origin ?? 'generated';
  let current = state;
  const created = [];
  const totals: SimulationSummary = {
    days,
    operationsCreated: 0,
    unitsSold: 0,
    missedUnits: 0,
    revenue: 0,
    expenseTotal: 0,
    autoPurchases: 0,
    autoRejected: 0,
  };
  for (let i = 0; i < days; i += 1) {
    const result = advanceDay(current, { origin });
    current = result.state;
    created.push(...result.created);
    if (result.data) {
      totals.unitsSold += result.data.unitsSold;
      totals.missedUnits += result.data.missedUnits;
      totals.revenue += result.data.revenue;
      totals.expenseTotal += result.data.expenseTotal;
      totals.autoPurchases += result.data.autoPurchases;
      totals.autoRejected += result.data.autoRejected;
    }
  }
  totals.operationsCreated = created.length;
  return {
    state: current,
    ok: true,
    code: 'OK',
    message: `Симуляция ${days} дн.: создано ${created.length} операций, продано ${totals.unitsSold} шт. на ${formatMoney(totals.revenue)}, упущено ${totals.missedUnits} шт., расходы ${formatMoney(totals.expenseTotal)}`,
    created,
    data: totals,
  };
}

export { DAY_MS };

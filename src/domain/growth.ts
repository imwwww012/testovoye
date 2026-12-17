import {
  PRIMARY_STORE_ID,
  PRODUCTS,
  STAGES,
  STARTING_CAPITAL,
  stageIndex,
} from './config';
import { beginDraft, finalizeDraft } from './draft';
import { createStore } from './inventory';
import { computeReport } from './ledger';
import { formatMoney } from './money';
import type { ActionResult, GameState, Stage, Store } from './types';

export interface GrowthStatus {
  currentStage: Stage;
  currentTitle: string;
  currentEmoji: string;
  nextStage: Stage | null;
  nextTitle: string | null;
  nextEmoji: string | null;
  cumulativeProfit: number;
  requiredProfit: number | null;
  day: number;
  requiredDays: number | null;
  upgradeCost: number | null;
  primaryStoreCash: number;
  canUpgrade: boolean;
  blockers: string[];
  /** Доли выполнения 0..1 для прогресс-баров. */
  progress: {
    profit: number;
    days: number;
    cash: number;
  };
  chain: {
    storeCount: number;
    maxStores: number;
    newStoreCost: number | null;
    canOpenStore: boolean;
    blockers: string[];
  };
}

function ratio(current: number, target: number | null): number {
  if (target === null || target <= 0) return 1;
  return Math.max(0, Math.min(1, current / target));
}

/** Условия перехода на следующий этап и прогресс (по журналу). */
export function getGrowthStatus(state: GameState): GrowthStatus {
  const stage = state.stageProgress.currentStage;
  const cfg = STAGES[stage];
  const primary =
    state.stores.find((s) => s.id === PRIMARY_STORE_ID) ?? state.stores[0];
  const primaryCash = primary?.cash ?? 0;
  const cumulativeProfit = computeReport(state.operations).result;
  const nextStage = cfg.nextStage;
  const nextCfg = nextStage ? STAGES[nextStage] : null;

  const blockers: string[] = [];
  if (nextStage) {
    if (cfg.requiredProfit !== null && cumulativeProfit < cfg.requiredProfit) {
      blockers.push(
        `Накопленная прибыль ${formatMoney(cumulativeProfit)} < ${formatMoney(cfg.requiredProfit)}`,
      );
    }
    if (cfg.requiredDays !== null && state.day < cfg.requiredDays) {
      blockers.push(`Сыграно дней ${state.day} < ${cfg.requiredDays}`);
    }
    if (cfg.upgradeCost !== null && primaryCash < cfg.upgradeCost) {
      blockers.push(
        `В кассе магазина ${formatMoney(primaryCash)} < ${formatMoney(cfg.upgradeCost)}`,
      );
    }
  }

  const chainBlockers: string[] = [];
  const storeCount = state.stores.length;
  const newStoreCost = cfg.newStoreCost;
  if (stage !== 'chain') {
    chainBlockers.push('Открытие новых магазинов доступно на этапе «Сеть»');
  } else {
    if (storeCount >= cfg.maxStores) {
      chainBlockers.push(`Достигнут лимит магазинов: ${cfg.maxStores}`);
    }
    if (newStoreCost !== null && primaryCash < newStoreCost) {
      chainBlockers.push(
        `Нужно ${formatMoney(newStoreCost)}, в основном магазине ${formatMoney(primaryCash)}`,
      );
    }
  }

  return {
    currentStage: stage,
    currentTitle: cfg.title,
    currentEmoji: cfg.emoji,
    nextStage,
    nextTitle: nextCfg?.title ?? null,
    nextEmoji: nextCfg?.emoji ?? null,
    cumulativeProfit,
    requiredProfit: cfg.requiredProfit,
    day: state.day,
    requiredDays: cfg.requiredDays,
    upgradeCost: cfg.upgradeCost,
    primaryStoreCash: primaryCash,
    canUpgrade: nextStage !== null && blockers.length === 0,
    blockers,
    progress: {
      profit: ratio(cumulativeProfit, cfg.requiredProfit),
      days: ratio(state.day, cfg.requiredDays),
      cash: ratio(primaryCash, cfg.upgradeCost),
    },
    chain: {
      storeCount,
      maxStores: cfg.maxStores,
      newStoreCost,
      canOpenStore: stage === 'chain' && chainBlockers.length === 0,
      blockers: chainBlockers,
    },
  };
}

/** Переход на следующий этап: оплата из кассы основного магазина (EXPENSE 'expansion'). */
export function upgradeStage(
  state: GameState,
): ActionResult<{ from: Stage; to: Stage }> {
  const status = getGrowthStatus(state);
  if (!status.nextStage) {
    return {
      state,
      ok: false,
      code: 'LIMIT_REACHED',
      message: 'Достигнут максимальный этап развития — «Сеть»',
      created: [],
    };
  }
  if (!status.canUpgrade) {
    return {
      state,
      ok: false,
      code: 'REQUIREMENTS_NOT_MET',
      message: `Переход на этап «${status.nextTitle}» пока недоступен: ${status.blockers.join('; ')}`,
      created: [],
    };
  }
  const from = status.currentStage;
  const to = status.nextStage;
  const fromCfg = STAGES[from];
  const toCfg = STAGES[to];
  const cost = fromCfg.upgradeCost ?? 0;
  const draft = beginDraft(state);
  const primary = draft.stores.find((s) => s.id === PRIMARY_STORE_ID) ?? draft.stores[0]!;

  draft.pushOp(primary, state.day, {
    type: 'EXPENSE',
    storeId: primary.id,
    lines: [],
    cashDelta: -cost,
    stockDeltas: {},
    origin: 'manual',
    expenseKind: 'expansion',
    note: `Расширение: ${fromCfg.title} → ${toCfg.title}`,
  });
  primary.stage = to;
  primary.capacity = toCfg.capacity;
  for (const product of PRODUCTS) {
    if (!primary.inventory[product.id]) {
      primary.inventory[product.id] = {
        qty: 0,
        avgCost: 0,
        price: product.baseRetailPrice,
      };
    }
  }

  const reached = state.stageProgress.reached.includes(to)
    ? state.stageProgress.reached
    : [...state.stageProgress.reached, to];
  const next: GameState = {
    ...finalizeDraft(state, draft),
    stageProgress: {
      currentStage: to,
      reached,
      upgradedAt: { ...state.stageProgress.upgradedAt, [to]: state.day },
    },
  };
  return {
    state: next,
    ok: true,
    code: 'OK',
    message: `Магазин расширен до этапа «${toCfg.title}»! Оплачено ${formatMoney(cost)}. ${toCfg.unlocks.join(', ')}.`,
    created: draft.created,
    data: { from, to },
  };
}

/** Открытие нового магазина сети: касса переводится из основного магазина (EXPENSE 'opening'). */
export function openNewStore(
  state: GameState,
  requestedName?: string,
): ActionResult<{ store: Store }> {
  const stage = state.stageProgress.currentStage;
  const cfg = STAGES[stage];
  if (stage !== 'chain') {
    return {
      state,
      ok: false,
      code: 'STAGE_LOCKED',
      message: 'Новые магазины можно открывать только на этапе «Сеть»',
      created: [],
    };
  }
  if (state.stores.length >= cfg.maxStores) {
    return {
      state,
      ok: false,
      code: 'LIMIT_REACHED',
      message: `Достигнут лимит магазинов сети: ${cfg.maxStores}`,
      created: [],
    };
  }
  const cost = cfg.newStoreCost ?? 0;
  const primary = state.stores.find((s) => s.id === PRIMARY_STORE_ID) ?? state.stores[0];
  if (!primary) {
    return {
      state,
      ok: false,
      code: 'STORE_NOT_FOUND',
      message: 'Основной магазин не найден',
      created: [],
    };
  }
  if (primary.cash < cost) {
    return {
      state,
      ok: false,
      code: 'INSUFFICIENT_FUNDS',
      message: `Недостаточно денег для открытия магазина: нужно ${formatMoney(cost)}, в «${primary.name}» ${formatMoney(primary.cash)}`,
      created: [],
    };
  }

  let n = 2;
  const usedIds = new Set(state.stores.map((s) => s.id));
  while (usedIds.has(`store-${n}`)) n += 1;
  const newId = `store-${n}`;
  const usedNames = new Set(state.stores.map((s) => s.name));
  let newName = requestedName?.trim() || `Магазин №${n}`;
  if (usedNames.has(newName)) newName = `${newName} (${n})`;

  const draft = beginDraft(state);
  const draftPrimary = draft.stores.find((s) => s.id === PRIMARY_STORE_ID) ?? draft.stores[0]!;
  draft.pushOp(draftPrimary, state.day, {
    type: 'EXPENSE',
    storeId: draftPrimary.id,
    lines: [],
    cashDelta: -cost,
    stockDeltas: {},
    origin: 'manual',
    expenseKind: 'opening',
    note: `Открытие магазина «${newName}»: ${formatMoney(cost)} переведено из «${draftPrimary.name}»`,
    fundedStore: { storeId: newId, name: newName, stage: 'chain', cash: cost },
  });
  const newStore = createStore(newId, newName, 'chain', cost, state.day);
  draft.stores.push(newStore);
  const next = finalizeDraft(state, draft);
  return {
    state: next,
    ok: true,
    code: 'OK',
    message: `Открыт новый магазин «${newName}»! ${formatMoney(cost)} переведено из «${draftPrimary.name}» в его кассу.`,
    created: draft.created,
    data: { store: newStore },
  };
}

export { STARTING_CAPITAL, stageIndex };

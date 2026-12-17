import {
  PRIMARY_STORE_ID,
  PRODUCTS,
  STAGES,
  STAGE_ORDER,
  formatMoney,
  inventoryValueAtCost,
  stageIndex,
  totalStockQty,
  type AutomationRule,
  type GrowthStatus,
  type Operation,
  type Product,
  type Stage,
  type Store,
} from '../domain';

export type StageCardStatus = 'reached' | 'current' | 'next' | 'locked';

/** Этап развития в виде карточки: что уже доступно и что откроется. */
export interface StageCard {
  stage: Stage;
  title: string;
  emoji: string;
  description: string;
  unlocks: readonly string[];
  status: StageCardStatus;
  capacity: number;
  dailyRent: number;
  dailySalary: number;
  productCount: number;
  products: Product[];
  /** Товары, которые впервые появляются именно на этом этапе. */
  newProducts: Product[];
  reachedDay: number | null;
}

export type GrowthRequirementKey = 'profit' | 'days' | 'cash';

/** Одно условие перехода на следующий этап с прогрессом для прогресс-бара. */
export interface GrowthRequirement {
  key: GrowthRequirementKey;
  label: string;
  hint: string;
  current: number;
  target: number;
  currentLabel: string;
  targetLabel: string;
  progress: number;
  done: boolean;
}

export interface NetworkStoreRow {
  store: Store;
  stock: number;
  inventoryValue: number;
  operationCount: number;
  ruleCount: number;
  isPrimary: boolean;
}

export interface NetworkSummary {
  storeCount: number;
  totalCash: number;
  totalStock: number;
  totalCapacity: number;
  inventoryValue: number;
  businessValue: number;
  operationCount: number;
  ruleCount: number;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function pluralDays(value: number): string {
  const abs = Math.abs(Math.trunc(value)) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return 'дней';
  if (last === 1) return 'день';
  if (last >= 2 && last <= 4) return 'дня';
  return 'дней';
}

/** Условия перехода в порядке «прибыль → дни → касса». Для «Сети» условий нет. */
export function buildGrowthRequirements(status: GrowthStatus): GrowthRequirement[] {
  if (!status.nextStage) return [];

  const requirements: GrowthRequirement[] = [];
  if (status.requiredProfit !== null) {
    requirements.push({
      key: 'profit',
      label: 'Накопленная прибыль',
      hint: 'итог по журналу за всё время',
      current: status.cumulativeProfit,
      target: status.requiredProfit,
      currentLabel: formatMoney(status.cumulativeProfit),
      targetLabel: formatMoney(status.requiredProfit),
      progress: clamp01(status.progress.profit),
      done: status.cumulativeProfit >= status.requiredProfit,
    });
  }
  if (status.requiredDays !== null) {
    requirements.push({
      key: 'days',
      label: 'Сыграно дней',
      hint: 'дни завершаются кнопкой «Следующий день»',
      current: status.day,
      target: status.requiredDays,
      currentLabel: `${status.day} ${pluralDays(status.day)}`,
      targetLabel: `${status.requiredDays} ${pluralDays(status.requiredDays)}`,
      progress: clamp01(status.progress.days),
      done: status.day >= status.requiredDays,
    });
  }
  if (status.upgradeCost !== null) {
    requirements.push({
      key: 'cash',
      label: 'Деньги в кассе основного магазина',
      hint: 'стоимость расширения списывается из кассы',
      current: status.primaryStoreCash,
      target: status.upgradeCost,
      currentLabel: formatMoney(status.primaryStoreCash),
      targetLabel: formatMoney(status.upgradeCost),
      progress: clamp01(status.progress.cash),
      done: status.primaryStoreCash >= status.upgradeCost,
    });
  }
  return requirements;
}

/** Все три этапа с отметками «пройден / текущий / следующий / закрыт». */
export function buildStageCards(
  status: GrowthStatus,
  upgradedAt: Partial<Record<Stage, number>> = {},
  products: readonly Product[] = PRODUCTS,
): StageCard[] {
  const currentIndex = stageIndex(status.currentStage);

  return STAGE_ORDER.map((stage) => {
    const index = stageIndex(stage);
    const cfg = STAGES[stage];
    const stageProducts = [...products].filter(
      (product) => stageIndex(product.minStage) <= index,
    );
    return {
      stage,
      title: cfg.title,
      emoji: cfg.emoji,
      description: cfg.description,
      unlocks: cfg.unlocks,
      status:
        index < currentIndex
          ? 'reached'
          : index === currentIndex
            ? 'current'
            : status.nextStage === stage
              ? 'next'
              : 'locked',
      capacity: cfg.capacity,
      dailyRent: cfg.dailyRent,
      dailySalary: cfg.dailySalary,
      productCount: stageProducts.length,
      products: stageProducts,
      newProducts: products.filter((product) => product.minStage === stage),
      reachedDay: upgradedAt[stage] ?? null,
    };
  });
}

/** Строки таблицы магазинов сети: остатки, деньги и счётчики журнала/правил. */
export function buildNetworkRows(
  stores: readonly Store[],
  operations: readonly Operation[],
  rules: readonly AutomationRule[],
): NetworkStoreRow[] {
  const operationCounts = new Map<string, number>();
  for (const operation of operations) {
    operationCounts.set(operation.storeId, (operationCounts.get(operation.storeId) ?? 0) + 1);
  }
  const ruleCounts = new Map<string, number>();
  for (const rule of rules) {
    ruleCounts.set(rule.storeId, (ruleCounts.get(rule.storeId) ?? 0) + 1);
  }

  return stores.map((store) => ({
    store,
    stock: totalStockQty(store),
    inventoryValue: inventoryValueAtCost(store),
    operationCount: operationCounts.get(store.id) ?? 0,
    ruleCount: ruleCounts.get(store.id) ?? 0,
    isPrimary: store.id === PRIMARY_STORE_ID,
  }));
}

/** Общая сводка по сети: деньги, склад, операции и правила. */
export function summarizeNetwork(rows: readonly NetworkStoreRow[]): NetworkSummary {
  const summary: NetworkSummary = {
    storeCount: rows.length,
    totalCash: 0,
    totalStock: 0,
    totalCapacity: 0,
    inventoryValue: 0,
    businessValue: 0,
    operationCount: 0,
    ruleCount: 0,
  };

  for (const row of rows) {
    summary.totalCash += row.store.cash;
    summary.totalStock += row.stock;
    summary.totalCapacity += row.store.capacity;
    summary.inventoryValue += row.inventoryValue;
    summary.operationCount += row.operationCount;
    summary.ruleCount += row.ruleCount;
  }
  summary.businessValue = summary.totalCash + summary.inventoryValue;
  return summary;
}

/** Список товаров для подписи в карточке этапа: «☕ Кофе, 🍫 Шоколад». */
export function formatProductList(products: readonly Product[]): string {
  if (products.length === 0) return '—';
  return products.map((product) => `${product.emoji} ${product.name}`).join(', ');
}

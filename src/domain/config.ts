import type {
  AdaptationParams,
  AdaptationState,
  ExpenseKind,
  Product,
  Settings,
  Stage,
} from './types';

export const PRIMARY_STORE_ID = 'store-1';

/** Стартовый капитал, копейки (10 000 ₽). */
export const STARTING_CAPITAL = 1_000_000;

export const DEFAULT_SEED = 424242;

export const DAY_MS = 86_400_000;
/** Логическая точка отсчёта timestamp операций (2026-01-01T00:00:00Z). */
export const BASE_TIMESTAMP = Date.UTC(2026, 0, 1);

export const STAGE_ORDER: readonly Stage[] = ['kiosk', 'shop', 'chain'];

export interface StageConfig {
  id: Stage;
  title: string;
  emoji: string;
  /** Вместимость склада/зала основного магазина этого этапа, штук. */
  capacity: number;
  /** Ежедневная аренда, копейки. */
  dailyRent: number;
  /** Ежедневная зарплата, копейки. */
  dailySalary: number;
  description: string;
  unlocks: string[];
  /** Стоимость перехода на следующий этап из денег магазина, копейки. */
  upgradeCost: number | null;
  /** Требуемая накопленная прибыль (итог периода), копейки. */
  requiredProfit: number | null;
  /** Требуемое число сыгранных дней (всего). */
  requiredDays: number | null;
  nextStage: Stage | null;
  /** Стоимость открытия нового магазина сети (переводится в его кассу), копейки. */
  newStoreCost: number | null;
  maxStores: number;
}

export const STAGES: Record<Stage, StageConfig> = {
  kiosk: {
    id: 'kiosk',
    title: 'Ларёк',
    emoji: '🛎️',
    capacity: 120,
    dailyRent: 30_000,
    dailySalary: 0,
    description: 'Небольшой ларёк у дома: 4 товара, ограниченное место, всё вручную.',
    unlocks: ['4 базовых товара', 'Вместимость 120 шт.', 'Аренда 300 ₽/день'],
    upgradeCost: 500_000,
    requiredProfit: 400_000,
    requiredDays: 10,
    nextStage: 'shop',
    newStoreCost: null,
    maxStores: 1,
  },
  shop: {
    id: 'shop',
    title: 'Магазин',
    emoji: '🏬',
    capacity: 600,
    dailyRent: 80_000,
    dailySalary: 60_000,
    description: 'Полноценный магазин: больше товаров и покупателей, доступна автоматизация.',
    unlocks: [
      '9 товаров',
      'Вместимость 600 шт.',
      'Правила автоматизации закупок',
      'Аренда 800 ₽ + зарплата 600 ₽ в день',
    ],
    upgradeCost: 1_500_000,
    requiredProfit: 2_500_000,
    requiredDays: 30,
    nextStage: 'chain',
    newStoreCost: null,
    maxStores: 1,
  },
  chain: {
    id: 'chain',
    title: 'Сеть',
    emoji: '🏢',
    capacity: 1200,
    dailyRent: 150_000,
    dailySalary: 100_000,
    description: 'Торговая сеть: 12 товаров и возможность открывать новые магазины.',
    unlocks: [
      '12 товаров',
      'Вместимость 1200 шт.',
      'Открытие новых магазинов сети',
      'Аренда 1500 ₽ + зарплата 1000 ₽ в день с магазина',
    ],
    upgradeCost: null,
    requiredProfit: null,
    requiredDays: null,
    nextStage: null,
    newStoreCost: 1_500_000,
    maxStores: 4,
  },
};

export const INITIAL_ADAPTATION_PARAMS: AdaptationParams = {
  alpha: 0.35,
  windowDays: 7,
  min: 0.5,
  max: 2.0,
};

export const INITIAL_COEFFICIENT = 1.0;

/** Разброс дневного спроса: множитель в [1 - NOISE, 1 + NOISE]. */
export const DEMAND_NOISE = 0.25;

export const EXPENSE_KINDS: readonly ExpenseKind[] = [
  'rent',
  'salary',
  'expansion',
  'opening',
  'other',
];

export const PRODUCTS: readonly Product[] = [
  // Ларёк
  {
    id: 'bread',
    name: 'Хлеб',
    emoji: '🍞',
    category: 'Бакалея',
    defaultPurchasePrice: 3_000,
    baseRetailPrice: 4_500,
    baseDemandPerDay: 14,
    minStage: 'kiosk',
  },
  {
    id: 'milk',
    name: 'Молоко',
    emoji: '🥛',
    category: 'Молочное',
    defaultPurchasePrice: 5_500,
    baseRetailPrice: 8_000,
    baseDemandPerDay: 9,
    minStage: 'kiosk',
  },
  {
    id: 'eggs',
    name: 'Яйца',
    emoji: '🥚',
    category: 'Молочное',
    defaultPurchasePrice: 7_000,
    baseRetailPrice: 10_500,
    baseDemandPerDay: 6,
    minStage: 'kiosk',
  },
  {
    id: 'tea',
    name: 'Чай',
    emoji: '🍵',
    category: 'Напитки',
    defaultPurchasePrice: 9_000,
    baseRetailPrice: 14_000,
    baseDemandPerDay: 4,
    minStage: 'kiosk',
  },
  // Магазин
  {
    id: 'coffee',
    name: 'Кофе',
    emoji: '☕',
    category: 'Напитки',
    defaultPurchasePrice: 15_000,
    baseRetailPrice: 24_000,
    baseDemandPerDay: 7,
    minStage: 'shop',
  },
  {
    id: 'chocolate',
    name: 'Шоколад',
    emoji: '🍫',
    category: 'Сладости',
    defaultPurchasePrice: 8_000,
    baseRetailPrice: 13_000,
    baseDemandPerDay: 8,
    minStage: 'shop',
  },
  {
    id: 'cookies',
    name: 'Печенье',
    emoji: '🍪',
    category: 'Сладости',
    defaultPurchasePrice: 5_000,
    baseRetailPrice: 8_500,
    baseDemandPerDay: 10,
    minStage: 'shop',
  },
  {
    id: 'juice',
    name: 'Сок',
    emoji: '🧃',
    category: 'Напитки',
    defaultPurchasePrice: 7_000,
    baseRetailPrice: 11_500,
    baseDemandPerDay: 7,
    minStage: 'shop',
  },
  {
    id: 'sausage',
    name: 'Колбаса',
    emoji: '🌭',
    category: 'Мясное',
    defaultPurchasePrice: 18_000,
    baseRetailPrice: 27_000,
    baseDemandPerDay: 5,
    minStage: 'shop',
  },
  // Сеть
  {
    id: 'detergent',
    name: 'Средство для мытья',
    emoji: '🧼',
    category: 'Хозтовары',
    defaultPurchasePrice: 12_000,
    baseRetailPrice: 19_000,
    baseDemandPerDay: 6,
    minStage: 'chain',
  },
  {
    id: 'catfood',
    name: 'Корм для кошек',
    emoji: '🐱',
    category: 'Зоотовары',
    defaultPurchasePrice: 10_000,
    baseRetailPrice: 16_000,
    baseDemandPerDay: 6,
    minStage: 'chain',
  },
  {
    id: 'batteries',
    name: 'Батарейки',
    emoji: '🔋',
    category: 'Электротовары',
    defaultPurchasePrice: 8_000,
    baseRetailPrice: 14_000,
    baseDemandPerDay: 4,
    minStage: 'chain',
  },
];

export const PRODUCTS_BY_ID: Record<string, Product> = Object.fromEntries(
  PRODUCTS.map((p) => [p.id, p]),
);

export const DEFAULT_SETTINGS: Settings = { currency: 'RUB' };

export function stageIndex(stage: Stage): number {
  return STAGE_ORDER.indexOf(stage);
}

export function isStageAtLeast(stage: Stage, min: Stage): boolean {
  return stageIndex(stage) >= stageIndex(min);
}

export function isProductAvailableAtStage(product: Product, stage: Stage): boolean {
  return isStageAtLeast(stage, product.minStage);
}

export function getAvailableProducts(stage: Stage): Product[] {
  return PRODUCTS.filter((p) => isProductAvailableAtStage(p, stage));
}

export function createInitialAdaptation(): AdaptationState {
  const params: AdaptationParams = { ...INITIAL_ADAPTATION_PARAMS };
  const products: AdaptationState['products'] = {};
  for (const product of PRODUCTS) {
    products[product.id] = {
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
  return {
    params,
    initialParams: { ...params },
    products,
    lastUpdatedDay: 0,
  };
}

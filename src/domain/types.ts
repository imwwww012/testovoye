/** Доменные типы игры. Деньги — только целые копейки. */

export type Stage = 'kiosk' | 'shop' | 'chain';

export type OperationType =
  | 'PURCHASE'
  | 'SALE'
  | 'WITHDRAWAL'
  | 'EXPENSE'
  | 'MISSED_SALE'
  | 'PURCHASE_REJECTED';

export type OperationOrigin = 'manual' | 'auto' | 'generated';

export type ExpenseKind = 'rent' | 'salary' | 'expansion' | 'opening' | 'other';

export interface Product {
  id: string;
  name: string;
  emoji: string;
  category: string;
  /** Закупочная цена по умолчанию, копейки за штуку. */
  defaultPurchasePrice: number;
  /** Базовая розничная цена, копейки за штуку. */
  baseRetailPrice: number;
  /** Базовый спрос в день, штук. */
  baseDemandPerDay: number;
  /** С какого этапа товар доступен. */
  minStage: Stage;
}

export interface InventoryItem {
  qty: number;
  /** Средняя себестоимость единицы, копейки (метод средней цены). */
  avgCost: number;
  /** Розничная цена единицы, копейки. */
  price: number;
}

export interface Store {
  id: string;
  name: string;
  stage: Stage;
  /** Деньги магазина, копейки. */
  cash: number;
  inventory: Record<string, InventoryItem>;
  /** Максимум единиц товара на складе/в зале. */
  capacity: number;
  openedDay: number;
}

export interface Player {
  /** Всего забрано игроком из магазинов, копейки. */
  cashWithdrawn: number;
}

export interface OperationLine {
  productId: string;
  qty: number;
  /** Для PURCHASE — закупочная цена, для SALE/MISSED_SALE — розничная. */
  unitPrice: number;
  /** Себестоимость единицы на момент продажи (для SALE). */
  unitCost?: number;
}

export interface Operation {
  /** Монотонно растущий номер операции (keyPath в IndexedDB). */
  seq: number;
  id: string;
  day: number;
  /** Логическое время; детерминировано (не зависит от системных часов). */
  timestamp: number;
  type: OperationType;
  storeId: string;
  lines: OperationLine[];
  cashDelta: number;
  stockDeltas: Record<string, number>;
  cashBefore: number;
  cashAfter: number;
  origin: OperationOrigin;
  ruleId?: string;
  note: string;
  expenseKind?: ExpenseKind;
  /** Для EXPENSE('opening'): описание нового магазина, который получает кассу. */
  fundedStore?: {
    storeId: string;
    name: string;
    stage: Stage;
    cash: number;
  };
}

export interface AutomationRule {
  id: string;
  storeId: string;
  productId: string;
  /** Если остаток ниже threshold — заказать orderQty штук. */
  threshold: number;
  orderQty: number;
  enabled: boolean;
  createdAtDay: number;
}

export interface AdaptationParams {
  alpha: number;
  windowDays: number;
  min: number;
  max: number;
}

export interface AdaptationDayRecord {
  day: number;
  sold: number;
  missed: number;
  /** Наблюдаемый спрос / базовый спрос за день. */
  ratio: number;
  /** EMA после обновления. */
  ema: number;
  /** Коэффициент после обновления. */
  coefficient: number;
}

export interface AdaptationProductState {
  coefficient: number;
  ema: number;
  history: AdaptationDayRecord[];
  totalSold: number;
  totalMissed: number;
  lastSold: number;
  lastMissed: number;
  lastUpdatedDay: number;
}

export interface AdaptationState {
  params: AdaptationParams;
  initialParams: AdaptationParams;
  products: Record<string, AdaptationProductState>;
  lastUpdatedDay: number;
}

export interface StageProgress {
  currentStage: Stage;
  reached: Stage[];
  upgradedAt: Partial<Record<Stage, number>>;
}

export interface Settings {
  currency: 'RUB';
}

/** Снимок состояния: всё, кроме журнала операций (персистится в localStorage). */
export interface GameSnapshot {
  day: number;
  seed: number;
  stores: Store[];
  player: Player;
  stageProgress: StageProgress;
  automationRules: AutomationRule[];
  adaptation: AdaptationState;
  settings: Settings;
  /** Номер последней операции, учтённой в снимке. */
  lastSeq: number;
}

/** Полное игровое состояние: снимок + журнал операций (журнал — источник правды). */
export interface GameState extends GameSnapshot {
  operations: Operation[];
}

export type ActionResultCode =
  | 'OK'
  | 'INSUFFICIENT_FUNDS'
  | 'CAPACITY_EXCEEDED'
  | 'OUT_OF_STOCK'
  | 'EXCEEDS_BALANCE'
  | 'STORE_NOT_FOUND'
  | 'PRODUCT_NOT_FOUND'
  | 'PRODUCT_LOCKED'
  | 'INVALID_ORDER'
  | 'INVALID_INPUT'
  | 'RULE_NOT_FOUND'
  | 'STAGE_LOCKED'
  | 'REQUIREMENTS_NOT_MET'
  | 'LIMIT_REACHED';

export interface ActionResult<T = undefined> {
  state: GameState;
  ok: boolean;
  code: ActionResultCode;
  message: string;
  /** Операции, созданные именно этим действием. */
  created: Operation[];
  data?: T;
}

export interface OrderItem {
  productId: string;
  qty: number;
}

export interface DaySummary {
  day: number;
  revenue: number;
  unitsSold: number;
  salesCount: number;
  missedUnits: number;
  missedCount: number;
  expenseTotal: number;
  autoPurchases: number;
  autoRejected: number;
}

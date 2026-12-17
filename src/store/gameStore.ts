import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import * as domain from '../domain';
import type {
  ActionResult,
  ActionResultCode,
  AdaptationState,
  AutomationRule,
  DaySummary,
  GameSnapshot,
  GameState,
  Operation,
  OrderItem,
  Player,
  PurchaseData,
  RuleInput,
  RulePatch,
  SaleData,
  Settings,
  SimulationSummary,
  Stage,
  StageProgress,
  Store,
} from '../domain';
import * as ledgerDb from '../storage/ledgerDb';
import {
  SNAPSHOT_STORAGE_KEY,
  SNAPSHOT_VERSION,
  clearSnapshotStorage,
  snapshotStateStorage,
} from './snapshotStorage';

/** Размер чанка операций при симуляции (запись в IDB и обновление снимка). */
export const SIMULATION_FLUSH_SIZE = 1000;
/** Как часто обновлять прогресс в UI, если чанк ещё не набрался. */
export const SIMULATION_PROGRESS_STEP = 10;

export type LedgerStatus = 'loading' | 'ready' | 'unavailable';

export interface SimulationProgress {
  active: boolean;
  totalDays: number;
  completedDays: number;
  operationsCreated: number;
}

export interface PersistenceState {
  ledger: LedgerStatus;
  error: string | null;
  /** Предупреждение для пользователя (IDB недоступна, журнал неполный). */
  warning: string | null;
  /** Разовое уведомление (например, удалены осиротевшие операции). */
  notice: string | null;
  saving: boolean;
  simulation: SimulationProgress | null;
}

export type StoreActionResult<T = undefined> = Omit<ActionResult<T>, 'state'>;

export interface GameStoreActions {
  hydrate: () => Promise<void>;
  retryLoad: () => Promise<void>;
  dismissNotice: () => void;
  purchase: (order: { storeId: string; items: OrderItem[] }) => Promise<StoreActionResult<PurchaseData>>;
  sell: (order: { storeId: string; productId: string; qty: number }) => Promise<StoreActionResult<SaleData>>;
  withdraw: (order: { storeId: string; amount: number }) => Promise<StoreActionResult<{ amount: number; cashAfter: number }>>;
  setStorePrice: (input: { storeId: string; productId: string; price: number }) => Promise<StoreActionResult>;
  addRule: (input: RuleInput) => Promise<StoreActionResult<{ rule: AutomationRule }>>;
  updateRule: (ruleId: string, patch: RulePatch) => Promise<StoreActionResult<{ rule: AutomationRule }>>;
  toggleRule: (ruleId: string) => Promise<StoreActionResult<{ rule: AutomationRule }>>;
  removeRule: (ruleId: string) => Promise<StoreActionResult>;
  advanceDay: () => Promise<StoreActionResult<DaySummary>>;
  simulateDays: (days: number) => Promise<StoreActionResult<SimulationSummary>>;
  resetAdaptation: () => Promise<StoreActionResult>;
  upgradeStage: () => Promise<StoreActionResult<{ from: Stage; to: Stage }>>;
  openNewStore: (name?: string) => Promise<StoreActionResult<{ store: Store }>>;
  newGame: (options?: { seed?: number }) => Promise<StoreActionResult>;
}

export interface GameStore extends GameSnapshot, GameStoreActions {
  /** Рабочая копия журнала в памяти; в localStorage не персистится. */
  operations: Operation[];
  persistence: PersistenceState;
}

function initialPersistence(): PersistenceState {
  return {
    ledger: 'loading',
    error: null,
    warning: null,
    notice: null,
    saving: false,
    simulation: null,
  };
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/** Снимок из полного доменного состояния (без журнала). */
export function snapshotOfDomainState(state: GameState): GameSnapshot {
  return {
    day: state.day,
    seed: state.seed,
    stores: state.stores,
    player: state.player,
    stageProgress: state.stageProgress,
    automationRules: state.automationRules,
    adaptation: state.adaptation,
    settings: state.settings,
    lastSeq: state.lastSeq,
  };
}

/** Снимок из состояния стора (без operations и runtime-полей). */
export function snapshotOfStore(state: GameStore): GameSnapshot {
  return {
    day: state.day,
    seed: state.seed,
    stores: state.stores,
    player: state.player,
    stageProgress: state.stageProgress,
    automationRules: state.automationRules,
    adaptation: state.adaptation,
    settings: state.settings,
    lastSeq: state.lastSeq,
  };
}

/** Собирает полное доменное состояние из снимка и журнала в памяти. */
export function toDomainState(state: GameStore): GameState {
  return { ...snapshotOfStore(state), operations: state.operations };
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * Миграция снимка. Снимки версии 0 могли содержать operations в localStorage —
 * они отбрасываются (журнал теперь живёт только в IndexedDB).
 */
export function migrateSnapshot(persisted: unknown, _version: number): GameSnapshot {
  const base = snapshotOfDomainState(domain.createInitialState());
  if (!persisted || typeof persisted !== 'object') return base;
  const raw = persisted as Record<string, unknown>;

  const stores =
    Array.isArray(raw.stores) && raw.stores.length > 0 ? (raw.stores as Store[]) : base.stores;
  const rawPlayer = (raw.player ?? {}) as Partial<Player>;
  const rawProgress = raw.stageProgress as Partial<StageProgress> | undefined;
  const rawAdaptation = raw.adaptation as Partial<AdaptationState> | undefined;
  const rawSettings = (raw.settings ?? {}) as Partial<Settings>;
  const rawRules = raw.automationRules;

  const params =
    rawAdaptation?.params && typeof rawAdaptation.params === 'object'
      ? { ...base.adaptation.params, ...rawAdaptation.params }
      : base.adaptation.params;
  const initialParams =
    rawAdaptation?.initialParams && typeof rawAdaptation.initialParams === 'object'
      ? { ...params, ...rawAdaptation.initialParams }
      : rawAdaptation?.params
        ? { ...params }
        : base.adaptation.initialParams;
  const products =
    rawAdaptation?.products && typeof rawAdaptation.products === 'object'
      ? { ...base.adaptation.products, ...rawAdaptation.products }
      : base.adaptation.products;

  const adaptation: AdaptationState = rawAdaptation
    ? {
        params,
        initialParams,
        products,
        lastUpdatedDay: Math.max(0, numberOr(rawAdaptation.lastUpdatedDay, 0)),
      }
    : base.adaptation;

  const stageProgress: StageProgress =
    rawProgress && typeof rawProgress.currentStage === 'string'
      ? {
          currentStage: rawProgress.currentStage as Stage,
          reached: Array.isArray(rawProgress.reached)
            ? (rawProgress.reached as Stage[])
            : [rawProgress.currentStage as Stage],
          upgradedAt:
            rawProgress.upgradedAt && typeof rawProgress.upgradedAt === 'object'
              ? rawProgress.upgradedAt
              : {},
        }
      : base.stageProgress;

  return {
    day: Math.max(0, Math.trunc(numberOr(raw.day, base.day))),
    seed: numberOr(raw.seed, base.seed),
    stores,
    player: {
      cashWithdrawn: Math.max(0, Math.trunc(numberOr(rawPlayer.cashWithdrawn, 0))),
    },
    stageProgress,
    automationRules: Array.isArray(rawRules) ? (rawRules as AutomationRule[]) : [],
    adaptation,
    settings: { ...base.settings, ...rawSettings, currency: 'RUB' },
    lastSeq: Math.max(0, Math.trunc(numberOr(raw.lastSeq, 0))),
  };
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof setTimeout === 'function') setTimeout(resolve, 0);
    else resolve();
  });
}

export function createGameStore() {
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(task: () => Promise<T> | T): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  const initial = domain.createInitialState();

  return create<GameStore>()(
    persist(
      (set, get) => {
        const getDomain = (): GameState => ({
          ...snapshotOfStore(get()),
          operations: get().operations,
        });

        /**
         * Сохраняет результат доменного действия:
         * 1) операции сразу в память; 2) в IDB одной транзакцией; 3) только потом снимок в localStorage.
         */
        const commitResult = async <T>(
          result: ActionResult<T>,
          prev: GameState,
        ): Promise<StoreActionResult<T>> => {
          const { state: next, ...rest } = result;
          if (next === prev) return rest; // валидационная ошибка: ничего не изменилось

          if (result.created.length === 0) {
            // изменение только снимка (правила, цена, сброс адаптации) — журнал не трогаем
            set(snapshotOfDomainState(next));
            return rest;
          }

          // 1. Операции сразу в памяти (снимок в localStorage пока старый — с прежним lastSeq).
          set({ operations: next.operations });

          // 2. Затем операции в IndexedDB.
          if (get().persistence.ledger !== 'unavailable') {
            try {
              await ledgerDb.appendBatch(result.created);
            } catch (error) {
              const message = errorMessage(error);
              set({
                persistence: {
                  ...get().persistence,
                  ledger: 'unavailable',
                  error: message,
                  warning: `Не удалось записать журнал в IndexedDB (${message}). Игра продолжает работать без сохранения журнала.`,
                },
              });
            }
          }

          // 3. И только после успешной/неуспешной попытки — обновляем снимок (persist пишет в localStorage).
          set(snapshotOfDomainState(next));
          return rest;
        };

        const runDomain = <T>(
          action: (state: GameState) => ActionResult<T>,
        ): Promise<StoreActionResult<T>> =>
          enqueue(async () => {
            const prev = getDomain();
            const result = action(prev);
            return commitResult(result, prev);
          });

        const hydrateImpl = async (): Promise<void> => {
          set({ persistence: { ...get().persistence, ledger: 'loading', error: null } });
          try {
            const loaded = await ledgerDb.loadAll();
            const lastSeq = get().lastSeq;
            const orphans = loaded.filter((op) => op.seq > lastSeq);
            let kept = loaded;
            let notice = get().persistence.notice;
            if (orphans.length > 0) {
              await ledgerDb.truncateAfter(lastSeq);
              kept = loaded
                .filter((op) => op.seq <= lastSeq)
                .sort((a, b) => a.seq - b.seq);
              notice = `Удалены осиротевшие операции (${orphans.length} шт.): их seq больше lastSeq снимка (${lastSeq}).`;
            }
            const expected = lastSeq;
            const incomplete =
              expected === 0
                ? kept.length > 0
                : kept.length !== expected || kept.some((op, index) => op.seq !== index + 1);
            const warning = incomplete
              ? `Журнал неполный: снимок учитывает ${expected} операций, в IndexedDB найдено ${kept.length}. Сверка покажет расхождение.`
              : null;
            set({
              operations: kept,
              persistence: {
                ...get().persistence,
                ledger: 'ready',
                error: null,
                warning,
                notice,
              },
            });
          } catch (error) {
            const message = errorMessage(error);
            set({
              persistence: {
                ...get().persistence,
                ledger: 'unavailable',
                error: message,
                warning: `IndexedDB недоступна (${message}). Игра продолжает работать без сохранения журнала.`,
              },
            });
          }
        };

        const simulateImpl = async (days: number): Promise<StoreActionResult<SimulationSummary>> => {
          if (!Number.isInteger(days) || days < 1 || days > 90) {
            return {
              ok: false,
              code: 'INVALID_INPUT' as ActionResultCode,
              message: 'Число дней симуляции должно быть целым от 1 до 90',
              created: [],
            };
          }

          const workingState: GameState = getDomain();
          let working = workingState;
          let ledgerStatus: LedgerStatus = get().persistence.ledger;
          let ledgerError = get().persistence.error;
          let ledgerWarning = get().persistence.warning;
          let pending: Operation[] = [];
          const allCreated: Operation[] = [];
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

          const flushChunk = async (completedDays: number): Promise<void> => {
            if (pending.length > 0 && ledgerStatus !== 'unavailable') {
              try {
                await ledgerDb.appendBatch(pending);
              } catch (error) {
                ledgerStatus = 'unavailable';
                ledgerError = errorMessage(error);
                ledgerWarning = `Не удалось записать журнал симуляции в IndexedDB (${ledgerError}). Игра продолжает работать без сохранения журнала.`;
              }
            }
            pending = [];
            set({
              ...snapshotOfDomainState(working),
              operations: working.operations,
              persistence: {
                ...get().persistence,
                ledger: ledgerStatus,
                error: ledgerError,
                warning: ledgerWarning,
                saving: false,
                simulation: {
                  active: true,
                  totalDays: days,
                  completedDays,
                  operationsCreated: allCreated.length,
                },
              },
            });
          };

          for (let i = 0; i < days; i += 1) {
            const dayResult = domain.advanceDay(working, { origin: 'generated' });
            working = dayResult.state;
            if (dayResult.created.length > 0) {
              allCreated.push(...dayResult.created);
              pending.push(...dayResult.created);
            }
            if (dayResult.data) {
              totals.unitsSold += dayResult.data.unitsSold;
              totals.missedUnits += dayResult.data.missedUnits;
              totals.revenue += dayResult.data.revenue;
              totals.expenseTotal += dayResult.data.expenseTotal;
              totals.autoPurchases += dayResult.data.autoPurchases;
              totals.autoRejected += dayResult.data.autoRejected;
            }
            const isLast = i === days - 1;
            if (pending.length >= SIMULATION_FLUSH_SIZE || isLast) {
              await flushChunk(i + 1);
              if (!isLast) await yieldToUi();
            } else if ((i + 1) % SIMULATION_PROGRESS_STEP === 0) {
              set({
                persistence: {
                  ...get().persistence,
                  simulation: {
                    active: true,
                    totalDays: days,
                    completedDays: i + 1,
                    operationsCreated: allCreated.length,
                  },
                },
              });
              await yieldToUi();
            }
          }

          totals.operationsCreated = allCreated.length;
          set({
            persistence: {
              ...get().persistence,
              ledger: ledgerStatus,
              error: ledgerError,
              warning: ledgerWarning,
              simulation: null,
            },
          });
          return {
            ok: true,
            code: 'OK',
            message: `Симуляция ${days} дн.: создано ${allCreated.length} операций, продано ${totals.unitsSold} шт. на ${domain.formatMoney(totals.revenue)}, упущено ${totals.missedUnits} шт., расходы ${domain.formatMoney(totals.expenseTotal)}`,
            created: allCreated,
            data: totals,
          };
        };

        return {
          ...snapshotOfDomainState(initial),
          operations: [],
          persistence: initialPersistence(),

          hydrate: () => enqueue(hydrateImpl),
          retryLoad: () => get().hydrate(),
          dismissNotice: () => {
            set({ persistence: { ...get().persistence, notice: null } });
          },

          purchase: (order) => runDomain((state) => domain.purchase(state, order)),
          sell: (order) => runDomain((state) => domain.sell(state, order)),
          withdraw: (order) => runDomain((state) => domain.withdraw(state, order)),
          setStorePrice: (input) => runDomain((state) => domain.setStorePrice(state, input)),
          addRule: (input) => runDomain((state) => domain.addRule(state, input)),
          updateRule: (ruleId, patch) => runDomain((state) => domain.updateRule(state, ruleId, patch)),
          toggleRule: (ruleId) => runDomain((state) => domain.toggleRule(state, ruleId)),
          removeRule: (ruleId) => runDomain((state) => domain.removeRule(state, ruleId)),
          advanceDay: () =>
            runDomain((state) => domain.advanceDay(state, { origin: 'auto' })),
          simulateDays: (days) => enqueue(() => simulateImpl(days)),
          resetAdaptation: () =>
            enqueue(async () => {
              const prev = getDomain();
              const next = domain.resetAdaptation(prev);
              return commitResult(
                {
                  state: next,
                  ok: true,
                  code: 'OK',
                  message:
                    'Адаптация сброшена: коэффициенты и параметры возвращены к начальным. Журнал и деньги не изменены.',
                  created: [],
                },
                prev,
              );
            }),
          upgradeStage: () => runDomain((state) => domain.upgradeStage(state)),
          openNewStore: (name) => runDomain((state) => domain.openNewStore(state, name)),

          newGame: (options) =>
            enqueue(async () => {
              const fresh = domain.createInitialState(options?.seed ?? domain.DEFAULT_SEED);
              let ledger: LedgerStatus = 'ready';
              let error: string | null = null;
              let warning: string | null = null;
              try {
                await ledgerDb.clear();
              } catch (err) {
                error = errorMessage(err);
                ledger = 'unavailable';
                warning = `Не удалось очистить журнал в IndexedDB (${error}). Игра продолжает работать без сохранения журнала.`;
              }
              // Сначала убираем старый снимок, затем set() записывает поверх свежий снимок
              // новой игры (persist пишет его в localStorage синхронно).
              clearSnapshotStorage();
              set({
                ...snapshotOfDomainState(fresh),
                operations: [],
                persistence: {
                  ledger,
                  error,
                  warning,
                  notice: null,
                  saving: false,
                  simulation: null,
                },
              });
              return {
                ok: true,
                code: 'OK' as ActionResultCode,
                message: 'Новая игра: снимок в localStorage и журнал в IndexedDB очищены',
                created: [],
              };
            }),
        };
      },
      {
        name: SNAPSHOT_STORAGE_KEY,
        version: SNAPSHOT_VERSION,
        storage: createJSONStorage<GameSnapshot>(() => snapshotStateStorage as StateStorage)!,
        partialize: (state) => snapshotOfStore(state),
        migrate: (persistedState, version) => migrateSnapshot(persistedState, version),
      },
    ),
  );
}

export type GameStoreHook = ReturnType<typeof createGameStore>;

/** Основной экземпляр стора для приложения. */
export const useGameStore = createGameStore();

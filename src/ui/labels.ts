import type { ExpenseKind, OperationOrigin, OperationType } from '../domain';

/** Варианты Bootstrap-бейджей, используемые в UI. */
export type BadgeVariant =
  | 'primary'
  | 'secondary'
  | 'success'
  | 'danger'
  | 'warning'
  | 'info'
  | 'light'
  | 'dark';

export const OPERATION_TYPE_LABELS: Record<OperationType, string> = {
  PURCHASE: 'Поставка',
  SALE: 'Продажа',
  WITHDRAWAL: 'Изъятие игроком',
  EXPENSE: 'Расход',
  MISSED_SALE: 'Упущенная продажа',
  PURCHASE_REJECTED: 'Отказ поставки',
};

export const OPERATION_TYPE_BADGES: Record<OperationType, BadgeVariant> = {
  PURCHASE: 'primary',
  SALE: 'success',
  WITHDRAWAL: 'warning',
  EXPENSE: 'secondary',
  MISSED_SALE: 'danger',
  PURCHASE_REJECTED: 'dark',
};

export const ORIGIN_LABELS: Record<OperationOrigin, string> = {
  manual: 'вручную',
  auto: 'автоматизация',
  generated: 'симуляция',
};

export const ORIGIN_BADGES: Record<OperationOrigin, BadgeVariant> = {
  manual: 'light',
  auto: 'info',
  generated: 'secondary',
};

export const EXPENSE_KIND_LABELS: Record<ExpenseKind, string> = {
  rent: 'Аренда',
  salary: 'Зарплата',
  expansion: 'Расширение',
  opening: 'Открытие магазина',
  other: 'Прочее',
};

export const ISSUE_KIND_LABELS: Record<string, string> = {
  cash: 'Деньги',
  stock: 'Остатки',
  avgCost: 'Себестоимость',
  withdrawn: 'Изъятия',
  store: 'Магазин',
  journal: 'Журнал',
};

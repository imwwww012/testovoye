import { formatMoney } from '../domain';
import { parseRublesToKopecks } from './formatters';

export interface WithdrawPreset {
  key: 'quarter' | 'half' | 'all';
  label: string;
  /** Сумма в копейках, всегда целая и не больше кассы. */
  amount: number;
}

/**
 * Быстрые суммы для изъятия: 25%, 50% и всё.
 * Дубликаты и нулевые суммы отбрасываются — кнопки не должны повторяться.
 */
export function buildWithdrawPresets(cash: number): WithdrawPreset[] {
  const safeCash = Number.isFinite(cash) ? Math.max(0, Math.trunc(cash)) : 0;
  const variants: WithdrawPreset[] = [
    { key: 'quarter', label: '25%', amount: Math.floor(safeCash / 4) },
    { key: 'half', label: '50%', amount: Math.floor(safeCash / 2) },
    { key: 'all', label: 'Всё', amount: safeCash },
  ];
  const seen = new Set<number>();
  return variants.filter((preset) => {
    if (preset.amount <= 0 || seen.has(preset.amount)) return false;
    seen.add(preset.amount);
    return true;
  });
}

export interface WithdrawValidation {
  /** Сумма в копейках или null, если ввод не принят. */
  amount: number | null;
  error: string | null;
}

/** Проверка суммы изъятия: больше нуля, целые копейки и не больше кассы. */
export function parseWithdrawAmount(input: string, cash: number): WithdrawValidation {
  const trimmed = input.trim();
  if (trimmed === '') return { amount: null, error: 'Укажите сумму изъятия' };
  const amount = parseRublesToKopecks(trimmed);
  if (amount === null) {
    return { amount: null, error: 'Введите сумму больше нуля, например 1500 или 1500,50' };
  }
  if (amount > cash) {
    return { amount: null, error: `В кассе только ${formatMoney(cash)}` };
  }
  return { amount, error: null };
}

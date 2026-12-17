import type { Operation } from '../domain';

/** Операция создана сработавшим правилом автоматизации. */
export function isRuleTrigger(operation: Operation): boolean {
  return (
    Boolean(operation.ruleId) &&
    (operation.type === 'PURCHASE' || operation.type === 'PURCHASE_REJECTED')
  );
}

/** Лента срабатываний правил, сначала новые. */
export function listRuleTriggers(operations: readonly Operation[]): Operation[] {
  return operations.filter(isRuleTrigger).sort((a, b) => b.seq - a.seq);
}

export interface RuleTriggerStats {
  total: number;
  purchases: number;
  rejected: number;
  units: number;
  spent: number;
}

/** Сводка по всем срабатываниям: закупки, отказы, единицы и потраченные деньги. */
export function summarizeRuleTriggers(operations: readonly Operation[]): RuleTriggerStats {
  const stats: RuleTriggerStats = {
    total: 0,
    purchases: 0,
    rejected: 0,
    units: 0,
    spent: 0,
  };

  for (const operation of operations) {
    if (!isRuleTrigger(operation)) continue;
    stats.total += 1;
    if (operation.type === 'PURCHASE_REJECTED') {
      stats.rejected += 1;
      continue;
    }
    stats.purchases += 1;
    for (const line of operation.lines) stats.units += line.qty;
    stats.spent += -operation.cashDelta;
  }

  return stats;
}

/** Параметры правила на момент срабатывания, восстановленные из note операции. */
export function ruleParamsFromNote(
  note: string,
): { threshold: number; orderQty: number } | null {
  const match = /<\s*(\d+)\s*→\s*(\d+)\s*шт\./.exec(note);
  if (!match) return null;
  return { threshold: Number(match[1]), orderQty: Number(match[2]) };
}

/** Последнее срабатывание каждого правила (по номеру операции). */
export function lastTriggerByRule(operations: readonly Operation[]): Map<string, Operation> {
  const result = new Map<string, Operation>();
  for (const operation of operations) {
    if (!isRuleTrigger(operation) || !operation.ruleId) continue;
    const current = result.get(operation.ruleId);
    if (!current || operation.seq > current.seq) result.set(operation.ruleId, operation);
  }
  return result;
}

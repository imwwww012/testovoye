import { describe, expect, it } from 'vitest';
import { buildWithdrawPresets, parseWithdrawAmount } from '../withdraw';

describe('Изъятие денег: быстрые суммы', () => {
  it('делит кассу на 25%, 50% и всё', () => {
    expect(buildWithdrawPresets(100_000)).toEqual([
      { key: 'quarter', label: '25%', amount: 25_000 },
      { key: 'half', label: '50%', amount: 50_000 },
      { key: 'all', label: 'Всё', amount: 100_000 },
    ]);
  });

  it('не показывает нулевые и повторяющиеся кнопки', () => {
    expect(buildWithdrawPresets(0)).toEqual([]);
    expect(buildWithdrawPresets(-500)).toEqual([]);
    expect(buildWithdrawPresets(1)).toEqual([
      { key: 'all', label: 'Всё', amount: 1 },
    ]);
    expect(buildWithdrawPresets(3)).toEqual([
      { key: 'half', label: '50%', amount: 1 },
      { key: 'all', label: 'Всё', amount: 3 },
    ]);
  });

  it('округляет доли вниз до целых копеек', () => {
    expect(buildWithdrawPresets(101).map((preset) => preset.amount)).toEqual([25, 50, 101]);
  });
});

describe('Изъятие денег: проверка суммы', () => {
  it('принимает рубли и копейки', () => {
    expect(parseWithdrawAmount('1500', 200_000)).toEqual({ amount: 150_000, error: null });
    expect(parseWithdrawAmount('1500,50', 200_000)).toEqual({ amount: 150_050, error: null });
    expect(parseWithdrawAmount('1 234,56', 200_000)).toEqual({ amount: 123_456, error: null });
  });

  it('объясняет пустой, нулевой и нечисловой ввод', () => {
    expect(parseWithdrawAmount('', 100_000).error).toBe('Укажите сумму изъятия');
    expect(parseWithdrawAmount('0', 100_000).error).toContain('больше нуля');
    expect(parseWithdrawAmount('abc', 100_000).error).toContain('больше нуля');
    expect(parseWithdrawAmount('10,999', 100_000).error).toContain('больше нуля');
  });

  it('не даёт забрать больше кассы', () => {
    const result = parseWithdrawAmount('1000,01', 100_000);
    expect(result.amount).toBeNull();
    expect(result.error).toContain('В кассе только');
  });

  it('разрешает забрать всю кассу', () => {
    expect(parseWithdrawAmount('1000', 100_000)).toEqual({ amount: 100_000, error: null });
  });
});

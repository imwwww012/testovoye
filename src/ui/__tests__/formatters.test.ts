import { describe, expect, it } from 'vitest';
import { formatPercent, kopecksToInput, parseRublesToKopecks, pluralRu } from '../formatters';

describe('Ввод и вывод денег в UI', () => {
  it('parseRublesToKopecks понимает рубли с копейками и пробелами', () => {
    expect(parseRublesToKopecks('45')).toBe(4_500);
    expect(parseRublesToKopecks('45,5')).toBe(4_550);
    expect(parseRublesToKopecks('45.50')).toBe(4_550);
    expect(parseRublesToKopecks(' 1 234,56 ')).toBe(123_456);
    expect(parseRublesToKopecks('0,01')).toBe(1);
  });

  it('parseRublesToKopecks отклоняет мусор и неположительные суммы', () => {
    for (const bad of ['', '   ', 'abc', '0', '-10', '1,234', '1.234', '1,2,3', '45 ₽', '1e3']) {
      expect(parseRublesToKopecks(bad)).toBeNull();
    }
  });

  it('kopecksToInput форматирует копейки в рубли с двумя знаками', () => {
    expect(kopecksToInput(4_500)).toBe('45,00');
    expect(kopecksToInput(4_555)).toBe('45,55');
    expect(kopecksToInput(0)).toBe('0,00');
    expect(kopecksToInput(Number.NaN)).toBe('0,00');
  });

  it('formatPercent и pluralRu работают по правилам русского языка', () => {
    expect(formatPercent(0.734)).toBe('73%');
    expect(formatPercent(Number.NaN)).toBe('—');
    expect(pluralRu(1, 'день', 'дня', 'дней')).toBe('день');
    expect(pluralRu(3, 'день', 'дня', 'дней')).toBe('дня');
    expect(pluralRu(11, 'день', 'дня', 'дней')).toBe('дней');
    expect(pluralRu(21, 'день', 'дня', 'дней')).toBe('день');
  });
});

/** Ввод цены в рублях («45», «45,5», «1 234,56») → целые копейки. */
export function parseRublesToKopecks(value: string): number | null {
  const normalized = value.trim().replace(/\s+/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const rubles = Number(normalized);
  if (!Number.isFinite(rubles) || rubles <= 0) return null;
  return Math.round(rubles * 100);
}

/** Копейки → строка для поля ввода в рублях: 4550 → «45,50». */
export function kopecksToInput(kopecks: number): string {
  const safe = Number.isFinite(kopecks) ? Math.trunc(kopecks) : 0;
  return (safe / 100).toFixed(2).replace('.', ',');
}

/** 0.734 → «73%». */
export function formatPercent(ratio: number): string {
  if (!Number.isFinite(ratio)) return '—';
  return `${Math.round(ratio * 100)}%`;
}

/**
 * Поле дня: пустая строка — без ограничения (null), иначе целое ≥ 0.
 * Невалидный ввод тоже даёт null — UI отдельно подсвечивает поле.
 */
export function parseDayInput(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
}

/** Склонение по числу: pluralRu(3, 'день', 'дня', 'дней') → «дня». */
export function pluralRu(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.trunc(n)) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}

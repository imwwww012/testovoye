/** Форматирование копеек в рубли: 123456 -> "1 234,56 ₽". */
export function formatMoney(kopecks: number): string {
  const safe = Number.isFinite(kopecks) ? Math.trunc(kopecks) : 0;
  const sign = safe < 0 ? '−' : '';
  const abs = Math.abs(safe);
  const rub = Math.floor(abs / 100);
  const cents = abs % 100;
  const grouped = String(rub).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${sign}${grouped},${String(cents).padStart(2, '0')} ₽`;
}

/** Копейки -> целые рубли (для подсказок). */
export function kopecksToRubles(kopecks: number): number {
  return kopecks / 100;
}

export function rublesToKopecks(rubles: number): number {
  return Math.round(rubles * 100);
}

export function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

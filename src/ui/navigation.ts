/** Ключи вкладок приложения. */
export type TabKey =
  | 'world'
  | 'products'
  | 'journal'
  | 'report'
  | 'automation'
  | 'adaptation'
  | 'growth';

export interface TabConfig {
  key: TabKey;
  /** Полная подпись для верхней навигации и заголовков. */
  label: string;
  /** Короткая подпись для нижней навигации на узких экранах. */
  shortLabel: string;
  icon: string;
}

/** Единый список вкладок: верхняя и нижняя навигация строятся из него. */
export const TABS: readonly TabConfig[] = [
  { key: 'world', label: 'Мир', shortLabel: 'Мир', icon: '🌍' },
  { key: 'products', label: 'Товары и склад', shortLabel: 'Товары', icon: '📦' },
  { key: 'journal', label: 'Операции', shortLabel: 'Журнал', icon: '🧾' },
  { key: 'report', label: 'Отчёт и сверка', shortLabel: 'Отчёт', icon: '📊' },
  { key: 'automation', label: 'Автоматизация', shortLabel: 'Авто', icon: '🤖' },
  { key: 'adaptation', label: 'Адаптация', shortLabel: 'Адапт.', icon: '🧠' },
  { key: 'growth', label: 'Рост', shortLabel: 'Рост', icon: '🌱' },
];

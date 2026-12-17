import { describe, expect, it } from 'vitest';
import { TABS, type TabKey } from '../navigation';

const EXPECTED_KEYS: TabKey[] = [
  'world',
  'products',
  'journal',
  'report',
  'automation',
  'adaptation',
  'growth',
];

describe('Навигация приложения', () => {
  it('содержит все вкладки в порядке сценария', () => {
    expect(TABS.map((tab) => tab.key)).toEqual(EXPECTED_KEYS);
  });

  it('не дублирует ключи и подписи', () => {
    expect(new Set(TABS.map((tab) => tab.key)).size).toBe(TABS.length);
    expect(new Set(TABS.map((tab) => tab.label)).size).toBe(TABS.length);
    expect(new Set(TABS.map((tab) => tab.shortLabel)).size).toBe(TABS.length);
  });

  it('даёт каждой вкладке иконку и короткую подпись для нижнего меню', () => {
    for (const tab of TABS) {
      expect(tab.icon.length).toBeGreaterThan(0);
      expect(tab.label.length).toBeGreaterThan(0);
      expect(tab.shortLabel.length).toBeGreaterThan(0);
      expect(tab.shortLabel.length).toBeLessThanOrEqual(8);
    }
  });
});

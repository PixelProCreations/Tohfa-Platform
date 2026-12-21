/**
 * The warehouse order-workflow screens (stock check, cancel, issue, delivery prep,
 * dispatch) must not render half in English: the Tamil catalogue carries exactly
 * the English key set, the same {{placeholders}} per key, and no empty strings.
 */
import { describe, expect, it } from 'vitest';
import en from '../i18n/ordersWorkflow.en.json';
import ta from '../i18n/ordersWorkflow.ta.json';

const placeholders = (s: string): string[] => [...new Set([...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]!))].sort();
const enDict = en as Record<string, string>;
const taDict = ta as Record<string, string>;

describe('ordersWorkflow Tamil catalogue parity', () => {
  it('has exactly the English key set', () => {
    expect(Object.keys(taDict).sort()).toEqual(Object.keys(enDict).sort());
  });

  it('has no empty Tamil strings', () => {
    for (const [key, value] of Object.entries(taDict)) {
      expect(value.trim().length, key).toBeGreaterThan(0);
    }
  });

  it('keeps identical {{placeholders}} per key', () => {
    for (const key of Object.keys(enDict)) {
      expect(placeholders(taDict[key] ?? ''), key).toEqual(placeholders(enDict[key]!));
    }
  });
});

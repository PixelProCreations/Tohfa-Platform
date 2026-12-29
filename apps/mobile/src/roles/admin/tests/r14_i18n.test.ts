/** Every moduleWiring string exists in English and Tamil, with the same placeholders. */
import { describe, expect, it } from 'vitest';
import en from '../i18n/moduleWiring.en.json';
import ta from '../i18n/moduleWiring.ta.json';

const holes = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort();

describe('moduleWiring catalogue', () => {
  it('has the same keys and placeholders in English and Tamil, and no empty text', () => {
    expect(Object.keys(ta).sort()).toEqual(Object.keys(en).sort());
    for (const [key, text] of Object.entries(en)) {
      const tamil = (ta as Record<string, string>)[key]!;
      expect(text.trim(), key).not.toBe('');
      expect(tamil.trim(), key).not.toBe('');
      expect(holes(tamil), key).toEqual(holes(text));
    }
  });
});

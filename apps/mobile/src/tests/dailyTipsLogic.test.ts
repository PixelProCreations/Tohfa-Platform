import { describe, expect, it } from 'vitest';
import { clampTipIndex, STATIC_TIP_PAGES, tipPagesFor, type TipsState } from '../roles/farmer/screens/dashboard/dailyTipsLogic';

const tip = (over: Partial<{ id: string; title: string; body: string; titleTa: string | null; bodyTa: string | null; imageUrl: string | null }> = {}) => ({
  id: 'a',
  title: 'Mulch',
  body: 'Mulch soil',
  titleTa: null,
  bodyTa: null,
  imageUrl: null,
  ...over,
});

describe('farmer Tip of the Day pages', () => {
  it('falls back to the static tips while loading, on error and when empty', () => {
    expect(tipPagesFor({ kind: 'loading' }, 'en')).toBe(STATIC_TIP_PAGES);
    expect(tipPagesFor({ kind: 'error' }, 'ta')).toBe(STATIC_TIP_PAGES);
    expect(tipPagesFor({ kind: 'ready', items: [] }, 'en')).toBe(STATIC_TIP_PAGES);
    expect(STATIC_TIP_PAGES).toHaveLength(3);
  });

  it('shows server tips with their picture, one page each', () => {
    const state: TipsState = { kind: 'ready', items: [tip({ id: '1', imageUrl: 'https://x/1.jpg' }), tip({ id: '2' })] };
    const pages = tipPagesFor(state, 'en');
    expect(pages).toHaveLength(2);
    expect(pages[0]).toMatchObject({ kind: 'server', key: '1', title: 'Mulch', imageUrl: 'https://x/1.jpg' });
    expect(pages[1]).toMatchObject({ imageUrl: null });
  });

  it('uses Tamil per field when the language is Tamil and it exists', () => {
    const state: TipsState = { kind: 'ready', items: [tip({ titleTa: 'தலைப்பு', bodyTa: '  ' })] };
    expect(tipPagesFor(state, 'ta')[0]).toMatchObject({ title: 'தலைப்பு', body: 'Mulch soil' });
    expect(tipPagesFor(state, 'en')[0]).toMatchObject({ title: 'Mulch' });
  });

  it('skips a blank tip and falls back if none is usable', () => {
    const state: TipsState = { kind: 'ready', items: [tip({ title: ' ', body: '' })] };
    expect(tipPagesFor(state, 'en')).toBe(STATIC_TIP_PAGES);
  });

  it('clamps the page index', () => {
    expect(clampTipIndex(5, 2)).toBe(1);
    expect(clampTipIndex(-1, 2)).toBe(0);
    expect(clampTipIndex(3, 0)).toBe(0);
  });
});

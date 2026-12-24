/**
 * Pure view helper for the farmer Dashboard's Tip of the Day pager. No React and
 * no i18n import (the screen picks the catalogue text), so it unit-tests in plain
 * Node (tests/dailyTipsLogic.test.ts).
 *
 * The pager shows the server's tips when it has any, and otherwise falls back to
 * the three built-in tips, so the card is never blank while loading, on an error,
 * or when the admin has not added a tip yet.
 */
import type { DailyTip } from '../../api/dailyTips';

export interface StaticTipPage {
  kind: 'static';
  key: string;
  titleKey: string;
  bodyKey: string;
  icon: string;
}

export interface ServerTipPage {
  kind: 'server';
  key: string;
  title: string;
  body: string;
  /** Null: show the icon tile instead of a picture. */
  imageUrl: string | null;
}

export type TipPage = StaticTipPage | ServerTipPage;

/** The built-in tips: catalogue keys and an icon each. */
export const STATIC_TIP_PAGES: readonly StaticTipPage[] = [
  { kind: 'static', key: 'static-1', titleKey: 'farmer.dashboard.tip.title', bodyKey: 'farmer.dashboard.tip.body', icon: 'grass' },
  { kind: 'static', key: 'static-2', titleKey: 'farmer.dashboard.tip.title2', bodyKey: 'farmer.dashboard.tip.body2', icon: 'water_drop' },
  { kind: 'static', key: 'static-3', titleKey: 'farmer.dashboard.tip.title3', bodyKey: 'farmer.dashboard.tip.body3', icon: 'pest_control' },
];

export type TipsState = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; items: readonly DailyTip[] };

function nonBlank(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/**
 * The pages to draw. In Tamil a tip uses its Tamil title and body when it has
 * them (each field falls back to English on its own); a tip with no usable
 * English text is skipped rather than drawn blank.
 */
export function tipPagesFor(state: TipsState, locale: string): readonly TipPage[] {
  if (state.kind !== 'ready') return STATIC_TIP_PAGES;
  const pages: ServerTipPage[] = [];
  for (const tip of state.items) {
    const ta = locale === 'ta';
    const title = ta && nonBlank(tip.titleTa) ? tip.titleTa : tip.title;
    const body = ta && nonBlank(tip.bodyTa) ? tip.bodyTa : tip.body;
    if (!nonBlank(title) && !nonBlank(body)) continue;
    pages.push({ kind: 'server', key: tip.id, title, body, imageUrl: nonBlank(tip.imageUrl) ? tip.imageUrl : null });
  }
  return pages.length === 0 ? STATIC_TIP_PAGES : pages;
}

/** The page showing, clamped so a shorter list (a refresh, a language switch) never leaves the dot index out of range. */
export function clampTipIndex(index: number, pageCount: number): number {
  if (pageCount <= 0) return 0;
  return Math.max(0, Math.min(index, pageCount - 1));
}

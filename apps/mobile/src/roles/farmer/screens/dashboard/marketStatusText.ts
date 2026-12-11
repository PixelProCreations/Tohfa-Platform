/**
 * BR-252: the farmer dashboard market card's text, from the pure model in
 * dashboardWidgets.ts. Kept out of DashboardScreen.tsx (and free of React /
 * react-native) so the English and Tamil output unit-tests in plain Node.
 */
import { shortMonthKey } from '../../api/audits';
import { t, type TranslationKey } from '../../../../i18n/farmer';
import type { IstMoment, MarketCardModel } from './dashboardWidgets';

/** Every catalogue key the card uses (the BR-252 i18n test checks en + ta for each). */
export const MARKET_STATUS_KEYS = [
  'farmer.dashboard.market.closedTitle',
  'farmer.dashboard.market.closedBody',
  'farmer.dashboard.market.reopensOn',
  'farmer.dashboard.market.closesOn',
  'farmer.dashboard.market.timeAm',
  'farmer.dashboard.market.timePm',
] as const satisfies readonly TranslationKey[];

export interface MarketCardText {
  title: string;
  /** Supporting lines under the title (may be empty). */
  lines: string[];
  /** Title + lines, for the screen reader. */
  accessibilityLabel: string;
}

function momentParams(m: IstMoment): Record<string, string | number> {
  return {
    day: m.day,
    month: t(shortMonthKey(m.monthIndex) as TranslationKey),
    year: m.year,
    time: t(m.pm ? 'farmer.dashboard.market.timePm' : 'farmer.dashboard.market.timeAm', {
      hour: m.hour12,
      minute: m.minute,
    }),
  };
}

export function marketCardText(model: MarketCardModel): MarketCardText {
  let title: string;
  const lines: string[] = [];
  if (model.kind === 'CLOSING') {
    title = t('farmer.dashboard.market.closesOn', momentParams(model.closeAt));
  } else {
    title = t('farmer.dashboard.market.closedTitle');
    lines.push(t('farmer.dashboard.market.closedBody'));
    if (model.reopenAt !== null) lines.push(t('farmer.dashboard.market.reopensOn', momentParams(model.reopenAt)));
  }
  return { title, lines, accessibilityLabel: [title, ...lines].join('. ') };
}

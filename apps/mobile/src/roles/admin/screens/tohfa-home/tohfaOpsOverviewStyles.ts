/**
 * Styles for the Operations overview that tohfaHomeStyles.ts does not already
 * have: the design's brand header with back button (origin/tofhafarmfin-rbac
 * AdminOperationsOverviewScreen `headerBanner` / `headerBackBtn` /
 * `headerTitle`; its 6 top padding is the xsSm half step) and the in-card
 * "applications" link row. Everything else reuses tohfaHomeStyles.
 */
import { StyleSheet } from 'react-native';
import { adminColors, adminSpacing, adminType } from '../../theme';

export const tohfaOpsOverviewStyles = StyleSheet.create({
  headerBanner: {
    backgroundColor: adminColors.brand,
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.xsSm,
    paddingBottom: adminSpacing.md,
  },
  headerTopRow: { flexDirection: 'row', alignItems: 'center' },
  headerBackBtn: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.sm, paddingVertical: adminSpacing.xs },
  headerTitle: { ...adminType.title, color: adminColors.onBrand, fontWeight: '800' },
  lastUpdated: { ...adminType.rowMeta, color: adminColors.muted, marginTop: adminSpacing.md, marginHorizontal: adminSpacing.lg },
  linkRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: adminSpacing.sm,
    paddingVertical: adminSpacing.sm,
  },
  linkRowLabel: { ...adminType.body, color: adminColors.brand, fontWeight: '600', flex: 1 },
  linkRowAction: { ...adminType.caption, color: adminColors.brand, fontWeight: '700' },
});

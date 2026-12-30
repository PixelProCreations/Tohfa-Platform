/**
 * Styles of the admin Produce listings screen, on admin theme tokens only (no
 * hex, no raw spacing). Same visual language as the listing approval queue and
 * the Disputes list: round 44dp back button, brandDeep title, pill status
 * chips, bordered cards with a two-column figures panel.
 */
import { StyleSheet } from 'react-native';
import { ADMIN_MIN_TOUCH, adminColors, adminRadius, adminShadow, adminSpacing, adminType } from '../../theme';

/** 40dp chip height / icon circle. */
const ROUND = adminSpacing.largeSection;

/** Icon size inside 44dp controls. Layout only. */
export const PRODUCE_LISTINGS_ICON = adminSpacing.lg + adminSpacing.xs;

export const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: adminColors.canvas },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.md,
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.md,
    paddingBottom: adminSpacing.md,
  },
  backBtn: {
    width: ADMIN_MIN_TOUCH,
    height: ADMIN_MIN_TOUCH,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.card,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  headerText: { flex: 1, minWidth: 0 },
  title: { ...adminType.title, color: adminColors.brandDeep },
  subtitle: { ...adminType.readableMeta, color: adminColors.muted, marginTop: adminSpacing.xs / 2 },

  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: adminSpacing.lg, paddingBottom: adminSpacing.xxl, flexGrow: 1 },

  // Status chips
  chipsScroll: { marginBottom: adminSpacing.md, marginHorizontal: -adminSpacing.lg, flexGrow: 0 },
  chipsContainer: { paddingHorizontal: adminSpacing.lg, gap: adminSpacing.sm },
  chip: {
    minHeight: ROUND,
    justifyContent: 'center',
    paddingHorizontal: adminSpacing.md,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  chipActive: { backgroundColor: adminColors.brand, borderColor: adminColors.brand },
  chipText: { ...adminType.readableLabel, color: adminColors.ink },
  chipTextActive: { color: adminColors.onBrand },

  // Cards
  list: { gap: adminSpacing.md },
  card: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    gap: adminSpacing.sm,
    ...adminShadow.sm,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: adminSpacing.sm },
  reference: { ...adminType.caption, color: adminColors.brandDeep, flex: 1 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.md },
  iconBox: {
    width: ROUND,
    height: ROUND,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.success.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardHeadText: { flex: 1, minWidth: 0, gap: adminSpacing.xs / 2 },
  cropName: { ...adminType.readableValue, color: adminColors.ink },
  chevron: { marginLeft: adminSpacing.xs },

  figures: {
    flexDirection: 'row',
    backgroundColor: adminColors.canvas,
    borderRadius: adminRadius.md,
    paddingVertical: adminSpacing.sm,
    paddingHorizontal: adminSpacing.md,
    gap: adminSpacing.md,
  },
  figureCell: { flex: 1, minWidth: 0, gap: adminSpacing.xs / 2 },
  figureDivider: { width: 1, backgroundColor: adminColors.border },
  figureLabel: { ...adminType.readableMeta, color: adminColors.muted },
  figureValue: { ...adminType.readableValue, color: adminColors.ink },
  figureValueFinal: { color: adminColors.success.text },

  metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: adminSpacing.md, rowGap: adminSpacing.xs },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.xs },
  meta: { ...adminType.readableMeta, color: adminColors.muted },

  loadMore: {
    marginTop: adminSpacing.md,
    minHeight: ADMIN_MIN_TOUCH,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadMoreText: { ...adminType.readableLabel, color: adminColors.brandDeep },

  // No-access state
  stateBox: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingVertical: adminSpacing.xl,
    paddingHorizontal: adminSpacing.lg,
    alignItems: 'center',
    gap: adminSpacing.sm,
  },
  stateIcon: {
    width: ROUND + adminSpacing.sm,
    height: ROUND + adminSpacing.sm,
    borderRadius: adminRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: adminColors.brandTint,
  },
  stateText: { ...adminType.readableBody, color: adminColors.ink, textAlign: 'center' },
});

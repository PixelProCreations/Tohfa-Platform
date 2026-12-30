import { StyleSheet } from 'react-native';
import { typography, spacing, radius, MIN_TOUCH_TARGET } from '../../../theme';

/** Hairline-ish stroke widths shared by the registration cards; not spacing, so not a token. */
const BORDER = 1;
const BORDER_STRONG = 1.5;

export const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    borderBottomWidth: BORDER,
  },
  headerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  headerTitleCol: { flex: 1 },
  backButtonCircle: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: radius.full,
    borderWidth: BORDER_STRONG,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: typography.title, fontWeight: '800' },
  headerSubtitle: { fontSize: typography.bodySmall },
  progressRow: { flexDirection: 'row', gap: spacing.xs, marginTop: spacing.md },
  progressSegment: { flex: 1, height: spacing.xs, borderRadius: radius.xs },
  scrollArea: { flex: 1 },
  scrollContent: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderRadius: radius.lg,
    borderWidth: BORDER,
    marginBottom: spacing.lg,
  },
  errorBannerText: { flex: 1, fontSize: typography.body, lineHeight: typography.body * 1.4 },
  errorDismiss: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Section card
  section: {
    borderWidth: BORDER_STRONG,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginBottom: spacing.lg,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
    gap: spacing.sm,
  },
  sectionTitle: { flex: 1, fontSize: typography.bodySmall, fontWeight: '800', letterSpacing: 0.5 },
  editButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    // Pull the oversized touch target back into the header's visual rhythm.
    marginVertical: -spacing.md,
    marginRight: -spacing.sm,
  },
  editLink: { fontSize: typography.bodySmall, fontWeight: '700' },
  sectionRows: { gap: spacing.md },
  // Label takes a fixed share; the value takes the rest and may shrink and wrap, so long
  // addresses, coordinates and file names stay on screen.
  dataRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  dataLabel: { flex: 2, fontSize: typography.body },
  dataValueCol: { flex: 3, flexShrink: 1, alignItems: 'flex-end' },
  dataValue: { fontSize: typography.body, fontWeight: '700', textAlign: 'right', flexShrink: 1 },
  dataCaption: { fontSize: typography.bodySmall, textAlign: 'right', marginTop: spacing.xs },

  // Terms
  termsBox: {
    flexDirection: 'row',
    borderWidth: BORDER_STRONG,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginBottom: spacing.lg,
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  checkbox: {
    width: spacing.xl,
    height: spacing.xl,
    borderRadius: radius.sm,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xs / 2,
  },
  termsText: { flex: 1, fontSize: typography.body, lineHeight: typography.body * 1.4 },

  // Footer
  footer: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
    borderTopWidth: BORDER,
    flexDirection: 'row',
    gap: spacing.md,
  },
  footerBtn: {
    flex: 1,
    height: spacing.xxxl,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButton: { borderWidth: BORDER_STRONG },
  nextButton: { borderWidth: 0 },
  footerBtnText: { fontSize: typography.bodyLarge, fontWeight: '700', textAlign: 'center' },
});

/** Extra tap area around the small dismiss control in the error banner. */
export const HIT_SLOP = {
  top: spacing.sm,
  bottom: spacing.sm,
  left: spacing.sm,
  right: spacing.sm,
} as const;

/**
 * Building blocks shared by the returns (RMA) screens.
 *
 * The thirteen Sub screens each carried their own copy of the orange header,
 * the two-column field card, the green-ring timeline and the footer button
 * (and the five absorbed Main copies a second, slightly different one). They
 * are drawn once here, on the admin theme.
 */
import React from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import Svg, { Circle, Path } from 'react-native-svg';

import { adminErrorKey } from '../../../api/errors';
import { getReturn } from '../../../api/returns';
import { t, type TranslationKey } from '../../../i18n';
import { adminColors, adminRadius, adminSpacing, adminType, ADMIN_BUTTON_HEIGHT, type AdminTone } from '../../../theme';
import { formatKg } from '../../../money/quantity';
import { ADMIN_NO_VALUE } from '../../../utils/noValue';
import { useAdminDocumentPreview } from '../../../utils/useAdminDocumentPreview';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../shared/AsyncStates';
import { conditionLabel, returnPhotoItems, returnPhotoUrlAt, returnWriteErrorKey } from './mappers';
import type { ReturnDetailView, ReturnItemView, ReturnsLiveStateProps, ReturnTimelineEntry, WarehouseScope } from './types';

const HIT_SLOP = { top: 12, bottom: 12, left: 12, right: 12 };

/** Main Warehouse view: no warehouseId means every warehouse (rbac grant `all`). */
export function isAllWarehouses(scope: WarehouseScope): boolean {
  return scope.warehouseId === undefined;
}

function BackArrowIcon() {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
      <Path
        d="M19 12H5M12 19l-7-7 7-7"
        stroke={adminColors.onBrand}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export interface ReturnsScreenProps {
  title: string;
  subtitle?: string | undefined;
  onBack: () => void;
  /** Right side of the header row (bell, filter). */
  headerRight?: React.ReactNode;
  /** Extra header content under the title row (warehouse pill / selector). */
  headerExtra?: React.ReactNode;
  /** Sticky bar under the content (actions, bottom tabs). */
  footer?: React.ReactNode;
  children: React.ReactNode;
}

/** Orange header + canvas body + optional sticky footer: the frame of every RMA screen. */
export function ReturnsScreen({ title, subtitle, onBack, headerRight, headerExtra, footer, children }: ReturnsScreenProps) {
  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
      <View style={styles.header}>
        <View style={styles.headerTopRow}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={onBack}
            activeOpacity={0.8}
            hitSlop={HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel={t('returns.back')}
          >
            <BackArrowIcon />
          </TouchableOpacity>
          <View style={styles.headerTextGroup}>
            <Text style={styles.headerTitle}>{title}</Text>
            {subtitle ? <Text style={styles.headerSubtitle}>{subtitle}</Text> : null}
          </View>
          {headerRight}
        </View>
        {headerExtra}
      </View>
      <View style={styles.body}>{children}</View>
      {footer}
    </SafeAreaView>
  );
}

/** Section heading above a card. */
export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <Text style={styles.sectionTitle}>{children}</Text>;
}

export interface InfoField {
  label: string;
  value: React.ReactNode;
}

/**
 * A card of label/value fields. Each inner array is one row (one or two
 * columns); rows are separated by a divider.
 */
export function InfoCard({ rows }: { rows: InfoField[][] }) {
  return (
    <View style={styles.card}>
      {rows.map((row, rowIndex) => (
        <View key={rowIndex}>
          {rowIndex > 0 ? <View style={styles.cardDivider} /> : null}
          <View style={styles.twoColRow}>
            {row.map((field) => (
              <View key={field.label} style={styles.col}>
                <Text style={styles.fieldLabel}>{field.label}</Text>
                {typeof field.value === 'string' ? <Text style={styles.fieldValue}>{field.value}</Text> : field.value}
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

/** Small tinted label for an issue category. */
export function IssueTag({ label }: { label: string }) {
  return (
    <View style={styles.issueTag}>
      <Text style={styles.issueTagText}>{label}</Text>
    </View>
  );
}

/** Vertical timeline of completed steps (green ring + connector). */
export function ReturnsTimeline({ items }: { items: readonly ReturnTimelineEntry[] }) {
  return (
    <View style={styles.timeline}>
      {items.map((item, index) => {
        const isLast = index === items.length - 1;
        return (
          <View key={item.id} style={styles.timelineRow}>
            <View style={styles.timelineNodeCol}>
              <View style={styles.timelineRing}>
                <View style={styles.timelineDot} />
              </View>
              {!isLast ? <View style={styles.timelineLine} /> : null}
            </View>
            <View style={styles.timelineTextCol}>
              <Text style={styles.timelineTitle}>{item.title}</Text>
              {item.time ? <Text style={styles.timelineTime}>{item.time}</Text> : null}
              {item.note ? <Text style={styles.timelineTime}>{item.note}</Text> : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** White sticky bar holding the screen's actions. */
export function ReturnsFooter({ children }: { children: React.ReactNode }) {
  return <View style={styles.footer}>{children}</View>;
}

export type ReturnsButtonVariant = 'primary' | 'danger' | 'successOutline' | 'dangerOutline' | 'neutralOutline';

export interface ReturnsButtonProps {
  label: string;
  onPress: () => void;
  variant?: ReturnsButtonVariant | undefined;
  icon?: React.ReactNode;
  disabled?: boolean | undefined;
  /** Share a row with another button. */
  flex?: boolean | undefined;
}

export function ReturnsButton({ label, onPress, variant = 'primary', icon, disabled = false, flex = false }: ReturnsButtonProps) {
  return (
    <TouchableOpacity
      style={[styles.button, BUTTON_STYLE[variant], flex && styles.buttonFlex, disabled && styles.buttonDisabled]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
    >
      {icon}
      <Text style={[styles.buttonText, BUTTON_TEXT_STYLE[variant]]}>{label}</Text>
    </TouchableOpacity>
  );
}

export interface ResultHeroProps {
  tone: 'success' | 'danger';
  icon: React.ReactNode;
  title: string;
  subtitle?: string | undefined;
}

/** Icon circle + title + subtitle of a result screen (approved, rejected, refunded, failed). */
export function ResultHero({ tone, icon, title, subtitle }: ResultHeroProps) {
  return (
    <View style={styles.hero}>
      <View style={[styles.heroIconCircle, { backgroundColor: adminColors[tone].bg }]}>{icon}</View>
      <Text style={styles.heroTitle}>{title}</Text>
      {subtitle ? <Text style={styles.heroSubtitle}>{subtitle}</Text> : null}
    </View>
  );
}

/** Muted note under a hidden or disabled action, saying why it is not offered. */
export function PermissionNote({ children }: { children: React.ReactNode }) {
  return <Text style={styles.permissionNote}>{children}</Text>;
}

/** A status pill in its tone (the server status, mapped by returnStatusView). */
export function StatusBadge({ label, tone }: { label: string; tone: AdminTone }) {
  return (
    <View style={[styles.badge, { backgroundColor: adminColors[tone].bg }]}>
      <Text style={[styles.badgeText, { color: adminColors[tone].text }]}>{label}</Text>
    </View>
  );
}

export interface FilterChip<V> {
  key: string;
  label: string;
  value: V;
}

/** A row of single-select chips (the server's status filter). */
export function FilterChips<V>({ chips, value, onChange }: { chips: readonly FilterChip<V>[]; value: V; onChange: (value: V) => void }) {
  return (
    <View style={styles.chipRow}>
      {chips.map((chip) => {
        const active = chip.value === value;
        return (
          <TouchableOpacity
            key={chip.key}
            style={[styles.chip, active && styles.chipActive]}
            onPress={() => onChange(chip.value)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
          >
            <Text style={[styles.chipText, active && styles.chipTextActive]}>{chip.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/** The Sub admin's own warehouse, under the title (the server scopes the rows, BR-30). */
export function ScopePill({ scope }: { scope: WarehouseScope }) {
  const name = scope.warehouseName ?? scope.warehouseCode;
  if (isAllWarehouses(scope) || name === undefined) return null;
  return (
    <View style={styles.scopePill}>
      <Text style={styles.scopePillText}>{name}</Text>
    </View>
  );
}

/** "Load more" under a paged list. */
export function LoadMoreButton({ onPress }: { onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.loadMore} onPress={onPress} activeOpacity={0.8} accessibilityRole="button">
      <Text style={styles.loadMoreText}>{t('returns.loadMore')}</Text>
    </TouchableOpacity>
  );
}

/**
 * A failed write's message (danger tint). Pass `messageKey` when the screen
 * picked a returns-specific key; otherwise the generic admin message is used.
 */
export function ActionError({ error, messageKey }: { error?: unknown; messageKey?: TranslationKey | undefined }) {
  return (
    <View style={styles.actionError} accessibilityLiveRegion="polite">
      <Text style={styles.actionErrorText}>{t(messageKey ?? adminErrorKey(error))}</Text>
    </View>
  );
}

/**
 * The returned items: requested quantity, and once inspected the accepted and
 * damaged quantity and condition. The API names an item by its order line id
 * only (no product), so items are numbered in the server's order.
 */
export function ReturnItemsList({ items }: { items: readonly ReturnItemView[] }) {
  const noValue = ADMIN_NO_VALUE;
  return (
    <>
      {items.map((item, index) => {
        const inspected = item.acceptedGrams !== null;
        const rows: InfoField[][] = [
          [
            { label: t('returns.item.requested'), value: formatKg(item.requestedGrams) },
            { label: t('returns.item.condition'), value: item.condition === null ? noValue : conditionLabel(item.condition) },
          ],
        ];
        if (inspected) {
          rows.push([
            { label: t('returns.item.accepted'), value: formatKg(item.acceptedGrams ?? 0) },
            { label: t('returns.item.damaged'), value: item.damagedGrams === null ? noValue : formatKg(item.damagedGrams) },
          ]);
        }
        return (
          <View key={item.orderItemId} style={styles.itemBlock}>
            <Text style={styles.itemTitle}>{t('returns.item.title', { n: index + 1 })}</Text>
            <InfoCard rows={rows} />
            {inspected ? null : <Text style={styles.itemHint}>{t('returns.item.notInspected')}</Text>}
          </View>
        );
      })}
    </>
  );
}

export interface ReturnDetailGateProps extends ReturnsLiveStateProps {
  detail: ReturnDetailView | undefined;
  /** No usable return id (a sample number, or none): "not found" without a request. */
  notFound?: boolean | undefined;
  children: (detail: ReturnDetailView) => React.ReactNode;
}

/**
 * Loading / error / not-found for a screen that works on one return; the
 * children render once the return is here. A loaded return wins over a failed
 * refresh, so a dropped refetch never blanks what the admin is reading.
 */
export function ReturnDetailGate({ detail, notFound = false, isLoading = false, error, onRetry, children }: ReturnDetailGateProps) {
  if (notFound) return <AdminEmptyState title={t('returns.detail.notFound')} />;
  if (detail !== undefined) return <>{children(detail)}</>;
  if (isLoading) return <AdminLoadingState />;
  if (error !== null && error !== undefined) return <AdminErrorState error={error} message={t(returnWriteErrorKey(error))} onRetry={onRetry} />;
  return <AdminEmptyState title={t('returns.detail.notFound')} />;
}

/** A plain white card around custom content. */
export function ReturnsCard({ children }: { children: React.ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}


// ─── Design elements the API cannot back yet (drawn with a dash) ─────────────

function SearchGlyph() {
  return (
    <Svg width={ICON_SIZE} height={ICON_SIZE} viewBox="0 0 24 24" fill="none">
      <Circle cx="11" cy="11" r="8" stroke={adminColors.muted} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="m21 21-4.35-4.35" stroke={adminColors.muted} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function FilterSlidersGlyph() {
  return (
    <Svg width={ICON_SIZE} height={ICON_SIZE} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"
        stroke={adminColors.muted}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/**
 * The search row of the queue and the history. GET /admin/returns has no `q`
 * yet, so the field is drawn but not editable, and the filter button beside it
 * is drawn but inert, until the server can search.
 */
export function ReturnsSearchBar({ placeholder }: { placeholder: string }) {
  return (
    <View style={styles.searchBar}>
      <SearchGlyph />
      <TextInput
        style={styles.searchInput}
        placeholder={placeholder}
        placeholderTextColor={adminColors.placeholder}
        editable={false}
        value=""
        accessibilityLabel={placeholder}
      />
      <View accessibilityRole="button" accessibilityLabel={t('returns.filter.open')} accessibilityState={{ disabled: true }}>
        <FilterSlidersGlyph />
      </View>
    </View>
  );
}

/**
 * The Main all-warehouses selector's place in the header. GET /admin/returns
 * has no warehouse filter, so it is drawn with a dash and does nothing.
 */
export function WarehouseSelectorPlaceholder() {
  return (
    <View style={styles.selectorPill} accessibilityState={{ disabled: true }}>
      <Svg width={SELECTOR_ICON} height={SELECTOR_ICON} viewBox="0 0 24 24" fill="none">
        <Path
          d="M3 21h18M3 10h18M5 10v11M9 10v11M15 10v11M19 10v11M12 3l9 7H3l9-7z"
          stroke={adminColors.onBrand}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
      <Text style={styles.selectorPillText}>{ADMIN_NO_VALUE}</Text>
    </View>
  );
}

/**
 * BR-204: the customer's return photos, one row each with a Preview that opens
 * the shared in-app viewer. The detail response carries the photos as
 * short-lived signed URLs; rather than reuse one that may have expired since
 * the screen loaded, every tap re-reads GET /admin/returns/{id} (the only thing
 * that mints them) and takes the photo at the same position. A photo gone by
 * then, or a 404, says "no document"; any other failure alerts. The viewer is
 * mounted here, once per screen (each screen draws this once).
 */
export function ReturnEvidencePhotos({ returnId, photos }: { returnId: string; photos: readonly string[] }) {
  const preview = useAdminDocumentPreview();
  const items = returnPhotoItems(returnId, photos);
  if (items.length === 0) {
    return <Text style={styles.evidenceEmpty}>{t('returns.detail.evidenceEmpty')}</Text>;
  }
  return (
    <View style={styles.evidenceRow}>
      {items.map((item) => {
        const thumbUrl = photos[item.index];
        const isOpening = preview.openingKey === item.key;
        return (
          <TouchableOpacity
            key={item.key}
            style={styles.evidenceBox}
            onPress={() =>
              preview.open({
                key: item.key,
                title: item.title,
                source: { getUrl: async (signal) => returnPhotoUrlAt(await getReturn(returnId, signal), item.index) },
              })
            }
            disabled={preview.openingKey !== null}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={item.title}
            accessibilityState={{ disabled: preview.openingKey !== null, busy: isOpening }}
            testID={`returns.evidence.preview.${item.index}`}
          >
            {thumbUrl ? (
              <Image source={{ uri: thumbUrl }} style={styles.evidenceThumb} resizeMode="cover" />
            ) : (
              <Text style={styles.evidenceDash}>{ADMIN_NO_VALUE}</Text>
            )}
            {isOpening ? (
              <View style={styles.evidenceBusyOverlay}>
                <ActivityIndicator size="small" color={adminColors.brand} />
              </View>
            ) : null}
          </TouchableOpacity>
        );
      })}
      {preview.viewer}
    </View>
  );
}

/** A tinted note box (brand tint), for the standing notes of a screen. */
export function NoticeBox({ children }: { children: React.ReactNode }) {
  return (
    <View style={styles.noticeBox}>
      <Text style={styles.noticeText}>{children}</Text>
    </View>
  );
}

// Timeline geometry: fixed icon sizes, not spacing (no size token exists for them).
const TIMELINE_RING = 20;
const TIMELINE_DOT = 8;
const TIMELINE_LINE_HEIGHT = 28;
const BACK_BUTTON = 36;
const HERO_CIRCLE = 80;
const ICON_SIZE = 18;
const SELECTOR_ICON = 14;
const EVIDENCE_SIZE = 72;
const SEARCH_HEIGHT = 48;

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: adminColors.brand },
  header: {
    backgroundColor: adminColors.brand,
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.sm,
    paddingBottom: adminSpacing.lg,
  },
  headerTopRow: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.md },
  backButton: { width: BACK_BUTTON, height: BACK_BUTTON, alignItems: 'center', justifyContent: 'center' },
  headerTextGroup: { flex: 1 },
  headerTitle: { ...adminType.title, color: adminColors.onBrand },
  headerSubtitle: { ...adminType.rowMeta, color: adminColors.onBrand, marginTop: 2 },
  body: { flex: 1, backgroundColor: adminColors.canvas },

  sectionTitle: {
    ...adminType.sectionHead,
    color: adminColors.ink,
    marginTop: adminSpacing.md,
    marginBottom: adminSpacing.sm,
  },
  card: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.md,
  },
  cardDivider: { height: 1, backgroundColor: adminColors.border, marginVertical: adminSpacing.sm },
  twoColRow: { flexDirection: 'row', alignItems: 'flex-start' },
  col: { flex: 1 },
  fieldLabel: { ...adminType.rowMeta, color: adminColors.muted, marginBottom: adminSpacing.xs },
  fieldValue: { ...adminType.sectionHead, color: adminColors.ink },

  issueTag: {
    alignSelf: 'flex-start',
    backgroundColor: adminColors.brandSoft.bg,
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: 2,
    borderRadius: adminRadius.full,
  },
  issueTagText: { ...adminType.caption, color: adminColors.brandSoft.text },

  timeline: { paddingLeft: adminSpacing.xs, marginBottom: adminSpacing.sm },
  timelineRow: { flexDirection: 'row', alignItems: 'flex-start' },
  timelineNodeCol: { alignItems: 'center', width: adminSpacing.xl },
  timelineRing: {
    width: TIMELINE_RING,
    height: TIMELINE_RING,
    borderRadius: adminRadius.full,
    borderWidth: 2,
    borderColor: adminColors.success.text,
    backgroundColor: adminColors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timelineDot: {
    width: TIMELINE_DOT,
    height: TIMELINE_DOT,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.success.text,
  },
  timelineLine: { width: 2, height: TIMELINE_LINE_HEIGHT, backgroundColor: adminColors.border, marginVertical: 2 },
  timelineTextCol: { flex: 1, paddingLeft: adminSpacing.md, paddingBottom: adminSpacing.lg },
  timelineTitle: { ...adminType.sectionHead, color: adminColors.ink },
  timelineTime: { ...adminType.rowMeta, color: adminColors.muted, marginTop: 2 },

  footer: {
    backgroundColor: adminColors.card,
    borderTopWidth: 1,
    borderTopColor: adminColors.border,
    paddingHorizontal: adminSpacing.lg,
    paddingVertical: adminSpacing.md,
    gap: adminSpacing.sm,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: ADMIN_BUTTON_HEIGHT,
    borderRadius: adminRadius.md,
    gap: adminSpacing.sm,
    paddingHorizontal: adminSpacing.md,
  },
  buttonFlex: { flex: 1 },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { ...adminType.sectionHead },
  permissionNote: { ...adminType.rowMeta, color: adminColors.muted, textAlign: 'center' },

  hero: { alignItems: 'center', marginTop: adminSpacing.xxxl, marginBottom: adminSpacing.xl },
  heroIconCircle: {
    width: HERO_CIRCLE,
    height: HERO_CIRCLE,
    borderRadius: adminRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: adminSpacing.lg,
  },
  heroTitle: { ...adminType.title, color: adminColors.ink, textAlign: 'center', marginBottom: adminSpacing.xs },
  heroSubtitle: { ...adminType.body, color: adminColors.muted, textAlign: 'center' },

  badge: { alignSelf: 'flex-start', paddingHorizontal: adminSpacing.sm, paddingVertical: 2, borderRadius: adminRadius.full },
  badgeText: { ...adminType.caption },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: adminSpacing.sm, marginBottom: adminSpacing.md },
  chip: {
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.xs,
    borderRadius: adminRadius.full,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.card,
  },
  chipActive: { backgroundColor: adminColors.brand, borderColor: adminColors.brand },
  chipText: { ...adminType.caption, color: adminColors.ink },
  chipTextActive: { color: adminColors.onBrand },
  scopePill: {
    alignSelf: 'flex-start',
    marginTop: adminSpacing.sm,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.xs,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.brandDeep,
  },
  scopePillText: { ...adminType.caption, color: adminColors.onBrand },
  loadMore: { alignItems: 'center', paddingVertical: adminSpacing.md },
  loadMoreText: { ...adminType.sectionHead, color: adminColors.brand },
  actionError: {
    backgroundColor: adminColors.danger.bg,
    borderColor: adminColors.danger.border,
    borderWidth: 1,
    borderRadius: adminRadius.md,
    padding: adminSpacing.md,
    marginBottom: adminSpacing.md,
  },
  actionErrorText: { ...adminType.body, color: adminColors.danger.text },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: SEARCH_HEIGHT,
    gap: adminSpacing.sm,
    paddingHorizontal: adminSpacing.md,
    marginBottom: adminSpacing.md,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  searchInput: { ...adminType.body, flex: 1, color: adminColors.ink, paddingVertical: 0 },
  selectorPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.sm,
    marginTop: adminSpacing.sm,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.xsSm,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.brandDeep,
  },
  selectorPillText: { ...adminType.rowTitle, color: adminColors.onBrand },
  evidenceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: adminSpacing.md },
  evidenceBox: {
    width: EVIDENCE_SIZE,
    height: EVIDENCE_SIZE,
    borderRadius: adminRadius.lg,
    backgroundColor: adminColors.brandTint,
    borderWidth: 1,
    borderColor: adminColors.border,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  evidenceThumb: { width: EVIDENCE_SIZE, height: EVIDENCE_SIZE },
  evidenceBusyOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: adminColors.card,
    opacity: 0.7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  evidenceDash: { ...adminType.sectionHead, color: adminColors.muted },
  evidenceEmpty: { ...adminType.rowMeta, color: adminColors.muted },
  noticeBox: {
    backgroundColor: adminColors.brandTint,
    borderRadius: adminRadius.md,
    padding: adminSpacing.md,
    marginTop: adminSpacing.md,
  },
  noticeText: { ...adminType.rowMeta, color: adminColors.brandDeep },
  itemBlock: { marginBottom: adminSpacing.md },
  itemTitle: { ...adminType.rowTitle, color: adminColors.ink, marginBottom: adminSpacing.xs },
  itemHint: { ...adminType.rowMeta, color: adminColors.muted, marginTop: adminSpacing.xs },
});

const BUTTON_STYLE = StyleSheet.create({
  primary: { backgroundColor: adminColors.brand },
  danger: { backgroundColor: adminColors.danger.text },
  successOutline: { backgroundColor: adminColors.success.bg, borderWidth: 1.5, borderColor: adminColors.success.border },
  dangerOutline: { backgroundColor: adminColors.danger.bg, borderWidth: 1.5, borderColor: adminColors.danger.border },
  neutralOutline: { backgroundColor: adminColors.card, borderWidth: 1.5, borderColor: adminColors.border },
});

const BUTTON_TEXT_STYLE = StyleSheet.create({
  primary: { color: adminColors.onBrand },
  danger: { color: adminColors.onBrand },
  successOutline: { color: adminColors.success.text },
  dangerOutline: { color: adminColors.danger.text },
  neutralOutline: { color: adminColors.brandDeep },
});

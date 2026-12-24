/**
 * One card of the Listing Approval Queue: crop icon and name with a grade
 * chip, the farmer's name and code, a two-column figures panel (quantity;
 * asking price per kg with the fair price ceiling under it), and the
 * Reject / Counter / Approve row. Values come from the live row; a value the
 * API did not send renders as the dash.
 *
 * Buttons read as their weight: Approve is the one filled (primary) button,
 * Counter is outlined (secondary), Reject is outlined in the danger tone
 * (destructive). Each is drawn only with its own code (`access`), and the row
 * is read-only for a BR-29 routed-away listing (a note says why). Approve is
 * drawn but disabled when the host gave no destination warehouse.
 */
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Icon } from '@tohfa/mobile-ui';
import { QUEUE_STATUS, type ListingGrade, type ListingQueueRow } from '../../api/listings';
import { compareToCeiling } from '../../api/pricingMappers';
import { AdminStatusBadge } from '../../components/AdminStatusBadge';
import { t } from '../../i18n';
import { adminColors, adminSpacing } from '../../theme';
import { formatPerKg, formatQuantityKg, type ListingAccess } from './listingsLogic';
import { gradeLabel } from './listingsLabels';
import { styles } from './listingsStyles';

export interface ListingQueueCardProps {
  row: ListingQueueRow;
  access: ListingAccess;
  canApprove: boolean;
  busy: boolean;
  onApprove: (row: ListingQueueRow) => void;
  onCounter: (row: ListingQueueRow) => void;
  onReject: (row: ListingQueueRow) => void;
}

/** Grade chip tone: a quality scale, best to worst. */
const GRADE_TONE: Readonly<Record<ListingGrade, 'success' | 'info' | 'warning' | 'danger'>> = {
  GRADE_1: 'success',
  GRADE_2: 'info',
  GRADE_3: 'warning',
  REJECT: 'danger',
};

const ICON = adminSpacing.lg + adminSpacing.xs / 2;
const HIT_SLOP = { top: adminSpacing.xs, bottom: adminSpacing.xs, left: adminSpacing.xs, right: adminSpacing.xs };

export function ListingQueueCard({ row, access, canApprove, busy, onApprove, onCounter, onReject }: ListingQueueCardProps) {
  const dash = t('listingsAdmin.noValue');
  const price = formatPerKg(row.askingPrice);
  const ceiling = formatPerKg(row.ceilingPrice);
  const qty = formatQuantityKg(row.quantityKg);
  const priceText = price === null ? dash : t('listingsAdmin.card.perKg', { price });
  const qtyText = qty === null ? dash : t('listingsAdmin.card.qtyValue', { qty });
  const farmerText = t('listingsAdmin.card.farmer', { name: row.farmerName ?? dash, code: row.farmerCode ?? dash });
  const gradeText = row.grade === null ? dash : gradeLabel(row.grade);
  // Compared in integer paise by the shared mapper (root CLAUDE.md 2.2); null
  // when either amount is unknown, and then nothing is claimed either way.
  const aboveCeiling = compareToCeiling(row.askingPrice, row.ceilingPrice)?.position === 'above';
  // Only a listing still awaiting a decision can be decided (the server answers 409 LISTING_NOT_PENDING otherwise);
  // the queue only holds such rows, a single listing opened by id may have moved on.
  const showActions = !row.routedAway && row.status === QUEUE_STATUS && (access.approve || access.counter || access.reject);
  const approveDisabled = busy || !canApprove;

  return (
    <View style={styles.listingCard} testID={`listingsAdmin.card.${row.id}`}>
      <View
        style={styles.cardHead}
        accessible
        accessibilityLabel={t('listingsAdmin.card.a11y', { crop: row.cropName ?? dash, grade: gradeText, farmer: farmerText, qty: qtyText, price: priceText })}
      >
        <View style={styles.iconBox}>
          <Icon name="eco" size={ICON + adminSpacing.xs} color={adminColors.success.text} />
        </View>
        <View style={styles.cardHeadText}>
          <View style={styles.cardTitleRow}>
            <Text style={styles.cropName} numberOfLines={2}>
              {row.cropName ?? dash}
            </Text>
            <AdminStatusBadge
              label={gradeText}
              tone={row.grade === null ? undefined : GRADE_TONE[row.grade]}
              size="sm"
              style={styles.gradeBadge}
            />
          </View>
          <View style={styles.farmerRow}>
            <Icon name="person" size={ICON - adminSpacing.xs} color={adminColors.muted} />
            <Text style={styles.farmerInfo} numberOfLines={2}>
              {farmerText}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.figures}>
        <View style={styles.figureCell}>
          <Text style={styles.figureLabel}>{t('listingsAdmin.card.quantity')}</Text>
          <Text style={styles.figureValue} numberOfLines={1} adjustsFontSizeToFit>
            {qtyText}
          </Text>
        </View>
        <View style={styles.figureDivider} />
        <View style={styles.figureCell}>
          <Text style={styles.figureLabel}>{t('listingsAdmin.card.askingPrice')}</Text>
          <Text style={[styles.figureValue, aboveCeiling && styles.figureValueOver]} numberOfLines={1} adjustsFontSizeToFit>
            {priceText}
          </Text>
          <Text style={styles.ceilingText} numberOfLines={1}>
            {t('listingsAdmin.card.ceiling', { price: ceiling ?? dash })}
          </Text>
        </View>
      </View>

      {/*
        BR-07d, display only: the asking price is already above the ceiling the
        server reported for this listing, so an approval or a counter at this
        price will be refused. A label, not a gate — the buttons stay exactly as
        they were, and a row whose ceiling the server did not send shows nothing
        extra rather than a guess.
      */}
      {aboveCeiling ? (
        <View style={styles.noteDanger} accessibilityRole="alert">
          <Icon name="warning" size={ICON - adminSpacing.xs / 2} color={adminColors.danger.text} />
          <Text style={styles.noteDangerText}>{t('listingsAdmin.card.aboveCeiling')}</Text>
        </View>
      ) : null}

      {row.routedAway ? (
        <View style={styles.noteInfo}>
          <Icon name="info" size={ICON - adminSpacing.xs / 2} color={adminColors.info.text} />
          <Text style={styles.noteInfoText}>{t('listingsAdmin.card.routedAway')}</Text>
        </View>
      ) : null}

      {showActions ? (
        <View style={styles.actionRow}>
          {access.reject ? (
            <TouchableOpacity
              style={[styles.rejectBtn, busy && styles.disabled]}
              onPress={() => onReject(row)}
              disabled={busy}
              activeOpacity={0.7}
              hitSlop={HIT_SLOP}
              accessibilityRole="button"
              accessibilityLabel={t('listingsAdmin.action.reject')}
              accessibilityState={{ disabled: busy }}
              testID={`listingsAdmin.reject.${row.id}`}
            >
              <Icon name="close" size={ICON} color={adminColors.danger.text} />
              <Text style={styles.rejectBtnText} numberOfLines={1}>
                {t('listingsAdmin.action.reject')}
              </Text>
            </TouchableOpacity>
          ) : null}

          {access.counter ? (
            <TouchableOpacity
              style={[styles.counterBtn, busy && styles.disabled]}
              onPress={() => onCounter(row)}
              disabled={busy}
              activeOpacity={0.7}
              hitSlop={HIT_SLOP}
              accessibilityRole="button"
              accessibilityState={{ disabled: busy }}
              testID={`listingsAdmin.counter.${row.id}`}
            >
              <Icon name="swap_horiz" size={ICON} color={adminColors.brandDeep} />
              <Text style={styles.counterBtnText} numberOfLines={1}>
                {t('listingsAdmin.action.counter')}
              </Text>
            </TouchableOpacity>
          ) : null}

          {access.approve ? (
            <TouchableOpacity
              style={[styles.approveBtn, approveDisabled && styles.disabled]}
              onPress={() => onApprove(row)}
              disabled={approveDisabled}
              activeOpacity={0.8}
              hitSlop={HIT_SLOP}
              accessibilityRole="button"
              accessibilityState={{ disabled: approveDisabled }}
              accessibilityHint={canApprove ? undefined : t('listingsAdmin.action.approveUnavailable')}
              testID={`listingsAdmin.approve.${row.id}`}
            >
              <Icon name="check" size={ICON} color={adminColors.onBrand} />
              <Text style={styles.approveBtnText} numberOfLines={1}>
                {t('listingsAdmin.action.approve')}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

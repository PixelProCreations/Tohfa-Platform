/**
 * One card of the design's Listing Approval Queue: crop icon, "crop — qty",
 * price per kg with the ceiling under it, farmer name and code, grade badge,
 * and the Approve / Counter / Reject row. Values come from the live row; a
 * value the API did not send renders as the dash.
 *
 * Each action button is drawn only with its own code (`access`), and the row
 * is hidden for a BR-29 routed-away listing (the design's isOwnListing), and a
 * note says why.
 * Approve is drawn but disabled while no destination is known (a picker
 * caller that has not chosen). A countered listing also shows whose turn it
 * is and the live offer; a listing no longer pending or countered has no
 * actions.
 */
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Icon } from '@tohfa/mobile-ui';
import type { ListingQueueRow } from '../../api/listings';
import { compareToCeiling } from '../../api/pricingMappers';
import { t } from '../../i18n';
import { adminColors } from '../../theme';
import { formatAdminDay, formatAdminTime } from '../../utils/datetime';
import { formatPerKg, formatQuantityKg, isActionable, offerTurn, type ListingAccess } from './listingsLogic';
import { gradeLabel, turnLabel } from './listingsLabels';
import { styles } from './listingsStyles';

export interface ListingQueueCardProps {
  row: ListingQueueRow;
  access: ListingAccess;
  canApprove: boolean;
  busy: boolean;
  onApprove: (row: ListingQueueRow) => void;
  onCounter: (row: ListingQueueRow) => void;
  onReject: (row: ListingQueueRow) => void;
  /** Read-only destination line (BR-332, an approver who does not choose the warehouse); omitted otherwise. */
  destination?: React.ReactNode;
}

/** The live counter-offer: whose turn it is, the offered price and quantity, and when it expires. */
function OfferLines({ row }: { row: ListingQueueRow }) {
  const turn = offerTurn(row);
  const offer = row.offer;
  if (turn === null || offer === null || offer === undefined) return null;
  const dash = t('listingsAdmin.noValue');
  const day = offer.expiresAt === null ? '' : formatAdminDay(offer.expiresAt);
  return (
    <>
      <Text style={styles.offerTurn}>{turnLabel(turn)}</Text>
      <Text style={styles.farmerInfo}>
        {t('listingsAdmin.offer.terms', { price: formatPerKg(offer.price) ?? dash, qty: formatQuantityKg(offer.quantityKg) ?? dash })}
      </Text>
      {offer.expiresAt === null || day === '' ? null : (
        <Text style={styles.farmerInfo}>{t('listingsAdmin.offer.expires', { day, time: formatAdminTime(offer.expiresAt) })}</Text>
      )}
    </>
  );
}

export function ListingQueueCard({ row, access, canApprove, busy, onApprove, onCounter, onReject, destination }: ListingQueueCardProps) {
  const dash = t('listingsAdmin.noValue');
  const price = formatPerKg(row.askingPrice);
  const ceiling = formatPerKg(row.ceilingPrice);
  // Compared in integer paise by the shared mapper (root CLAUDE.md 2.2); null
  // when either amount is unknown, and then nothing is claimed either way.
  const aboveCeiling = compareToCeiling(row.askingPrice, row.ceilingPrice)?.position === 'above';
  // A listing already decided (e.g. re-read after an approve) has nothing left to act on.
  const showActions = !row.routedAway && isActionable(row) && (access.approve || access.counter || access.reject);
  const approveDisabled = busy || !canApprove;

  return (
    <View style={styles.listingCard} testID={`listingsAdmin.card.${row.id}`}>
      <View style={styles.iconBox}>
        <Icon name="eco" size={20} color={adminColors.brand} />
      </View>

      <View style={styles.listingContent}>
        <View style={styles.listingHeader}>
          <Text style={styles.cropName}>
            {t('listingsAdmin.card.cropQty', { crop: row.cropName ?? dash, qty: formatQuantityKg(row.quantityKg) ?? dash })}
          </Text>
          <View style={styles.priceColumn}>
            <Text style={styles.priceAmount}>{price === null ? dash : t('listingsAdmin.card.perKg', { price })}</Text>
            <Text style={styles.ceilingText}>{t('listingsAdmin.card.ceiling', { price: ceiling ?? dash })}</Text>
            {/*
              BR-07d, display only: the asking price is already above the
              ceiling the server reported for this listing, so an approval or a
              counter at this price will be refused. A label, not a gate — the
              buttons stay exactly as they were, and a row whose ceiling the
              server did not send shows nothing extra rather than a guess.
            */}
            {aboveCeiling ? <Text style={styles.ceilingOverText}>{t('listingsAdmin.card.aboveCeiling')}</Text> : null}
          </View>
        </View>

        <Text style={styles.farmerInfo}>
          {t('listingsAdmin.card.farmer', { name: row.farmerName ?? dash, code: row.farmerCode ?? dash })}
        </Text>
        <OfferLines row={row} />
        {destination ?? null}

        <View style={styles.gradeBadgeRow}>
          <View style={[styles.gradeBadge, row.grade === 'GRADE_2' && styles.gradeBadge2]}>
            <Text style={styles.gradeBadgeText}>{row.grade === null ? dash : gradeLabel(row.grade)}</Text>
          </View>
        </View>

        {row.routedAway ? (
          <View style={styles.noteInfo}>
            <Text style={styles.noteInfoText}>{t('listingsAdmin.card.routedAway')}</Text>
          </View>
        ) : null}

        {showActions ? (
          <View style={styles.actionRow}>
            {access.approve ? (
              <TouchableOpacity
                style={[styles.approveBtn, approveDisabled && styles.disabled]}
                onPress={() => onApprove(row)}
                disabled={approveDisabled}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ disabled: approveDisabled }}
                accessibilityHint={canApprove ? undefined : t('listingsAdmin.action.approveUnavailable')}
                testID={`listingsAdmin.approve.${row.id}`}
              >
                <Icon name="check" size={16} color={adminColors.success.text} />
                <Text style={styles.approveBtnText}>{t('listingsAdmin.action.approve')}</Text>
              </TouchableOpacity>
            ) : null}

            {access.counter ? (
              <TouchableOpacity
                style={[styles.counterBtn, busy && styles.disabled]}
                onPress={() => onCounter(row)}
                disabled={busy}
                activeOpacity={0.7}
                accessibilityRole="button"
                testID={`listingsAdmin.counter.${row.id}`}
              >
                <Icon name="swap_horiz" size={16} color={adminColors.ink} />
                <Text style={styles.counterBtnText}>{t('listingsAdmin.action.counter')}</Text>
              </TouchableOpacity>
            ) : null}

            {access.reject ? (
              <TouchableOpacity
                style={[styles.rejectBtn, busy && styles.disabled]}
                onPress={() => onReject(row)}
                disabled={busy}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={t('listingsAdmin.action.reject')}
                testID={`listingsAdmin.reject.${row.id}`}
              >
                <Icon name="close" size={18} color={adminColors.danger.text} />
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

/**
 * The remaining tabs of the team design.
 *
 *   Subscription  wired: GET .../subscription (farmer.subscription.view_tier_limits).
 *                 Plan = the tier; payment history has no API (dash).
 *   Soil          wired: GET .../soil-tests (farmer.soil.view, BR-248, read-only).
 *                 The design card once per plot: plot name, latest sample date
 *                 (dash when never tested), soil type. "View report" opens the
 *                 signed lab report link only when one exists; Verify / Flag a
 *                 discrepancy stay DESIGN-ONLY (RecordModals).
 *   Product listing  no API in this module: the two design sections, empty.
 *   Audit         certification from the profile's certification summary
 *                 (BR-108c); the audit fields have no API (dash).
 *   History       no API: the empty state plus the append-only note.
 */
import React from 'react';
import { Linking, Text, View } from 'react-native';
import type { LiveFarmerSoil, LiveFarmerSubscription } from '../../../api/farmerHooks';
import type { FarmerDetailView } from '../../../api/farmerTypes';
import { t } from '../../../i18n';
import { ActionLink } from './FarmLandTab';
import { LockIcon } from './icons';
import { auditRows, soilCards, subscriptionRows, type DesignActionKind, type FarmerDetailAccess } from './model';
import { DetailsTable, EmptyCard, SectionTitle, TabQueryGate, TableRowView } from './parts';
import { detailStyles as s } from './styles';

export function SubscriptionTab({ access, live }: { access: FarmerDetailAccess; live: LiveFarmerSubscription }) {
  return (
    <TabQueryGate
      permitted={access.canViewSubscription}
      hasData={live.subscription !== undefined}
      isLoading={live.isLoading}
      error={live.error}
      onRetry={live.refresh}
    >
      {live.subscription !== undefined ? (
        <>
          {!live.subscription.hasSubscription ? <Text style={s.note}>{t('farmerDetail.subscription.none')}</Text> : null}
          <DetailsTable rows={subscriptionRows(live.subscription)} />
        </>
      ) : null}
    </TabQueryGate>
  );
}

export function SoilTab({
  access,
  live,
  onDesignAction,
}: {
  access: FarmerDetailAccess;
  live: LiveFarmerSoil;
  onDesignAction: (kind: DesignActionKind, record: string) => void;
}) {
  const record = t('farmerDetail.soil.reportTitle');
  const cards = live.plots === undefined ? [] : soilCards(live.plots);
  return (
    <TabQueryGate
      permitted={access.canViewSoil}
      hasData={live.plots !== undefined}
      isLoading={live.isLoading}
      error={live.error}
      onRetry={live.refresh}
    >
      {cards.length === 0 ? <EmptyCard text={t('farmerDetail.soil.empty')} /> : null}
      {cards.map((card) => (
        <View key={card.key} style={s.detailsCard}>
          <View style={s.plotHeaderRow}>
            <Text style={s.plotTitle}>{card.title}</Text>
          </View>
          <TableRowView row={{ label: t('farmerDetail.soil.sampleDate'), value: card.sampleDate }} last={false} />
          <TableRowView row={{ label: t('farmerDetail.soil.soilType'), value: card.soilType }} last />
          {card.reportUrl !== null || access.canUseRecordDesignActions ? (
            <View style={s.actionLinksRow}>
              {card.reportUrl !== null ? (
                <ActionLink
                  label={t('farmerDetail.soil.viewReport')}
                  onPress={() => {
                    if (card.reportUrl !== null) void Linking.openURL(card.reportUrl);
                  }}
                />
              ) : null}
              {access.canUseRecordDesignActions ? (
                <>
                  <ActionLink label={t('farmerDetail.farm.verify')} onPress={() => onDesignAction('verify', record)} />
                  <ActionLink label={t('farmerDetail.farm.flag')} onPress={() => onDesignAction('flag', record)} />
                </>
              ) : null}
            </View>
          ) : null}
        </View>
      ))}
    </TabQueryGate>
  );
}

export function ProductListingTab() {
  return (
    <>
      <SectionTitle>{t('farmerDetail.listing.recent')}</SectionTitle>
      <EmptyCard text={t('farmerDetail.listing.empty')} />
      <SectionTitle spaced>{t('farmerDetail.listing.history')}</SectionTitle>
      <EmptyCard text={t('farmerDetail.listing.empty')} />
    </>
  );
}

export function AuditTab({ farmer }: { farmer: FarmerDetailView }) {
  return <DetailsTable rows={auditRows(farmer)} />;
}

export function HistoryTab() {
  return (
    <View style={s.historyWrap}>
      <EmptyCard text={t('farmerDetail.history.empty')} />
      <View style={s.appendOnlyBox}>
        <LockIcon size={16} />
        <Text style={s.appendOnlyText}>{t('farmerDetail.history.appendOnly')}</Text>
      </View>
    </View>
  );
}

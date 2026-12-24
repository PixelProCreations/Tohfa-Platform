/**
 * Farm & land tab (team design), read-only from the profile's land locations.
 *
 * One card per land location of the farmer's single operation, with its plots
 * underneath. The boundary is shown only as "Boundary recorded / No boundary";
 * no boundary geometry is drawn. The design's plot code and "Verified" status
 * have no API: the card title is the location name. The card date is the
 * location's createdAt ("Added", BR-108i). The header carries a summary line
 * (total declared acres of the locations, location and plot counts) and the
 * farming type. Declared and drawn-boundary areas are both shown; no mismatch
 * is flagged because no tolerance exists in rules.md or system_config.
 * Notes are free text rendered in a <Text> (never parsed as markup).
 *
 * Preview / Verify / Flag a discrepancy / Request a correction and the FMB
 * Sketch "View" are ported as designed (owner: "just bring the design") and
 * open DESIGN-ONLY modals (./RecordModals.tsx). Dev's "Open Farm Map" button
 * is kept.
 */
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import type { FarmerDetailView } from '../../../api/farmerTypes';
import { t } from '../../../i18n';
import { adminColors } from '../../../theme';
import { DocumentIcon, MapIcon } from './icons';
import { farmLandHeader, landLocationCards, type DesignActionKind, type FarmerDetailAccess } from './model';
import { DetailsTable, EmptyCard, Pill, SectionTitle } from './parts';
import { detailStyles as s } from './styles';

export function ActionLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.7} accessibilityRole="button">
      <Text style={s.actionLinkText}>{label}</Text>
    </TouchableOpacity>
  );
}

export function FarmLandTab({
  farmer,
  access,
  onDesignAction,
  onOpenFarmMap,
}: {
  farmer: FarmerDetailView;
  access: FarmerDetailAccess;
  onDesignAction: (kind: DesignActionKind, record: string) => void;
  onOpenFarmMap?: (() => void) | undefined;
}) {
  const cards = landLocationCards(farmer);
  const header = farmLandHeader(farmer);
  const boundaryCount = farmer.landLocations.filter((l) => l.hasBoundary).length;
  return (
    <>
      <SectionTitle>{t('farmerDetail.farm.title')}</SectionTitle>
      {header.summary !== null ? <Text style={s.plotLine}>{header.summary}</Text> : null}
      {header.farmingType !== null ? (
        <DetailsTable rows={[{ label: t('farmerDetail.farm.farmingType'), value: header.farmingType }]} />
      ) : null}
      {cards.length === 0 ? <EmptyCard text={t('farmerDetail.farm.empty')} /> : null}
      {cards.map((card) => (
        <View key={card.id} style={s.plotCard}>
          <View style={s.plotHeaderRow}>
            <Text style={s.plotTitle}>{card.title}</Text>
            <View style={s.plotPills}>
              {card.isPrimary ? <Pill label={t('farmerDetail.farm.primary')} tone="brandSoft" /> : null}
              <Pill
                label={card.hasBoundary ? t('farmerDetail.farm.boundaryRecorded') : t('farmerDetail.farm.noBoundary')}
                tone={card.hasBoundary ? 'success' : 'warning'}
              />
            </View>
          </View>
          {card.address !== null ? <Text style={s.plotLine}>{card.address}</Text> : null}
          <Text style={s.plotLine}>{card.location}</Text>
          {card.coordinates !== '' ? <Text style={s.plotSubMeta}>{card.coordinates}</Text> : null}
          <Text style={s.plotLine}>{card.meta}</Text>
          {card.boundaryArea !== null ? <Text style={s.plotLine}>{card.boundaryArea}</Text> : null}
          {card.waterSources !== null ? <Text style={s.plotLine}>{card.waterSources}</Text> : null}
          {card.notes !== null ? (
            <View>
              <Text style={s.plotSubTitle}>{t('farmerDetail.farm.notesLabel')}</Text>
              <Text style={s.plotLine}>{card.notes}</Text>
            </View>
          ) : null}
          <Text style={s.plotSubDate}>{t('farmerDetail.farm.added', { date: card.added })}</Text>

          <View style={s.plotSubList}>
            <Text style={s.plotSubTitle}>{t('farmerDetail.farm.plotsTitle')}</Text>
            {card.plots.length === 0 ? <Text style={s.plotSubMeta}>{t('farmerDetail.farm.noPlots')}</Text> : null}
            {card.plots.map((p) => (
              <View key={p.id} style={s.plotSubRow}>
                <Text style={s.plotSubName}>{p.name}</Text>
                <Text style={s.plotSubMeta}>{p.meta}</Text>
              </View>
            ))}
          </View>

          {access.canUseRecordDesignActions ? (
            <View style={s.actionLinksRow}>
              <ActionLink label={t('farmerDetail.farm.preview')} onPress={() => (onOpenFarmMap !== undefined ? onOpenFarmMap() : onDesignAction('preview', card.title))} />
              {!card.hasBoundary ? (
                <>
                  <ActionLink label={t('farmerDetail.farm.verify')} onPress={() => onDesignAction('verify', card.title)} />
                  <ActionLink label={t('farmerDetail.farm.flag')} onPress={() => onDesignAction('flag', card.title)} />
                  <ActionLink label={t('farmerDetail.farm.correction')} onPress={() => onDesignAction('correction', card.title)} />
                </>
              ) : null}
            </View>
          ) : null}
        </View>
      ))}

      <Text style={s.note}>{t('farmerDetail.farm.disclaimer')}</Text>

      <View style={s.fmbCard}>
        <View style={s.fmbLeft}>
          <DocumentIcon size={22} />
          <Text style={s.fmbTitle}>{t('farmerDetail.farm.fmbSketch')}</Text>
        </View>
        <Text style={[s.fmbViewBtnText, { color: boundaryCount > 0 ? adminColors.success.text : adminColors.muted }]}>
          {boundaryCount > 0
            ? t('farmerDetail.farm.boundarySummary', { count: boundaryCount, total: farmer.landLocations.length })
            : t('farmerDetail.farm.noBoundaryData')}
        </Text>
      </View>

      {onOpenFarmMap !== undefined ? (
        <TouchableOpacity style={s.primaryActionButton} onPress={onOpenFarmMap} activeOpacity={0.85} accessibilityRole="button">
          <MapIcon />
          <Text style={s.primaryActionButtonText}>{t('farmerDetail.farm.openMap')}</Text>
        </TouchableOpacity>
      ) : null}
    </>
  );
}

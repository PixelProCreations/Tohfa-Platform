import React, { useRef, useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import {
  FarmBoundaryMap,
  Icon,
  ModalSafeArea,
  ScreenStatusBar,
  Skeleton,
  type FarmBoundaryMapHandle,
  type FarmBoundaryMapLoadError,
} from '@tohfa/mobile-ui';
import Svg, { Circle, Path } from 'react-native-svg';
import type { Farm } from '../../../api/farms';
import { t } from '../../../../../i18n/farmer';
import { colors, authPalette as P } from '../../../theme';
import type { buildFarmMapPreview } from '../farmMapPreview';
import { ProfileSectionCard, type ProfileExpandProps } from './ProfileSectionCard';
import { farmTagLabel, type FarmDetailsData } from './profileHelpers';
import { styles } from './profileStyles';

/** The Farm & FMB preview map is `readOnly`, so it never emits a change; the prop is required. */
const noopPolygonChange = (): void => {};

function FmbFullscreenIcon({ size = 16, color = colors.brandGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function FmbFullscreenExitIcon({ size = 18, color = P.slate800 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M9 4v5H4M15 4v5h5M20 15h-5v5M4 15h5v5"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function FmbLocateIcon({ size = 18, color = colors.brandGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="7" stroke={color} strokeWidth="2" />
      <Circle cx="12" cy="12" r="2.2" fill={color} />
      <Path
        d="M12 2v3M12 19v3M2 12h3M19 12h3"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
      />
    </Svg>
  );
}

interface FarmFmbCardProps extends ProfileExpandProps {
  farmsLoading: boolean;
  farmDetails: FarmDetailsData;
  mapPreview: ReturnType<typeof buildFarmMapPreview>;
  previewFarm: Farm | null;
  hasBoundary: boolean;
  showPreviewMap: boolean;
  gpsStatusLabel: string;
  onMapLoadError: (error?: FarmBoundaryMapLoadError) => void;
  onEdit: () => void;
}

export function FarmFmbCard({
  farmsLoading,
  farmDetails,
  mapPreview,
  previewFarm,
  hasBoundary,
  showPreviewMap,
  gpsStatusLabel,
  onMapLoadError,
  onEdit,
  expanded,
  onToggleExpand,
}: FarmFmbCardProps): React.JSX.Element {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const fullMapRef = useRef<FarmBoundaryMapHandle | null>(null);

  return (
    <>
      <ProfileSectionCard
        sectionId="farm"
        iconName="shield"
        iconColor={colors.brandGreen}
        iconBoxStyle={styles.iconBoxGreen}
        title={t('farmer.profile.farm.title')}
        subtitle={t('farmer.profile.farm.subtitle')}
        actionLabel={t('farmer.common.edit')}
        onAction={onEdit}
        expanded={expanded}
        onToggleExpand={onToggleExpand}
      >

      {/* FMB Map Preview — the same Mapbox FarmBoundaryMap as FMB Sketch, read-only. The whole
              preview is one tap target into FMB Sketch. The map's own gestures are off and its
              wrapper is `pointerEvents="none"`, so a swipe that starts on it scrolls this page
              and a tap lands on the TouchableOpacity rather than inside the native map. */}
      <View style={styles.fmbMapContainer}>
        <TouchableOpacity
          style={styles.fmbMapTouchFill}
          onPress={onEdit}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.profile.farm.a11y.openMap')}
          testID="profile-fmb-map-preview"
        >
          {farmsLoading ? (
            <Skeleton borderRadius={0} style={styles.fmbMapSkeleton} />
          ) : showPreviewMap ? (
            <View style={StyleSheet.absoluteFill} pointerEvents="none">
              <FarmBoundaryMap
                // FarmBoundaryMap reads initialCenter/initialPolygon only at mount, so remount
                // whenever the farm or its saved boundary changes (e.g. after an FMB Sketch save).
                key={`${previewFarm?.id ?? 'none'}:${previewFarm?.boundaryVersion ?? 0}:${previewFarm?.updatedAt ?? ''}`}
                initialCenter={mapPreview.center}
                initialPolygon={mapPreview.polygon}
                // A farm with only a stored centroid has no shape to draw; pin the point instead.
                // The default region is not the farmer's land, so nothing is pinned on it.
                markerCoordinate={!hasBoundary && mapPreview.hasLocation ? mapPreview.center : null}
                onPolygonChange={noopPolygonChange}
                onMapLoadError={onMapLoadError}
                readOnly
                gesturesEnabled={false}
                // Two levels below FarmBoundaryMap's own default (17, tuned for a full-screen
                // editor) -- this card is only ~135px tall, and at 17 a farm of a few acres runs
                // off the top/bottom edge instead of showing the whole shape with some margin.
                initialZoom={15}
                searchPlaceholder={t('farmer.map.searchPlaceholder')}
                testID="profile-fmb-map"
              />
              {/* No boundary yet: the map stays visible and the call to action sits over it. */}
              {hasBoundary ? null : (
                <View style={[styles.gpsCoordinatesBadge, styles.fmbMapHintBadge]}>
                  <Text style={styles.gpsCoordinatesText}>{t('farmer.profile.farm.mapEmpty')}</Text>
                </View>
              )}
            </View>
          ) : (
            <View style={styles.fmbMapEmpty}>
              <Icon name="place" size={22} color={P.slate400} />
              <Text style={styles.fmbMapEmptyText}>{t('farmer.profile.farm.mapEmpty')}</Text>
            </View>
          )}

          {/* GPS Tag */}
          {!farmsLoading ? (
            <View style={styles.gpsCoordinatesBadge} pointerEvents="none">
              <Text style={styles.gpsCoordinatesText}>{gpsStatusLabel}</Text>
            </View>
          ) : null}
        </TouchableOpacity>

        {/* Full-screen viewer icon overlay (outside map TouchableOpacity to avoid nested buttons) */}
        {!farmsLoading && showPreviewMap ? (
          <TouchableOpacity
            style={styles.fmbFullscreenBtn}
            onPress={() => setIsFullscreen(true)}
            activeOpacity={0.85}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.map.fullscreenEnterA11y')}
            testID="profile-fmb-fullscreen-btn"
          >
            <FmbFullscreenIcon size={16} color={colors.brandGreen} />
          </TouchableOpacity>
        ) : null}
      </View>

      {/* 4 Metrics Strip */}
      <View style={styles.fmbMetricsStrip}>
        <View style={styles.fmbMetricItem}>
          <Text style={styles.fmbMetricValue}>{farmsLoading ? '—' : farmDetails.acres}</Text>
          <Text style={styles.fmbMetricLabel}>{t('farmer.profile.stats.acres')}</Text>
        </View>
        <View style={styles.fmbMetricDivider} />
        <View style={styles.fmbMetricItem}>
          <Text style={styles.fmbMetricValue}>{farmsLoading ? '—' : farmDetails.zones}</Text>
          <Text style={styles.fmbMetricLabel}>{t('farmer.profile.farm.metric.zones')}</Text>
        </View>
        <View style={styles.fmbMetricDivider} />
        <View style={styles.fmbMetricItem}>
          <Text style={styles.fmbMetricValue}>{farmsLoading ? '—' : farmDetails.farms}</Text>
          <Text style={styles.fmbMetricLabel}>{t('farmer.profile.farm.metric.farms')}</Text>
        </View>
        <View style={styles.fmbMetricDivider} />
        <View style={styles.fmbMetricItem}>
          <Text style={styles.fmbMetricValue}>{farmsLoading ? '—' : farmDetails.fmbPts}</Text>
          <Text style={styles.fmbMetricLabel}>{t('farmer.profile.farm.metric.fmbPts')}</Text>
        </View>
      </View>

      {/* Water Source Row */}
      <View style={styles.detailRow}>
        <Text style={styles.detailLabel}>{t('farmer.profile.farm.waterSource')}</Text>
        <Text style={styles.detailValue}>{farmsLoading ? '—' : farmDetails.waterSource}</Text>
      </View>

      {/* Land Context Pills — only shown once tags are available */}
      {farmDetails.tags.length > 0 && (
        <View style={styles.tagPillContainer}>
          {farmDetails.tags.map((tag, i) => (
            <View key={i} style={[styles.tagPill, styles.iconTextRow, styles.tagPillGreen]}>
              <Icon name="park" size={11} color={colors.brandGreen} />
              <Text style={[styles.tagPillText, styles.tagPillTextGreen]}>{farmTagLabel(tag)}</Text>
            </View>
          ))}
        </View>
      )}
      </ProfileSectionCard>

      {isFullscreen ? (
        <Modal
          visible={true}
          animationType="fade"
          presentationStyle="fullScreen"
          onRequestClose={() => setIsFullscreen(false)}
          testID="profile-fmb-fullscreen-modal"
        >
          <ScreenStatusBar barStyle="dark-content" backgroundColor={colors.white} />
          <ModalSafeArea edges={['top', 'bottom']} style={styles.fmbFullscreenScreen}>
            <View style={styles.fmbFullscreenHeader}>
              <View style={styles.cardHeaderTitleBox}>
                <Text style={styles.cardTitle} numberOfLines={1}>
                  {previewFarm?.name ?? t('farmer.profile.farm.title')}
                </Text>
                <Text style={styles.cardSubtitle} numberOfLines={1}>
                  {gpsStatusLabel}
                </Text>
              </View>

              <TouchableOpacity
                style={styles.fmbFullscreenEditBtn}
                onPress={() => {
                  setIsFullscreen(false);
                  onEdit();
                }}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={t('farmer.profile.farm.a11y.openMap')}
              >
                <Icon name="edit" size={14} color={colors.brandGreen} />
                <Text style={styles.fmbFullscreenEditText}>{t('farmer.common.edit')}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.fmbFullscreenCloseBtn}
                onPress={() => setIsFullscreen(false)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={t('farmer.map.fullscreenExitA11y')}
                testID="profile-fmb-fullscreen-close"
              >
                <FmbFullscreenExitIcon size={18} color={P.slate800} />
              </TouchableOpacity>
            </View>

            <View style={styles.fmbFullscreenMapWrap}>
              <FarmBoundaryMap
                ref={fullMapRef}
                key={`full:${previewFarm?.id ?? 'none'}:${previewFarm?.boundaryVersion ?? 0}:${previewFarm?.updatedAt ?? ''}`}
                initialCenter={mapPreview.center}
                initialPolygon={mapPreview.polygon}
                markerCoordinate={!hasBoundary && mapPreview.hasLocation ? mapPreview.center : null}
                onPolygonChange={noopPolygonChange}
                readOnly
                gesturesEnabled={true}
                hideSearchBar={true}
                initialZoom={16}
                searchPlaceholder={t('farmer.map.searchPlaceholder')}
                testID="profile-fmb-fullscreen-map"
              />

              <View style={styles.fmbFullscreenControls} pointerEvents="box-none">
                <TouchableOpacity
                  style={styles.fmbFullscreenControlBtn}
                  onPress={() => fullMapRef.current?.zoomIn()}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={t('farmer.map.zoomIn')}
                  testID="profile-fmb-fullscreen-zoom-in"
                >
                  <Text style={styles.fmbFullscreenZoomText}>+</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.fmbFullscreenControlBtn}
                  onPress={() => fullMapRef.current?.zoomOut()}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={t('farmer.map.zoomOut')}
                  testID="profile-fmb-fullscreen-zoom-out"
                >
                  <Text style={styles.fmbFullscreenZoomText}>−</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.fmbFullscreenControlBtn}
                  onPress={() => void fullMapRef.current?.locateMe()}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={t('farmer.map.locateMe')}
                  testID="profile-fmb-fullscreen-locate"
                >
                  <FmbLocateIcon size={18} color={colors.brandGreen} />
                </TouchableOpacity>
              </View>
            </View>
          </ModalSafeArea>
        </Modal>
      ) : null}
    </>
  );
}

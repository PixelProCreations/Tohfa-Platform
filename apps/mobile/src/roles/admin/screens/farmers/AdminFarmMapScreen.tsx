/**
 * Farm FMB & Zones for one farmer, from GET /admin/farmers/{id}.
 *
 * Each land location carries its stored FMB boundary as GeoJSON (`boundary`,
 * null when none was recorded). The first location with a boundary is the
 * map's primary polygon and every other one is a read-only overlay, so the
 * admin sees the whole operation at once. A plot (a "zone" of the farm) has
 * only a name, area and soil/irrigation/sun fields, no geometry of its own, so
 * the zone list stays a list. With no boundary at all, or without a usable
 * Mapbox build, the screen draws a plain panel and says so rather than
 * inventing a shape; the FMB line reads the server's `hasBoundary`.
 */
import React, { useRef } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar, SafeAreaView, FarmBoundaryMap, isFarmMapAvailable } from '@tohfa/mobile-ui';
import type { LngLat, FarmBoundaryMapOverlay, FarmBoundaryMapHandle } from '@tohfa/mobile-ui';
import Svg, { Path } from 'react-native-svg';
import {
  adminColors,
  adminRadius,
  adminShadow,
  adminSpacing,
  adminType,
} from '../../theme';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { useFarmer } from '../../api/farmerHooks';
import { t } from '../../i18n';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';
import type { FarmerListItem } from './AdminAllFarmersScreen';

interface Props {
  farmer: FarmerListItem;
  onBack: () => void;
}

/** Height of the embedded map card. A map needs a definite height; it has no intrinsic one. */
const MAP_HEIGHT = 280;

/**
 * The outer ring of a stored GeoJSON Polygon ({ type, coordinates: [[[lng, lat], ...]] }), or
 * null. Read defensively: a ring needs at least three finite [lng, lat] points, and any malformed
 * point drops the ring rather than drawing a shape nobody recorded.
 */
function extractRing(boundary: Record<string, unknown> | null): LngLat[] | null {
  if (boundary === null || boundary.type !== 'Polygon' || !Array.isArray(boundary.coordinates)) return null;
  const outer: unknown = boundary.coordinates[0];
  if (!Array.isArray(outer)) return null;
  const ring: LngLat[] = [];
  for (const point of outer as unknown[]) {
    if (!Array.isArray(point)) return null;
    const [lng, lat] = point as unknown[];
    if (typeof lng !== 'number' || typeof lat !== 'number' || !Number.isFinite(lng) || !Number.isFinite(lat)) return null;
    ring.push([lng, lat]);
  }
  return ring.length >= 3 ? ring : null;
}

/** Centre of a ring's bounding box, for the initial camera. */
function ringCenter(ring: LngLat[]): LngLat {
  const lngs = ring.map((c) => c[0]);
  const lats = ring.map((c) => c[1]);
  return [(Math.min(...lngs) + Math.max(...lngs)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2];
}

export const AdminFarmMapScreen: React.FC<Props> = ({ farmer, onBack }) => {
  const mapRef = useRef<FarmBoundaryMapHandle>(null);
  const detail = useFarmer(undefined, farmer.id);
  const locations = detail.farmer?.landLocations ?? [];
  const plots = locations.flatMap((loc) => loc.plots.map((plot) => ({ plot, location: loc })));

  const farmTitle = [farmer.name, farmer.farmName].filter(Boolean).join(' · ');
  const regionText = farmer.zone ? t('wiringFarmers.map.region', { zone: farmer.zone }) : ADMIN_NO_VALUE;

  const boundaryCount = locations.filter((loc) => loc.hasBoundary).length;
  const fmbText =
    detail.farmer === undefined
      ? ADMIN_NO_VALUE
      : boundaryCount > 0
        ? t('wiringFarmers.map.fmbRecorded', { count: boundaryCount, total: locations.length })
        : t('wiringFarmers.map.fmbNone');

  const drawable = locations.flatMap((loc, index) => {
    const ring = extractRing(loc.boundary);
    return ring === null ? [] : [{ id: loc.id, ring, label: String(index + 1) }];
  });
  const primary = drawable[0] ?? null;
  const overlays: FarmBoundaryMapOverlay[] = drawable.slice(1).map((d) => ({
    id: d.id,
    ring: d.ring,
    color: adminColors.brand,
    label: d.label,
  }));
  const mapAvailable = isFarmMapAvailable();

  const renderZones = () => {
    if (detail.isLoading) return <AdminLoadingState />;
    if (detail.error) return <AdminErrorState error={detail.error} onRetry={detail.refresh} />;
    if (plots.length === 0) return <AdminEmptyState title={t('wiringFarmers.map.noZones')} />;
    return plots.map(({ plot, location }, idx) => (
      <View key={plot.id} style={styles.zoneCard}>
        <View style={styles.zoneBadge}>
          <Text style={styles.zoneBadgeText}>{t('wiringFarmers.map.zoneBadge', { index: idx + 1 })}</Text>
        </View>
        <View style={styles.zoneInfo}>
          <Text style={styles.zoneName}>{plot.name}</Text>
          <Text style={styles.zoneSub}>
            {t('wiringFarmers.map.zoneSub', {
              location: location.name,
              area: plot.areaAcres === null ? ADMIN_NO_VALUE : t('wiringFarmers.map.acres', { value: plot.areaAcres }),
            })}
          </Text>
        </View>
      </View>
    ));
  };

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={adminColors.canvas} />

      {/* Header with Back button */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={onBack}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
            <Path
              d="M15 19L8 12L15 5"
              stroke={adminColors.ink}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.contentContainer}
        showsVerticalScrollIndicator={false}
      >
        {/* Title & Subtitle */}
        <Text style={styles.title}>{t('wiringFarmers.map.title')}</Text>
        <Text style={styles.subtitle}>
          {farmTitle || ADMIN_NO_VALUE} · {regionText}
        </Text>

        {/* Map Card: the stored FMB boundaries, read-only. Placeholder when none or no map SDK. */}
        <View style={styles.mapCard}>
          {primary !== null && mapAvailable ? (
            <View style={styles.mapBox}>
              <FarmBoundaryMap
                ref={mapRef}
                key={primary.id}
                readOnly
                initialPolygon={primary.ring}
                initialCenter={ringCenter(primary.ring)}
                readOnlyOverlays={overlays}
              />
              <View style={styles.zoomControls}>
                <TouchableOpacity
                  style={styles.zoomButton}
                  onPress={() => mapRef.current?.zoomIn()}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={t('wiringFarmers.map.zoomIn')}
                >
                  <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
                    <Path d="M12 5v14M5 12h14" stroke={adminColors.ink} strokeWidth="2.4" strokeLinecap="round" />
                  </Svg>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.zoomButton}
                  onPress={() => mapRef.current?.zoomOut()}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={t('wiringFarmers.map.zoomOut')}
                >
                  <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
                    <Path d="M5 12h14" stroke={adminColors.ink} strokeWidth="2.4" strokeLinecap="round" />
                  </Svg>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <>
              <Svg width="100%" height={210} viewBox="0 0 340 210">
                <Path d="M 0 0 L 340 0 L 340 210 L 0 210 Z" fill={adminColors.brandDeep} />
              </Svg>

              <View style={styles.mapFooter}>
                <Text style={styles.mapFooterText}>
                  {primary === null ? t('wiringFarmers.map.noGeometry') : t('wiringFarmers.map.unavailable')}
                </Text>
              </View>
            </>
          )}
        </View>

        {/* Land location details */}
        {locations.map((loc) => (
          <View key={loc.id} style={styles.landDetailCard}>
            <Text style={styles.landDetailName}>{loc.name ?? ADMIN_NO_VALUE}</Text>
            <View style={styles.landDetailRow}>
              <Text style={styles.landDetailLabel}>{t('wiringFarmers.map.landArea')}</Text>
              <Text style={styles.landDetailValue}>
                {loc.areaAcres !== null ? t('wiringFarmers.map.acres', { value: loc.areaAcres }) : ADMIN_NO_VALUE}
              </Text>
            </View>
            <View style={styles.landDetailRow}>
              <Text style={styles.landDetailLabel}>{t('wiringFarmers.map.place')}</Text>
              <Text style={styles.landDetailValue}>
                {[loc.village, loc.taluk, loc.district].filter(Boolean).join(', ') || ADMIN_NO_VALUE}
              </Text>
            </View>
            {loc.centroid !== null ? (
              <View style={styles.landDetailRow}>
                <Text style={styles.landDetailLabel}>{t('wiringFarmers.map.coordinates')}</Text>
                <Text style={styles.landDetailValue}>{loc.centroid.lat.toFixed(5)}, {loc.centroid.lng.toFixed(5)}</Text>
              </View>
            ) : null}
          </View>
        ))}

        {/* Section Title */}
        <Text style={styles.sectionTitle}>{t('wiringFarmers.map.zonesTitle')}</Text>

        {renderZones()}

        {/* Field Context Callout: the server's hasBoundary flag. */}
        <View style={styles.contextBanner}>
          <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" style={styles.contextIcon}>
            <Path
              d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"
              stroke={adminColors.brand}
              strokeWidth="2"
            />
          </Svg>
          <Text style={styles.contextText}>
            <Text style={styles.contextTextBold}>{t('wiringFarmers.map.fieldContext')}</Text>
            {fmbText}
          </Text>
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  header: {
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.md,
    paddingBottom: adminSpacing.xs,
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.card,
    borderWidth: 1.5,
    borderColor: adminColors.border,
    alignItems: 'center',
    justifyContent: 'center',
    ...adminShadow.sm,
  },
  container: {
    flex: 1,
  },
  contentContainer: {
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.md,
  },
  title: {
    ...adminType.title,
    fontSize: 26,
    fontWeight: '800',
    color: adminColors.brandDeep,
    marginBottom: 4,
    letterSpacing: -0.4,
  },
  subtitle: {
    ...adminType.caption,
    lineHeight: 19,
    color: adminColors.muted,
    marginBottom: adminSpacing.md,
  },
  mapCard: {
    backgroundColor: adminColors.brandDeep,
    borderRadius: adminRadius.lg,
    overflow: 'hidden',
    position: 'relative',
    marginBottom: adminSpacing.lg,
  },
  mapBox: {
    height: MAP_HEIGHT,
  },
  zoomControls: {
    position: 'absolute',
    right: adminSpacing.sm,
    top: adminSpacing.sm,
    gap: adminSpacing.xs,
  },
  zoomButton: {
    width: 40,
    height: 40,
    borderRadius: adminRadius.sm,
    backgroundColor: adminColors.card,
    alignItems: 'center',
    justifyContent: 'center',
    ...adminShadow.sm,
  },
  mapFooter: {
    position: 'absolute',
    bottom: 10,
    right: 14,
    backgroundColor: 'transparent',
  },
  mapFooterText: {
    color: 'rgba(255, 255, 255, 0.85)',
    ...adminType.caption,
    fontWeight: '500',
  },
  landDetailCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.md,
    marginBottom: adminSpacing.sm,
    ...adminShadow.sm,
  },
  landDetailName: {
    ...adminType.body,
    fontWeight: '700',
    color: adminColors.ink,
    marginBottom: adminSpacing.xs,
  },
  landDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 3,
  },
  landDetailLabel: {
    ...adminType.caption,
    color: adminColors.muted,
  },
  landDetailValue: {
    ...adminType.caption,
    fontWeight: '600',
    color: adminColors.ink,
  },
  sectionTitle: {
    ...adminType.title,
    fontWeight: '800',
    color: adminColors.brandDeep,
    marginBottom: adminSpacing.sm,
    marginTop: adminSpacing.sm,
  },
  zoneCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.md,
    marginBottom: adminSpacing.sm,
    ...adminShadow.sm,
  },
  zoneBadge: {
    width: 38,
    height: 38,
    borderRadius: adminRadius.sm,
    backgroundColor: adminColors.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: adminSpacing.md,
  },
  zoneBadgeText: {
    ...adminType.body,
    fontWeight: '800',
    color: adminColors.brand,
  },
  zoneInfo: {
    flex: 1,
  },
  zoneName: {
    ...adminType.body,
    fontWeight: '700',
    color: adminColors.ink,
    marginBottom: 3,
  },
  zoneSub: {
    ...adminType.caption,
    color: adminColors.muted,
  },
  contextBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: adminColors.brandTint,
    borderRadius: adminRadius.md,
    padding: adminSpacing.md,
    marginTop: adminSpacing.xs,
  },
  contextIcon: {
    marginRight: adminSpacing.sm,
    marginTop: 1,
  },
  contextText: {
    flex: 1,
    ...adminType.caption,
    lineHeight: 18,
    color: adminColors.ink,
  },
  contextTextBold: {
    fontWeight: '700',
    color: adminColors.brandDeep,
  },
});

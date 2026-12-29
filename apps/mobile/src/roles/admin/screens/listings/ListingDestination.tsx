/**
 * Where an approved listing goes, for an approver who does not choose (BR-332,
 * listingsLogic `approveDestinationMode` 'zone': no `warehouse.all.view`, i.e.
 * a Farmer Admin). Read-only text, never a picker: the server uses the
 * warehouse of the listing's zone.
 *
 * The name comes from GET /admin/zones (zone.view, own zones for a Farmer
 * Admin), matched on the listing's zone. Without that code, before the zones
 * load, or when the zone has no warehouse on record, a plain sentence says it
 * goes to the zone's warehouse: no name is guessed.
 *
 * Its own component so the zones read is only made where this text is drawn.
 */
import React from 'react';
import { Text } from 'react-native';
import { useAdminZones } from '../../api/zonesHooks';
import { t } from '../../i18n';
import type { Can } from '../../permissions/can';
import { ZONE_VIEW_CODE, zoneWarehouseName } from './listingsLogic';
import { styles } from './listingsStyles';

export interface ZoneDestinationTextProps {
  can: Can;
  zoneId: string | null | undefined;
  testID?: string | undefined;
}

export function ZoneDestinationText({ can, zoneId, testID }: ZoneDestinationTextProps) {
  const zonesAllowed = can(ZONE_VIEW_CODE);
  const { zones } = useAdminZones({ enabled: zonesAllowed });
  const name = zonesAllowed ? zoneWarehouseName(zones, zoneId) : null;
  return (
    <Text style={styles.farmerInfo} testID={testID}>
      {name === null ? t('listingsAdmin.destination.zoneDefault') : t('listingsAdmin.destination.zoneWarehouse', { name })}
    </Text>
  );
}

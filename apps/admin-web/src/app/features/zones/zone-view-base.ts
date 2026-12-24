/**
 * What every Zone Management view component shares: the store, the catalogue, the dash, and the two
 * display helpers mobile uses everywhere (`figure` for a value the API may not have, `valueLabel`
 * for an enum value shown through the catalogue).
 */
import { inject } from '@angular/core';
import { VALUE_LABEL_KEYS, countText, zoneLabel, type ZoneData } from './zones.logic';
import { ZonesStore } from './zones.store';
import { DASH, ZONE_STRINGS, zt, type ZoneStringKey } from './zones.strings';

export abstract class ZoneViewBase {
  readonly store = inject(ZonesStore);
  readonly s = ZONE_STRINGS;
  readonly dash = DASH;

  /** The catalogue string with `{{placeholders}}` filled. */
  t(key: ZoneStringKey, params: Readonly<Record<string, string | number>> = {}): string {
    return zt(key, params);
  }

  /** A number or an API-sent string, or the dash. */
  figure(value: number | string | null): string {
    return countText(value, DASH);
  }

  /** An enum value as the admin reads it; free text is shown as it is. */
  valueLabel(value: string): string {
    const key = (VALUE_LABEL_KEYS as Readonly<Record<string, ZoneStringKey>>)[value];
    return key === undefined ? value : ZONE_STRINGS[key];
  }

  label(zone: ZoneData): string {
    return zoneLabel(zone);
  }

  /** The badge class of an Active / Inactive status. */
  statusBadge(status: string): string {
    return status === 'Active' ? 'badge badge-ok' : 'badge badge-muted';
  }

  /**
   * The zone pickers of the Locations / Farmers / Warehouses content. Mobile cycles a local label;
   * here the pick replaces the URL's zone so the whole screen (and a reload) agrees on one zone.
   */
  selectZone(zoneId: string): void {
    this.store.go(this.store.view(), { zone: zoneId, tab: this.store.tab(), from: this.store.from() }, true);
  }

  verificationBadge(v: string): string {
    return v === 'Verified' ? 'badge badge-ok' : 'badge badge-warn';
  }
}

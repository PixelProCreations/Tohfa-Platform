/** System Alerts (mobile SystemAlertsScreen). The API sends no severity: the three levels are mobile's own grouping by type. */
import { rt } from './reports.strings';
import type { AlertDto } from './reports.types';

export const ALERT_LEVELS = ['critical', 'warning', 'info'] as const;
export type AlertLevel = (typeof ALERT_LEVELS)[number];
export type AlertFilter = AlertLevel | 'all';

export interface AlertRow {
  key: string;
  level: AlertLevel;
  icon: string;
  title: string;
  text: string;
}

function lookOf(type: string): Pick<AlertRow, 'level' | 'icon' | 'title'> {
  switch (type) {
    case 'LOW_STOCK':
      return { level: 'critical', icon: 'warning', title: rt('reports.web.alerts.lowStock') };
    case 'BATCH_NEAR_EXPIRY':
      return { level: 'warning', icon: 'schedule', title: rt('reports.web.alerts.nearExpiry') };
    case 'CAPACITY_NEAR_FULL':
      return { level: 'info', icon: 'shield', title: rt('reports.web.alerts.capacity') };
    default:
      return { level: 'info', icon: 'shield', title: type };
  }
}

export function toAlertRow(alert: AlertDto, warehouseName: (id: string) => string): AlertRow {
  return { key: alert.itemKey, ...lookOf(alert.type), text: rt('reports.web.alerts.warehouse', { name: warehouseName(alert.warehouseId) }) };
}

export function alertsOf(rows: readonly AlertRow[], filter: AlertFilter, dismissed: ReadonlySet<string>): AlertRow[] {
  return rows.filter((row) => !dismissed.has(row.key) && (filter === 'all' || row.level === filter));
}

export function alertCounts(rows: readonly AlertRow[], dismissed: ReadonlySet<string>): Record<AlertLevel, number> {
  const count = (level: AlertLevel): number => alertsOf(rows, level, dismissed).length;
  return { critical: count('critical'), warning: count('warning'), info: count('info') };
}

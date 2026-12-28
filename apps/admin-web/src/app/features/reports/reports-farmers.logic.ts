/** Farmer Performance (mobile FarmerPerformanceReportScreen): the farmer list and two counts are live, the rest dashes. */
import { NO_VALUE } from '../audits/audits-dates.logic';
import type { Tone } from '../finance/finance-reports.logic';
import type { Kpi } from './reports-data.logic';
import { rt } from './reports.strings';
import type { FarmerCounts, FarmerDto } from './reports.types';

export const FARMER_CLUSTERS = ['all', 'ootyCentral', 'kotagiri', 'coonoor', 'gudalur'] as const;
export type FarmerCluster = (typeof FARMER_CLUSTERS)[number];

export const clusterLabel = (cluster: FarmerCluster): string => rt(`reports.web.cluster.${cluster}`);

/** What a zone's name must contain to be in the cluster, as mobile matches it. */
const ZONE_WORD: Readonly<Record<FarmerCluster, string>> = { all: '', ootyCentral: 'ooty', kotagiri: 'kotagiri', coonoor: 'coonoor', gudalur: 'gudalur' };

export interface FarmerRow {
  id: string;
  name: string;
  code: string;
  zone: string;
  rating: string;
  status: string;
  tone: Tone;
}

function statusOf(status: string): Pick<FarmerRow, 'status' | 'tone'> {
  switch (status) {
    case 'ACTIVE':
      return { status: rt('farmersList.status.active'), tone: 'ok' };
    case 'PENDING':
      return { status: rt('farmersList.status.pending'), tone: 'warn' };
    case 'DISABLED':
      return { status: rt('farmersList.status.disabled'), tone: 'muted' };
    default:
      return { status: rt('farmersList.status.unknown'), tone: 'muted' };
  }
}

export function farmerRows(farmers: readonly FarmerDto[], cluster: FarmerCluster): FarmerRow[] {
  return farmers
    .filter((farmer) => (farmer.zone?.name ?? '').toLowerCase().includes(ZONE_WORD[cluster]))
    .map((farmer) => ({
      id: farmer.id,
      name: farmer.fullName,
      code: farmer.tohfaFarmerId,
      zone: farmer.zone?.name ?? NO_VALUE,
      // Out of 100 (BR-06). Mobile writes "/10", which the number is not.
      rating: farmer.overallRating === null ? NO_VALUE : rt('reports.web.farmers.rating', { rating: farmer.overallRating }),
      ...statusOf(farmer.accountStatus),
    }));
}

export function farmersKpis(summary: FarmerCounts | undefined): Kpi[] {
  const live = (count: number | undefined): string => (count === undefined ? NO_VALUE : String(count));
  return [
    { id: 'applications', label: rt('reports.web.analytics.newApplications'), value: live(summary?.pendingApplications) },
    { id: 'rating', label: rt('reports.web.farmers.kpi.rating'), value: NO_VALUE },
    { id: 'listings', label: rt('reports.web.farmers.kpi.listings'), value: NO_VALUE },
    { id: 'active', label: rt('wiringReports.analytics.activeFarmers'), value: live(summary?.activeFarmers) },
    { id: 'payouts', label: rt('reports.web.farmers.kpi.payouts'), value: NO_VALUE },
    { id: 'organic', label: rt('reports.web.farmers.kpi.organic'), value: NO_VALUE },
  ];
}

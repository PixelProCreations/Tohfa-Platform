/**
 * The KPI card row of Farm Data > Plants / Livestock / Assets: the Crops tab's four cards, counted on the device
 * from the master lists the tab already loads (GET /admin/catalog-options; no extra endpoint):
 *   Plants, an Assets kind, a species' breeds -> TOTAL (BREEDS for breeds), ACTIVE, RETIRED, IN USE
 *   Livestock species                          -> SPECIES, ACTIVE SPECIES, BREEDS, RETIRED
 * The species row needs every breed too: one GET of LIVESTOCK_BREED without parentId, which the server answers with
 * every breed of every species (docs/openapi.yaml). The per-list hooks use the same params as
 * CatalogOptionListSection, so TanStack Query shares one request between the list and its cards.
 *
 * The parent mounts this only with admin.catalog_options.manage, the same gate as the list, so no hook runs (and no
 * request goes out) for an admin who cannot see the list. Values are the dash until loaded or after a failed load.
 * The grid's style comes from the parent so the row sits exactly like the Crops tab's.
 */
import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { useCatalogOptionList } from '../../api/catalogOptionsHooks';
import { OverviewCardsGrid, OverviewDashboardCard } from '../../components/OverviewDashboardCard';
import { t } from '../../i18n';
import { catalogKpis, livestockKpis, type CatalogScope } from './catalogOptionLogic';
import { countText } from './produceLogic';

export interface CatalogKpiCardsProps {
  scope: CatalogScope;
  style?: StyleProp<ViewStyle> | undefined;
}

export function CatalogKpiCards({ scope, style }: CatalogKpiCardsProps): React.JSX.Element {
  return scope.kind === 'LIVESTOCK_SPECIES' ? <SpeciesKpiCards style={style} /> : <ListKpiCards scope={scope} style={style} />;
}

function SpeciesKpiCards({ style }: { style: StyleProp<ViewStyle> | undefined }): React.JSX.Element {
  const species = useCatalogOptionList({ kind: 'LIVESTOCK_SPECIES' }, { enabled: true });
  const breeds = useCatalogOptionList({ kind: 'LIVESTOCK_BREED' }, { enabled: true });
  const k = livestockKpis(species.data?.items, breeds.data?.items);
  return (
    <OverviewCardsGrid style={style}>
      <OverviewDashboardCard title={t('produce.kpi.catalog.species')} value={countText(k.species)} titlePosition="top" />
      <OverviewDashboardCard
        title={t('produce.kpi.catalog.activeSpecies')}
        value={countText(k.activeSpecies)}
        titlePosition="top"
        tone="success"
      />
      <OverviewDashboardCard title={t('produce.kpi.catalog.breeds')} value={countText(k.breeds)} titlePosition="top" />
      <OverviewDashboardCard title={t('produce.kpi.catalog.retired')} value={countText(k.retired)} titlePosition="top" />
    </OverviewCardsGrid>
  );
}

function ListKpiCards({ scope, style }: { scope: CatalogScope; style: StyleProp<ViewStyle> | undefined }): React.JSX.Element {
  const list = useCatalogOptionList(
    scope.parent === undefined ? { kind: scope.kind } : { kind: scope.kind, parentId: scope.parent.id },
    { enabled: true },
  );
  const k = catalogKpis(list.data?.items);
  // Inside a species the list is its breeds, so the first card says BREEDS rather than TOTAL.
  const totalTitle = scope.kind === 'LIVESTOCK_BREED' ? t('produce.kpi.catalog.breeds') : t('produce.kpi.catalog.total');
  return (
    <OverviewCardsGrid style={style}>
      <OverviewDashboardCard title={totalTitle} value={countText(k?.total)} titlePosition="top" />
      <OverviewDashboardCard title={t('produce.kpi.catalog.active')} value={countText(k?.active)} titlePosition="top" tone="success" />
      <OverviewDashboardCard title={t('produce.kpi.catalog.retired')} value={countText(k?.retired)} titlePosition="top" />
      <OverviewDashboardCard title={t('produce.kpi.catalog.inUse')} value={countText(k?.inUse)} titlePosition="top" />
    </OverviewCardsGrid>
  );
}

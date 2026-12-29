/**
 * PricingFlow: the ONE Market & Pricing flow every admin host mounts.
 *
 *   home ──▶ ceiling ──▶ history (crop from ceiling row)
 *    │   └──▶ retail  ──▶ markup breakdown (row from retail card)
 *    └──▶ categories
 *    └──▶ overview ──▶ editRetailPrice / markup breakdown
 *    └──▶ history (no crop; user picks in the screen)
 *
 * Who sees what is decided entirely by `can` (from GET /auth/me). No role
 * strings here. Fail-closed: a missing `can` renders not-available states in
 * every child screen and makes no requests.
 *
 * RBAC (from docs/rbac.json):
 *   SUPER_ADMIN  pricing.fair_price.view + .set + pricing.retail_price.view + .set
 *   TOHFA_ADMIN  pricing.fair_price.view + pricing.retail_price.view
 *   FARMER_ADMIN pricing.fair_price.view + pricing.retail_price.view (view level)
 *   MAIN/SUB_WH  pricing.fair_price.view (view) + pricing.retail_price.view (view)
 */
import React, { useState } from 'react';
import type { Can } from '../../permissions/can';
import type { RetailPriceRowView } from '../../api/pricingTypes';
import { BulkPriceUpdateScreen } from '../dashboard/BulkPriceUpdateScreen';
import { UpdateFairPriceScreen, type FairPriceSelection } from '../dashboard/UpdateFairPriceScreen';
import { MarketPricingHomeScreen } from './home/MarketPricingHomeScreen';
import { FairPriceCeilingScreen } from './ceiling/FairPriceCeilingScreen';
import type { PricingCropSelection } from './ceiling/pricingLogic';
import { PriceHistoryScreen } from './history/PriceHistoryScreen';
import { RetailPricingScreen } from './retail/RetailPricingScreen';
import { CategoriesGradesScreen } from './categories/CategoriesGradesScreen';
import { MarkupPricingBreakdownScreen } from './markup/MarkupBreakdownScreen';
import { MarketPricingOverviewScreen, type PricingRecordItem } from './overview/MarketPricingOverviewScreen';
import { EditRetailPriceScreen } from './overview/EditRetailPriceScreen';
import { BackPage } from '../warehouse/BackPage';

export interface PricingFlowProps {
  /** The signed-in admin's permission check (makeCan(/auth/me permissions)). Required: no default grant exists. */
  can: Can;
  /** Leaves the flow (back from its root screen). */
  onBack: () => void;
  /** The caller's warehouse, for query cache keys only; scoping is server-side. */
  warehouseId?: string | undefined;
  /** Opens Listings / Approval Queue from the Market & Pricing Quick Actions grid. */
  onNavigateToListingApproval?: (() => void) | undefined;
  /** The home header's bell. */
  onOpenNotifications?: (() => void) | undefined;
}

type PricingRoute =
  | { screen: 'home' }
  | { screen: 'ceiling' }
  | { screen: 'updateCeiling'; selection?: FairPriceSelection; from?: 'home' | 'ceiling' }
  | { screen: 'bulkUpdate'; from?: 'home' | 'ceiling' }
  | { screen: 'history'; crop?: PricingCropSelection; from?: 'ceiling' }
  | { screen: 'retail' }
  | { screen: 'categories' }
  | { screen: 'markup'; row?: RetailPriceRowView; from?: 'overview' }
  | { screen: 'overview' }
  | { screen: 'editRetailPrice'; row?: RetailPriceRowView; record?: PricingRecordItem; from?: 'retail' | 'overview' };

export function PricingFlow({ can, onBack, warehouseId, onNavigateToListingApproval, onOpenNotifications }: PricingFlowProps) {
  const [route, setRoute] = useState<PricingRoute>({ screen: 'home' });

  const renderScreen = () => {
  if (route.screen === 'overview') {
      return (
        <MarketPricingOverviewScreen
          can={can}
          warehouseId={warehouseId}
          onBack={() => setRoute({ screen: 'home' })}
          onEditRetailPrice={(record) => setRoute({ screen: 'editRetailPrice', record, from: 'overview' })}
          onViewBreakdown={(record) =>
            setRoute({ screen: 'markup', from: 'overview', ...(record.retailRow ? { row: record.retailRow } : {}) })
          }
        />
      );
    }

    if (route.screen === 'editRetailPrice') {
      const returnScreen = route.from === 'overview' ? 'overview' : 'retail';
      return (
        <EditRetailPriceScreen
          can={can}
          warehouseId={warehouseId}
          {...(route.row ? { row: route.row } : {})}
          {...(route.record ? { record: route.record } : {})}
          onBack={() => setRoute({ screen: returnScreen })}
          onSaveSuccess={() => setRoute({ screen: returnScreen })}
        />
      );
    }

    if (route.screen === 'updateCeiling') {
      const returnScreen = route.from === 'ceiling' ? 'ceiling' : 'home';
      return (
        <UpdateFairPriceScreen
          can={can}
          warehouseId={warehouseId}
          {...(route.selection ? { selection: route.selection } : {})}
          onBack={() => setRoute({ screen: returnScreen })}
          onSaved={() => setRoute({ screen: 'ceiling' })}
        />
      );
    }

    if (route.screen === 'bulkUpdate') {
      const returnScreen = route.from === 'ceiling' ? 'ceiling' : 'home';
      return (
        <BulkPriceUpdateScreen
          can={can}
          warehouseId={warehouseId}
          onBack={() => setRoute({ screen: returnScreen })}
          onApplied={() => setRoute({ screen: 'ceiling' })}
        />
      );
    }

    if (route.screen === 'ceiling') {
      return (
        <FairPriceCeilingScreen
          can={can}
          warehouseId={warehouseId}
          onBack={() => setRoute({ screen: 'home' })}
          onNavigateToHistory={(crop) => setRoute({ screen: 'history', crop, from: 'ceiling' })}
          onNavigateToRetailPricing={() => setRoute({ screen: 'retail' })}
          onUpdatePrice={(selection) =>
            setRoute({
              screen: 'updateCeiling',
              ...(selection && 'cropId' in selection ? { selection } : {}),
              from: 'ceiling',
            })
          }
          onBulkUpdate={() => setRoute({ screen: 'bulkUpdate', from: 'ceiling' })}
        />
      );
    }

    if (route.screen === 'history') {
      const from = route.from;
      return (
        <PriceHistoryScreen
          can={can}
          warehouseId={warehouseId}
          crop={route.crop}
          onBack={() => setRoute(from === 'ceiling' ? { screen: 'ceiling' } : { screen: 'home' })}
        />
      );
    }

    if (route.screen === 'retail') {
      return (
        <RetailPricingScreen
          can={can}
          warehouseId={warehouseId}
          onBack={() => setRoute({ screen: 'home' })}
          onSelectBreakdown={(row) => setRoute({ screen: 'markup', row })}
          onEditRetailPrice={(row) => setRoute({ screen: 'editRetailPrice', row, from: 'retail' })}
          onCreateRetailPrice={() => setRoute({ screen: 'editRetailPrice', from: 'retail' })}
        />
      );
    }

    if (route.screen === 'categories') {
      return (
        <CategoriesGradesScreen
          can={can}
          onBack={() => setRoute({ screen: 'home' })}
        />
      );
    }

    if (route.screen === 'markup') {
      return (
        <MarkupPricingBreakdownScreen
          can={can}
          row={route.row}
          onBack={() => setRoute(route.from === 'overview' ? { screen: 'overview' } : { screen: 'retail' })}
        />
      );
    }

    // home (default)
    return (
      <MarketPricingHomeScreen
        can={can}
        warehouseId={warehouseId}
        onBack={onBack}
        onNavigateToFairPrice={() => setRoute({ screen: 'ceiling' })}
        onNavigateToRetailPricing={() => setRoute({ screen: 'retail' })}
        onNavigateToCategories={() => setRoute({ screen: 'categories' })}
        onNavigateToPriceHistory={() => setRoute({ screen: 'history' })}
        onNavigateToListingApproval={onNavigateToListingApproval}
        onOpenNotifications={onOpenNotifications}
        onNavigateOverview={() => setRoute({ screen: 'overview' })}
        onSetFairPriceCeiling={() => setRoute({ screen: 'updateCeiling', from: 'home' })}
        onBulkUpdateCeilings={() => setRoute({ screen: 'bulkUpdate', from: 'home' })}
      />
    );
  };

  // Android Back does what the shown screen's own arrow does.
  return <BackPage>{renderScreen()}</BackPage>;
}

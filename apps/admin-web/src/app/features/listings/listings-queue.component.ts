import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  type OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';

export type ProduceViewMode =
  | 'calendar'
  | 'breakdown'
  | 'crop_detail'
  | 'crop_type_detail'
  | 'add_crop'
  | 'edit_crop'
  | 'forecast_insights'
  | 'crop_data'
  | 'crop_compare'
  | 'add_activity_category'
  | 'create_event'
  | 'view_diary_activity'
  | 'edit_diary_activity'
  | 'view_platform_event'
  | 'edit_platform_event'
  | 'product_listings'
  | 'listing_farmer_detail';
export type CropDetailTab = 'Overview' | 'Schedule' | 'Growth history' | 'Nutrients' | 'Nutrition' | 'Harvest' | 'Crop history' | 'Related';
export type CropDataTab = 'crop_types' | 'diary_activity' | 'platform_events';

export interface CropStageDays {
  seedling: number | null;
  germination: number | null;
  vegetative: number | null;
  flowering: number | null;
  fruitSetting: number | null;
  ripening: number | null;
  harvest: number | null;
}

export interface CropTypeItem {
  id: number;
  cropId: string;
  name: string;
  localName: string;
  category: string;
  status: 'Active' | 'Inactive';
  createdBy: string;
  lastUpdated: string;
  defaultDurationDays?: number;
  expectedYieldPerAcre?: string;
  cropCode?: string;
  description?: string;
  scientificName?: string;
  cropFamily?: string;
  classification?: string;
  variety?: string;
  suitableSeason?: string;
  suitableZone?: string;
  suitableSoil?: string;
  harvestDays?: string;
  gradesSupported?: string[];
  stages?: CropStageDays;
  notes?: string;
  cropImageName?: string;
  cropDocumentName?: string;
}

export interface DiarySubActivityItem {
  code: string;
  name: string;
  description: string;
  status: 'Active' | 'Retired';
}

export interface DiaryActivityItem {
  id: number;
  activityCode: string;
  categoryName: string;
  subActivityCount: number;
  description: string;
  status: 'Active' | 'Retired';
  createdBy: string;
  lastUpdated: string;
  createdOn?: string;
  subActivities?: DiarySubActivityItem[];
  totalLogs?: number;
  activeFarmers?: number;
  totalAreaAcres?: string;
  lastActivityLogged?: string;
}

export interface PlatformEventItem {
  id: number;
  eventId: string;
  eventTitle: string;
  eventType: string;
  start: string;
  end: string;
  targetAudience: string;
  status: 'Draft' | 'Published' | 'Upcoming';
  createdBy: string;
  lastUpdated: string;
  description?: string;
  venue?: string;
  mode?: string;
  capacity?: number;
  resources?: string;
  registrations?: number;
  attended?: number;
  notAttended?: number;
  selectedZones?: string[];
  targetAudienceSummary?: string;
}

export interface CropCompareItem {
  id: number;
  cropSeason: string;
  cropRecordId: string;
  farmerIdName: string;
  zone: string;
  plotId: string;
  plantingDate: string;
  harvestDate: string;
  recordedQuantity: string;
  source: string;
  status: string;
  yieldPerAcre?: string;
  cycleDays?: number;
  selected?: boolean;
}

export interface ForecastCropRecord {
  id: number;
  cropFarmer: string;
  zonePlot: string;
  plantingDate: string;
  currentStage: string;
  expectedHarvest: string;
  expectedHarvestSub?: string;
  actualHarvest: string;
  actualHarvestSub?: string;
  expectedQuantity: string;
  expectedQuantitySub?: string;
  lastUpdated: string;
  status: string;
}

export interface CalendarActivityItem {
  id: number;
  isoDate: string;
  dateLabel: string;
  stageCategory: 'planting' | 'growth' | 'exp_harvest' | 'past_harvest';
  activityType: string;
  crop: string;
  scientificName: string;
  cropRecordId: string;
  farmer: string;
  farmSubtitle: string;
  zone: string;
  plotId: string;
  status: string;
}

export interface CalendarDayCell {
  iso: string;
  day: number;
  hasGrowthStage?: boolean;
  hasPlanting?: boolean;
  hasExpectedHarvest?: boolean;
  hasPastHarvest?: boolean;
}

export interface CropRecord {
  id: number;
  farmName: string;
  crop: string;
  zone: string;
  plotNo: string;
  plantingDate: string;
  growthStage: string;
  expectedHarvest: string;
  progress: number;
  status: 'Growing' | 'Maturing' | 'Harvested';
}

export interface FarmerCropItem {
  id: number;
  crop: string;
  cropRecord: string;
  category: string;
  zonePlot: string;
  plantingDate: string;
  expectedHarvest: string;
  currentStage: string;
  status: 'Harvest' | 'Growing' | 'Planned';
}

@Component({
  selector: 'tohfa-listings-queue',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
        max-width: 100%;
        font-family: 'Poppins', sans-serif;
        color: var(--tohfa-ink, #1D2420);
        padding: 4px 0 24px;
      }

      /* Top Header */
      .page-header {
        margin-bottom: 20px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        flex-wrap: wrap;
      }

      .page-title-row {
        display: flex;
        align-items: center;
        gap: 14px;
        flex-wrap: wrap;
      }

      .page-title {
        font-size: 19px;
        font-weight: 800;
        color: var(--tohfa-ink, #1D2420);
        margin: 0;
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .title-badge-icon {
        width: 34px;
        height: 34px;
        border-radius: 10px;
        background: var(--tohfa-amber-tint, #FBEEDE);
        color: var(--tohfa-amber, #E48932);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .page-subtitle {
        font-size: 11.5px;
        color: var(--tohfa-slate, #5C6B63);
        margin: 2px 0 0 0;
      }

      .btn-back-link {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        height: 28px;
        background: linear-gradient(180deg, #ffffff 0%, #fbf8f2 100%);
        border: 1px solid #dfd9c9;
        color: #4a453b;
        font-family: inherit;
        font-size: 11px;
        font-weight: 600;
        line-height: 1;
        padding: 4px 11px;
        border-radius: 999px;
        box-shadow: 0 1px 2px rgba(29, 36, 32, 0.04);
        cursor: pointer;
        transition:
          background 0.15s ease,
          border-color 0.15s ease,
          color 0.15s ease,
          box-shadow 0.15s ease;
        white-space: nowrap;
      }
      .btn-back-link svg {
        width: 12px;
        height: 12px;
        color: var(--tohfa-amber, #e48932);
        flex-shrink: 0;
        transition: transform 0.15s ease;
      }
      .btn-back-link:hover {
        background: var(--tohfa-amber-tint, #fbeede);
        border-color: var(--tohfa-amber, #e48932);
        color: var(--tohfa-brown, #8a4e15);
        box-shadow: 0 2px 6px rgba(228, 137, 50, 0.16);
      }
      .btn-back-link:hover svg {
        transform: translateX(-1.5px);
      }
      .tohfa-modal-footer .btn-back-link {
        height: auto;
        padding: 8px 16px;
        border-radius: 8px;
        font-size: 12px;
        background: #ffffff;
      }

      /* 4 Top Stat Cards */
      .stat-grid {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 16px;
        margin-bottom: 22px;
      }

      .stat-card {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: var(--r-card, 14px);
        padding: 16px 20px;
        display: flex;
        align-items: center;
        gap: 14px;
      }

      .stat-icon-wrap {
        width: 44px;
        height: 44px;
        border-radius: 10px;
        background: #FAF2EB;
        color: var(--tohfa-amber, #E48932);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .stat-icon-wrap.danger {
        background: #FDECEC;
        color: var(--err, #B3261E);
      }

      .stat-icon-wrap.success {
        background: #E8F7EE;
        color: #15803D;
      }

      .stat-icon-wrap.muted {
        background: #F3F2ED;
        color: #6B7280;
      }

      .stat-content {
        display: flex;
        flex-direction: column;
      }

      .stat-label {
        font-size: 11px;
        color: var(--tohfa-slate, #5C6B63);
        font-weight: 500;
        line-height: 1.25;
      }

      .stat-val {
        font-size: 22px;
        font-weight: 800;
        color: var(--tohfa-ink, #1D2420);
        margin-top: 2px;
        line-height: 1.1;
      }

      .stat-val-text {
        font-size: 14px;
        font-weight: 800;
        color: var(--tohfa-ink, #1D2420);
        margin-top: 2px;
      }

      /* White Content Box */
      .content-box {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: var(--r-card, 14px);
        padding: 20px 24px;
        margin-bottom: 22px;
      }

      /* Calendar Header & Controls */
      .cal-nav {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 16px;
        margin-bottom: 16px;
      }

      .cal-title {
        min-width: 120px;
        text-align: center;
        font-size: 13.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
      }

      .cal-btn {
        width: 30px;
        height: 30px;
        padding: 0;
        border-radius: 8px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        cursor: pointer;
        color: var(--tohfa-ink, #1D2420);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 14px;
        font-weight: 700;
        transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
      }
      .cal-btn:hover {
        background: var(--tohfa-amber-tint, #FBEEDE);
        border-color: var(--tohfa-amber, #E48932);
        color: var(--tohfa-brown, #8A4E15);
      }

      .cal-weekdays {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        text-align: center;
        font-size: 10.5px;
        font-weight: 700;
        color: var(--tohfa-slate, #5C6B63);
        margin-bottom: 8px;
      }

      .cal-grid {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        gap: 8px;
      }

      .cal-cell {
        min-height: 52px;
        border: 1px solid #ECE8DD;
        border-radius: 8px;
        padding: 6px 8px;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: space-between;
        cursor: pointer;
        background: #ffffff;
        transition: all 0.15s ease;
      }

      .cal-cell:hover {
        border-color: var(--tohfa-amber, #E48932);
      }

      .cal-cell.selected {
        border: 1.5px solid var(--tohfa-amber, #E48932);
      }

      .cal-cell.empty {
        border: none;
        background: transparent;
        cursor: default;
      }

      .cal-day-num {
        font-size: 11px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
      }

      .cal-dots-wrap {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 3px;
        min-height: 8px;
      }

      .dot-planting {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: #2563EB;
      }

      .dot-growth {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: var(--tohfa-amber, #E48932);
      }

      .dot-exp-harvest {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        border: 1.5px solid var(--ok, #1E8E5A);
        background: transparent;
      }

      .dot-past-harvest {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: var(--ok, #1E8E5A);
      }

      /* Legend */
      .cal-legend {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 10px;
        margin-top: 14px;
        font-size: 11px;
        color: var(--tohfa-slate, #5C6B63);
      }

      .legend-item {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 10px;
        border-radius: 999px;
        border: 1px solid transparent;
        background: transparent;
        font-family: inherit;
        font-size: 11px;
        font-weight: 600;
        color: var(--tohfa-slate, #5C6B63);
        cursor: pointer;
        transition: background 0.15s ease, border-color 0.15s ease;
      }

      .legend-item:hover {
        background: #FAF6EE;
      }

      .legend-item.active {
        background: #FFF6E8;
        border-color: var(--tohfa-amber, #E48932);
        color: var(--tohfa-brown, #8A4E15);
      }

      .cal-day-header-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin: 0 0 12px 0;
        flex-wrap: wrap;
      }

      .btn-scope-toggle {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        color: var(--tohfa-brown, #8A4E15);
        border-radius: 8px;
        padding: 6px 12px;
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 700;
        cursor: pointer;
      }

      .btn-scope-toggle:hover,
      .btn-scope-toggle.active {
        background: #FFF6E8;
        border-color: var(--tohfa-amber, #E48932);
      }

      /* Search Bar */
      .search-box {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 10px;
        padding: 9px 16px;
        margin: 20px 0;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .search-input-wrap {
        display: flex;
        align-items: center;
        gap: 10px;
        flex: 1;
      }

      .search-input {
        border: none;
        outline: none;
        width: 100%;
        font-size: 12px;
        color: var(--tohfa-ink, #1D2420);
        font-family: inherit;
      }

      .search-input::placeholder {
        color: #9CA3AF;
      }

      .filter-icon-btn {
        background: none;
        border: none;
        cursor: pointer;
        color: var(--tohfa-amber, #E48932);
        display: flex;
        align-items: center;
        padding: 2px;
      }

      /* Tables */
      .table-card {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 12px;
        overflow-x: auto;
        overflow-y: hidden;
        margin-bottom: 24px;
      }

      .custom-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 11.5px;
      }

      .custom-table th {
        background: #FAF4EC;
        text-align: left;
        padding: 11px 12px;
        font-size: 9.5px;
        font-weight: 700;
        color: #6B7280;
        text-transform: uppercase;
        letter-spacing: 0.4px;
        border-bottom: 1px solid var(--tohfa-border, #E4E0D3);
        white-space: nowrap;
      }

      .custom-table td {
        padding: 12px 12px;
        border-bottom: 1px solid #F0ECE4;
        color: var(--tohfa-ink, #1D2420);
        vertical-align: middle;
      }

      .custom-table tr:last-child td {
        border-bottom: none;
      }

      .badge-recorded {
        background: #E8F7EE;
        color: var(--ok, #1E8E5A);
        font-size: 10.5px;
        font-weight: 700;
        padding: 2px 8px;
        border-radius: 4px;
        display: inline-block;
      }

      .badge-growing {
        background: #E8F7EE;
        color: var(--ok, #1E8E5A);
        font-size: 10.5px;
        font-weight: 700;
        padding: 2px 8px;
        border-radius: 4px;
        display: inline-block;
      }

      .badge-harvest {
        background: #FEF3C7;
        color: #B45309;
        font-size: 10.5px;
        font-weight: 700;
        padding: 2px 8px;
        border-radius: 4px;
        display: inline-block;
      }

      .badge-planned {
        background: #EFF6FF;
        color: #1D4ED8;
        font-size: 10.5px;
        font-weight: 700;
        padding: 2px 8px;
        border-radius: 4px;
        display: inline-block;
      }

      .badge-maturing {
        background: #FEF3C7;
        color: #B45309;
        font-size: 10.5px;
        font-weight: 700;
        padding: 2px 8px;
        border-radius: 4px;
        display: inline-block;
      }

      .badge-harvested-blue {
        background: #EFF6FF;
        color: #1D4ED8;
        font-size: 10.5px;
        font-weight: 700;
        padding: 2px 8px;
        border-radius: 4px;
        display: inline-block;
      }

      .btn-eye {
        background: none;
        border: none;
        cursor: pointer;
        color: var(--tohfa-slate, #5C6B63);
        display: inline-flex;
        align-items: center;
        padding: 2px;
      }
      .btn-eye:hover {
        color: var(--tohfa-amber, #E48932);
      }

      /* Quick Actions */
      .qa-card {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 12px;
        padding: 18px 20px;
      }

      .qa-title {
        font-size: 13.5px;
        font-weight: 800;
        color: var(--tohfa-ink, #1D2420);
        margin: 0 0 14px 0;
      }

      .qa-grid {
        display: grid;
        grid-template-columns: repeat(5, 1fr);
        gap: 12px;
      }

      .qa-item {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 10px;
        padding: 18px 10px;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        gap: 10px;
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .qa-item:hover {
        border-color: var(--tohfa-amber, #E48932);
        box-shadow: 0 4px 12px rgba(228, 137, 50, 0.12);
        transform: translateY(-1px);
      }

      .qa-icon {
        color: var(--tohfa-amber, #E48932);
      }

      .qa-label {
        font-size: 11px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
        line-height: 1.25;
      }

      /* HARVEST FORECAST & INSIGHTS VIEW */
      .forecast-header-bar {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 12px;
        margin-bottom: 14px;
      }

      .forecast-title-line {
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .forecast-back-square {
        width: 36px;
        height: 36px;
        border-radius: 10px;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        background: #ffffff;
        color: var(--tohfa-ink, #1D2420);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
        flex-shrink: 0;
        transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease;
      }

      .forecast-back-square:hover {
        border-color: var(--tohfa-amber, #E48932);
        background: var(--tohfa-amber-tint, #FBEEDE);
        color: var(--tohfa-brown, #8A4E15);
      }

      .forecast-title-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: var(--tohfa-ink, #1D2420);
      }

      .segmented-forecast-tabs {
        display: inline-flex;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 10px;
        padding: 4px;
        gap: 4px;
      }

      .seg-forecast-btn {
        border: none;
        background: transparent;
        padding: 7px 26px;
        border-radius: 7px;
        font-size: 11.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .seg-forecast-btn:hover:not(.active) {
        background: #F7F4ED;
      }

      .seg-forecast-btn.active {
        background: var(--tohfa-amber, #E48932);
        color: #ffffff;
      }

      .forecast-filter-bar {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        margin-bottom: 10px;
      }

      .time-filter-pills {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }

      .time-pill-btn {
        border: 1px solid var(--tohfa-border, #E4E0D3);
        background: #ffffff;
        padding: 8px 16px;
        border-radius: 9px;
        font-size: 11.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .time-pill-btn:hover:not(.active) {
        background: #FAF6EE;
        border-color: #D8C7AE;
      }

      .time-pill-btn.active {
        background: var(--tohfa-amber, #E48932);
        border-color: var(--tohfa-amber, #E48932);
        color: #ffffff;
      }

      .forecast-search-box {
        display: flex;
        align-items: center;
        gap: 8px;
        width: 245px;
        height: 36px;
        padding: 0 12px;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 9px;
        background: #ffffff;
        color: var(--tohfa-muted, #9AA294);
        transition: border-color 0.15s ease;
      }

      .forecast-search-box:focus-within {
        border-color: var(--tohfa-amber, #E48932);
      }

      .forecast-search-box input {
        border: none;
        outline: none;
        background: transparent;
        width: 100%;
        font-size: 11.5px;
        color: var(--tohfa-ink, #1D2420);
        font-family: inherit;
      }

      .forecast-search-box input::placeholder {
        color: #9AA294;
      }

      .forecast-filter-toggle {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        padding: 0;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        background: #ffffff;
        color: var(--tohfa-amber, #E48932);
        border-radius: 9px;
        cursor: pointer;
        flex-shrink: 0;
        transition: all 0.15s ease;
      }

      .forecast-filter-toggle.active,
      .forecast-filter-toggle:hover {
        border-color: var(--tohfa-amber, #E48932);
        background: var(--tohfa-amber-tint, #FBEEDE);
        color: #8A4E15;
      }

      .forecast-extra-filters {
        margin-bottom: 10px;
        padding: 10px 14px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 9px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }

      .forecast-select {
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 8px;
        background: #FCFBF8;
        padding: 5px 10px;
        font-size: 11px;
        font-weight: 600;
        color: var(--tohfa-ink, #1D2420);
        font-family: inherit;
        outline: none;
        cursor: pointer;
      }

      .forecast-meta-strip {
        margin-bottom: 10px;
        font-size: 11px;
        color: var(--tohfa-slate, #5C6B63);
        font-weight: 500;
      }

      .forecast-table th {
        background: #FBEEDE;
        font-size: 10.5px;
        text-transform: none;
        letter-spacing: 0;
        color: #8A4E15;
        font-weight: 700;
        padding: 12px 14px;
        border-bottom: 1px solid #F2DFC6;
        white-space: nowrap;
      }

      .forecast-table td {
        padding: 12px 14px;
        font-size: 11.5px;
        vertical-align: middle;
        border-bottom: 1px solid #F1EDE4;
        color: var(--tohfa-ink, #1D2420);
      }

      .forecast-table tbody tr {
        transition: background 0.14s ease;
      }

      .forecast-table tbody tr:hover {
        background: #FCF8F2;
      }

      .forecast-crop-main {
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
        white-space: nowrap;
      }

      .forecast-sub-muted {
        display: block;
        font-size: 10px;
        color: var(--tohfa-muted, #9AA294);
        font-weight: 500;
        margin-top: 1px;
      }

      .forecast-unavail-text {
        color: #D93025;
        font-weight: 600;
        white-space: nowrap;
      }

      @media (max-width: 640px) {
        .forecast-search-box {
          width: 100%;
        }
      }

      /* CROP DATA & CROP COMPARE STYLES */
      .crop-data-summary-grid {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 16px;
        margin-bottom: 20px;
      }

      .crop-data-metric-card {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 10px;
        padding: 16px 20px;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .metric-card-lbl {
        font-size: 10px;
        font-weight: 700;
        color: var(--tohfa-slate, #5C6B63);
        text-transform: uppercase;
        letter-spacing: 0.5px;
      }

      .metric-card-val {
        font-size: 24px;
        font-weight: 800;
        color: var(--tohfa-ink, #1D2420);
      }

      .metric-card-val.green {
        color: var(--ok, #1E8E5A);
      }

      .crop-cat-filter-pills {
        display: flex;
        align-items: center;
        gap: 8px;
      }

      .crop-cat-pill-btn {
        border: 1px solid var(--tohfa-border, #E4E0D3);
        background: #ffffff;
        padding: 5px 14px;
        border-radius: 20px;
        font-size: 11px;
        font-weight: 600;
        color: var(--tohfa-slate, #5C6B63);
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .crop-cat-pill-btn.active {
        background: var(--tohfa-amber, #E48932);
        border-color: var(--tohfa-amber, #E48932);
        color: #ffffff;
      }

      .action-link-btn {
        background: none;
        border: none;
        padding: 0 4px;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
        text-decoration: underline;
      }

      .action-link-btn.view {
        color: var(--tohfa-ink, #1D2420);
      }

      .action-link-btn.edit {
        color: var(--tohfa-amber, #E48932);
      }

      .action-link-btn.deactivate {
        color: #DC2626;
      }

      .action-link-btn.activate {
        color: var(--ok, #1E8E5A);
      }

      /* TOHFA Modal Backdrop and Card */
      .tohfa-modal-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(29, 36, 32, 0.45);
        backdrop-filter: blur(2px);
        z-index: 1000;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
      }

      .tohfa-modal-card {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 12px;
        width: 100%;
        max-width: 540px;
        box-shadow: 0 10px 25px rgba(0, 0, 0, 0.15);
        overflow: hidden;
      }

      .tohfa-modal-header {
        padding: 16px 20px;
        border-bottom: 1px solid var(--tohfa-border, #E4E0D3);
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .tohfa-modal-body {
        padding: 20px;
        max-height: 75vh;
        overflow-y: auto;
      }

      .tohfa-modal-footer {
        padding: 14px 20px;
        border-top: 1px solid var(--tohfa-border, #E4E0D3);
        background: #FCFBF7;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 10px;
      }

      .form-group {
        margin-bottom: 14px;
        display: flex;
        flex-direction: column;
        gap: 5px;
      }

      .form-label {
        font-size: 11px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
      }

      .form-input {
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 6px;
        padding: 8px 12px;
        font-size: 12px;
        color: var(--tohfa-ink, #1D2420);
        background: #ffffff;
        outline: none;
      }

      .form-input:focus {
        border-color: var(--tohfa-amber, #E48932);
      }

      .compare-dialog-table th {
        background: #FDF3EB;
        font-size: 11px;
        font-weight: 700;
        padding: 10px 14px;
        color: var(--tohfa-ink, #1D2420);
      }

      .compare-dialog-table td {
        padding: 10px 14px;
        font-size: 11.5px;
        border-bottom: 1px solid var(--tohfa-border, #E4E0D3);
      }

      /* BREAKDOWN VIEW */
      .category-section {
        margin: 20px 0 22px 0;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .breakdown-filter-bar {
        display: flex;
        align-items: center;
        gap: 12px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 12px;
        padding: 12px 16px;
        margin-bottom: 18px;
        flex-wrap: wrap;
      }

      .breakdown-filter-select {
        background: #FAF8F2;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 8px;
        padding: 7px 12px;
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1D2420);
        outline: none;
      }

      .category-title {
        font-size: 12px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
        margin: 0 0 10px 0;
      }

      .category-pills-row {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        margin-bottom: 10px;
      }

      .cat-pill {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        color: var(--tohfa-ink, #1D2420);
        font-size: 11.5px;
        font-weight: 600;
        padding: 7px 18px;
        border-radius: 8px;
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .cat-pill:hover {
        border-color: var(--tohfa-amber, #E48932);
      }

      .cat-pill.active {
        background: var(--tohfa-amber, #E48932);
        border-color: var(--tohfa-amber, #E48932);
        color: #ffffff;
        font-weight: 700;
      }

      /* Progress Bar in Table */
      .prog-wrap {
        display: flex;
        align-items: center;
        gap: 8px;
      }

      .prog-track {
        width: 60px;
        height: 5px;
        background: #E5E7EB;
        border-radius: 3px;
        overflow: hidden;
      }

      .prog-fill {
        height: 100%;
        background: #2E7D32;
        border-radius: 3px;
      }

      .prog-val {
        font-size: 10.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
      }

      /* CROP DETAIL VIEW (SA-M4-S03) */
      .crop-detail-top-grid {
        display: grid;
        grid-template-columns: 1.28fr 0.72fr;
        gap: 18px;
        margin-bottom: 20px;
        align-items: start;
      }

      .crop-detail-top-grid.horizontal-stage-grid {
        grid-template-columns: 0.92fr 1.08fr;
      }

      .nutrition-summary-card {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 16px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 12px;
        padding: 14px 20px;
        margin-bottom: 20px;
      }

      .nutrition-summary-item {
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .nutrition-summary-icon {
        width: 34px;
        height: 34px;
        border-radius: 9px;
        background: #FAF2EB;
        color: var(--tohfa-brown, #8A4E15);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .crop-row-menu-wrap {
        position: relative;
        display: inline-flex;
        align-items: center;
      }

      .crop-row-dropdown {
        position: absolute;
        right: 0;
        top: calc(100% + 6px);
        min-width: 205px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 12px;
        box-shadow: 0 12px 30px rgba(29, 36, 32, 0.14);
        padding: 6px;
        z-index: 950;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .crop-row-dropdown.open-up {
        top: auto;
        bottom: calc(100% + 6px);
      }

      .crop-row-menu-item {
        display: flex;
        align-items: center;
        gap: 10px;
        width: 100%;
        padding: 9px 12px;
        border: none;
        background: transparent;
        border-radius: 8px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 600;
        color: var(--tohfa-ink, #1D2420);
        text-align: left;
        cursor: pointer;
        transition: background 0.12s ease, color 0.12s ease;
      }

      .crop-row-menu-item:hover {
        background: var(--tohfa-amber-tint, #FBEEDE);
        color: var(--tohfa-brown, #8A4E15);
      }

      .crop-stage-option {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 14px;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 9px;
        background: #ffffff;
        font-size: 12px;
        font-weight: 600;
        color: var(--tohfa-ink, #1D2420);
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .crop-stage-option:hover {
        border-color: var(--tohfa-amber, #E48932);
      }

      .crop-stage-option.selected {
        background: var(--tohfa-amber-tint, #FBEEDE);
        border-color: var(--tohfa-amber, #E48932);
        color: var(--tohfa-brown, #8A4E15);
        font-weight: 700;
      }

      /* CROP DATA & CROP TYPE DETAILS (SA-M4-S05) */
      .crop-data-subrow {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        margin-bottom: 16px;
      }

      .crop-data-search-full {
        display: flex;
        align-items: center;
        gap: 10px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 10px;
        padding: 9px 14px;
        margin-bottom: 14px;
      }

      .crop-type-hero {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 16px;
        margin-bottom: 18px;
        flex-wrap: wrap;
      }

      .crop-type-badge-box {
        width: 40px;
        height: 40px;
        border-radius: 11px;
        background: var(--tohfa-amber, #E48932);
        color: #ffffff;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .crop-type-actions {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .crop-type-edit-btn {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        background: var(--tohfa-amber, #E48932);
        color: #ffffff;
        border: none;
        border-radius: 9px;
        padding: 9px 18px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
      }

      .crop-type-edit-btn:hover {
        background: var(--tohfa-amber-hover, #C97420);
      }

      .crop-type-info-btn {
        width: 36px;
        height: 36px;
        border-radius: 9px;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        background: #ffffff;
        color: var(--tohfa-slate, #5C6B63);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        font-weight: 700;
      }

      .tohfa-section-card {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 14px;
        overflow: hidden;
      }

      .tohfa-section-card-head {
        background: #FCF4EA;
        border-bottom: 1px solid #F0DFC8;
        padding: 12px 18px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }

      .tohfa-section-card-title {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 13.5px;
        font-weight: 800;
        color: var(--tohfa-brown, #8A4E15);
        margin: 0;
      }

      .tohfa-section-card-body {
        padding: 16px 20px;
      }

      /* Add / Edit Crop Full-Page Screen */
      .crop-form-page {
        display: flex;
        flex-direction: column;
        gap: 16px;
        padding-bottom: 24px;
      }

      .crop-form-header {
        display: flex;
        align-items: center;
        gap: 12px;
        margin-bottom: 2px;
      }

      .crop-form-title {
        margin: 0;
        font-size: 20px;
        font-weight: 800;
        color: var(--tohfa-ink, #1D2420);
        letter-spacing: -0.2px;
      }

      .crop-form-grid-2 {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 14px 20px;
      }

      .crop-form-field {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }

      .crop-form-label {
        font-size: 11.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
        display: inline-flex;
        align-items: center;
        gap: 2px;
      }

      .crop-form-req {
        color: #DC2626;
        font-weight: 800;
      }

      .crop-form-input {
        width: 100%;
        height: 36px;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 7px;
        padding: 0 12px;
        font-size: 12px;
        color: var(--tohfa-ink, #1D2420);
        background: #ffffff;
        outline: none;
        box-sizing: border-box;
        font-family: inherit;
        transition: border-color 0.15s ease;
      }

      .crop-form-input:focus {
        border-color: var(--tohfa-amber, #E48932);
      }

      .crop-form-input[readonly].is-locked {
        background: #FAF9F5;
        color: var(--tohfa-slate, #5C6B63);
        cursor: not-allowed;
      }

      .crop-form-input-row {
        display: flex;
        align-items: center;
        gap: 8px;
      }

      .crop-form-input-row .crop-form-input {
        flex: 1;
        min-width: 0;
      }

      .crop-form-add-btn {
        height: 36px;
        padding: 0 14px;
        border-radius: 7px;
        border: 1px solid #E5D4BD;
        background: #FFFDF9;
        color: #A45E1A;
        font-size: 11.5px;
        font-weight: 700;
        cursor: pointer;
        white-space: nowrap;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        transition: all 0.15s ease;
      }

      .crop-form-add-btn:hover {
        border-color: var(--tohfa-amber, #E48932);
        background: #FCF4EA;
        color: #8A4E15;
      }

      .crop-form-generate-btn {
        height: 36px;
        padding: 0 14px;
        border-radius: 7px;
        border: 1px solid var(--tohfa-amber, #E48932);
        background: #FFFDF9;
        color: #C97622;
        font-size: 11.5px;
        font-weight: 700;
        cursor: pointer;
        white-space: nowrap;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        transition: all 0.15s ease;
      }

      .crop-form-generate-btn:hover:not(:disabled) {
        background: #FCF4EA;
      }

      .crop-form-generate-btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }

      .crop-form-hint {
        font-size: 10.5px;
        color: #8A948D;
        line-height: 1.4;
        margin: 0;
      }

      .crop-form-textarea {
        width: 100%;
        min-height: 82px;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 7px;
        padding: 9px 12px;
        font-size: 12px;
        color: var(--tohfa-ink, #1D2420);
        background: #ffffff;
        outline: none;
        resize: vertical;
        box-sizing: border-box;
        font-family: inherit;
      }

      .crop-form-textarea:focus {
        border-color: var(--tohfa-amber, #E48932);
      }

      .crop-form-upload-inline {
        display: flex;
        align-items: center;
        gap: 14px;
      }

      .crop-form-upload-tile {
        width: 146px;
        min-width: 146px;
        height: 76px;
        border: 1.5px dashed #E5B988;
        border-radius: 9px;
        background: #FFF8EE;
        color: #B86B1B;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 5px;
        font-size: 11.5px;
        font-weight: 700;
        cursor: pointer;
        text-align: center;
        padding: 6px 8px;
        box-sizing: border-box;
        transition: all 0.15s ease;
      }

      .crop-form-upload-tile:hover {
        background: #FCF0DC;
        border-color: var(--tohfa-amber, #E48932);
      }

      .crop-form-stages-grid {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 14px 16px;
      }

      .crop-form-total-pill {
        height: 36px;
        align-self: end;
        background: #FAF0E2;
        border: 1px solid #F0DFC8;
        border-radius: 8px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 12px;
        font-weight: 800;
        color: #5C3A14;
      }

      .crop-form-notes-grid {
        display: grid;
        grid-template-columns: 1.45fr 1fr;
        gap: 18px;
        align-items: center;
      }

      .crop-form-upload-stack {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .crop-form-dashed-btn {
        width: 100%;
        height: 40px;
        border: 1.5px dashed #E5B988;
        border-radius: 8px;
        background: #FFFDF9;
        color: #B86B1B;
        font-size: 12px;
        font-weight: 700;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        cursor: pointer;
        padding: 0 12px;
        box-sizing: border-box;
        transition: all 0.15s ease;
      }

      .crop-form-dashed-btn:hover {
        background: #FFF8EE;
        border-color: var(--tohfa-amber, #E48932);
      }

      .crop-form-footer {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 10px;
        margin-top: 4px;
      }

      .crop-form-cancel-btn {
        padding: 9px 18px;
        border-radius: 8px;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        background: #ffffff;
        color: var(--tohfa-ink, #1D2420);
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
      }

      .crop-form-cancel-btn:hover {
        background: #FAF9F5;
      }

      .crop-form-save-btn {
        padding: 9px 20px;
        border-radius: 8px;
        border: 1px solid var(--tohfa-amber, #E48932);
        background: var(--tohfa-amber, #E48932);
        color: #ffffff;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
      }

      .crop-form-save-btn:hover {
        background: #D07822;
      }

      .crop-picker-chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 7px 12px;
        border-radius: 8px;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        background: #FAF9F5;
        font-size: 12px;
        font-weight: 600;
        color: var(--tohfa-ink, #1D2420);
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .crop-picker-chip:hover {
        border-color: var(--tohfa-amber, #E48932);
        background: #FFF8EE;
      }

      .crop-picker-chip.selected {
        border-color: var(--tohfa-amber, #E48932);
        background: #FCF4EA;
        color: #8A4E15;
        font-weight: 700;
      }

      @media (max-width: 900px) {
        .crop-form-grid-2,
        .crop-form-notes-grid {
          grid-template-columns: 1fr;
        }
        .crop-form-stages-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }

      .basic-info-split {
        display: grid;
        grid-template-columns: 1fr 150px;
        gap: 18px;
        align-items: start;
      }

      .photo-drop-box {
        border: 1.5px dashed #D6D1C4;
        border-radius: 12px;
        background: #FAF8F2;
        padding: 24px 12px;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        gap: 6px;
        cursor: pointer;
        min-height: 170px;
        color: var(--tohfa-slate, #5C6B63);
        font-size: 11px;
        font-weight: 600;
      }

      .photo-drop-box:hover {
        border-color: var(--tohfa-amber, #E48932);
        background: #FCF4EA;
      }

      .grade-chip-pill {
        display: inline-block;
        padding: 3px 9px;
        border-radius: 6px;
        background: #FCF4EA;
        border: 1px solid #F0DFC8;
        font-size: 10.5px;
        font-weight: 700;
        color: var(--tohfa-brown, #8A4E15);
      }

      .stage-duration-pill {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 8px;
        padding: 4px 10px;
        font-size: 11px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
      }

      .stage-mini-grid {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 14px 10px;
        margin-top: 14px;
      }

      .stage-mini-item {
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        gap: 4px;
      }

      .stage-mini-circle {
        width: 34px;
        height: 34px;
        border-radius: 50%;
        background: #FBEEDE;
        color: var(--tohfa-amber, #E48932);
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .stage-mini-name {
        font-size: 11px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
      }

      .stage-mini-days {
        font-size: 10px;
        color: var(--tohfa-muted, #9AA294);
        font-weight: 500;
      }

      .doc-upload-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 12px;
        border: 1px solid #ECE7DC;
        border-radius: 10px;
        background: #ffffff;
        margin-bottom: 10px;
      }

      .btn-mini-upload {
        border: 1px solid #E48932;
        background: #ffffff;
        color: #8A4E15;
        border-radius: 7px;
        padding: 5px 12px;
        font-family: inherit;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
      }

      .crop-type-meta-footer {
        display: flex;
        align-items: center;
        gap: 24px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 12px;
        padding: 12px 18px;
        margin-top: 18px;
        font-size: 11.5px;
        color: var(--tohfa-slate, #5C6B63);
        flex-wrap: wrap;
      }

      .compare-toolbar-row {
        display: flex;
        align-items: center;
        gap: 12px;
        margin-bottom: 14px;
      }

      .compare-trigger-btn {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 9px 18px;
        border-radius: 9px;
        border: 1px solid var(--tohfa-amber, #E48932);
        background: #FFFDF9;
        color: var(--tohfa-ink, #1D2420);
        font-family: inherit;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        white-space: nowrap;
        transition: all 0.15s ease;
      }

      .compare-trigger-btn.ready {
        background: var(--tohfa-amber, #E48932);
        color: #ffffff;
      }

      .compare-trigger-btn:disabled {
        opacity: 0.7;
        cursor: not-allowed;
      }

      .compare-footer-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 14px 4px 0;
        font-size: 11.5px;
        color: var(--tohfa-slate, #5C6B63);
      }

      .compare-page-row {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .compare-page-btn {
        min-width: 28px;
        height: 28px;
        padding: 0 6px;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        background: #ffffff;
        border-radius: 7px;
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 700;
        color: var(--tohfa-slate, #5C6B63);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }

      .compare-page-btn.active {
        background: var(--tohfa-amber, #E48932);
        border-color: var(--tohfa-amber, #E48932);
        color: #ffffff;
      }

      .farmer-mini-avatar {
        width: 22px;
        height: 22px;
        border-radius: 50%;
        background: #F4EFE6;
        color: var(--tohfa-brown, #8A4E15);
        font-size: 10px;
        font-weight: 800;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .table-badge-neutral {
        display: inline-block;
        background: #F1EFEA;
        color: var(--tohfa-slate, #5C6B63);
        font-size: 10px;
        font-weight: 700;
        padding: 3px 9px;
        border-radius: 6px;
        white-space: nowrap;
      }

      .table-badge-rejected {
        display: inline-block;
        background: #FDF2F2;
        color: #B3261E;
        font-size: 10px;
        font-weight: 700;
        padding: 3px 9px;
        border-radius: 6px;
        white-space: nowrap;
      }

      .btn-review-outline {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 5px 12px;
        border-radius: 7px;
        border: 1px solid var(--tohfa-amber, #E48932);
        background: #ffffff;
        color: var(--tohfa-brown, #8A4E15);
        font-family: inherit;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
      }

      .btn-review-outline:hover {
        background: #FBEEDE;
      }

      @media (max-width: 960px) {
        .basic-info-split,
        .stage-mini-grid {
          grid-template-columns: repeat(2, 1fr);
        }
      }

      @media (max-width: 960px) {
        .nutrition-summary-card {
          grid-template-columns: repeat(2, 1fr);
        }
      }

      .crop-meta-card,
      .crop-stages-card {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: var(--r-card, 14px);
        padding: 18px 22px;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
      }

      .kv-list {
        display: flex;
        flex-direction: column;
        font-size: 12px;
      }

      .kv-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 16px;
        padding: 9px 0;
        border-bottom: 1px solid #F3F0E7;
      }

      .kv-row:first-child {
        padding-top: 2px;
      }

      .kv-row:last-child {
        border-bottom: none;
        padding-bottom: 2px;
      }

      .kv-lbl {
        color: var(--tohfa-slate, #5C6B63);
        font-weight: 500;
      }

      .kv-val {
        color: var(--tohfa-ink, #1D2420);
        font-weight: 700;
        text-align: right;
      }

      .farmer-profile-link {
        color: var(--tohfa-brown, #8A4E15);
        font-weight: 700;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 11.5px;
        margin-top: 6px;
        text-decoration: underline;
      }
      .farmer-profile-link:hover {
        color: var(--tohfa-amber, #E48932);
      }

      /* Growth Stages List */
      .stage-step-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
        font-size: 12px;
      }

      .stage-step-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 6px 4px;
      }

      .stage-step-left {
        display: flex;
        align-items: center;
        gap: 10px;
        color: var(--tohfa-ink, #1D2420);
        font-weight: 600;
      }

      .stage-check-icon {
        color: var(--ok, #1E8E5A);
        display: inline-flex;
        align-items: center;
        flex-shrink: 0;
      }

      .stage-step-date {
        color: var(--tohfa-ink, #1D2420);
        font-weight: 700;
        font-size: 11.5px;
        white-space: nowrap;
      }

      .stage-step-current {
        background: #FDF3EB;
        border: 1px solid #F3DCC2;
        border-radius: 10px;
        padding: 11px 14px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-top: 6px;
      }

      .stage-circle-current {
        width: 20px;
        height: 20px;
        border-radius: 50%;
        border: 2.5px solid var(--tohfa-amber, #E48932);
        background: #ffffff;
        flex-shrink: 0;
      }

      .stage-circle-pending {
        width: 16px;
        height: 16px;
        border-radius: 50%;
        border: 2px solid #D6D1C4;
        background: #ffffff;
        flex-shrink: 0;
      }

      .stepper-pending-circle {
        width: 26px;
        height: 26px;
        border-radius: 50%;
        background: #ffffff;
        border: 2px solid #D6D1C4;
        color: #9AA294;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 10px;
        font-weight: 700;
      }

      .stage-current-muted {
        color: var(--tohfa-slate, #5C6B63);
        font-weight: 500;
        margin-left: 3px;
      }

      @media (max-width: 1024px) {
        .crop-detail-top-grid,
        .crop-detail-top-grid.horizontal-stage-grid {
          grid-template-columns: 1fr;
        }
      }

      /* Segmented Mode Pill */
      .stepper-mode-pill {
        display: inline-flex;
        align-items: center;
        background: #F4F1EA;
        border-radius: 20px;
        padding: 2px;
        border: 1px solid var(--tohfa-border, #E4E0D3);
      }

      .stepper-mode-btn {
        border: none;
        background: transparent;
        padding: 3px 10px;
        border-radius: 16px;
        font-size: 10px;
        font-weight: 600;
        color: var(--tohfa-slate, #5C6B63);
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .stepper-mode-btn.active {
        background: #ffffff;
        color: var(--tohfa-ink, #1D2420);
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
        font-weight: 700;
      }

      /* Horizontal Stepper */
      .stepper-horizontal-wrap {
        position: relative;
        padding: 10px 0 16px 0;
        margin-top: 6px;
      }

      .stepper-track-line {
        position: absolute;
        top: 23px;
        left: 32px;
        right: 32px;
        height: 2px;
        background: linear-gradient(to right, var(--ok, #1E8E5A) 0%, var(--ok, #1E8E5A) 84%, var(--tohfa-amber, #E48932) 100%);
        z-index: 1;
      }

      .stepper-nodes-row {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        position: relative;
        z-index: 2;
      }

      .stepper-node-col {
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        flex: 1;
      }

      .stepper-check-circle {
        width: 26px;
        height: 26px;
        border-radius: 50%;
        background: #ffffff;
        border: 2px solid var(--ok, #1E8E5A);
        color: var(--ok, #1E8E5A);
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 11px;
        font-weight: 800;
        box-shadow: 0 1px 3px rgba(30, 142, 90, 0.15);
      }

      .stepper-orange-circle {
        width: 26px;
        height: 26px;
        border-radius: 50%;
        background: var(--tohfa-amber, #E48932);
        border: 2px solid var(--tohfa-amber, #E48932);
        color: #ffffff;
        display: flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 0 0 4px rgba(228, 137, 50, 0.2);
      }

      .stepper-name {
        height: 30px;
        display: flex;
        align-items: center;
        justify-content: center;
        text-align: center;
        font-size: 9.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
        line-height: 1.25;
        max-width: 88px;
        margin: 6px 0 4px 0;
      }

      .stepper-name-orange {
        height: 30px;
        display: flex;
        align-items: center;
        justify-content: center;
        text-align: center;
        font-size: 9.5px;
        font-weight: 700;
        color: var(--tohfa-amber, #E48932);
        line-height: 1.25;
        max-width: 88px;
        margin: 6px 0 4px 0;
      }

      .stepper-date-chip {
        font-size: 9px;
        color: var(--tohfa-slate, #5C6B63);
        padding: 3px 6px;
        border-radius: 5px;
        background: #F7F5EE;
        border: 1px solid #ECE7DC;
        font-weight: 600;
        white-space: nowrap;
      }

      .stepper-date-orange {
        font-size: 9px;
        color: var(--tohfa-amber, #E48932);
        padding: 3px 6px;
        border-radius: 5px;
        background: #FDF3EB;
        border: 1px solid var(--tohfa-amber, #E48932);
        font-weight: 700;
        white-space: nowrap;
      }

      /* Stage Summary Card below Horizontal Stepper */
      .stepper-stage-card {
        margin-top: 14px;
        background: #FCFBF7;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 10px;
        padding: 12px 14px;
      }

      .stepper-stage-card-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 10px;
      }

      .badge-stage-pill {
        background: #FDF3EB;
        color: var(--tohfa-amber, #E48932);
        font-size: 9.5px;
        font-weight: 700;
        padding: 2px 7px;
        border-radius: 10px;
        border: 1px solid rgba(228, 137, 50, 0.3);
      }

      .stepper-stage-metrics {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 8px;
        margin-bottom: 12px;
      }

      .stage-metric-box {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 6px;
        padding: 6px 8px;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .stage-metric-label {
        font-size: 9px;
        color: var(--tohfa-slate, #5C6B63);
        font-weight: 500;
      }

      .stage-metric-val {
        font-size: 11.5px;
        font-weight: 800;
        color: var(--tohfa-ink, #1D2420);
      }

      .stepper-progress-bar-wrap {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 6px;
        padding: 8px 10px;
      }

      .progress-bar-track {
        height: 6px;
        background: #EFECE6;
        border-radius: 3px;
        overflow: hidden;
      }

      .progress-bar-fill {
        height: 100%;
        background: var(--ok, #1E8E5A);
        border-radius: 3px;
      }

      .badge-optimal {
        background: #E8F7EE;
        color: var(--ok, #1E8E5A);
        font-size: 10px;
        font-weight: 700;
        padding: 2px 8px;
        border-radius: 4px;
        display: inline-block;
      }

      .badge-low {
        background: #FEF3C7;
        color: #B45309;
        font-size: 10px;
        font-weight: 700;
        padding: 2px 8px;
        border-radius: 4px;
        display: inline-block;
      }

      .badge-good {
        background: #E8F7EE;
        color: var(--ok, #1E8E5A);
        font-size: 10px;
        font-weight: 700;
        padding: 2px 8px;
        border-radius: 4px;
        display: inline-block;
      }

      .badge-applied {
        background: #E8F7EE;
        color: var(--ok, #1E8E5A);
        font-size: 10px;
        font-weight: 700;
        padding: 2px 8px;
        border-radius: 4px;
        display: inline-block;
      }

      /* Tab Bar */
      .crop-tab-bar {
        display: flex;
        align-items: center;
        gap: 10px;
        margin-bottom: 20px;
        flex-wrap: wrap;
      }

      .tab-btn {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        color: var(--tohfa-ink, #1D2420);
        font-size: 12px;
        font-weight: 600;
        padding: 8px 22px;
        border-radius: 8px;
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .tab-btn:hover {
        border-color: var(--tohfa-amber, #E48932);
      }

      .tab-btn.active {
        background: var(--tohfa-amber, #E48932);
        border-color: var(--tohfa-amber, #E48932);
        color: #ffffff;
        font-weight: 700;
      }

      /* Vertical Timeline in Growth History Tab */
      .timeline-box {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: var(--r-card, 14px);
        padding: 20px 22px;
      }

      .timeline-container {
        position: relative;
        padding-left: 30px;
      }

      .timeline-line {
        position: absolute;
        left: 7px;
        top: 18px;
        bottom: 22px;
        width: 2px;
        background: #E5E7EB;
      }

      .timeline-event {
        position: relative;
        margin-bottom: 12px;
      }

      .tl-dot-active {
        position: absolute;
        left: -30px;
        top: 16px;
        width: 16px;
        height: 16px;
        border-radius: 50%;
        background: var(--tohfa-amber, #E48932);
        z-index: 2;
      }

      .tl-dot-check {
        position: absolute;
        left: -30px;
        top: 13px;
        width: 16px;
        height: 16px;
        border-radius: 50%;
        background: #ffffff;
        border: 2.5px solid var(--ok, #1E8E5A);
        z-index: 2;
      }

      .tl-card-highlight {
        background: #FAF2EB;
        border-radius: 10px;
        padding: 14px 18px;
      }

      .tl-card-standard {
        padding: 10px 18px;
      }

      .tl-header-row {
        display: grid;
        grid-template-columns: 245px 1fr;
        gap: 24px;
        align-items: start;
      }

      .tl-stage-stack {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .tl-farmer-title {
        font-size: 12px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
      }

      .tl-stage-badge {
        font-size: 12px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
      }

      .tl-sub {
        font-size: 11px;
        color: var(--tohfa-slate, #5C6B63);
        margin-top: 2px;
      }

      @media (max-width: 768px) {
        .tl-header-row {
          grid-template-columns: 1fr;
          gap: 6px;
        }
      }

      /* Form Panels for Add Activity Category & Create Event */
      .form-card-panel {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 12px;
        padding: 22px 24px;
        margin-bottom: 20px;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.02);
      }

      .form-card-title {
        font-size: 13.5px;
        font-weight: 800;
        color: var(--tohfa-ink, #1D2420);
        margin: 0 0 18px 0;
      }

      .form-grid-2col {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 18px;
        margin-bottom: 16px;
      }

      .form-grid-4col {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 16px;
        margin-bottom: 16px;
      }

      .input-with-action {
        display: flex;
        gap: 8px;
        align-items: center;
      }

      .input-with-action input {
        flex: 1;
        height: 38px;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 8px;
        padding: 0 12px;
        font-size: 12px;
        outline: none;
        background: #ffffff;
        color: var(--tohfa-ink, #1D2420);
        box-sizing: border-box;
      }

      .input-with-action input:focus {
        border-color: var(--tohfa-amber, #E48932);
      }

      .btn-input-add {
        height: 38px;
        padding: 0 14px;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 8px;
        background: #FAF9F5;
        font-size: 11.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
        cursor: pointer;
        white-space: nowrap;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        transition: all 0.15s ease;
      }

      .btn-input-add:hover {
        background: #F3EFE6;
        border-color: var(--tohfa-amber, #E48932);
        color: var(--tohfa-amber, #E48932);
      }

      .form-textarea {
        width: 100%;
        min-height: 85px;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 8px;
        padding: 10px 12px;
        font-size: 12px;
        outline: none;
        background: #ffffff;
        color: var(--tohfa-ink, #1D2420);
        resize: vertical;
        box-sizing: border-box;
        font-family: inherit;
      }

      .form-textarea:focus {
        border-color: var(--tohfa-amber, #E48932);
      }

      .btn-dashed-add {
        width: 100%;
        border: 1.5px dashed var(--tohfa-border, #E4E0D3);
        border-radius: 8px;
        padding: 12px;
        background: #FCFBF9;
        font-size: 12px;
        font-weight: 700;
        color: var(--tohfa-slate, #5C6B63);
        cursor: pointer;
        text-align: center;
        margin-top: 14px;
        display: block;
        transition: all 0.15s ease;
      }

      .btn-dashed-add:hover {
        border-color: var(--tohfa-amber, #E48932);
        color: var(--tohfa-amber, #E48932);
        background: #FAF2EB;
      }

      .upload-banner-box {
        border: 1.5px dashed var(--tohfa-border, #E4E0D3);
        border-radius: 10px;
        padding: 24px;
        text-align: center;
        background: #FAF9F5;
        cursor: pointer;
        margin-bottom: 16px;
        transition: border-color 0.15s ease;
      }

      .upload-banner-box:hover {
        border-color: var(--tohfa-amber, #E48932);
      }

      .form-section-header {
        font-size: 14px;
        font-weight: 800;
        color: var(--tohfa-ink, #1D2420);
        margin: 0 0 20px 0;
        padding-bottom: 14px;
        border-bottom: 1px solid #EFECE3;
      }

      .btn-event-type-add {
        height: 42px;
        padding: 0 18px;
        border: 1.5px solid var(--tohfa-amber, #E48932);
        border-radius: 10px;
        background: #FFFBF6;
        font-size: 12.5px;
        font-weight: 700;
        color: #7A3E0E;
        cursor: pointer;
        white-space: nowrap;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        transition: all 0.15s ease;
      }

      .btn-event-type-add:hover {
        background: #FAF0E4;
      }

      .upload-banner-box-compact {
        border: 1.5px dashed #E29248;
        border-radius: 12px;
        height: 112px;
        padding: 16px;
        background: #FFFDFB;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 6px;
        cursor: pointer;
        text-align: center;
        box-sizing: border-box;
        transition: background-color 0.15s ease, border-color 0.15s ease;
      }

      .upload-banner-box-compact:hover {
        background: #FFF7EE;
        border-color: var(--tohfa-amber, #E48932);
      }

      .event-form-input {
        width: 100%;
        height: 42px;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 10px;
        padding: 0 14px;
        font-size: 12.5px;
        color: var(--tohfa-ink, #1D2420);
        background: #ffffff;
        outline: none;
        box-sizing: border-box;
        font-family: inherit;
      }

      .event-form-input:focus {
        border-color: var(--tohfa-amber, #E48932);
      }

      .audience-visibility-row {
        display: flex;
        align-items: flex-end;
        gap: 28px;
        flex-wrap: wrap;
      }

      .audience-confirm-check {
        flex: 1;
        min-height: 42px;
        display: flex;
        align-items: center;
        gap: 10px;
      }

      /* View Event & View Activity Type Detail Screens */
      .detail-header-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        margin-bottom: 16px;
        flex-wrap: wrap;
      }

      .detail-icon-back-btn {
        width: 32px;
        height: 32px;
        padding: 0;
        flex-shrink: 0;
        border-radius: 9px;
        border: 1px solid #dfd9c9;
        background: linear-gradient(180deg, #ffffff 0%, #fbf8f2 100%);
        color: var(--tohfa-ink, #1D2420);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 1px 2px rgba(29, 36, 32, 0.04);
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .detail-icon-back-btn svg {
        display: block;
        width: 15px;
        height: 15px;
        flex-shrink: 0;
        stroke: currentColor;
        transition: transform 0.15s ease;
      }

      .detail-icon-back-btn:hover {
        background: var(--tohfa-amber-tint, #FBEEDE);
        border-color: var(--tohfa-amber, #E48932);
        color: var(--tohfa-brown, #8A4E15);
      }

      .detail-icon-back-btn:hover svg {
        transform: translateX(-1px);
      }

      .detail-action-btn-outline {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        padding: 7px 16px;
        border-radius: 10px;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        background: #ffffff;
        font-family: inherit;
        font-size: 12px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .detail-action-btn-outline.edit:hover {
        border-color: var(--tohfa-amber, #E48932);
        background: #FFF9F2;
      }

      .detail-action-btn-outline.danger {
        color: #B3261E;
        border-color: #EBC8C5;
      }

      .detail-action-btn-outline.danger:hover {
        background: #FDF2F2;
        border-color: #B3261E;
      }

      .detail-hero-card {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 14px;
        padding: 18px 22px;
        display: flex;
        align-items: center;
        gap: 16px;
        margin-bottom: 14px;
      }

      .hero-icon-tile {
        width: 52px;
        height: 52px;
        border-radius: 12px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .hero-icon-tile.amber {
        background: #FDF4EC;
        color: var(--tohfa-amber, #E48932);
      }

      .hero-icon-tile.green {
        background: #E6F7EC;
        color: #16A34A;
      }

      .hero-code-pill {
        display: inline-block;
        background: #FDF4EC;
        color: #8A4E15;
        font-size: 10.5px;
        font-weight: 800;
        padding: 3px 9px;
        border-radius: 6px;
        margin-bottom: 6px;
      }

      .meta-strip-grid-6 {
        display: grid;
        grid-template-columns: repeat(6, 1fr);
        gap: 12px;
        margin-bottom: 18px;
      }

      .meta-strip-grid-4 {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 14px;
        margin-bottom: 18px;
      }

      .meta-strip-card {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 12px;
        padding: 12px 14px;
        display: flex;
        align-items: flex-start;
        gap: 10px;
      }

      .kv-colon-row {
        display: grid;
        grid-template-columns: 140px 12px 1fr;
        align-items: start;
        padding: 10px 0;
        border-bottom: 1px solid #F3F0E7;
        font-size: 12px;
      }

      .kv-colon-row:last-child {
        border-bottom: none;
        padding-bottom: 0;
      }

      .kv-colon-row:first-child {
        padding-top: 0;
      }

      .mint-summary-card {
        background: #F2FAF4;
        border: 1px solid #D9ECDF;
        border-radius: 14px;
        padding: 16px 18px;
      }

      .mint-stat-grid-3 {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 12px;
        margin-top: 12px;
      }

      .mint-stat-grid-4 {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 12px;
        margin-top: 12px;
      }

      .zones-highlight-bar {
        background: #FDF4EB;
        border-radius: 10px;
        padding: 10px 14px;
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        margin-bottom: 12px;
      }

      .zone-chip-pill {
        background: #FBE7CF;
        color: #8A4E15;
        font-size: 11px;
        font-weight: 700;
        padding: 4px 12px;
        border-radius: 999px;
      }

      .toggle-switch-pill {
        width: 38px;
        height: 22px;
        border-radius: 999px;
        background: #D1CEC2;
        border: none;
        padding: 0;
        position: relative;
        cursor: pointer;
        transition: background-color 0.18s ease;
        flex-shrink: 0;
      }

      .toggle-switch-pill.active {
        background: var(--tohfa-amber, #E48932);
      }

      .toggle-knob {
        width: 16px;
        height: 16px;
        border-radius: 50%;
        background: #ffffff;
        position: absolute;
        top: 3px;
        left: 3px;
        transition: transform 0.18s ease;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.18);
      }

      .toggle-switch-pill.active .toggle-knob {
        transform: translateX(16px);
      }

      .edit-orange-badge {
        width: 34px;
        height: 34px;
        border-radius: 9px;
        background: var(--tohfa-amber, #E48932);
        color: #ffffff;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .table-inline-input {
        width: 100%;
        height: 34px;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 8px;
        padding: 0 10px;
        font-size: 12px;
        color: var(--tohfa-ink, #1D2420);
        background: #ffffff;
        outline: none;
        box-sizing: border-box;
        font-family: inherit;
      }

      .table-inline-input:focus {
        border-color: var(--tohfa-amber, #E48932);
      }

      .edit-banner-preview {
        position: relative;
        height: 120px;
        border-radius: 12px;
        overflow: hidden;
        background: linear-gradient(125deg, #527831 0%, #6A943E 48%, #34541D 100%);
        display: flex;
        flex-direction: column;
        justify-content: center;
        padding: 16px 20px;
        box-sizing: border-box;
        border: 1px solid #D5E0CA;
      }

      .banner-delete-btn {
        position: absolute;
        top: 10px;
        right: 10px;
        width: 28px;
        height: 28px;
        padding: 0;
        border-radius: 7px;
        background: rgba(255, 255, 255, 0.96);
        border: 1px solid #F3E0DF;
        color: #B3261E;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        z-index: 2;
      }

      .banner-change-btn {
        position: absolute;
        bottom: 10px;
        right: 10px;
        padding: 5px 12px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.96);
        border: 1px solid var(--tohfa-border, #E4E0D3);
        color: #7A3E0E;
        font-size: 11px;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
        z-index: 2;
      }

      .pl-shell-card {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 14px;
        padding: 20px 24px 22px 24px;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.02);
      }

      .pl-filter-bar {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-bottom: 16px;
        flex-wrap: nowrap;
        overflow-x: auto;
      }

      .pl-filter-select {
        height: 38px;
        min-width: 112px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 8px;
        padding: 0 10px;
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1D2420);
        cursor: pointer;
        flex-shrink: 0;
        outline: none;
      }

      .pl-filter-select:focus {
        border-color: var(--tohfa-amber, #E48932);
      }

      .btn-secondary {
        background: #ffffff;
        color: var(--tohfa-ink, #1D2420);
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 8px;
        font-family: inherit;
        font-weight: 700;
        cursor: pointer;
      }

      .btn-secondary:hover {
        background: #FAF9F5;
        border-color: var(--tohfa-amber, #E48932);
        color: var(--tohfa-brown, #8A4E15);
      }

      .btn-primary {
        background: var(--tohfa-amber, #E48932);
        color: #ffffff;
        border: none;
        border-radius: 8px;
        font-family: inherit;
        font-weight: 700;
        cursor: pointer;
      }

      .btn-primary:hover {
        background: #D07621;
      }

      @media (max-width: 1100px) {
        .meta-strip-grid-6 {
          grid-template-columns: repeat(3, 1fr);
        }
      }

      @media (max-width: 860px) {
        .meta-strip-grid-4,
        .mint-stat-grid-4,
        .mint-stat-grid-3 {
          grid-template-columns: repeat(2, 1fr);
        }
      }

      .filter-bar-wrap {
        display: flex;
        align-items: center;
        gap: 10px;
        margin-bottom: 18px;
        flex-wrap: wrap;
      }

      .table-badge-pending {
        background: #FEF3C7;
        color: #B45309;
        padding: 4px 10px;
        border-radius: 6px;
        font-size: 10.5px;
        font-weight: 700;
        display: inline-block;
      }

      .table-badge-approved {
        background: #DCFCE7;
        color: #15803D;
        padding: 4px 10px;
        border-radius: 6px;
        font-size: 10.5px;
        font-weight: 700;
        display: inline-block;
      }
    `,
  ],
  template: `
    <!-- ========================================================================= -->
    <!-- SCREEN 1: PRODUCE & CROPS MANAGEMENT (Calendar & Activities View)         -->
    <!-- ========================================================================= -->
    <ng-container *ngIf="currentView() === 'calendar'">
      <!-- Header -->
      <div class="page-header">
        <div>
          <h1 class="page-title">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: var(--tohfa-amber, #E48932);">
              <circle cx="7" cy="17" r="2"></circle>
              <circle cx="17" cy="17" r="2"></circle>
              <path d="M9 17h6"></path>
              <path d="M19 17h1a1 1 0 0 0 1-1v-3.5a1.5 1.5 0 0 0-1.5-1.5H16l-3-6H7a1 1 0 0 0-1 1v6"></path>
              <path d="M5 17H4a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1h2"></path>
            </svg>
            <span>Produce &amp; Crops Management</span>
          </h1>
        </div>
      </div>

      <!-- 4 Stat Cards -->
      <div class="stat-grid">
        <div class="stat-card">
          <div class="stat-icon-wrap">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
              <polyline points="2 17 12 22 22 17"></polyline>
              <polyline points="2 12 12 17 22 12"></polyline>
            </svg>
          </div>
          <div class="stat-content">
            <span class="stat-label">Crop records in view</span>
            <span class="stat-val">43</span>
          </div>
        </div>

        <div class="stat-card">
          <div class="stat-icon-wrap">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"></path>
              <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"></path>
            </svg>
          </div>
          <div class="stat-content">
            <span class="stat-label">Expected harvests this month (forecast)</span>
            <span class="stat-val">{{ monthExpectedHarvestCount() }}</span>
          </div>
        </div>

        <div class="stat-card">
          <div class="stat-icon-wrap">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
              <line x1="16" y1="2" x2="16" y2="6"></line>
              <line x1="8" y1="2" x2="8" y2="6"></line>
              <line x1="3" y1="10" x2="21" y2="10"></line>
            </svg>
          </div>
          <div class="stat-content">
            <span class="stat-label">Records missing a planting date</span>
            <span class="stat-val">3</span>
          </div>
        </div>

        <div class="stat-card">
          <div class="stat-icon-wrap danger">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
              <line x1="12" y1="9" x2="12" y2="13"></line>
              <line x1="12" y1="17" x2="12.01" y2="17"></line>
            </svg>
          </div>
          <div class="stat-content">
            <span class="stat-label">Records needing an update</span>
            <span class="stat-val-text">Rule not defined</span>
          </div>
        </div>
      </div>

      <!-- Calendar Container -->
      <div class="content-box">
        <div class="cal-nav">
          <button type="button" class="cal-btn" aria-label="Previous month" (click)="shiftCalendarMonth(-1)">&lt;</button>
          <span class="cal-title">{{ calendarMonthLabel() }}</span>
          <button type="button" class="cal-btn" aria-label="Next month" (click)="shiftCalendarMonth(1)">&gt;</button>
        </div>

        <div class="cal-weekdays">
          <span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span>
        </div>

        <div class="cal-grid">
          <div class="cal-cell empty" *ngFor="let blank of calendarLeadingEmpties()"></div>

          <div
            class="cal-cell"
            *ngFor="let cell of calendarDayCells()"
            [class.selected]="!showAllMonthActivities() && selectedDateIso() === cell.iso"
            (click)="selectCalendarDay(cell.iso)"
          >
            <span class="cal-day-num">{{ cell.day }}</span>
            <div class="cal-dots-wrap">
              <span class="dot-planting" *ngIf="cell.hasPlanting" title="Planting"></span>
              <span class="dot-growth" *ngIf="cell.hasGrowthStage" title="Growth stage"></span>
              <span class="dot-exp-harvest" *ngIf="cell.hasExpectedHarvest" title="Expected harvest"></span>
              <span class="dot-past-harvest" *ngIf="cell.hasPastHarvest" title="Past harvest"></span>
            </div>
          </div>
        </div>

        <!-- Legend (clickable filter) -->
        <div class="cal-legend">
          <button
            type="button"
            class="legend-item"
            [class.active]="calendarStageFilter() === 'planting'"
            (click)="toggleCalendarStageFilter('planting')"
          >
            <span class="dot-planting"></span><span>Planting</span>
          </button>
          <button
            type="button"
            class="legend-item"
            [class.active]="calendarStageFilter() === 'growth'"
            (click)="toggleCalendarStageFilter('growth')"
          >
            <span class="dot-growth"></span><span>Growth stage</span>
          </button>
          <button
            type="button"
            class="legend-item"
            [class.active]="calendarStageFilter() === 'exp_harvest'"
            (click)="toggleCalendarStageFilter('exp_harvest')"
          >
            <span class="dot-exp-harvest"></span><span>Expected harvest</span>
          </button>
          <button
            type="button"
            class="legend-item"
            [class.active]="calendarStageFilter() === 'past_harvest'"
            (click)="toggleCalendarStageFilter('past_harvest')"
          >
            <span class="dot-past-harvest"></span><span>Past harvest</span>
          </button>
        </div>
      </div>

      <!-- Search Input -->
      <div class="search-box">
        <div class="search-input-wrap">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#9CA3AF" stroke-width="2">
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
          <input type="text" class="search-input" placeholder="Search common or scientific name" [(ngModel)]="searchQuery" />
        </div>
        <button
          type="button"
          class="filter-icon-btn"
          title="Reset calendar filters"
          (click)="resetCalendarView()"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="4" y1="21" x2="4" y2="14"></line>
            <line x1="4" y1="10" x2="4" y2="3"></line>
            <line x1="12" y1="21" x2="12" y2="12"></line>
            <line x1="12" y1="8" x2="12" y2="3"></line>
            <line x1="20" y1="21" x2="20" y2="16"></line>
            <line x1="20" y1="12" x2="20" y2="3"></line>
            <line x1="1" y1="14" x2="7" y2="14"></line>
            <line x1="9" y1="8" x2="15" y2="8"></line>
            <line x1="17" y1="16" x2="23" y2="16"></line>
          </svg>
        </button>
      </div>

      <!-- Selected Day / Month Activities Heading -->
      <div class="cal-day-header-row">
        <h3 style="font-size: 13.5px; font-weight: 800; color: var(--tohfa-ink, #1D2420); margin: 0;">
          {{ showAllMonthActivities() ? (calendarMonthLabel() + ' · All Activities') : selectedDateLabel() }}
        </h3>
        <button
          type="button"
          class="btn-scope-toggle"
          [class.active]="showAllMonthActivities()"
          (click)="showAllMonthActivities.set(!showAllMonthActivities())"
        >
          {{ showAllMonthActivities() ? 'Filter by Selected Day' : ('View All in ' + calendarMonthLabel()) }}
        </button>
      </div>

      <!-- Activities Table -->
      <div class="table-card">
        <table class="custom-table">
          <thead>
            <tr>
              <th>Activity Type</th>
              <th>Crop</th>
              <th>Farmer</th>
              <th>Zone</th>
              <th>Plot ID</th>
              <th>Activity Date</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let act of filteredCalendarActivities()">
              <td>
                <span style="display: inline-flex; align-items: center; gap: 6px; font-weight: 700;">
                  <span
                    [class.dot-planting]="act.stageCategory === 'planting'"
                    [class.dot-growth]="act.stageCategory === 'growth'"
                    [class.dot-exp-harvest]="act.stageCategory === 'exp_harvest'"
                    [class.dot-past-harvest]="act.stageCategory === 'past_harvest'"
                  ></span>
                  <span>{{ act.activityType }}</span>
                </span>
              </td>
              <td><strong>{{ act.crop }}</strong></td>
              <td>{{ act.farmer }}</td>
              <td>{{ act.zone }}</td>
              <td>{{ act.plotId }}</td>
              <td>{{ act.dateLabel }}</td>
              <td><span class="badge-recorded">{{ act.status }}</span></td>
              <td>
                <button type="button" class="btn-eye" (click)="openCropDetail(act.crop + ' · ' + act.cropRecordId, act.farmSubtitle)">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                    <circle cx="12" cy="12" r="3"></circle>
                  </svg>
                </button>
              </td>
            </tr>
            <tr *ngIf="filteredCalendarActivities().length === 0">
              <td colspan="8" style="text-align: center; padding: 26px 16px; color: var(--tohfa-slate, #5C6B63); font-size: 12.5px;">
                No crop activities scheduled for {{ showAllMonthActivities() ? calendarMonthLabel() : selectedDateLabel() }}.
                <button
                  *ngIf="!showAllMonthActivities()"
                  type="button"
                  class="btn-scope-toggle"
                  style="margin-left: 10px;"
                  (click)="showAllMonthActivities.set(true)"
                >
                  Show all {{ calendarMonthLabel() }} activities
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Quick Actions -->
      <div class="qa-card">
        <h4 class="qa-title">Quick actions</h4>
        <div class="qa-grid">
          <div class="qa-item" (click)="openBreakdown()">
            <div class="qa-icon">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="10"></circle>
                <path d="M12 2a10 10 0 0 1 10 10h-10z"></path>
              </svg>
            </div>
            <span class="qa-label">Zone & Crop Breakdown</span>
          </div>

          <div class="qa-item" (click)="openForecastInsights('forecast')">
            <div class="qa-icon">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="22 7 13.5 15.5 8.5 10.5 2 17"></polyline>
                <polyline points="16 7 22 7 22 13"></polyline>
              </svg>
            </div>
            <span class="qa-label">Harvest Forecast & Crop Insights</span>
          </div>

          <div class="qa-item" (click)="openCropData()">
            <div class="qa-icon">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
                <line x1="3" y1="9" x2="21" y2="9"></line>
                <line x1="9" y1="21" x2="9" y2="9"></line>
              </svg>
            </div>
            <span class="qa-label">Crop Data</span>
          </div>

          <div class="qa-item" (click)="openCropCompare()">
            <div class="qa-icon">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M16 3h5v5"></path>
                <path d="M4 20L21 3"></path>
                <path d="M21 16v5h-5"></path>
                <path d="M15 15l6 6"></path>
                <path d="M4 4l5 5"></path>
              </svg>
            </div>
            <span class="qa-label">Crop Compare</span>
          </div>

          <div class="qa-item" (click)="openProductListings()">
            <div class="qa-icon">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="8" y1="6" x2="21" y2="6"></line>
                <line x1="8" y1="12" x2="21" y2="12"></line>
                <line x1="8" y1="18" x2="21" y2="18"></line>
                <line x1="3" y1="6" x2="3.01" y2="6"></line>
                <line x1="3" y1="12" x2="3.01" y2="12"></line>
                <line x1="3" y1="18" x2="3.01" y2="18"></line>
              </svg>
            </div>
            <span class="qa-label">Produce list</span>
          </div>
        </div>
      </div>
    </ng-container>

    <!-- ========================================================================= -->
    <!-- SCREEN 2: ZONE & CROP BREAKDOWN                                           -->
    <!-- ========================================================================= -->
    <ng-container *ngIf="currentView() === 'breakdown'">
      <!-- Header -->
      <div class="page-header">
        <div class="page-title-row">
          <button type="button" class="btn-back-link" (click)="setProduceView('calendar')">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <line x1="19" y1="12" x2="5" y2="12"></line>
              <polyline points="12 19 5 12 12 5"></polyline>
            </svg>
            <span>Back to Calendar</span>
          </button>
          <h1 class="page-title">
            <span class="title-badge-icon">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="10"></circle>
                <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"></polygon>
              </svg>
            </span>
            <span>Zone & Crop Breakdown</span>
          </h1>
        </div>
        <button
          type="button"
          class="filter-icon-btn"
          [style.border-color]="breakdownFiltersOpen() ? 'var(--tohfa-amber, #E48932)' : 'var(--tohfa-border, #E4E0D3)'"
          [style.background]="breakdownFiltersOpen() ? 'var(--tohfa-amber-tint, #FBEEDE)' : '#ffffff'"
          style="border-width: 1px; border-style: solid; padding: 8px 11px; border-radius: 9px;"
          title="Toggle Filters"
          (click)="breakdownFiltersOpen.set(!breakdownFiltersOpen())"
        >
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="4" y1="21" x2="4" y2="14"></line>
            <line x1="4" y1="10" x2="4" y2="3"></line>
            <line x1="12" y1="21" x2="12" y2="12"></line>
            <line x1="12" y1="8" x2="12" y2="3"></line>
            <line x1="20" y1="21" x2="20" y2="16"></line>
            <line x1="20" y1="12" x2="20" y2="3"></line>
            <line x1="1" y1="14" x2="7" y2="14"></line>
            <line x1="9" y1="8" x2="15" y2="8"></line>
            <line x1="17" y1="16" x2="23" y2="16"></line>
          </svg>
        </button>
      </div>

      @if (breakdownFiltersOpen()) {
        <div class="breakdown-filter-bar">
          <select
            class="breakdown-filter-select"
            [ngModel]="breakdownZoneFilter()"
            (ngModelChange)="breakdownZoneFilter.set($event)"
          >
            <option value="All">All Zones</option>
            <option value="Coonoor">Coonoor</option>
            <option value="Ooty">Ooty</option>
            <option value="Kotagiri">Kotagiri</option>
          </select>

          <select
            class="breakdown-filter-select"
            [ngModel]="breakdownStatusFilter()"
            (ngModelChange)="breakdownStatusFilter.set($event)"
          >
            <option value="All">All Statuses</option>
            <option value="Growing">Growing</option>
            <option value="Maturing">Maturing</option>
          </select>

          <button
            type="button"
            class="btn-back-link"
            style="padding: 6px 12px; font-size: 11px;"
            (click)="breakdownZoneFilter.set('All'); breakdownStatusFilter.set('All')"
          >
            Reset
          </button>
        </div>
      }

      <!-- 4 Stat Cards -->
      <div class="stat-grid">
        <div class="stat-card">
          <div class="stat-icon-wrap">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
              <polyline points="2 17 12 22 22 17"></polyline>
              <polyline points="2 12 12 17 22 12"></polyline>
            </svg>
          </div>
          <div class="stat-content">
            <span class="stat-val">18</span>
            <span class="stat-label">Farms with crop records</span>
          </div>
        </div>

        <div class="stat-card">
          <div class="stat-icon-wrap">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path>
              <circle cx="12" cy="10" r="3"></circle>
            </svg>
          </div>
          <div class="stat-content">
            <span class="stat-val">4</span>
            <span class="stat-label">Zones with active plans</span>
          </div>
        </div>

        <div class="stat-card">
          <div class="stat-icon-wrap">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M12 22c5.523 0 10-4.477 10-10a10 10 0 0 0-10-10S7 7 7 12a5 5 0 0 0 5 10z"></path>
            </svg>
          </div>
          <div class="stat-content">
            <span class="stat-val">27</span>
            <span class="stat-label">Crops in growth stages</span>
          </div>
        </div>

        <div class="stat-card">
          <div class="stat-icon-wrap">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
              <line x1="16" y1="2" x2="16" y2="6"></line>
              <line x1="8" y1="2" x2="8" y2="6"></line>
              <line x1="3" y1="10" x2="21" y2="10"></line>
            </svg>
          </div>
          <div class="stat-content">
            <span class="stat-val" style="font-size: 19px;">6 <span style="font-size: 12px; font-weight: 500; color: #6B7280;">(2 excluded)</span></span>
            <span class="stat-label">Expected harvests in 30 days</span>
          </div>
        </div>
      </div>

      <!-- Crops Category -->
      <div class="category-section">
        <h4 class="category-title">Crops category</h4>
        <div class="category-pills-row">
          <button
            *ngFor="let grp of ['Horticultural', 'Cash and Commercial', 'Oilseed', 'Pulses']"
            type="button"
            class="cat-pill"
            [class.active]="selectedBreakdownGroup() === grp"
            (click)="selectedBreakdownGroup.set(grp)"
          >
            {{ grp }}
          </button>
        </div>
        <div class="category-pills-row" style="margin-bottom: 0;">
          <button
            *ngFor="let sub of ['Vegetables', 'Fruits', 'Spices & Condiments']"
            type="button"
            class="cat-pill"
            [class.active]="selectedBreakdownSubCat() === sub"
            (click)="selectedBreakdownSubCat.set(sub)"
          >
            {{ sub }}
          </button>
        </div>
      </div>

      <!-- Crop Records Section -->
      <h3 style="font-size: 13.5px; font-weight: 800; color: var(--tohfa-ink, #1D2420); margin: 20px 0 12px 0; display: flex; align-items: center; gap: 8px;">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="2.5">
          <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path>
          <rect x="8" y="2" width="8" height="4" rx="1" ry="1"></rect>
        </svg>
        <span>Crop records</span>
      </h3>

      <!-- 10 Rows Table -->
      <div class="table-card">
        <table class="custom-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Farm Name</th>
              <th>Crop</th>
              <th>Zone</th>
              <th>Plot No.</th>
              <th>Planting Date</th>
              <th>Growth Stage</th>
              <th>Expected Harvest</th>
              <th>Progress</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let row of filteredCropRecords()">
              <td style="color: #6B7280; font-weight: 600;">{{ row.id }}</td>
              <td><strong>{{ row.farmName }}</strong></td>
              <td>{{ row.crop }}</td>
              <td>{{ row.zone }}</td>
              <td>{{ row.plotNo }}</td>
              <td>{{ row.plantingDate }}</td>
              <td>{{ row.growthStage }}</td>
              <td>{{ row.expectedHarvest }}</td>
              <td>
                <div class="prog-wrap">
                  <div class="prog-track">
                    <div class="prog-fill" [style.width.%]="row.progress"></div>
                  </div>
                  <span class="prog-val">{{ row.progress }}%</span>
                </div>
              </td>
              <td>
                <span [class]="row.status === 'Growing' ? 'badge-growing' : 'badge-maturing'">
                  {{ row.status }}
                </span>
              </td>
              <td>
                <button type="button" class="btn-eye" title="View Crop Details" (click)="openBreakdownCropDetail(row)">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                    <circle cx="12" cy="12" r="3"></circle>
                  </svg>
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </ng-container>

    <!-- ========================================================================= -->
    <!-- SCREEN 3: CROP RECORD DETAILS (Tomato · CR-2026-0017)                      -->
    <!-- ========================================================================= -->
    <ng-container *ngIf="currentView() === 'crop_detail'">
      <!-- Header -->
      <div class="page-header" style="margin-bottom: 16px;">
        <div class="page-title-row">
          <button type="button" class="btn-back-link" (click)="goBackFromCropDetail()">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <line x1="19" y1="12" x2="5" y2="12"></line>
              <polyline points="12 19 5 12 12 5"></polyline>
            </svg>
            <span>{{ cropDetailBackLabel() }}</span>
          </button>
          <div>
            <h1 class="page-title" style="font-size: 20px;">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="14" r="7"></circle>
                <path d="M12 7c0-2 1.5-3.5 3.5-3.5"></path>
                <path d="M9.5 6.5c1.5 1 3.5 1 5 0"></path>
              </svg>
              <span>{{ activeCropTitle() }}</span>
            </h1>
            <p class="page-subtitle" style="margin-top: 4px;">{{ activeCropSubtitle() }}</p>
          </div>
        </div>
      </div>

      <!-- Top 2 Cards Grid -->
      <div
        class="crop-detail-top-grid"
        [class.horizontal-stage-grid]="activeCropTab() === 'Nutrition' || activeCropTab() === 'Nutrients' || activeCropTab() === 'Harvest' || activeCropTab() === 'Crop history' || activeCropTab() === 'Related'"
      >
        <!-- Left Card: Metadata -->
        <div class="crop-meta-card">
          <div class="kv-list">
            <div class="kv-row">
              <span class="kv-lbl">Crop record</span>
              <span class="kv-val">{{ activeCropDetail().cropRecord }}</span>
            </div>
            <div class="kv-row">
              <span class="kv-lbl">Farmer / farm</span>
              <span class="kv-val">{{ activeCropDetail().farmerFarm }}</span>
            </div>
            <div class="kv-row">
              <span class="kv-lbl">Crops Category</span>
              <span class="kv-val">{{ activeCropDetail().category }}</span>
            </div>
            <div class="kv-row">
              <span class="kv-lbl">Zone / plot</span>
              <span class="kv-val">{{ activeCropDetail().zonePlot }}</span>
            </div>
            <div class="kv-row">
              <span class="kv-lbl">Planting date</span>
              <span class="kv-val">{{ activeCropDetail().plantingDate }}</span>
            </div>
            <div class="kv-row">
              <span class="kv-lbl">Expected harvest</span>
              <span class="kv-val">{{ activeCropDetail().expectedHarvest }}</span>
            </div>
            <div class="kv-row">
              <span class="kv-lbl">Current stage</span>
              <span class="kv-val">{{ activeCropDetail().currentStage }}</span>
            </div>
            <div class="kv-row">
              <span class="kv-lbl">Last updated</span>
              <span class="kv-val">{{ activeCropDetail().lastUpdated }}</span>
            </div>
          </div>

          <div style="border-top: 1px solid #F3F0E7; margin-top: 10px; padding-top: 12px;">
            <a class="farmer-profile-link" (click)="openFarmerProfile()">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                <circle cx="12" cy="7" r="4"></circle>
              </svg>
              <span>Open farmer profile</span>
            </a>
          </div>
        </div>

        <!-- Right Card: Growth stages -->
        <div class="crop-stages-card" style="justify-content: flex-start;">
          <h3 style="font-size: 14px; font-weight: 700; color: var(--tohfa-brown, #8A4E15); margin: 0 0 14px 0; display: flex; align-items: center; gap: 8px;">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M7 20h10"></path>
              <path d="M10 20c5.5-2.5.8-6.4 3-10"></path>
              <path d="M9.5 9.4c1.1.8 1.8 2.2 2.3 3.7-2 .4-3.5.4-4.8-.3-1.2-.6-2.3-1.9-3-4.2 2.8-.5 4.4 0 5.5.8z"></path>
              <path d="M14.1 6a7 7 0 0 0-1.1 4c1.9-.1 3.3-.6 4.3-1.4 1-1 1.6-2.3 1.7-4.6-2.7.1-4 1-4.9 2z"></path>
            </svg>
            <span>Growth stages</span>
          </h3>

          @if (activeCropTab() === 'Nutrition' || activeCropTab() === 'Nutrients' || activeCropTab() === 'Harvest' || activeCropTab() === 'Crop history' || activeCropTab() === 'Related') {
            <div class="stepper-horizontal-wrap">
              <div class="stepper-track-line"></div>
              <div class="stepper-nodes-row">
                <div class="stepper-node-col" *ngFor="let st of activeGrowthStages()">
                  @if (st.step < activeCropDetail().stageNum) {
                    <div class="stepper-check-circle">✓</div>
                    <span class="stepper-name">{{ st.step }}. {{ st.name }}</span>
                    <span class="stepper-date-chip">{{ st.date }}</span>
                  } @else if (st.step === activeCropDetail().stageNum) {
                    <div class="stepper-orange-circle">
                      <span style="width: 8px; height: 8px; border-radius: 50%; background: #ffffff;"></span>
                    </div>
                    <span class="stepper-name-orange">{{ st.step }}. {{ st.name }} (current)</span>
                    <span class="stepper-date-orange">{{ st.date }}</span>
                  } @else {
                    <div class="stepper-pending-circle">{{ st.step }}</div>
                    <span class="stepper-name" style="color: #9AA294;">{{ st.step }}. {{ st.name }}</span>
                    <span class="stepper-date-chip" style="color: #9AA294;">Pending</span>
                  }
                </div>
              </div>
            </div>
          } @else {
            <div class="stage-step-list">
              <ng-container *ngFor="let st of activeGrowthStages()">
                @if (st.step < activeCropDetail().stageNum) {
                  <div class="stage-step-item">
                    <div class="stage-step-left">
                      <span class="stage-check-icon">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#1E8E5A" stroke-width="2.2">
                          <circle cx="12" cy="12" r="10"></circle>
                          <polyline points="8 12 11 15 16 9"></polyline>
                        </svg>
                      </span>
                      <span>{{ st.step }} · {{ st.name }}</span>
                    </div>
                    <span class="stage-step-date">{{ st.date }}</span>
                  </div>
                } @else if (st.step === activeCropDetail().stageNum) {
                  <div class="stage-step-current">
                    <div class="stage-step-left">
                      <span class="stage-circle-current"></span>
                      <span><strong>{{ st.step }} · {{ st.name }}</strong><span class="stage-current-muted">(current)</span></span>
                    </div>
                    <span class="stage-step-date">{{ st.date }}</span>
                  </div>
                } @else {
                  <div class="stage-step-item" style="opacity: 0.6;">
                    <div class="stage-step-left">
                      <span class="stage-circle-pending"></span>
                      <span>{{ st.step }} · {{ st.name }}</span>
                    </div>
                    <span class="stage-step-date" style="color: #9AA294;">Pending</span>
                  </div>
                }
              </ng-container>
            </div>
          }
        </div>
      </div>

      <!-- Tab Bar (Exact Order: Overview, Schedule, Growth history, Nutrition, Crop history, Harvest, Related) -->
      <div class="crop-tab-bar">
        <button
          type="button"
          class="tab-btn"
          [class.active]="activeCropTab() === 'Overview'"
          (click)="activeCropTab.set('Overview')"
        >
          Overview
        </button>
        <button
          type="button"
          class="tab-btn"
          [class.active]="activeCropTab() === 'Schedule'"
          (click)="activeCropTab.set('Schedule')"
        >
          Schedule
        </button>
        <button
          type="button"
          class="tab-btn"
          [class.active]="activeCropTab() === 'Growth history'"
          (click)="activeCropTab.set('Growth history')"
        >
          Growth history
        </button>
        <button
          type="button"
          class="tab-btn"
          [class.active]="activeCropTab() === 'Nutrients' || activeCropTab() === 'Nutrition'"
          (click)="activeCropTab.set('Nutrition')"
        >
          Nutrition
        </button>
        <button
          type="button"
          class="tab-btn"
          [class.active]="activeCropTab() === 'Crop history'"
          (click)="activeCropTab.set('Crop history')"
        >
          Crop history
        </button>
        <button
          type="button"
          class="tab-btn"
          [class.active]="activeCropTab() === 'Harvest'"
          (click)="activeCropTab.set('Harvest')"
        >
          Harvest
        </button>
        <button
          type="button"
          class="tab-btn"
          [class.active]="activeCropTab() === 'Related'"
          (click)="activeCropTab.set('Related')"
        >
          Related
        </button>
      </div>

      <!-- ================= TAB 1: OVERVIEW ================= -->
      <div *ngIf="activeCropTab() === 'Overview'">
        <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px;">
          <h3 style="font-size: 14px; font-weight: 800; color: var(--tohfa-brown, #8A4E15); margin: 0; display: flex; align-items: center; gap: 8px;">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M7 20h10"></path>
              <path d="M10 20c5.5-2.5.8-6.4 3-10"></path>
              <path d="M9.5 9.4c1.1.8 1.8 2.2 2.3 3.7-2 .4-3.5.4-4.8-.3-1.2-.6-2.3-1.9-3-4.2 2.8-.5 4.4 0 5.5.8z"></path>
            </svg>
            <span>Farmer Crop List (Ramesh Kumar Farm)</span>
          </h3>
          <span style="font-size: 11.5px; color: var(--tohfa-slate, #5C6B63); font-weight: 500;">Total Crops: {{ farmerCropList().length }}</span>
        </div>

        <div class="table-card" style="margin-bottom: 8px; overflow: visible;">
          <table class="custom-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Crop</th>
                <th>Crop Record</th>
                <th>Category</th>
                <th>Zone / Plot</th>
                <th>Planting Date</th>
                <th>Expected Harvest</th>
                <th>Current Stage</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr
                *ngFor="let item of farmerCropList(); let i = index"
                (click)="viewCropRowDetails(item)"
                style="cursor: pointer;"
              >
                <td style="color: #6B7280; font-weight: 600;">{{ item.id }}</td>
                <td>
                  <span style="display: inline-flex; align-items: center; gap: 6px; font-weight: 700; white-space: nowrap;">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" [attr.stroke]="item.crop === 'Tomato' ? '#B3261E' : '#1E8E5A'" stroke-width="2">
                      <circle cx="12" cy="13" r="7"></circle>
                      <path d="M12 6c0-1.5 1-2.5 2.5-2.5"></path>
                    </svg>
                    <span>{{ item.crop }}</span>
                  </span>
                </td>
                <td style="color: var(--tohfa-amber, #E48932); font-weight: 700; white-space: nowrap;">{{ item.cropRecord }}</td>
                <td style="color: #6B7280;">{{ item.category }}</td>
                <td>{{ item.zonePlot }}</td>
                <td style="white-space: nowrap;">{{ item.plantingDate }}</td>
                <td style="white-space: nowrap;">{{ item.expectedHarvest }}</td>
                <td>{{ item.currentStage }}</td>
                <td>
                  <span
                    [class.badge-harvest]="item.status === 'Harvest'"
                    [class.badge-growing]="item.status === 'Growing'"
                    [class.badge-planned]="item.status === 'Planned'"
                  >
                    {{ item.status }}
                  </span>
                </td>
                <td>
                  <div style="display: flex; align-items: center; gap: 8px;">
                    <button
                      type="button"
                      class="btn-eye"
                      title="View Crop Details"
                      (click)="$event.stopPropagation(); viewCropRowDetails(item)"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                        <circle cx="12" cy="12" r="3"></circle>
                      </svg>
                    </button>
                    <div class="crop-row-menu-wrap">
                      <button
                        type="button"
                        class="btn-eye"
                        aria-label="More options"
                        (click)="toggleFarmerCropMenu(item.cropRecord, $event)"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                          <circle cx="12" cy="5" r="2"></circle>
                          <circle cx="12" cy="12" r="2"></circle>
                          <circle cx="12" cy="19" r="2"></circle>
                        </svg>
                      </button>

                      @if (openFarmerCropMenuId() === item.cropRecord) {
                        <div
                          class="crop-row-dropdown"
                          [class.open-up]="farmerCropList().length > 2 && i >= farmerCropList().length - 2"
                          (click)="$event.stopPropagation()"
                        >
                          <button type="button" class="crop-row-menu-item" (click)="viewCropRowDetails(item)">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                              <circle cx="12" cy="12" r="3"></circle>
                            </svg>
                            <span>View Crop Details</span>
                          </button>

                          <button type="button" class="crop-row-menu-item" (click)="openEditFarmerCrop(item)">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                              <path d="M12 20h9"></path>
                              <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"></path>
                            </svg>
                            <span>Edit Crop Record</span>
                          </button>

                          <button type="button" class="crop-row-menu-item" (click)="openUpdateGrowthStage(item)">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                              <path d="M7 20h10"></path>
                              <path d="M10 20c5.5-2.5.8-6.4 3-10"></path>
                              <path d="M9.5 9.4c1.1.8 1.8 2.2 2.3 3.7-2 .4-3.5.4-4.8-.3-1.2-.6-2.3-1.9-3-4.2 2.8-.5 4.4 0 5.5.8z"></path>
                            </svg>
                            <span>Update Growth Stage</span>
                          </button>
                        </div>
                      }
                    </div>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- ================= TAB 2: SCHEDULE ================= -->
      <div *ngIf="activeCropTab() === 'Schedule'">
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 18px;">
          <!-- Left: Planting Date & Forecast Details -->
          <div class="crop-meta-card" style="justify-content: flex-start;">
            <div class="kv-list">
              <div class="kv-row">
                <span class="kv-lbl">Planting date (recorded)</span>
                <span class="kv-val">{{ activeCropDetail().plantingDate }}</span>
              </div>
              <div class="kv-row">
                <span class="kv-lbl">Expected harvest (forecast)</span>
                <span class="kv-val">{{ activeCropDetail().expectedHarvest }}</span>
              </div>
              <div class="kv-row">
                <span class="kv-lbl">Basis</span>
                <span class="kv-val" style="max-width: 260px; font-size: 11.5px; line-height: 1.4;">
                  Planting date + 90 days crop duration
                </span>
              </div>
              <div class="kv-row">
                <span class="kv-lbl">Planting date used</span>
                <span class="kv-val">{{ activeCropDetail().plantingDate }}</span>
              </div>
            </div>
          </div>

          <!-- Right: Recorded Milestones -->
          <div class="crop-meta-card" style="justify-content: flex-start;">
            <h4 style="font-size: 14px; font-weight: 800; color: var(--tohfa-brown, #8A4E15); margin: 0 0 12px 0;">
              Recorded milestones
            </h4>
            <div class="kv-list">
              <div class="kv-row"><span class="kv-lbl">Land preparation</span><span class="kv-val">26 Feb 2025</span></div>
              <div class="kv-row"><span class="kv-lbl">Planting</span><span class="kv-val">5 Mar 2025</span></div>
              <div class="kv-row"><span class="kv-lbl">Germination</span><span class="kv-val">23 Mar 2025</span></div>
              <div class="kv-row"><span class="kv-lbl">Vegetative growth</span><span class="kv-val">10 Apr 2025</span></div>
              <div class="kv-row"><span class="kv-lbl">Flowering</span><span class="kv-val">28 Apr 2025</span></div>
              <div class="kv-row"><span class="kv-lbl">Crop development</span><span class="kv-val">16 May 2025</span></div>
              <div class="kv-row"><span class="kv-lbl">Harvest</span><span class="kv-val">3 Jun 2025</span></div>
              <div class="kv-row"><span class="kv-lbl">Harvest (recorded)</span><span class="kv-val">30 May 2025</span></div>
            </div>
          </div>
        </div>
      </div>

      <!-- ================= TAB 3: GROWTH HISTORY ================= -->
      <div *ngIf="activeCropTab() === 'Growth history'">
        <div class="timeline-box">
          <h3 style="font-size: 14px; font-weight: 800; color: var(--tohfa-brown, #8A4E15); margin: 0 0 16px 0; display: flex; align-items: center; gap: 8px;">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="10"></circle>
              <polyline points="12 6 12 12 16 14"></polyline>
            </svg>
            <span>Growth history</span>
          </h3>

          <div class="timeline-container">
            <div class="timeline-line"></div>

            <!-- Milestone 1 (Top Active Harvest) -->
            <div class="timeline-event">
              <span class="tl-dot-active"></span>
              <div class="tl-card-highlight">
                <div class="tl-header-row">
                  <span class="tl-farmer-title">3 Jun 2025 · Ramesh Kumar (Farmer)</span>
                  <div class="tl-stage-stack">
                    <span class="tl-stage-badge">Harvest (previous: Crop development)</span>
                    <span class="tl-sub">Recorded 3 Jun 2025, 08:00</span>
                  </div>
                </div>
              </div>
            </div>

            <!-- Milestone 2 -->
            <div class="timeline-event">
              <span class="tl-dot-check"></span>
              <div class="tl-card-standard">
                <div class="tl-header-row">
                  <span class="tl-farmer-title">16 May 2025 · Ramesh Kumar (Farmer)</span>
                  <div class="tl-stage-stack">
                    <span class="tl-stage-badge">Crop development (previous: Flowering)</span>
                    <span class="tl-sub">Recorded 16 May 2025, 08:00</span>
                  </div>
                </div>
              </div>
            </div>

            <!-- Milestone 3 -->
            <div class="timeline-event">
              <span class="tl-dot-check"></span>
              <div class="tl-card-standard">
                <div class="tl-header-row">
                  <span class="tl-farmer-title">28 Apr 2025 · Ramesh Kumar (Farmer)</span>
                  <div class="tl-stage-stack">
                    <span class="tl-stage-badge">Flowering (previous: Vegetative growth)</span>
                    <span class="tl-sub">Recorded 28 Apr 2025, 08:00</span>
                  </div>
                </div>
              </div>
            </div>

            <!-- Milestone 4 -->
            <div class="timeline-event">
              <span class="tl-dot-check"></span>
              <div class="tl-card-standard">
                <div class="tl-header-row">
                  <span class="tl-farmer-title">10 Apr 2025 · Ramesh Kumar (Farmer)</span>
                  <div class="tl-stage-stack">
                    <span class="tl-stage-badge">Vegetative growth (previous: Germination)</span>
                    <span class="tl-sub">Recorded 10 Apr 2025, 08:00</span>
                  </div>
                </div>
              </div>
            </div>

            <!-- Milestone 5 -->
            <div class="timeline-event">
              <span class="tl-dot-check"></span>
              <div class="tl-card-standard">
                <div class="tl-header-row">
                  <span class="tl-farmer-title">23 Mar 2025 · Ramesh Kumar (Farmer)</span>
                  <div class="tl-stage-stack">
                    <span class="tl-stage-badge">Germination (previous: Planting)</span>
                    <span class="tl-sub">Recorded 23 Mar 2025, 08:00</span>
                  </div>
                </div>
              </div>
            </div>

            <!-- Milestone 6 -->
            <div class="timeline-event">
              <span class="tl-dot-check"></span>
              <div class="tl-card-standard">
                <div class="tl-header-row">
                  <span class="tl-farmer-title">5 Mar 2025 · Ramesh Kumar (Farmer)</span>
                  <div class="tl-stage-stack">
                    <span class="tl-stage-badge">Planting (previous: Land preparation)</span>
                    <span class="tl-sub">Recorded 5 Mar 2025, 08:00</span>
                  </div>
                </div>
              </div>
            </div>

            <!-- Milestone 7 -->
            <div class="timeline-event" style="margin-bottom: 0;">
              <span class="tl-dot-check"></span>
              <div class="tl-card-standard">
                <div class="tl-header-row">
                  <span class="tl-farmer-title">26 Feb 2025 · Ramesh Kumar (Farmer)</span>
                  <div class="tl-stage-stack">
                    <span class="tl-stage-badge">Land preparation</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- ================= TAB 4: NUTRITION ================= -->
      <div *ngIf="activeCropTab() === 'Nutrients' || activeCropTab() === 'Nutrition'">
        <!-- Top Single Summary Card matching SA-M4-S03b -->
        <div class="nutrition-summary-card">
          <div class="nutrition-summary-item">
            <div class="nutrition-summary-icon">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M10 2v7.31L4.89 20.1A2 2 0 0 0 6.64 23h10.72a2 2 0 0 0 1.75-2.9L14 9.31V2"/>
                <path d="M8.5 2h7"/>
              </svg>
            </div>
            <div class="stat-content">
              <span class="stat-label">Latest soil test date</span>
              <span class="stat-val" style="font-size: 13.5px; margin-top: 2px;">12 Feb 2025</span>
            </div>
          </div>

          <div class="nutrition-summary-item">
            <div class="nutrition-summary-icon">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polygon points="12 2 2 7 12 12 22 7 12 2"/>
                <polyline points="2 17 12 22 22 17"/>
                <polyline points="2 12 12 17 22 12"/>
              </svg>
            </div>
            <div class="stat-content">
              <span class="stat-label">Soil type</span>
              <span class="stat-val" style="font-size: 13.5px; margin-top: 2px;">Loamy</span>
            </div>
          </div>

          <div class="nutrition-summary-item">
            <div class="nutrition-summary-icon">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M10 2v7.31L4.89 20.1A2 2 0 0 0 6.64 23h10.72a2 2 0 0 0 1.75-2.9L14 9.31V2"/>
              </svg>
            </div>
            <div class="stat-content">
              <span class="stat-label">pH</span>
              <span class="stat-val" style="font-size: 13.5px; margin-top: 2px;">6.8</span>
            </div>
          </div>

          <div class="nutrition-summary-item">
            <div class="nutrition-summary-icon">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/>
              </svg>
            </div>
            <div class="stat-content">
              <span class="stat-label">Organic carbon</span>
              <span class="stat-val" style="font-size: 13.5px; margin-top: 2px;">1.24%</span>
            </div>
          </div>
        </div>

        <!-- Section 1: Nutrient levels -->
        <h3 style="font-size: 14px; font-weight: 800; color: var(--tohfa-brown, #8A4E15); margin: 0 0 12px 0; display: flex; align-items: center; gap: 8px;">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M10 2v7.31L4.89 20.1A2 2 0 0 0 6.64 23h10.72a2 2 0 0 0 1.75-2.9L14 9.31V2"/>
            <path d="M8.5 2h7"/>
          </svg>
          <span>Nutrient levels (Latest soil test)</span>
        </h3>

        <div class="table-card" style="margin-bottom: 22px;">
          <table class="custom-table">
            <thead>
              <tr>
                <th>Nutrient</th>
                <th>Latest value</th>
                <th>Unit</th>
                <th>Status</th>
                <th>Recommended action</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>Nitrogen (N)</strong></td>
                <td>284</td>
                <td>kg/ha</td>
                <td><span class="badge-optimal">Optimal</span></td>
                <td>Maintain with organic manures or balanced inputs as per plan.</td>
              </tr>
              <tr>
                <td><strong>Phosphorus (P)</strong></td>
                <td>36</td>
                <td>kg/ha</td>
                <td><span class="badge-low">Low</span></td>
                <td>Apply a phosphorus source (e.g., rock phosphate / bone meal) as per farm plan.</td>
              </tr>
              <tr>
                <td><strong>Potassium (K)</strong></td>
                <td>312</td>
                <td>kg/ha</td>
                <td><span class="badge-optimal">Optimal</span></td>
                <td>Maintain current level; include potassium-rich organic inputs if needed.</td>
              </tr>
              <tr>
                <td><strong>Organic Carbon (OC)</strong></td>
                <td>1.24</td>
                <td>%</td>
                <td><span class="badge-good">Good</span></td>
                <td>Continue adding organic matter (compost, FYM, green manure).</td>
              </tr>
              <tr>
                <td><strong>pH</strong></td>
                <td>6.8</td>
                <td>—</td>
                <td><span class="badge-optimal">Optimal</span></td>
                <td>Within suitable range for vegetable crops; no immediate action needed.</td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Section 2: Fertilizer / Input application history -->
        <h3 style="font-size: 14px; font-weight: 800; color: var(--tohfa-brown, #8A4E15); margin: 0 0 12px 0; display: flex; align-items: center; gap: 8px;">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/>
            <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>
          </svg>
          <span>Fertilizer / Input application history</span>
        </h3>

        <div class="table-card" style="margin-bottom: 8px;">
          <table class="custom-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Input / treatment</th>
                <th>Quantity</th>
                <th>Application method</th>
                <th>Recorded by</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style="white-space: nowrap;">15 Mar 2025</td>
                <td><strong>Compost (Farmyard Manure)</strong></td>
                <td style="white-space: nowrap;">2,000 kg/ha</td>
                <td>Broadcast and incorporated into soil</td>
                <td>Ramesh Kumar (Farmer)</td>
                <td><span class="badge-applied">Applied</span></td>
              </tr>
              <tr>
                <td style="white-space: nowrap;">20 Apr 2025</td>
                <td><strong>Rock Phosphate</strong></td>
                <td style="white-space: nowrap;">250 kg/ha</td>
                <td>Basal application around root zone</td>
                <td>Ramesh Kumar (Farmer)</td>
                <td><span class="badge-applied">Applied</span></td>
              </tr>
              <tr>
                <td style="white-space: nowrap;">10 May 2025</td>
                <td><strong>Green Manure (Sunhemp)</strong></td>
                <td style="white-space: nowrap;">25 kg/ha (seeds)</td>
                <td>Sown between rows, later incorporated</td>
                <td>Ramesh Kumar (Farmer)</td>
                <td><span class="badge-applied">Applied</span></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- ================= TAB 5: HARVEST (Matching SA-M4-S03c) ================= -->
      <div *ngIf="activeCropTab() === 'Harvest'">
        <div class="crop-meta-card" style="justify-content: flex-start;">
          <div class="kv-list">
            <div class="kv-row" style="padding: 12px 0;">
              <span class="kv-lbl" style="font-size: 12.5px;">Actual harvest date</span>
              <span class="kv-val" style="font-size: 13px;">30 May 2025</span>
            </div>
            <div class="kv-row" style="padding: 12px 0;">
              <span class="kv-lbl" style="font-size: 12.5px;">Recorded quantity</span>
              <span class="kv-val" style="font-size: 13px;">4,420 KG</span>
            </div>
            <div class="kv-row" style="padding: 12px 0;">
              <span class="kv-lbl" style="font-size: 12.5px;">Recorded by</span>
              <span class="kv-val" style="font-size: 13px;">Ramesh Kumar</span>
            </div>
          </div>
        </div>
      </div>

      <!-- ================= TAB 6: CROP HISTORY (Matching SA-M4-S03d) ================= -->
      <div *ngIf="activeCropTab() === 'Crop history'">
        <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px;">
          <h3 style="font-size: 14px; font-weight: 800; color: var(--tohfa-brown, #8A4E15); margin: 0; display: flex; align-items: center; gap: 8px;">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="10"></circle>
              <polyline points="12 6 12 12 16 14"></polyline>
            </svg>
            <span>Crop history</span>
          </h3>
        </div>

        <!-- Filter Bar -->
        <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 14px; flex-wrap: wrap;">
          <div style="position: relative; flex: 1; min-width: 240px;">
            <input
              type="text"
              placeholder="Search records (e.g., stage, harvest, planting...)"
              [ngModel]="cropHistorySearch()"
              (ngModelChange)="cropHistorySearch.set($event)"
              style="width: 100%; padding: 8px 12px 8px 34px; background: #fff; border: 1px solid var(--tohfa-border, #E4E0D3); border-radius: 8px; font-family: inherit; font-size: 11.5px; color: var(--tohfa-ink, #1D2420); outline: none;"
            />
            <svg style="position: absolute; left: 10px; top: 50%; transform: translateY(-50%); color: #9AA294;" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
            </svg>
          </div>

          <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
            <select
              [ngModel]="cropHistoryDateFilter()"
              (ngModelChange)="cropHistoryDateFilter.set($event)"
              style="background: #fff; border: 1px solid var(--tohfa-border, #E4E0D3); border-radius: 8px; padding: 8px 12px; font-family: inherit; font-size: 11.5px; color: #1D2420;"
            >
              <option value="All">From date - To date</option>
              <option value="Jun 2025">Jun 2025</option>
              <option value="May 2025">May 2025</option>
              <option value="Apr 2025">Apr 2025</option>
              <option value="Mar 2025">Mar 2025</option>
              <option value="Feb 2025">Feb 2025</option>
            </select>

            <select
              [ngModel]="cropHistoryTypeFilter()"
              (ngModelChange)="cropHistoryTypeFilter.set($event)"
              style="background: #fff; border: 1px solid var(--tohfa-border, #E4E0D3); border-radius: 8px; padding: 8px 12px; font-family: inherit; font-size: 11.5px; color: #1D2420;"
            >
              <option value="All">All record types</option>
              <option value="Harvest stage recorded">Harvest stage recorded</option>
              <option value="Harvest quantity recorded">Harvest quantity recorded</option>
              <option value="Growth stage recorded">Growth stage recorded</option>
              <option value="Planting recorded">Planting recorded</option>
              <option value="Land preparation recorded">Land preparation recorded</option>
            </select>

            <select
              [ngModel]="cropHistorySourceFilter()"
              (ngModelChange)="cropHistorySourceFilter.set($event)"
              style="background: #fff; border: 1px solid var(--tohfa-border, #E4E0D3); border-radius: 8px; padding: 8px 12px; font-family: inherit; font-size: 11.5px; color: #1D2420;"
            >
              <option value="All">All sources</option>
              <option value="Farmer entry">Farmer entry</option>
            </select>

            <button
              type="button"
              (click)="exportCropHistoryCsv()"
              style="background: #fff; border: 1px solid var(--tohfa-amber, #E48932); border-radius: 8px; padding: 8px 14px; font-family: inherit; font-size: 11.5px; font-weight: 700; color: var(--tohfa-amber, #E48932); display: flex; align-items: center; gap: 6px; cursor: pointer;"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                <polyline points="7 10 12 15 17 10"></polyline>
                <line x1="12" y1="15" x2="12" y2="3"></line>
              </svg>
              <span>Export</span>
            </button>
          </div>
        </div>

        <!-- Table matching SA-M4-S03d -->
        <div class="table-card" style="margin-bottom: 0;">
          <table class="custom-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Date ↓</th>
                <th>Record type</th>
                <th>Details / change</th>
                <th>Recorded by</th>
                <th>Source</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngFor="let rec of filteredCropHistoryRecords()">
                <td style="color: #6B7280; font-weight: 600;">{{ rec.id }}</td>
                <td style="white-space: nowrap;">{{ rec.date }}</td>
                <td>
                  <span style="display: inline-flex; align-items: center; gap: 7px; font-weight: 600; white-space: nowrap;">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8A4E15" stroke-width="2">
                      <circle cx="12" cy="12" r="9"></circle>
                      <polyline points="12 7 12 12 15 14"></polyline>
                    </svg>
                    <span>{{ rec.recordType }}</span>
                  </span>
                </td>
                <td [style.font-weight]="rec.isBoldDetail ? '700' : '400'">{{ rec.details }}</td>
                <td style="white-space: nowrap;">{{ rec.recordedBy }}</td>
                <td style="white-space: nowrap;">{{ rec.source }}</td>
                <td><span class="badge-recorded">{{ rec.status }}</span></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- ================= TAB 7: RELATED (Matching SA-M4-S03e) ================= -->
      <div *ngIf="activeCropTab() === 'Related'">
        <div style="display: grid; grid-template-columns: 1.35fr 1fr; gap: 16px; align-items: start;">
          <!-- Left Column: Related farm records -->
          <div>
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; gap: 8px; flex-wrap: wrap;">
              <h3 style="font-size: 14px; font-weight: 800; color: var(--tohfa-brown, #8A4E15); margin: 0; display: flex; align-items: center; gap: 8px;">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                  <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
                  <polyline points="2 17 12 22 22 17"></polyline>
                  <polyline points="2 12 12 17 22 12"></polyline>
                </svg>
                <span>Related farm records</span>
              </h3>
              <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                <button
                  type="button"
                  (click)="activeCropTab.set('Overview')"
                  style="background: #fff; border: 1px solid var(--tohfa-border, #E4E0D3); border-radius: 7px; padding: 5px 10px; font-family: inherit; font-size: 11px; font-weight: 600; color: #5C6B63; display: inline-flex; align-items: center; gap: 5px; cursor: pointer;"
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                    <circle cx="12" cy="12" r="3"></circle>
                  </svg>
                  <span>View crop</span>
                </button>
                <button
                  type="button"
                  (click)="openFarmerProfile()"
                  style="background: #fff; border: 1px solid var(--tohfa-border, #E4E0D3); border-radius: 7px; padding: 5px 10px; font-family: inherit; font-size: 11px; font-weight: 600; color: #5C6B63; display: inline-flex; align-items: center; gap: 5px; cursor: pointer;"
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                    <circle cx="12" cy="7" r="4"></circle>
                  </svg>
                  <span>View farmer profile</span>
                </button>
                <button
                  type="button"
                  (click)="activeCropTab.set('Crop history')"
                  style="background: #fff; border: 1px solid var(--tohfa-border, #E4E0D3); border-radius: 7px; padding: 5px 10px; font-family: inherit; font-size: 11px; font-weight: 600; color: #5C6B63; display: inline-flex; align-items: center; gap: 5px; cursor: pointer;"
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>
                    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>
                  </svg>
                  <span>View linked record</span>
                </button>
              </div>
            </div>

            <div class="table-card" style="margin-bottom: 0;">
              <table class="custom-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Crop</th>
                    <th>Crop record ID</th>
                    <th>Plot</th>
                    <th>Season</th>
                    <th>Planting date</th>
                    <th>Current stage</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  <tr (click)="openCropDetail('Tomato · CR-2026-0017', 'Ramesh Kumar Farm · Coonoor, plot 1')" style="cursor: pointer; background: #FDF8F2;">
                    <td style="color: #6B7280; font-weight: 600;">1</td>
                    <td style="color: var(--tohfa-amber, #E48932); font-weight: 700;">Tomato</td>
                    <td style="white-space: nowrap;">CR-2026-0017</td>
                    <td style="white-space: nowrap;">PLT-00124-1</td>
                    <td style="white-space: nowrap;">Winter 2026</td>
                    <td style="white-space: nowrap;">15 Jul 2026</td>
                    <td>Flowering (5 of 7)</td>
                    <td><span class="badge-growing">Growing</span></td>
                  </tr>
                  <tr (click)="openCropDetail('Carrot · CR-2026-0015', 'Ramesh Kumar Farm · Coonoor, plot 2')" style="cursor: pointer;">
                    <td style="color: #6B7280; font-weight: 600;">2</td>
                    <td style="font-weight: 600;">Carrot</td>
                    <td style="white-space: nowrap;">CR-2026-0015</td>
                    <td style="white-space: nowrap;">PLT-00124-2</td>
                    <td style="white-space: nowrap;">Winter 2026</td>
                    <td style="white-space: nowrap;">2 Jul 2026</td>
                    <td>Vegetative growth (4 of 7)</td>
                    <td><span class="badge-growing">Growing</span></td>
                  </tr>
                  <tr (click)="openCropDetail('Cabbage · CR-2026-0014', 'Ramesh Kumar Farm · Coonoor, plot 3')" style="cursor: pointer;">
                    <td style="color: #6B7280; font-weight: 600;">3</td>
                    <td style="font-weight: 600;">Cabbage</td>
                    <td style="white-space: nowrap;">CR-2026-0014</td>
                    <td style="white-space: nowrap;">PLT-00124-3</td>
                    <td style="white-space: nowrap;">Winter 2026</td>
                    <td style="white-space: nowrap;">28 Jun 2026</td>
                    <td>Flowering (5 of 7)</td>
                    <td><span class="badge-growing">Growing</span></td>
                  </tr>
                  <tr (click)="openCropDetail('Potato · CR-2026-0013', 'Ramesh Kumar Farm · Coonoor, plot 4')" style="cursor: pointer;">
                    <td style="color: #6B7280; font-weight: 600;">4</td>
                    <td style="font-weight: 600;">Potato</td>
                    <td style="white-space: nowrap;">CR-2026-0013</td>
                    <td style="white-space: nowrap;">PLT-00124-4</td>
                    <td style="white-space: nowrap;">Winter 2026</td>
                    <td style="white-space: nowrap;">20 Jun 2026</td>
                    <td>Crop development (6 of 7)</td>
                    <td><span class="badge-growing">Growing</span></td>
                  </tr>
                  <tr (click)="openCropDetail('Beans · CR-2026-0012', 'Ramesh Kumar Farm · Coonoor, plot 2')" style="cursor: pointer;">
                    <td style="color: #6B7280; font-weight: 600;">5</td>
                    <td style="font-weight: 600;">Beans</td>
                    <td style="white-space: nowrap;">CR-2026-0012</td>
                    <td style="white-space: nowrap;">PLT-00124-2</td>
                    <td style="white-space: nowrap;">Summer 2026</td>
                    <td style="white-space: nowrap;">10 Apr 2026</td>
                    <td>Harvest (7 of 7)</td>
                    <td><span class="badge-harvested-blue">Harvested</span></td>
                  </tr>
                  <tr (click)="openCropDetail('Lettuce · CR-2025-0009', 'Ramesh Kumar Farm · Coonoor, plot 5')" style="cursor: pointer;">
                    <td style="color: #6B7280; font-weight: 600;">6</td>
                    <td style="font-weight: 600;">Lettuce</td>
                    <td style="white-space: nowrap;">CR-2025-0009</td>
                    <td style="white-space: nowrap;">PLT-00124-5</td>
                    <td style="white-space: nowrap;">Summer 2025</td>
                    <td style="white-space: nowrap;">18 Feb 2025</td>
                    <td>Harvest (7 of 7)</td>
                    <td><span class="badge-harvested-blue">Harvested</span></td>
                  </tr>
                  <tr (click)="openCropDetail('Brinjal · CR-2025-0008', 'Ramesh Kumar Farm · Coonoor, plot 6')" style="cursor: pointer;">
                    <td style="color: #6B7280; font-weight: 600;">7</td>
                    <td style="font-weight: 600;">Brinjal</td>
                    <td style="white-space: nowrap;">CR-2025-0008</td>
                    <td style="white-space: nowrap;">PLT-00124-6</td>
                    <td style="white-space: nowrap;">Summer 2025</td>
                    <td style="white-space: nowrap;">12 Feb 2025</td>
                    <td>Harvest (7 of 7)</td>
                    <td><span class="badge-harvested-blue">Harvested</span></td>
                  </tr>
                  <tr (click)="openCropDetail('Tomato · CR-2025-0001', 'Ramesh Kumar Farm · Coonoor, plot 1')" style="cursor: pointer;">
                    <td style="color: #6B7280; font-weight: 600;">8</td>
                    <td style="font-weight: 600;">Tomato</td>
                    <td style="white-space: nowrap;">CR-2025-0001</td>
                    <td style="white-space: nowrap;">PLT-00124-1</td>
                    <td style="white-space: nowrap;">Winter 2025</td>
                    <td style="white-space: nowrap;">5 Mar 2025</td>
                    <td>Harvest (7 of 7)</td>
                    <td><span class="badge-harvested-blue">Harvested</span></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <!-- Right Column: Related activities + Linked inputs & soil records -->
          <div style="display: flex; flex-direction: column; gap: 16px;">
            <!-- Top: Related activities -->
            <div>
              <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px;">
                <h3 style="font-size: 14px; font-weight: 800; color: var(--tohfa-brown, #8A4E15); margin: 0; display: flex; align-items: center; gap: 8px;">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <rect width="18" height="18" x="3" y="4" rx="2" ry="2"></rect>
                    <line x1="16" x2="16" y1="2" y2="6"></line>
                    <line x1="8" x2="8" y1="2" y2="6"></line>
                    <line x1="3" x2="21" y1="10" y2="10"></line>
                  </svg>
                  <span>Related activities</span>
                </h3>
              </div>
              <div class="table-card" style="margin-bottom: 0;">
                <table class="custom-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Activity</th>
                      <th>Linked record</th>
                      <th>Recorded by</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td style="white-space: nowrap;">3 Jun 2025</td>
                      <td>Harvest recorded</td>
                      <td style="white-space: nowrap;">CR-2025-0001</td>
                      <td>Ramesh Kumar</td>
                      <td><span class="badge-applied">Completed</span></td>
                    </tr>
                    <tr>
                      <td style="white-space: nowrap;">16 May 2025</td>
                      <td>Growth stage update</td>
                      <td style="white-space: nowrap;">CR-2025-0001</td>
                      <td>Ramesh Kumar</td>
                      <td><span class="badge-applied">Completed</span></td>
                    </tr>
                    <tr>
                      <td style="white-space: nowrap;">28 Apr 2025</td>
                      <td>Flowering recorded</td>
                      <td style="white-space: nowrap;">CR-2025-0001</td>
                      <td>Ramesh Kumar</td>
                      <td><span class="badge-applied">Completed</span></td>
                    </tr>
                    <tr>
                      <td style="white-space: nowrap;">10 Apr 2025</td>
                      <td>Vegetative growth</td>
                      <td style="white-space: nowrap;">CR-2025-0001</td>
                      <td>Ramesh Kumar</td>
                      <td><span class="badge-applied">Completed</span></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <!-- Bottom: Linked inputs & soil records -->
            <div>
              <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px;">
                <h3 style="font-size: 14px; font-weight: 800; color: var(--tohfa-brown, #8A4E15); margin: 0; display: flex; align-items: center; gap: 8px;">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
                    <path d="M9 12l2 2 4-4"></path>
                  </svg>
                  <span>Linked inputs & soil records</span>
                </h3>
              </div>
              <div class="table-card" style="margin-bottom: 0;">
                <table class="custom-table">
                  <thead>
                    <tr>
                      <th>Soil test ID</th>
                      <th>Latest test date</th>
                      <th>Input record</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td style="white-space: nowrap;">ST-2025-0142</td>
                      <td style="white-space: nowrap;">12 Feb 2025</td>
                      <td>INP-2025-0067 (Compost, 2,000 kg)</td>
                      <td>
                        <a (click)="openFarmerProfile('soil')" style="color: var(--tohfa-amber, #E48932); font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; white-space: nowrap;">
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                            <circle cx="12" cy="12" r="3"></circle>
                          </svg>
                          <span>View</span>
                        </a>
                      </td>
                    </tr>
                    <tr>
                      <td style="white-space: nowrap;">ST-2024-0098</td>
                      <td style="white-space: nowrap;">20 Dec 2024</td>
                      <td>INP-2025-0029 (Rock Phosphate, 250 kg)</td>
                      <td>
                        <a (click)="openFarmerProfile('soil')" style="color: var(--tohfa-amber, #E48932); font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; white-space: nowrap;">
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                            <circle cx="12" cy="12" r="3"></circle>
                          </svg>
                          <span>View</span>
                        </a>
                      </td>
                    </tr>
                    <tr>
                      <td style="white-space: nowrap;">ST-2024-0075</td>
                      <td style="white-space: nowrap;">05 Nov 2024</td>
                      <td>INP-2024-0198 (Green Manure, 25 kg)</td>
                      <td>
                        <a (click)="openFarmerProfile('soil')" style="color: var(--tohfa-amber, #E48932); font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; white-space: nowrap;">
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                            <circle cx="12" cy="12" r="3"></circle>
                          </svg>
                          <span>View</span>
                        </a>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>
    </ng-container>

    <!-- ========================================================================= -->
    <!-- SCREEN 4: HARVEST FORECAST & INSIGHTS                                     -->
    <!-- ========================================================================= -->
    <ng-container *ngIf="currentView() === 'forecast_insights'">
      <!-- Header + Segmented Tabs -->
      <div class="forecast-header-bar">
        <div class="forecast-title-line">
          <button type="button" class="forecast-back-square" aria-label="Back to Produce & Crops" (click)="setProduceView('calendar')">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="19" y1="12" x2="5" y2="12"></line>
              <polyline points="12 19 5 12 12 5"></polyline>
            </svg>
          </button>
          <span class="forecast-title-icon">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="20" x2="18" y2="10"></line>
              <line x1="12" y1="20" x2="12" y2="4"></line>
              <line x1="6" y1="20" x2="6" y2="14"></line>
            </svg>
          </span>
          <h1 class="page-title" style="margin: 0;">Harvest Forecast & Insights</h1>
        </div>

        <div class="segmented-forecast-tabs" role="tablist" aria-label="Harvest forecast views">
          <button
            type="button"
            class="seg-forecast-btn"
            [class.active]="forecastSubTab() === 'forecast'"
            (click)="forecastSubTab.set('forecast')"
          >
            Forecast
          </button>
          <button
            type="button"
            class="seg-forecast-btn"
            [class.active]="forecastSubTab() === 'insights'"
            (click)="forecastSubTab.set('insights')"
          >
            Insights
          </button>
        </div>
      </div>

      <!-- SUB-TAB 1: FORECAST TABLE -->
      <div *ngIf="forecastSubTab() === 'forecast'">
        <!-- Inline Filter Row -->
        <div class="forecast-filter-bar">
          <div class="forecast-search-box">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
            </svg>
            <input
              type="text"
              placeholder="Search common or scientific name"
              [ngModel]="forecastSearchQuery()"
              (ngModelChange)="forecastSearchQuery.set($event)"
            />
            <button
              *ngIf="forecastSearchQuery().trim().length > 0"
              type="button"
              (click)="forecastSearchQuery.set('')"
              aria-label="Clear search"
              style="border: none; background: transparent; color: #9CA3AF; cursor: pointer; font-size: 14px; line-height: 1; padding: 0 2px;"
            >
              ×
            </button>
          </div>

          <button
            type="button"
            class="forecast-filter-toggle"
            aria-label="Toggle filters"
            [class.active]="forecastFiltersExpanded() || forecastZoneFilter() !== 'All' || forecastOnlyWithQuantity()"
            (click)="forecastFiltersExpanded.set(!forecastFiltersExpanded())"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="4" y1="21" x2="4" y2="14"></line>
              <line x1="4" y1="10" x2="4" y2="3"></line>
              <line x1="12" y1="21" x2="12" y2="12"></line>
              <line x1="12" y1="8" x2="12" y2="3"></line>
              <line x1="20" y1="21" x2="20" y2="16"></line>
              <line x1="20" y1="12" x2="20" y2="3"></line>
              <line x1="1" y1="14" x2="7" y2="14"></line>
              <line x1="9" y1="8" x2="15" y2="8"></line>
              <line x1="17" y1="16" x2="23" y2="16"></line>
            </svg>
          </button>

          <div class="time-filter-pills">
            <button
              type="button"
              *ngFor="let tf of ['Next 30 days', 'Next 60 days', 'Next 90 days', 'All']"
              class="time-pill-btn"
              [class.active]="forecastTimeFilter() === tf"
              (click)="forecastTimeFilter.set(tf)"
            >
              {{ tf }}
            </button>
          </div>
        </div>

        <div class="forecast-extra-filters" *ngIf="forecastFiltersExpanded()">
          <div style="display: flex; align-items: center; gap: 14px; flex-wrap: wrap;">
            <label style="display: inline-flex; align-items: center; gap: 8px; font-size: 11px; font-weight: 700; color: var(--tohfa-slate, #5C6B63);">
              <span>Zone:</span>
              <select
                class="forecast-select"
                [ngModel]="forecastZoneFilter()"
                (ngModelChange)="forecastZoneFilter.set($event)"
              >
                <option value="All">All Zones</option>
                <option value="Coonoor">Coonoor</option>
                <option value="Ooty">Ooty</option>
                <option value="Kotagiri">Kotagiri</option>
                <option value="Gudalur">Gudalur</option>
              </select>
            </label>

            <label style="display: inline-flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 600; color: var(--tohfa-ink, #1D2420); cursor: pointer;">
              <input
                type="checkbox"
                [ngModel]="forecastOnlyWithQuantity()"
                (ngModelChange)="forecastOnlyWithQuantity.set($event)"
                style="accent-color: var(--tohfa-amber, #E48932);"
              />
              <span>Only with entered quantity</span>
            </label>
          </div>

          <button
            type="button"
            (click)="resetForecastFilters()"
            style="border: none; background: transparent; color: var(--tohfa-amber, #E48932); font-size: 11px; font-weight: 700; cursor: pointer; padding: 2px 6px;"
          >
            Reset all filters
          </button>
        </div>

        <div class="forecast-meta-strip">
          <span>
            <ng-container *ngIf="forecastTimeFilter() === 'All' && forecastZoneFilter() === 'All' && !forecastOnlyWithQuantity() && !forecastSearchQuery().trim(); else filteredCountLbl">
              43 crop records
            </ng-container>
            <ng-template #filteredCountLbl>{{ filteredForecastRecords().length }} crop records</ng-template>
          </span>
        </div>

        <!-- Forecast Table Card -->
        <div class="table-card">
          <table class="custom-table forecast-table" *ngIf="filteredForecastRecords().length > 0; else emptyForecastState">
            <thead>
              <tr>
                <th style="width: 44px;">#</th>
                <th>Crop & Farmer</th>
                <th>Zone / Plot</th>
                <th>Planting Date</th>
                <th>Current Stage</th>
                <th>Expected Harvest</th>
                <th>Actual Harvest</th>
                <th>Expected Quantity</th>
                <th>Last Updated</th>
                <th>Status / Action</th>
              </tr>
            </thead>
            <tbody>
              <tr
                *ngFor="let row of filteredForecastRecords()"
                (click)="openCropDetail(row.cropFarmer.split(' - ')[0] + ' · CR-2025-0001', row.cropFarmer.split(' - ')[1] + ' Farm · ' + row.zonePlot)"
                style="cursor: pointer;"
              >
                <td style="color: var(--tohfa-muted, #9AA294); font-weight: 500; font-variant-numeric: tabular-nums;">
                  {{ row.id }}
                </td>
                <td>
                  <div class="forecast-crop-main">{{ splitCropFarmer(row.cropFarmer).crop }} · {{ splitCropFarmer(row.cropFarmer).farmer }}</div>
                </td>
                <td style="white-space: nowrap;">{{ row.zonePlot }}</td>
                <td style="white-space: nowrap; font-variant-numeric: tabular-nums;">{{ row.plantingDate }}</td>
                <td style="white-space: nowrap;">{{ row.currentStage }}</td>
                <td>
                  <ng-container *ngIf="row.expectedHarvest === 'Unavailable'; else hasExpectedDate">
                    <span class="forecast-unavail-text">Unavailable.</span>
                  </ng-container>
                  <ng-template #hasExpectedDate>
                    <span style="color: var(--tohfa-ink, #1D2420); white-space: nowrap;">
                      {{ row.expectedHarvest }}
                    </span>
                    <span *ngIf="row.expectedHarvestSub" class="forecast-sub-muted">
                      {{ row.expectedHarvestSub }}
                    </span>
                  </ng-template>
                </td>
                <td>
                  <span style="color: var(--tohfa-ink, #1D2420); white-space: nowrap;">{{ row.actualHarvest }}</span>
                  <span *ngIf="row.actualHarvestSub" class="forecast-sub-muted">
                    {{ row.actualHarvestSub }}
                  </span>
                </td>
                <td>
                  <span style="font-variant-numeric: tabular-nums; white-space: nowrap;">{{ row.expectedQuantity }}</span>
                  <span *ngIf="row.expectedQuantitySub" class="forecast-sub-muted">
                    {{ row.expectedQuantitySub }}
                  </span>
                </td>
                <td style="white-space: nowrap;">{{ row.lastUpdated }}</td>
                <td>
                  <span class="badge-optimal" style="font-size: 10.5px; padding: 4px 12px; border-radius: 999px;">{{ row.status }}</span>
                </td>
              </tr>
            </tbody>
          </table>

          <ng-template #emptyForecastState>
            <div style="padding: 44px 20px; text-align: center;">
              <div style="font-size: 14px; font-weight: 700; color: var(--tohfa-ink, #1D2420); margin-bottom: 6px;">
                No matching harvest forecast records
              </div>
              <div style="font-size: 12px; color: var(--tohfa-slate, #5C6B63); margin-bottom: 14px;">
                Try adjusting your time window, zone filter, or search text.
              </div>
              <button type="button" class="btn-outline" (click)="resetForecastFilters()">Reset Filters</button>
            </div>
          </ng-template>
        </div>
      </div>

      <!-- SUB-TAB 2: INSIGHTS (Screenshots 4 & 5) -->
      <div *ngIf="forecastSubTab() === 'insights'">
        <!-- Top 2-Column Grid -->
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 16px;">
          <!-- Card 1: Recorded yield trend -->
          <div class="content-box" style="margin-bottom: 0;">
            <h3 style="font-size: 13.5px; font-weight: 800; color: var(--tohfa-ink, #1D2420); margin: 0 0 4px 0;">
              Recorded yield trend
            </h3>
            <p style="font-size: 10px; color: var(--tohfa-muted, #9AA294); margin: 0 0 16px 0; line-height: 1.4;">
              Date range 30 May 2025 to 28 Sep 2026 · Unit KG per acre, monthly average · 19 records · Source: recorded harvests and farm area
            </p>

            <div style="display: flex; flex-direction: column; gap: 10px;">
              <div *ngFor="let item of yieldTrends" style="display: flex; align-items: center; gap: 12px;">
                <span style="width: 48px; font-size: 11px; font-weight: 700; color: var(--tohfa-ink, #1D2420);">{{ item.period }}</span>
                <div style="flex: 1; height: 10px; background: #EFECE6; border-radius: 5px; overflow: hidden;">
                  <div [style.width.%]="item.pct" style="height: 100%; background: var(--tohfa-amber, #E48932); border-radius: 5px;"></div>
                </div>
                <span style="width: 70px; text-align: right; font-size: 11px; font-weight: 700; color: var(--tohfa-ink, #1D2420);">
                  {{ item.val }} ({{ item.count }})
                </span>
              </div>
            </div>
          </div>

          <!-- Card 2: Best-performing crops -->
          <div class="content-box" style="margin-bottom: 0;">
            <h3 style="font-size: 13.5px; font-weight: 800; color: var(--tohfa-ink, #1D2420); margin: 0 0 4px 0;">
              Best-performing crops
            </h3>
            <p style="font-size: 10px; color: var(--tohfa-muted, #9AA294); margin: 0 0 14px 0; line-height: 1.4;">
              Date range 30 May 2025 to 28 Sep 2026 · Unit KG per acre, average · 19 records · Source: recorded harvests and farm area
            </p>

            <div style="display: flex; flex-direction: column; gap: 10px;">
              <div *ngFor="let crop of bestPerformingCrops" style="display: flex; align-items: center; gap: 12px;">
                <span style="width: 65px; font-size: 11px; font-weight: 700; color: var(--tohfa-ink, #1D2420);">{{ crop.name }}</span>
                <div style="flex: 1; height: 10px; background: #EFECE6; border-radius: 5px; overflow: hidden;">
                  <div [style.width.%]="crop.pct" style="height: 100%; background: var(--tohfa-amber, #E48932); border-radius: 5px;"></div>
                </div>
                <span style="width: 70px; text-align: right; font-size: 11px; font-weight: 700; color: var(--tohfa-ink, #1D2420);">
                  {{ crop.val }} ({{ crop.count }})
                </span>
              </div>
            </div>
          </div>
        </div>

        <!-- Middle 2-Column Grid -->
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 16px;">
          <!-- Card 3: Seasonal crop patterns -->
          <div class="content-box" style="margin-bottom: 0;">
            <h3 style="font-size: 13.5px; font-weight: 800; color: var(--tohfa-ink, #1D2420); margin: 0 0 4px 0;">
              Seasonal crop patterns
            </h3>
            <p style="font-size: 10px; color: var(--tohfa-muted, #9AA294); margin: 0 0 14px 0;">
              Harvested crops by season · Unit records · 20 records · Source: recorded harvests and farm area
            </p>

            <div style="display: flex; flex-direction: column; gap: 8px;">
              <div
                *ngFor="let item of seasonalPatterns"
                style="display: flex; align-items: center; justify-content: space-between; padding-bottom: 6px; border-bottom: 1px dashed var(--tohfa-border, #E4E0D3); font-size: 11px;"
              >
                <span style="color: var(--tohfa-ink, #1D2420); font-weight: 500;">{{ item.label }}</span>
                <span style="font-weight: 800; color: var(--tohfa-ink, #1D2420);">{{ item.count }}</span>
              </div>
            </div>
          </div>

          <!-- Card 4: Planned versus actual harvest -->
          <div class="content-box" style="margin-bottom: 0;">
            <h3 style="font-size: 13.5px; font-weight: 800; color: var(--tohfa-ink, #1D2420); margin: 0 0 4px 0;">
              Planned versus actual harvest
            </h3>
            <p style="font-size: 10px; color: var(--tohfa-muted, #9AA294); margin: 0 0 14px 0;">
              Expected (calculated or farmer-entered) against the recorded harvest · 18 records · 8 also have an expected quantity
            </p>

            <div style="display: flex; flex-direction: column; gap: 8px;">
              <div
                *ngFor="let item of plannedVsActual"
                style="display: flex; align-items: center; justify-content: space-between; padding-bottom: 6px; border-bottom: 1px dashed var(--tohfa-border, #E4E0D3); font-size: 11px;"
              >
                <span style="color: var(--tohfa-ink, #1D2420); font-weight: 500;">{{ item.cropRecord }}</span>
                <span style="font-weight: 800; color: var(--tohfa-ink, #1D2420);">{{ item.diff }}</span>
              </div>
              <div style="margin-top: 6px; font-size: 10px; color: var(--tohfa-muted, #9AA294); font-style: italic;">
                Showing 8 of 18.
              </div>
            </div>
          </div>
        </div>

        <!-- Bottom Card: Revenue per zone -->
        <div class="content-box" style="margin-bottom: 20px;">
          <h3 style="font-size: 13.5px; font-weight: 800; color: var(--tohfa-ink, #1D2420); margin: 0 0 4px 0;">
            Revenue per zone
          </h3>
          <p style="font-size: 10px; color: var(--tohfa-muted, #9AA294); margin: 0 0 16px 0;">
            Recorded sales revenue by zone · October 2026
          </p>

          <div style="display: flex; flex-direction: column; gap: 12px; margin-bottom: 16px;">
            <div *ngFor="let zone of revenuePerZone" style="display: flex; align-items: center; gap: 14px;">
              <span style="width: 75px; font-size: 11px; font-weight: 700; color: var(--tohfa-ink, #1D2420);">{{ zone.name }}</span>
              <div style="flex: 1; height: 10px; background: #EFECE6; border-radius: 5px; overflow: hidden;">
                <div [style.width.%]="zone.pct" style="height: 100%; background: var(--tohfa-amber, #E48932); border-radius: 5px;"></div>
              </div>
              <span style="width: 80px; text-align: right; font-size: 11.5px; font-weight: 800; color: var(--tohfa-ink, #1D2420);">
                {{ zone.revenue }}
              </span>
            </div>
          </div>

          <div style="background: #FDF3EB; border-radius: 6px; padding: 10px 14px; text-align: center; font-size: 12px; font-weight: 800; color: var(--tohfa-ink, #1D2420);">
            Total revenue ₹6,86,000
          </div>
        </div>

        <!-- Export Action Bar -->
        <div style="display: flex; justify-content: flex-end; margin-bottom: 30px;">
          <button
            type="button"
            class="btn-primary"
            style="display: inline-flex; align-items: center; gap: 8px; padding: 10px 20px; font-size: 12px; font-weight: 700;"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
              <polyline points="7 10 12 15 17 10"></polyline>
              <line x1="12" y1="15" x2="12" y2="3"></line>
            </svg>
            <span>Export Report</span>
          </button>
        </div>
      </div>
    </ng-container>

    <!-- ========================================================================= -->
    <!-- SCREEN 5: CROP DATA (SA-M4-S05 List & Management)                         -->
    <!-- ========================================================================= -->
    <ng-container *ngIf="currentView() === 'crop_data'">
      <div class="page-header" style="margin-bottom: 12px;">
        <div class="page-title-row">
          <button type="button" class="btn-back-link" (click)="setProduceView('calendar')">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <line x1="19" y1="12" x2="5" y2="12"></line>
              <polyline points="12 19 5 12 12 5"></polyline>
            </svg>
            <span>Back to Produce & Crops</span>
          </button>
          <h1 class="page-title" style="font-size: 20px;">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="14" r="7"></circle>
              <path d="M12 7c0-2 1.5-3.5 3.5-3.5"></path>
              <path d="M9.5 6.5c1.5 1 3.5 1 5 0"></path>
            </svg>
            <span>Crop Data</span>
          </h1>
        </div>
      </div>

      <!-- Sub-header row with Section Title on left and Primary CTA on right -->
      <div class="crop-data-subrow">
        <h2 style="font-size: 14.5px; font-weight: 800; color: var(--tohfa-ink, #1D2420); margin: 0;">
          <span *ngIf="cropDataTab() === 'crop_types'">Crop Types</span>
          <span *ngIf="cropDataTab() === 'diary_activity'">Diary Activity Types</span>
          <span *ngIf="cropDataTab() === 'platform_events'">Platform Events</span>
        </h2>

        <button
          *ngIf="cropDataTab() === 'crop_types'"
          type="button"
          class="btn-primary"
          (click)="openAddCropModal()"
          style="display: inline-flex; align-items: center; gap: 6px; padding: 9px 18px; font-size: 12px; font-weight: 700; border-radius: 9px;"
        >
          <span>+ Add Crop</span>
        </button>
        <button
          *ngIf="cropDataTab() === 'diary_activity'"
          type="button"
          class="btn-primary"
          (click)="openAddDiaryActivity()"
          style="display: inline-flex; align-items: center; gap: 6px; padding: 9px 18px; font-size: 12px; font-weight: 700; border-radius: 9px;"
        >
          <span>+ Add Activity Category</span>
        </button>
        <button
          *ngIf="cropDataTab() === 'platform_events'"
          type="button"
          class="btn-primary"
          (click)="openCreateEvent()"
          style="display: inline-flex; align-items: center; gap: 6px; padding: 9px 18px; font-size: 12px; font-weight: 700; border-radius: 9px;"
        >
          <span>+ Create Event</span>
        </button>
      </div>

      <!-- 4 Summary Metric Cards (matching .stat-grid / .stat-card component) -->
      <div *ngIf="cropDataTab() === 'crop_types'" class="stat-grid" style="margin-bottom: 18px;">
        <div class="stat-card">
          <div class="stat-icon-wrap">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
              <polyline points="2 17 12 22 22 17"></polyline>
              <polyline points="2 12 12 17 22 12"></polyline>
            </svg>
          </div>
          <div class="stat-content">
            <span class="stat-label">Total</span>
            <span class="stat-val">{{ cropTypesList.length }}</span>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon-wrap">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"></path>
              <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"></path>
            </svg>
          </div>
          <div class="stat-content">
            <span class="stat-label">Active</span>
            <span class="stat-val">{{ activeCropCount() }}</span>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon-wrap">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="8" y1="12" x2="16" y2="12"></line>
            </svg>
          </div>
          <div class="stat-content">
            <span class="stat-label">Inactive</span>
            <span class="stat-val">{{ inactiveCropCount() }}</span>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon-wrap">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
              <line x1="16" y1="2" x2="16" y2="6"></line>
              <line x1="8" y1="2" x2="8" y2="6"></line>
              <line x1="3" y1="10" x2="21" y2="10"></line>
            </svg>
          </div>
          <div class="stat-content">
            <span class="stat-label">Recently Added (7D)</span>
            <span class="stat-val">3</span>
          </div>
        </div>
      </div>

      <div *ngIf="cropDataTab() === 'diary_activity'" class="stat-grid" style="margin-bottom: 18px;">
        <div class="stat-card">
          <div class="stat-icon-wrap">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
              <polyline points="2 17 12 22 22 17"></polyline>
              <polyline points="2 12 12 17 22 12"></polyline>
            </svg>
          </div>
          <div class="stat-content">
            <span class="stat-label">Total Activity Types</span>
            <span class="stat-val">{{ diaryActivities.length }}</span>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon-wrap">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"></path>
              <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"></path>
            </svg>
          </div>
          <div class="stat-content">
            <span class="stat-label">Active Categories</span>
            <span class="stat-val">{{ activeDiaryCount() }}</span>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon-wrap">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="8" y1="6" x2="21" y2="6"></line>
              <line x1="8" y1="12" x2="21" y2="12"></line>
              <line x1="8" y1="18" x2="21" y2="18"></line>
              <line x1="3" y1="6" x2="3.01" y2="6"></line>
              <line x1="3" y1="12" x2="3.01" y2="12"></line>
              <line x1="3" y1="18" x2="3.01" y2="18"></line>
            </svg>
          </div>
          <div class="stat-content">
            <span class="stat-label">Total Sub-Activities</span>
            <span class="stat-val">{{ totalSubActivitiesCount() }}</span>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon-wrap">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
              <line x1="16" y1="2" x2="16" y2="6"></line>
              <line x1="8" y1="2" x2="8" y2="6"></line>
              <line x1="3" y1="10" x2="21" y2="10"></line>
            </svg>
          </div>
          <div class="stat-content">
            <span class="stat-label">Retired Activities</span>
            <span class="stat-val">{{ retiredDiaryCount() }}</span>
          </div>
        </div>
      </div>

      <div *ngIf="cropDataTab() === 'platform_events'" class="stat-grid" style="margin-bottom: 18px;">
        <div class="stat-card">
          <div class="stat-icon-wrap">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
              <polyline points="2 17 12 22 22 17"></polyline>
              <polyline points="2 12 12 17 22 12"></polyline>
            </svg>
          </div>
          <div class="stat-content">
            <span class="stat-label">Total Events</span>
            <span class="stat-val">{{ platformEvents.length }}</span>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon-wrap">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
              <line x1="16" y1="2" x2="16" y2="6"></line>
              <line x1="8" y1="2" x2="8" y2="6"></line>
              <line x1="3" y1="10" x2="21" y2="10"></line>
            </svg>
          </div>
          <div class="stat-content">
            <span class="stat-label">Upcoming Events</span>
            <span class="stat-val">{{ upcomingEventsCount() }}</span>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon-wrap">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"></path>
              <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"></path>
            </svg>
          </div>
          <div class="stat-content">
            <span class="stat-label">Published Events</span>
            <span class="stat-val">{{ publishedEventsCount() }}</span>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon-wrap">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
              <polyline points="14 2 14 8 20 8"></polyline>
            </svg>
          </div>
          <div class="stat-content">
            <span class="stat-label">Draft Events</span>
            <span class="stat-val">{{ draftEventsCount() }}</span>
          </div>
        </div>
      </div>

      <!-- Segmented Main Tabs matching screenshots: individual white pill buttons -->
      <div class="crop-tab-bar" style="margin-bottom: 16px;">
        <button
          type="button"
          class="tab-btn"
          [class.active]="cropDataTab() === 'crop_types'"
          (click)="cropDataTab.set('crop_types'); searchQuery = ''"
        >
          Crop Types
        </button>
        <button
          type="button"
          class="tab-btn"
          [class.active]="cropDataTab() === 'diary_activity'"
          (click)="cropDataTab.set('diary_activity'); searchQuery = ''"
        >
          Diary Activity
        </button>
        <button
          type="button"
          class="tab-btn"
          [class.active]="cropDataTab() === 'platform_events'"
          (click)="cropDataTab.set('platform_events'); searchQuery = ''"
        >
          Platform Events
        </button>
      </div>

      <!-- TAB 1: CROP TYPES TABLE -->
      <div *ngIf="cropDataTab() === 'crop_types'">
        <div class="forecast-filter-bar" style="gap: 12px; flex-wrap: wrap;">
          <div class="crop-cat-filter-pills">
            <button
              type="button"
              *ngFor="let cat of ['All', 'Vegetable', 'Fruit', 'Spice']"
              class="crop-cat-pill-btn"
              style="padding: 8px 18px; border-radius: 9px;"
              [class.active]="cropCategoryFilter() === cat"
              (click)="cropCategoryFilter.set(cat)"
            >
              {{ cat }}
            </button>
          </div>
          <div class="crop-data-search-full" style="width: 320px; margin-bottom: 0; padding: 8px 14px;">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#9AA294" stroke-width="2">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
            </svg>
            <input
              type="text"
              placeholder="Search..."
              [(ngModel)]="searchQuery"
              class="search-input"
            />
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#E48932" stroke-width="2" style="flex-shrink: 0;">
              <line x1="4" y1="21" x2="4" y2="14"></line>
              <line x1="4" y1="10" x2="4" y2="3"></line>
              <line x1="12" y1="21" x2="12" y2="12"></line>
              <line x1="12" y1="8" x2="12" y2="3"></line>
              <line x1="20" y1="21" x2="20" y2="16"></line>
              <line x1="20" y1="12" x2="20" y2="3"></line>
            </svg>
          </div>
        </div>

        <div style="font-size: 11.5px; color: var(--tohfa-ink, #1D2420); font-weight: 700; margin-bottom: 10px;">
          {{ filteredCropTypes().length }} Types
        </div>

        <div class="table-card" style="margin-bottom: 8px;">
          <table class="custom-table">
            <thead>
              <tr style="background: #FDF3EB;">
                <th style="width: 40px;">#</th>
                <th>Crop ID</th>
                <th>Crop Name</th>
                <th>Category</th>
                <th>Status</th>
                <th>Created By</th>
                <th>Last Updated</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngFor="let crop of filteredCropTypes()">
                <td style="color: var(--tohfa-slate, #5C6B63);">{{ crop.id }}</td>
                <td style="font-weight: 700; color: var(--tohfa-slate, #5C6B63);">{{ crop.cropId }}</td>
                <td>
                  <span style="font-weight: 800; color: var(--tohfa-ink, #1D2420); display: block;">{{ crop.name }}</span>
                  <span style="font-size: 10px; color: var(--tohfa-muted, #9AA294);">{{ crop.localName }} · {{ crop.category }}</span>
                </td>
                <td>{{ crop.category }}</td>
                <td>
                  <span
                    [class.badge-optimal]="crop.status === 'Active'"
                    [class.badge-applied]="crop.status === 'Inactive'"
                    style="font-size: 10px; padding: 3px 9px; border-radius: 6px;"
                  >
                    {{ crop.status }}
                  </span>
                </td>
                <td style="color: var(--tohfa-slate, #5C6B63); font-size: 11px;">{{ crop.createdBy }}</td>
                <td style="color: var(--tohfa-slate, #5C6B63); font-size: 11px;">{{ crop.lastUpdated }}</td>
                <td>
                  <div style="display: flex; align-items: center; gap: 10px;">
                    <button type="button" class="action-link-btn view" (click)="openCropTypeDetail(crop)">View</button>
                    <button type="button" class="action-link-btn edit" (click)="openEditCropModal(crop)">Edit</button>
                    <button
                      type="button"
                      class="action-link-btn"
                      [class.deactivate]="crop.status === 'Active'"
                      [class.activate]="crop.status === 'Inactive'"
                      (click)="openToggleCropModal(crop)"
                    >
                      {{ crop.status === 'Active' ? 'Deactivate' : 'Activate' }}
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- TAB 2: DIARY ACTIVITY TABLE -->
      <div *ngIf="cropDataTab() === 'diary_activity'">
        <div class="crop-data-search-full">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#9AA294" stroke-width="2">
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
          <input
            type="text"
            placeholder="Search activity code or category..."
            [(ngModel)]="searchQuery"
            class="search-input"
          />
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#E48932" stroke-width="2" style="flex-shrink: 0;">
            <line x1="4" y1="21" x2="4" y2="14"></line>
            <line x1="4" y1="10" x2="4" y2="3"></line>
            <line x1="12" y1="21" x2="12" y2="12"></line>
            <line x1="12" y1="8" x2="12" y2="3"></line>
            <line x1="20" y1="21" x2="20" y2="16"></line>
            <line x1="20" y1="12" x2="20" y2="3"></line>
          </svg>
        </div>

        <div style="font-size: 11.5px; color: var(--tohfa-ink, #1D2420); font-weight: 700; margin-bottom: 10px;">
          {{ filteredDiaryActivities().length }} Types
        </div>

        <div class="table-card" style="margin-bottom: 8px;">
          <table class="custom-table">
            <thead>
              <tr style="background: #FDF3EB;">
                <th style="width: 40px;">#</th>
                <th>Activity Code</th>
                <th>Category Name</th>
                <th>Sub-Activity Count</th>
                <th>Description</th>
                <th>Status</th>
                <th>Created By</th>
                <th>Last Updated</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngFor="let item of filteredDiaryActivities()">
                <td>{{ item.id }}</td>
                <td style="font-weight: 700; color: var(--tohfa-ink, #1D2420);">{{ item.activityCode }}</td>
                <td style="font-weight: 700; color: var(--tohfa-amber, #E48932);">{{ item.categoryName }}</td>
                <td>{{ item.subActivityCount }}</td>
                <td style="color: var(--tohfa-muted, #9AA294);">{{ item.description }}</td>
                <td>
                  <span
                    [class.badge-optimal]="item.status === 'Active'"
                    [class.badge-applied]="item.status !== 'Active'"
                    style="font-size: 10px; padding: 3px 9px; border-radius: 6px;"
                  >
                    {{ item.status }}
                  </span>
                </td>
                <td style="font-size: 11px; color: var(--tohfa-slate, #5C6B63);">{{ item.createdBy }}</td>
                <td style="font-size: 11px; color: var(--tohfa-slate, #5C6B63);">{{ item.lastUpdated }}</td>
                <td>
                  <div style="display: flex; align-items: center; gap: 10px;">
                    <button type="button" class="action-link-btn view" (click)="openViewDiaryActivity(item)">View</button>
                    <button type="button" class="action-link-btn edit" (click)="openEditDiaryActivity(item)">Edit</button>
                    <button
                      type="button"
                      class="action-link-btn"
                      [class.deactivate]="item.status === 'Active'"
                      [class.activate]="item.status !== 'Active'"
                      (click)="toggleDiaryActivityStatus(item)"
                    >
                      {{ item.status === 'Active' ? 'Retire' : 'Activate' }}
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- TAB 3: PLATFORM EVENTS TABLE -->
      <div *ngIf="cropDataTab() === 'platform_events'">
        <div class="crop-data-search-full">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#9AA294" stroke-width="2">
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
          <input
            type="text"
            placeholder="Search event title, event ID or type..."
            [(ngModel)]="searchQuery"
            class="search-input"
          />
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#E48932" stroke-width="2" style="flex-shrink: 0;">
            <line x1="4" y1="21" x2="4" y2="14"></line>
            <line x1="4" y1="10" x2="4" y2="3"></line>
            <line x1="12" y1="21" x2="12" y2="12"></line>
            <line x1="12" y1="8" x2="12" y2="3"></line>
            <line x1="20" y1="21" x2="20" y2="16"></line>
            <line x1="20" y1="12" x2="20" y2="3"></line>
          </svg>
        </div>

        <div style="font-size: 11.5px; color: var(--tohfa-ink, #1D2420); font-weight: 700; margin-bottom: 10px;">
          {{ filteredPlatformEvents().length }} Types
        </div>

        <div class="table-card" style="margin-bottom: 8px;">
          <table class="custom-table">
            <thead>
              <tr style="background: #FDF3EB;">
                <th style="width: 40px;">#</th>
                <th>Event ID</th>
                <th>Event Title</th>
                <th>Event Type</th>
                <th>Start</th>
                <th>End</th>
                <th>Target Audience</th>
                <th>Status</th>
                <th>Created By</th>
                <th>Last Updated</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngFor="let ev of filteredPlatformEvents()">
                <td>{{ ev.id }}</td>
                <td style="font-weight: 700; color: var(--tohfa-slate, #5C6B63); white-space: nowrap;">{{ ev.eventId }}</td>
                <td style="font-weight: 700; color: var(--tohfa-ink, #1D2420);">{{ ev.eventTitle }}</td>
                <td>{{ ev.eventType }}</td>
                <td style="font-size: 11px; white-space: nowrap;">{{ ev.start }}</td>
                <td style="font-size: 11px; white-space: nowrap;">{{ ev.end }}</td>
                <td style="font-size: 11px; color: var(--tohfa-slate, #5C6B63);">{{ ev.targetAudience }}</td>
                <td>
                  <span
                    [class.badge-harvest]="ev.status === 'Draft'"
                    [class.badge-optimal]="ev.status === 'Published'"
                    [class.badge-planned]="ev.status === 'Upcoming'"
                    style="font-size: 10px; padding: 3px 9px; border-radius: 6px; white-space: nowrap;"
                  >
                    {{ ev.status }}
                  </span>
                </td>
                <td style="font-size: 11px; color: var(--tohfa-slate, #5C6B63); white-space: nowrap;">{{ ev.createdBy }}</td>
                <td style="font-size: 11px; color: var(--tohfa-slate, #5C6B63); white-space: nowrap;">{{ ev.lastUpdated }}</td>
                <td>
                  <div style="display: flex; align-items: center; gap: 10px;">
                    <button type="button" class="action-link-btn view" (click)="openViewPlatformEvent(ev)">View</button>
                    <button type="button" class="action-link-btn edit" (click)="editPlatformEvent(ev, 'crop_data')">Edit</button>
                    <button type="button" class="action-link-btn deactivate" (click)="removePlatformEvent(ev)">Remove</button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </ng-container>

    <!-- ========================================================================= -->
    <!-- SCREEN 5B: CROP TYPE DETAILS (SA-M4-S05 Tomato – Crop Details)            -->
    <!-- ========================================================================= -->
    <ng-container *ngIf="currentView() === 'crop_type_detail'">
      @if (viewingCrop(); as cropInfo) {
        <div class="page-title-row" style="margin-bottom: 12px;">
          <button
            type="button"
            class="btn-back-link"
            (click)="cropDataTab.set('crop_types'); setProduceView('crop_data', { subtab: 'crop_types' })"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <line x1="19" y1="12" x2="5" y2="12"></line>
              <polyline points="12 19 5 12 12 5"></polyline>
            </svg>
            <span>Back to Crop Data</span>
          </button>
        </div>

        <div class="crop-type-hero">
          <div style="display: flex; align-items: center; gap: 14px;">
            <div class="crop-type-badge-box">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"></path>
                <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"></path>
              </svg>
            </div>
            <div>
              <h1 class="page-title" style="font-size: 20px;">{{ cropInfo.name }} – Crop Details</h1>
              <p class="page-subtitle">View crop classification, growing requirements, harvest information and linked farm records.</p>
            </div>
          </div>

          <div class="crop-type-actions">
            <span
              [class.badge-optimal]="cropInfo.status === 'Active'"
              [class.badge-applied]="cropInfo.status !== 'Active'"
              style="font-size: 11px; padding: 5px 12px; border-radius: 999px;"
            >
              {{ cropInfo.status }}
            </span>
            <button type="button" class="crop-type-edit-btn" (click)="openEditCropModal(cropInfo, 'crop_type_detail')">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                <path d="M12 20h9"></path>
                <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"></path>
              </svg>
              <span>Edit Crop</span>
            </button>
          </div>
        </div>

        <!-- Overview Cards (displayed directly without tabs) -->
        <!-- Row 1 -->
        <div style="display: grid; grid-template-columns: 1.35fr 1fr; gap: 18px; margin-bottom: 18px; align-items: stretch;">
            <div class="tohfa-section-card">
              <div class="tohfa-section-card-head">
                <h3 class="tohfa-section-card-title">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M12 2L2 7l10 5 10-5-10-5z"></path>
                    <path d="M2 17l10 5 10-5"></path>
                    <path d="M2 12l10 5 10-5"></path>
                  </svg>
                  <span>Basic Crop Information</span>
                </h3>
              </div>
              <div class="tohfa-section-card-body">
                <div class="basic-info-split">
                  <div class="kv-list">
                    <div class="kv-row">
                      <span class="kv-lbl">Crop Name</span>
                      <span class="kv-val">{{ cropInfo.name }}</span>
                    </div>
                    <div class="kv-row">
                      <span class="kv-lbl">Crop Code</span>
                      <span class="kv-val">{{ getResolvedCropMeta(cropInfo).cropCode }}</span>
                    </div>
                    <div class="kv-row">
                      <span class="kv-lbl">Crop Category</span>
                      <span class="kv-val">{{ cropInfo.category }}</span>
                    </div>
                    <div class="kv-row">
                      <span class="kv-lbl">Local / Alternative Name</span>
                      <span class="kv-val">{{ cropInfo.localName }}</span>
                    </div>
                    <div class="kv-row" style="align-items: flex-start;">
                      <span class="kv-lbl">Crop Description</span>
                      <span class="kv-val" style="max-width: 240px; font-weight: 600; line-height: 1.45;">
                        {{ getResolvedCropMeta(cropInfo).description }}
                      </span>
                    </div>
                    <div class="kv-row">
                      <span class="kv-lbl">Record Status</span>
                      <span
                        [class.badge-optimal]="cropInfo.status === 'Active'"
                        [class.badge-applied]="cropInfo.status !== 'Active'"
                      >
                        {{ cropInfo.status }}
                      </span>
                    </div>
                  </div>

                  <label class="photo-drop-box">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#9AA294" stroke-width="1.8">
                      <rect width="18" height="18" x="3" y="3" rx="2" ry="2"></rect>
                      <circle cx="9" cy="9" r="2"></circle>
                      <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"></path>
                    </svg>
                    <span>{{ cropInfo.name }} photo</span>
                    <span style="font-size: 10px; font-weight: 500; text-decoration: underline;">or browse files</span>
                    <input type="file" style="display: none;" accept="image/*" />
                  </label>
                </div>
              </div>
            </div>

            <div class="tohfa-section-card">
              <div class="tohfa-section-card-head">
                <h3 class="tohfa-section-card-title">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"></path>
                  </svg>
                  <span>Botanical & Classification</span>
                </h3>
              </div>
              <div class="tohfa-section-card-body">
                <div class="kv-list">
                  <div class="kv-row">
                    <span class="kv-lbl">Scientific Name</span>
                    <span class="kv-val" style="font-style: italic;">{{ getResolvedCropMeta(cropInfo).scientificName }}</span>
                  </div>
                  <div class="kv-row">
                    <span class="kv-lbl">Crop Family</span>
                    <span class="kv-val">{{ getResolvedCropMeta(cropInfo).cropFamily }}</span>
                  </div>
                  <div class="kv-row">
                    <span class="kv-lbl">Crop Type / Classification</span>
                    <span class="kv-val">{{ getResolvedCropMeta(cropInfo).classification }}</span>
                  </div>
                  <div class="kv-row">
                    <span class="kv-lbl">Species / Variety</span>
                    <span class="kv-val">{{ getResolvedCropMeta(cropInfo).variety }}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Row 2 -->
          <div style="display: grid; grid-template-columns: 1.35fr 1fr; gap: 18px; margin-bottom: 18px; align-items: stretch;">
            <div class="tohfa-section-card">
              <div class="tohfa-section-card-head">
                <h3 class="tohfa-section-card-title">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M7 20h10"></path>
                    <path d="M10 20c5.5-2.5.8-6.4 3-10"></path>
                    <path d="M9.5 9.4c1.1.8 1.8 2.2 2.3 3.7-2 .4-3.5.4-4.8-.3"></path>
                  </svg>
                  <span>Growing Information</span>
                </h3>
              </div>
              <div class="tohfa-section-card-body">
                <div class="kv-list">
                  <div class="kv-row">
                    <span class="kv-lbl">Suitable Season</span>
                    <span class="kv-val">{{ getResolvedCropMeta(cropInfo).suitableSeason }}</span>
                  </div>
                  <div class="kv-row">
                    <span class="kv-lbl">Suitable Zone</span>
                    <span class="kv-val">{{ getResolvedCropMeta(cropInfo).suitableZone }}</span>
                  </div>
                  <div class="kv-row">
                    <span class="kv-lbl">Suitable Soil</span>
                    <span class="kv-val">{{ getResolvedCropMeta(cropInfo).suitableSoil }}</span>
                  </div>
                  <div class="kv-row">
                    <span class="kv-lbl">Examination Harvest Days</span>
                    <span class="kv-val">{{ getResolvedCropMeta(cropInfo).harvestDays }}</span>
                  </div>
                  <div class="kv-row">
                    <span class="kv-lbl">Grades Supported</span>
                    <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                      <span class="grade-chip-pill" *ngFor="let g of getResolvedCropMeta(cropInfo).gradesSupported">{{ g }}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div class="tohfa-section-card">
              <div class="tohfa-section-card-head">
                <h3 class="tohfa-section-card-title">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
                    <polyline points="2 17 12 22 22 17"></polyline>
                  </svg>
                  <span>Growth Stages</span>
                </h3>
                <span class="stage-duration-pill">Total Duration: {{ getResolvedCropMeta(cropInfo).totalStageDays }} days</span>
              </div>
              <div class="tohfa-section-card-body">
                <p style="font-size: 11px; color: var(--tohfa-slate, #5C6B63); margin: 0;">Typical days spent in each of the 7 stages.</p>
                <div class="stage-mini-grid">
                  <div class="stage-mini-item" *ngFor="let st of getResolvedCropMeta(cropInfo).stageList">
                    <div class="stage-mini-circle">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <circle cx="12" cy="12" r="9"></circle>
                        <path d="M12 8v4l2.5 1.5"></path>
                      </svg>
                    </div>
                    <span class="stage-mini-name">{{ st.name }}</span>
                    <span class="stage-mini-days">{{ st.days }}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Row 3 -->
          <div style="display: grid; grid-template-columns: 1.35fr 1fr; gap: 18px; align-items: stretch;">
            <div class="tohfa-section-card">
              <div class="tohfa-section-card-head">
                <h3 class="tohfa-section-card-title">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path>
                    <circle cx="9" cy="7" r="4"></circle>
                  </svg>
                  <span>Linked Plant Records</span>
                </h3>
              </div>
              <div class="tohfa-section-card-body" style="padding: 14px 18px;">
                <table class="custom-table">
                  <thead>
                    <tr>
                      <th>S.NO</th>
                      <th>PLANT TYPE</th>
                      <th>PLANT VARIANT</th>
                      <th>AREA</th>
                      <th>GRADE</th>
                      <th>EXPECTED HARVEST</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>1</td>
                      <td>{{ cropInfo.category }} Plant</td>
                      <td style="font-weight: 700;">Arka Rakshak {{ cropInfo.name }}</td>
                      <td>2.5 acres</td>
                      <td>A – Premium</td>
                      <td>100 days</td>
                    </tr>
                    <tr>
                      <td>2</td>
                      <td>{{ cropInfo.category }} Plant</td>
                      <td style="font-weight: 700;">Cherry {{ cropInfo.name }} – Indam 3</td>
                      <td>1 acre</td>
                      <td>A – Premium</td>
                      <td>90 days</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div class="tohfa-section-card">
              <div class="tohfa-section-card-head">
                <h3 class="tohfa-section-card-title">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                    <polyline points="14 2 14 8 20 8"></polyline>
                  </svg>
                  <span>Documents & Notes</span>
                </h3>
              </div>
              <div class="tohfa-section-card-body">
                <div class="doc-upload-row">
                  <div style="display: flex; align-items: center; gap: 10px;">
                    <span style="font-size: 11.5px; font-weight: 700; color: var(--tohfa-ink, #1D2420);">Crop Image</span>
                    <span class="badge-optimal">✓ Uploaded</span>
                  </div>
                  <div style="display: flex; align-items: center; gap: 10px;">
                    <span style="font-size: 11px; color: var(--tohfa-slate, #5C6B63);">{{ getResolvedCropMeta(cropInfo).cropImageName }}</span>
                    <button type="button" class="btn-mini-upload" (click)="triggerDocUpload('Crop Image')">Upload</button>
                  </div>
                </div>

                <div class="doc-upload-row">
                  <div style="display: flex; align-items: center; gap: 10px;">
                    <span style="font-size: 11.5px; font-weight: 700; color: var(--tohfa-ink, #1D2420);">Crop Document</span>
                    <span class="badge-optimal">✓ Uploaded</span>
                  </div>
                  <div style="display: flex; align-items: center; gap: 10px;">
                    <span style="font-size: 11px; color: var(--tohfa-slate, #5C6B63);">{{ getResolvedCropMeta(cropInfo).cropDocumentName }}</span>
                    <button type="button" class="btn-mini-upload" (click)="triggerDocUpload('Crop Document')">Upload</button>
                  </div>
                </div>

                <div style="margin-top: 10px;">
                  <div style="font-size: 11px; font-weight: 700; color: var(--tohfa-slate, #5C6B63); margin-bottom: 4px;">Notes</div>
                  <p style="font-size: 11.5px; color: var(--tohfa-ink, #1D2420); margin: 0; line-height: 1.55;">
                    {{ getResolvedCropMeta(cropInfo).notes }}
                  </p>
                </div>
              </div>
            </div>
          </div>

        <div class="crop-type-meta-footer">
          <span>Created by: <strong style="color: #1D2420;">{{ cropInfo.createdBy }}</strong></span>
          <span>Last updated: <strong style="color: #1D2420;">{{ cropInfo.lastUpdated }}, 10:32 AM</strong></span>
        </div>
      }
    </ng-container>

    <!-- ========================================================================= -->
    <!-- SCREEN 5B: ADD / EDIT CROP (FULL PAGE FORM)                               -->
    <!-- ========================================================================= -->
    <ng-container *ngIf="currentView() === 'add_crop' || currentView() === 'edit_crop'">
      <div class="crop-form-page">
        <div class="crop-form-header">
          <button type="button" class="forecast-back-square" (click)="cancelCropForm()" aria-label="Back">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
              <line x1="19" y1="12" x2="5" y2="12"></line>
              <polyline points="12 19 5 12 12 5"></polyline>
            </svg>
          </button>
          <h1 class="crop-form-title">{{ cropFormMode() === 'add' ? 'Add Crop' : 'Edit Crop' }}</h1>
        </div>

        <div
          *ngIf="cropFormValidationError()"
          style="background: #FEF2F2; border: 1px solid #FECACA; color: #B91C1C; border-radius: 9px; padding: 10px 14px; font-size: 12px; font-weight: 600;"
        >
          {{ cropFormValidationError() }}
        </div>

        <!-- Section 1 – Basic crop information -->
        <div class="tohfa-section-card">
          <div class="tohfa-section-card-head">
            <h3 class="tohfa-section-card-title">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 22v-9"></path>
                <path d="M12 13C12 9 15 6 19 6c0 4-3 7-7 7Z"></path>
                <path d="M12 15c0-4-3-7-7-7 0 4 3 7 7 7Z"></path>
              </svg>
              <span>Section 1 – Basic crop information</span>
            </h3>
          </div>
          <div class="tohfa-section-card-body">
            <div class="crop-form-grid-2">
              <div class="crop-form-field">
                <label class="crop-form-label">Crop Name <span class="crop-form-req">*</span></label>
                <input
                  type="text"
                  class="crop-form-input"
                  [(ngModel)]="cropForm.name"
                  placeholder="Enter crop name"
                />
              </div>

              <div class="crop-form-field">
                <label class="crop-form-label">Crop Code <span class="crop-form-req">*</span></label>
                <div class="crop-form-input-row">
                  <input
                    type="text"
                    class="crop-form-input"
                    [class.is-locked]="cropFormMode() === 'edit'"
                    [readonly]="cropFormMode() === 'edit'"
                    [(ngModel)]="cropForm.cropCode"
                    placeholder="Enter crop code"
                  />
                  <button
                    type="button"
                    class="crop-form-generate-btn"
                    [disabled]="cropFormMode() === 'edit'"
                    (click)="generateCropCode()"
                  >
                    Generate
                  </button>
                </div>
                <p class="crop-form-hint">The code is a permanent identifier and cannot be changed.</p>
              </div>

              <div class="crop-form-field">
                <label class="crop-form-label">Crop Category <span class="crop-form-req">*</span></label>
                <div class="crop-form-input-row">
                  <input
                    type="text"
                    class="crop-form-input"
                    [(ngModel)]="cropForm.category"
                    placeholder="Select or add category"
                  />
                  <button type="button" class="crop-form-add-btn" (click)="openCropPickerModal('category')">+ Add</button>
                </div>
              </div>

              <div class="crop-form-field">
                <label class="crop-form-label">Local / Alternative Name</label>
                <input
                  type="text"
                  class="crop-form-input"
                  [(ngModel)]="cropForm.localName"
                  placeholder="Enter local or alternative name"
                />
              </div>

              <div class="crop-form-field">
                <label class="crop-form-label">Crop Description</label>
                <textarea
                  class="crop-form-textarea"
                  [(ngModel)]="cropForm.description"
                  placeholder="Enter crop description"
                ></textarea>
              </div>

              <div class="crop-form-field">
                <label class="crop-form-label">Upload Crop Image</label>
                <div class="crop-form-upload-inline">
                  <label class="crop-form-upload-tile">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                      <polyline points="17 8 12 3 7 8"></polyline>
                      <line x1="12" y1="3" x2="12" y2="15"></line>
                    </svg>
                    <span>{{ cropForm.cropImageName ? cropForm.cropImageName : 'Upload' }}</span>
                    <input type="file" accept=".jpg,.jpeg,.png,.pdf,image/*,.pdf" style="display: none;" (change)="onCropImageSelected($event)" />
                  </label>
                  <p class="crop-form-hint">
                    JPG, PNG or PDF, up to 5 MB. Replacing a verified document creates a new version; the previous version stays in history.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Section 2 – Botanical & classification -->
        <div class="tohfa-section-card">
          <div class="tohfa-section-card-head">
            <h3 class="tohfa-section-card-title">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"></path>
                <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"></path>
              </svg>
              <span>Section 2 – Botanical & classification</span>
            </h3>
          </div>
          <div class="tohfa-section-card-body">
            <div class="crop-form-grid-2">
              <div class="crop-form-field">
                <label class="crop-form-label">Scientific Name <span class="crop-form-req">*</span></label>
                <div class="crop-form-input-row">
                  <input
                    type="text"
                    class="crop-form-input"
                    [(ngModel)]="cropForm.scientificName"
                    placeholder="Select or add scientific name"
                  />
                  <button type="button" class="crop-form-add-btn" (click)="openCropPickerModal('scientificName')">+ Add</button>
                </div>
              </div>

              <div class="crop-form-field">
                <label class="crop-form-label">Crop Family <span class="crop-form-req">*</span></label>
                <div class="crop-form-input-row">
                  <input
                    type="text"
                    class="crop-form-input"
                    [(ngModel)]="cropForm.cropFamily"
                    placeholder="Select or add crop family"
                  />
                  <button type="button" class="crop-form-add-btn" (click)="openCropPickerModal('cropFamily')">+ Add</button>
                </div>
              </div>

              <div class="crop-form-field">
                <label class="crop-form-label">Crop Type / Classification <span class="crop-form-req">*</span></label>
                <div class="crop-form-input-row">
                  <input
                    type="text"
                    class="crop-form-input"
                    [(ngModel)]="cropForm.classification"
                    placeholder="Select or add classification"
                  />
                  <button type="button" class="crop-form-add-btn" (click)="openCropPickerModal('classification')">+ Add</button>
                </div>
              </div>

              <div class="crop-form-field">
                <label class="crop-form-label">Species / Variety <span class="crop-form-req">*</span></label>
                <div class="crop-form-input-row">
                  <input
                    type="text"
                    class="crop-form-input"
                    [(ngModel)]="cropForm.variety"
                    placeholder="Select or add species / variety"
                  />
                  <button type="button" class="crop-form-add-btn" (click)="openCropPickerModal('variety')">+ Add</button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Section 3 – Growing information -->
        <div class="tohfa-section-card">
          <div class="tohfa-section-card-head">
            <h3 class="tohfa-section-card-title">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 22v-4"></path>
                <path d="M7 18h10l-3.5-5h2.5L12 6 8 13h2.5L7 18Z"></path>
              </svg>
              <span>Section 3 – Growing information</span>
            </h3>
          </div>
          <div class="tohfa-section-card-body">
            <div class="crop-form-grid-2">
              <div class="crop-form-field">
                <label class="crop-form-label">Suitable Season <span class="crop-form-req">*</span></label>
                <div class="crop-form-input-row">
                  <input
                    type="text"
                    class="crop-form-input"
                    [(ngModel)]="cropForm.suitableSeason"
                    placeholder="Select or add suitable season"
                  />
                  <button type="button" class="crop-form-add-btn" (click)="openCropPickerModal('suitableSeason')">+ Add</button>
                </div>
              </div>

              <div class="crop-form-field">
                <label class="crop-form-label">Suitable Zone</label>
                <div class="crop-form-input-row">
                  <input
                    type="text"
                    class="crop-form-input"
                    [(ngModel)]="cropForm.suitableZone"
                    placeholder="Select or add suitable zone"
                  />
                  <button type="button" class="crop-form-add-btn" (click)="openCropPickerModal('suitableZone')">+ Add</button>
                </div>
              </div>

              <div class="crop-form-field">
                <label class="crop-form-label">Suitable Soil</label>
                <div class="crop-form-input-row">
                  <input
                    type="text"
                    class="crop-form-input"
                    [(ngModel)]="cropForm.suitableSoil"
                    placeholder="Select or add suitable soil"
                  />
                  <button type="button" class="crop-form-add-btn" (click)="openCropPickerModal('suitableSoil')">+ Add</button>
                </div>
              </div>

              <div class="crop-form-field">
                <label class="crop-form-label">Examination Harvest Days</label>
                <input
                  type="text"
                  class="crop-form-input"
                  [(ngModel)]="cropForm.harvestDays"
                  placeholder="e.g. 90 – 110 days"
                />
              </div>

              <div class="crop-form-field">
                <label class="crop-form-label">Grades Supported</label>
                <div class="crop-form-input-row">
                  <input
                    type="text"
                    class="crop-form-input"
                    [(ngModel)]="cropForm.gradesSupportedText"
                    placeholder="Select or add grades supported"
                  />
                  <button type="button" class="crop-form-add-btn" (click)="openCropPickerModal('gradesSupported')">+ Add</button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Section 4 – Growth stages -->
        <div class="tohfa-section-card">
          <div class="tohfa-section-card-head">
            <h3 class="tohfa-section-card-title">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="3"></circle>
                <path d="M12 2a4 4 0 0 1 3.5 6A4 4 0 0 1 20 12a4 4 0 0 1-4.5 4A4 4 0 0 1 12 22a4 4 0 0 1-3.5-6A4 4 0 0 1 4 12a4 4 0 0 1 4.5-4A4 4 0 0 1 12 2Z"></path>
              </svg>
              <span>Section 4 – Growth stages</span>
            </h3>
          </div>
          <div class="tohfa-section-card-body">
            <div class="crop-form-stages-grid">
              <div class="crop-form-field">
                <label class="crop-form-label">1. Seedling (days)</label>
                <input type="number" min="0" class="crop-form-input" [(ngModel)]="cropForm.stages.seedling" placeholder="Enter days" />
              </div>
              <div class="crop-form-field">
                <label class="crop-form-label">2. Germination (days)</label>
                <input type="number" min="0" class="crop-form-input" [(ngModel)]="cropForm.stages.germination" placeholder="Enter days" />
              </div>
              <div class="crop-form-field">
                <label class="crop-form-label">3. Vegetative (days)</label>
                <input type="number" min="0" class="crop-form-input" [(ngModel)]="cropForm.stages.vegetative" placeholder="Enter days" />
              </div>
              <div class="crop-form-field">
                <label class="crop-form-label">4. Flowering (days)</label>
                <input type="number" min="0" class="crop-form-input" [(ngModel)]="cropForm.stages.flowering" placeholder="Enter days" />
              </div>
              <div class="crop-form-field">
                <label class="crop-form-label">5. Fruit-setting (days)</label>
                <input type="number" min="0" class="crop-form-input" [(ngModel)]="cropForm.stages.fruitSetting" placeholder="Enter days" />
              </div>
              <div class="crop-form-field">
                <label class="crop-form-label">6. Ripening (days)</label>
                <input type="number" min="0" class="crop-form-input" [(ngModel)]="cropForm.stages.ripening" placeholder="Enter days" />
              </div>
              <div class="crop-form-field">
                <label class="crop-form-label">7. Harvest (days)</label>
                <input type="number" min="0" class="crop-form-input" [(ngModel)]="cropForm.stages.harvest" placeholder="Enter days" />
              </div>
              <div class="crop-form-total-pill">Total: {{ cropFormTotalDays }} days</div>
            </div>
          </div>
        </div>

        <!-- Bottom Card: Notes & Uploads -->
        <div class="tohfa-section-card">
          <div class="tohfa-section-card-body">
            <div class="crop-form-notes-grid">
              <div class="crop-form-field">
                <label class="crop-form-label">Notes</label>
                <textarea
                  class="crop-form-textarea"
                  maxlength="300"
                  [(ngModel)]="cropForm.notes"
                  placeholder="Enter notes (up to 300 characters)"
                ></textarea>
                <p class="crop-form-hint">Up to 300 characters.</p>
              </div>

              <div class="crop-form-upload-stack">
                <label class="crop-form-dashed-btn">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                    <polyline points="17 8 12 3 7 8"></polyline>
                    <line x1="12" y1="3" x2="12" y2="15"></line>
                  </svg>
                  <span>{{ cropForm.cropImageName ? 'Crop Image: ' + cropForm.cropImageName : 'Upload Crop Image' }}</span>
                  <input type="file" accept=".jpg,.jpeg,.png,image/*" style="display: none;" (change)="onCropImageSelected($event)" />
                </label>

                <label class="crop-form-dashed-btn">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                    <polyline points="17 8 12 3 7 8"></polyline>
                    <line x1="12" y1="3" x2="12" y2="15"></line>
                  </svg>
                  <span>{{ cropForm.cropDocumentName ? 'Crop Document: ' + cropForm.cropDocumentName : 'Upload Crop Document' }}</span>
                  <input type="file" accept=".pdf,.doc,.docx,.jpg,.jpeg,.png" style="display: none;" (change)="onCropDocumentSelected($event)" />
                </label>
              </div>
            </div>
          </div>
        </div>

        <!-- Footer Buttons -->
        <div class="crop-form-footer">
          <button type="button" class="crop-form-cancel-btn" (click)="cancelCropForm()">Cancel</button>
          <button type="button" class="crop-form-save-btn" (click)="saveCropForm()">Save Crop</button>
        </div>
      </div>
    </ng-container>

    <!-- ========================================================================= -->
    <!-- SCREEN 6: CROP COMPARE (SA-M4-S03l)                                       -->
    <!-- ========================================================================= -->
    <ng-container *ngIf="currentView() === 'crop_compare'">
      <div class="page-header" style="margin-bottom: 14px;">
        <div class="page-title-row">
          <button type="button" class="btn-back-link" (click)="setProduceView('calendar')">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <line x1="19" y1="12" x2="5" y2="12"></line>
              <polyline points="12 19 5 12 12 5"></polyline>
            </svg>
            <span>Back to Produce & Crops</span>
          </button>
          <h1 class="page-title" style="font-size: 20px;">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
              <path d="M12 3v18"></path>
              <path d="M5 7h14"></path>
              <path d="M3 14l2-7 2 7a2 2 0 0 1-4 0Z"></path>
              <path d="M17 14l2-7 2 7a2 2 0 0 1-4 0Z"></path>
            </svg>
            <span>Crop Compare</span>
          </h1>
        </div>
      </div>

      <!-- Search + Compare Row matching SA-M4-S03l -->
      <div class="compare-toolbar-row">
        <div class="crop-data-search-full" style="flex: 1; margin-bottom: 0; padding: 9px 14px;">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#9AA294" stroke-width="2">
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
          <input
            type="text"
            placeholder="Search common or scientific name"
            [(ngModel)]="searchQuery"
            class="search-input"
          />
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#E48932" stroke-width="2" style="flex-shrink: 0;">
            <line x1="4" y1="21" x2="4" y2="14"></line>
            <line x1="4" y1="10" x2="4" y2="3"></line>
            <line x1="12" y1="21" x2="12" y2="12"></line>
            <line x1="12" y1="8" x2="12" y2="3"></line>
            <line x1="20" y1="21" x2="20" y2="16"></line>
            <line x1="20" y1="12" x2="20" y2="3"></line>
          </svg>
        </div>

        <button
          type="button"
          class="compare-trigger-btn"
          [class.ready]="selectedCompareCount() >= 2"
          [disabled]="selectedCompareCount() < 2"
          (click)="showCompareModal.set(true)"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect width="14" height="14" x="8" y="8" rx="2"></rect>
            <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"></path>
          </svg>
          <span>Compare ({{ selectedCompareCount() }})</span>
        </button>
      </div>

      <div style="font-size: 11.5px; color: var(--tohfa-ink, #1D2420); font-weight: 700; margin-bottom: 10px;">
        16 completed 2025 cycles
      </div>

      <!-- Compare Table matching SA-M4-S03l -->
      <div class="table-card" style="margin-bottom: 0;">
        <table class="custom-table">
          <thead>
            <tr style="background: #FDF3EB;">
              <th style="width: 36px;"></th>
              <th>Crop & Season</th>
              <th>Crop Record ID</th>
              <th>Farmer ID / Name</th>
              <th>Zone</th>
              <th>Plot ID</th>
              <th>Planting Date</th>
              <th>Harvest Date</th>
              <th>Recorded Quantity</th>
              <th>Source</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let item of filteredCropCompareList()">
              <td>
                <input
                  type="checkbox"
                  [checked]="item.selected"
                  (change)="toggleCompareItem(item)"
                  style="width: 16px; height: 16px; accent-color: var(--tohfa-amber, #E48932); cursor: pointer;"
                />
              </td>
              <td>
                <span style="font-weight: 800; color: var(--tohfa-ink, #1D2420); display: block;">{{ item.cropSeason.split(' (')[0] }}</span>
                <span style="font-size: 10px; color: var(--tohfa-muted, #9AA294);">{{ item.cropSeason.split(' (')[1]?.replace(')', '') }}</span>
              </td>
              <td style="font-weight: 700; color: var(--tohfa-slate, #5C6B63);">{{ item.cropRecordId }}</td>
              <td style="color: var(--tohfa-ink, #1D2420); font-weight: 600;">{{ item.farmerIdName }}</td>
              <td>{{ item.zone }}</td>
              <td style="color: var(--tohfa-slate, #5C6B63); white-space: nowrap;">{{ item.plotId }}</td>
              <td style="white-space: nowrap;">{{ item.plantingDate }}</td>
              <td>{{ item.harvestDate }}</td>
              <td style="font-weight: 700;">{{ item.recordedQuantity }}</td>
              <td style="color: var(--tohfa-slate, #5C6B63); font-size: 11px;">{{ item.source }}</td>
              <td>
                <span class="badge-optimal" style="font-size: 10px; padding: 3px 9px; border-radius: 6px; white-space: nowrap;">{{ item.status }}</span>
              </td>
              <td>
                <a
                  (click)="openCropDetail(item.cropSeason.split(' (')[0] + ' · ' + item.cropRecordId, item.farmerIdName + ' · ' + item.zone)"
                  style="color: var(--tohfa-brown, #8A4E15); font-weight: 700; font-size: 11px; cursor: pointer; text-decoration: underline;"
                >
                  Open full record
                </a>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="compare-footer-row">
        <span>Showing 1–{{ filteredCropCompareList().length }} of 16 completed cycles</span>
        <div class="compare-page-row">
          <button type="button" class="compare-page-btn">‹</button>
          <button type="button" class="compare-page-btn active">1</button>
          <button type="button" class="compare-page-btn">2</button>
          <button type="button" class="compare-page-btn">3</button>
          <button type="button" class="compare-page-btn">4</button>
          <button type="button" class="compare-page-btn">5</button>
          <button type="button" class="compare-page-btn">6</button>
          <button type="button" class="compare-page-btn">›</button>
        </div>
      </div>
    </ng-container>

    <!-- ========================================================================= -->
    <!-- SCREEN 7: ADD / EDIT ACTIVITY CATEGORY                                    -->
    <!-- ========================================================================= -->
    <ng-container *ngIf="currentView() === 'add_activity_category'">
      <div class="page-header" style="margin-bottom: 16px;">
        <div class="page-title-row">
          <button
            type="button"
            class="btn-back-link"
            (click)="cancelActivityForm()"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <line x1="19" y1="12" x2="5" y2="12"></line>
              <polyline points="12 19 5 12 12 5"></polyline>
            </svg>
            <span>{{ diaryFormOrigin() === 'view_diary_activity' ? 'Back to Activity View' : 'Back to Diary Activity' }}</span>
          </button>
          <h1 class="page-title" style="font-size: 20px;">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
              <path d="M12 2L2 7l10 5 10-5-10-5z"></path>
              <path d="M2 17l10 5 10-5"></path>
              <path d="M2 12l10 5 10-5"></path>
            </svg>
            <span>{{ editingDiaryCode() ? 'Edit Activity Category (' + editingDiaryCode() + ')' : 'Add Activity Category' }}</span>
          </h1>
        </div>
      </div>

      <div class="form-card-panel" style="padding: 22px 24px;">
        <h3 class="form-card-title" style="margin-bottom: 16px;">Section 1 · Category details</h3>

        <div class="form-grid-2col">
          <div class="form-group">
            <label class="form-label">Activity Type <span style="color: #B3261E;">*</span></label>
            <div class="input-with-action">
              <input type="text" [(ngModel)]="newActivity.activityType" placeholder="e.g. Sowing & Planting" />
              <button type="button" class="btn-input-add" (click)="addSubActivity()">+ Add</button>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">Category <span style="color: #B3261E;">*</span></label>
            <div class="input-with-action">
              <input type="text" [(ngModel)]="newActivity.category" placeholder="e.g. Horticultural - Vegetables" />
              <button type="button" class="btn-input-add" (click)="addSubActivity()">+ Add</button>
            </div>
          </div>
        </div>

        <div class="form-grid-2col">
          <div class="form-group">
            <label class="form-label">Activity crop <span style="color: #B3261E;">*</span></label>
            <div class="input-with-action">
              <input type="text" [(ngModel)]="newActivity.activityCrop" placeholder="e.g. Tomato, Beans, Carrot" />
              <button type="button" class="btn-input-add" (click)="addSubActivity()">+ Add</button>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">Method <span style="color: #B3261E;">*</span></label>
            <div class="input-with-action">
              <input type="text" [(ngModel)]="newActivity.method" placeholder="e.g. Manual Organic Broadcaster" />
              <button type="button" class="btn-input-add" (click)="addSubActivity()">+ Add</button>
            </div>
          </div>
        </div>

        <div class="form-group" style="margin-bottom: 16px;">
          <label class="form-label">Description</label>
          <textarea
            class="form-textarea"
            [(ngModel)]="newActivity.description"
            placeholder="Provide standard instructions, requirements and parameters for this field activity..."
          ></textarea>
        </div>

        <button
          type="button"
          class="btn-dashed-add"
          style="border-color: #E2C6A6; background: #FFFDF9; color: #8A4E15;"
          (click)="addSubActivity()"
        >
          + Add Sub-Activity
        </button>

        @if (newActivity.subActivities.length > 0) {
          <div style="display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px;">
            <span
              *ngFor="let sub of newActivity.subActivities; let i = index"
              class="grade-chip-pill"
              style="display: inline-flex; align-items: center; gap: 6px;"
            >
              <span>{{ sub }}</span>
              <button
                type="button"
                (click)="removeSubActivity(i)"
                style="border: none; background: transparent; color: inherit; cursor: pointer; font-weight: 800; padding: 0; line-height: 1;"
                title="Remove sub-activity"
              >
                ×
              </button>
            </span>
          </div>
        }

        <div style="display: flex; justify-content: flex-end; gap: 10px; margin-top: 20px;">
          <button
            type="button"
            class="btn-primary"
            (click)="saveActivity()"
            style="padding: 9px 22px; font-size: 12.5px; font-weight: 700; border-radius: 9px;"
          >
            {{ editingDiaryCode() ? 'Save Changes' : 'Save Activity' }}
          </button>
          <button
            type="button"
            class="btn-secondary"
            (click)="cancelActivityForm()"
            style="padding: 9px 22px; font-size: 12.5px; font-weight: 600; border-radius: 9px; background: #ffffff; border: 1px solid var(--tohfa-border, #E4E0D3); color: var(--tohfa-ink, #1D2420);"
          >
            Cancel
          </button>
        </div>
      </div>
    </ng-container>

    <!-- ========================================================================= -->
    <!-- SCREEN 7B: VIEW ACTIVITY TYPE (Screenshot 5)                              -->
    <!-- ========================================================================= -->
    <ng-container *ngIf="currentView() === 'view_diary_activity'">
      @if (viewingDiaryActivity(); as act) {
        <div class="detail-header-bar">
          <div style="display: flex; align-items: center; gap: 12px;">
            <button
              type="button"
              class="detail-icon-back-btn"
              title="Back to Diary Activity"
              (click)="cropDataTab.set('diary_activity'); setProduceView('crop_data', { subtab: 'diary_activity' })"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="15 18 9 12 15 6"></polyline>
              </svg>
            </button>
            <h1 class="page-title" style="font-size: 20px;">View Activity Type</h1>
            <span
              [class.badge-optimal]="act.status === 'Active'"
              [class.badge-applied]="act.status !== 'Active'"
              style="font-size: 11px; padding: 4px 12px; border-radius: 999px;"
            >
              {{ act.status }}
            </span>
          </div>

          <div style="display: flex; align-items: center; gap: 10px;">
            <button
              type="button"
              class="detail-action-btn-outline edit"
              (click)="openEditDiaryActivity(act, 'view_diary_activity')"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#E48932" stroke-width="2.2">
                <path d="M12 20h9"></path>
                <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"></path>
              </svg>
              <span>Edit</span>
            </button>
            <button
              type="button"
              class="detail-action-btn-outline danger"
              (click)="toggleDiaryActivityStatus(act)"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="3 6 5 6 21 6"></polyline>
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
              </svg>
              <span>{{ act.status === 'Active' ? 'Retire' : 'Activate' }}</span>
            </button>
          </div>
        </div>

        <!-- Hero Card -->
        <div class="detail-hero-card">
          <div class="hero-icon-tile green">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M7 20h10"></path>
              <path d="M10 20c5.5-2.5.8-6.4 3-10"></path>
              <path d="M9.5 9.4c1.1.8 1.8 2.2 2.3 3.7-2 .4-3.5.4-4.8-.3-1.2-.6-2.3-1.9-3-4.2 2.8-.5 4.4 0 5.5.8z"></path>
              <path d="M14.1 6a7 7 0 0 0-1.1 4c1.9-.1 3.3-.6 4.3-1.4 1-1 1.6-2.3 1.7-4.6-2.7.1-4 1-4.9 2z"></path>
            </svg>
          </div>
          <div>
            <span class="hero-code-pill">{{ act.activityCode }}</span>
            <h2 style="font-size: 18px; font-weight: 800; color: var(--tohfa-ink, #1D2420); margin: 0 0 4px 0;">
              {{ act.categoryName }}
            </h2>
            <p style="font-size: 12px; color: var(--tohfa-slate, #5C6B63); margin: 0;">
              {{ act.description && act.description !== '—' ? act.description : act.categoryName + ' activities and field operations.' }}
            </p>
          </div>
        </div>

        <!-- 4 Metadata Cards -->
        <div class="meta-strip-grid-4">
          <div class="meta-strip-card">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5C6B63" stroke-width="2" style="flex-shrink: 0; margin-top: 2px;">
              <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
              <polyline points="2 17 12 22 22 17"></polyline>
              <polyline points="2 12 12 17 22 12"></polyline>
            </svg>
            <div>
              <span class="stat-label" style="display: block;">Sub-Activity Count</span>
              <span class="stat-val" style="font-size: 17px; display: block;">{{ getSubActivitiesFor(act).length }}</span>
            </div>
          </div>
          <div class="meta-strip-card">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5C6B63" stroke-width="2" style="flex-shrink: 0; margin-top: 2px;">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
              <circle cx="12" cy="7" r="4"></circle>
            </svg>
            <div>
              <span class="stat-label" style="display: block;">Created By</span>
              <span style="font-size: 12.5px; font-weight: 800; color: var(--tohfa-ink, #1D2420); display: block; margin-top: 3px;">{{ act.createdBy }}</span>
            </div>
          </div>
          <div class="meta-strip-card">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5C6B63" stroke-width="2" style="flex-shrink: 0; margin-top: 2px;">
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
              <line x1="16" y1="2" x2="16" y2="6"></line>
              <line x1="8" y1="2" x2="8" y2="6"></line>
              <line x1="3" y1="10" x2="21" y2="10"></line>
            </svg>
            <div>
              <span class="stat-label" style="display: block;">Created On</span>
              <span style="font-size: 12.5px; font-weight: 800; color: var(--tohfa-ink, #1D2420); display: block; margin-top: 3px;">{{ act.createdOn || '18 Sep 2026, 10:24 AM' }}</span>
            </div>
          </div>
          <div class="meta-strip-card">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5C6B63" stroke-width="2" style="flex-shrink: 0; margin-top: 2px;">
              <polyline points="23 4 23 10 17 10"></polyline>
              <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path>
            </svg>
            <div>
              <span class="stat-label" style="display: block;">Last Updated</span>
              <span style="font-size: 12.5px; font-weight: 800; color: var(--tohfa-ink, #1D2420); display: block; margin-top: 3px;">{{ act.lastUpdated }}</span>
            </div>
          </div>
        </div>

        <!-- Middle 2-Column Grid -->
        <div style="display: grid; grid-template-columns: 1fr 1.35fr; gap: 18px; margin-bottom: 18px; align-items: stretch;">
          <div class="tohfa-section-card" style="margin-bottom: 0;">
            <div class="tohfa-section-card-head">
              <h3 class="tohfa-section-card-title" style="color: var(--tohfa-ink, #1D2420);">Details</h3>
            </div>
            <div class="tohfa-section-card-body">
              <div class="kv-colon-row">
                <span class="kv-lbl">Activity Code</span>
                <span style="color: #9AA294;">:</span>
                <span class="kv-val">{{ act.activityCode }}</span>
              </div>
              <div class="kv-colon-row">
                <span class="kv-lbl">Category Name</span>
                <span style="color: #9AA294;">:</span>
                <span class="kv-val" style="color: var(--tohfa-amber, #E48932); font-weight: 800;">{{ act.categoryName }}</span>
              </div>
              <div class="kv-colon-row">
                <span class="kv-lbl">Description</span>
                <span style="color: #9AA294;">:</span>
                <span class="kv-val" style="font-weight: 600;">
                  {{ act.description && act.description !== '—' ? act.description : act.categoryName + ' activities and field operations.' }}
                </span>
              </div>
              <div class="kv-colon-row">
                <span class="kv-lbl">Status</span>
                <span style="color: #9AA294;">:</span>
                <span>
                  <span
                    [class.badge-optimal]="act.status === 'Active'"
                    [class.badge-applied]="act.status !== 'Active'"
                    style="font-size: 10px; padding: 3px 10px; border-radius: 6px;"
                  >
                    {{ act.status }}
                  </span>
                </span>
              </div>
            </div>
          </div>

          <div class="tohfa-section-card" style="margin-bottom: 0;">
            <div class="tohfa-section-card-head">
              <h3 class="tohfa-section-card-title" style="color: var(--tohfa-ink, #1D2420);">
                Sub-Activities ({{ getSubActivitiesFor(act).length }})
              </h3>
            </div>
            <div class="tohfa-section-card-body" style="padding: 14px 18px;">
              <div class="table-card" style="margin-bottom: 0; border-radius: 10px;">
                <table class="custom-table">
                  <thead>
                    <tr style="background: #FDF3EB;">
                      <th style="width: 36px;">#</th>
                      <th>Sub-Activity Code</th>
                      <th>Sub-Activity Name</th>
                      <th>Description</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr *ngFor="let sub of getSubActivitiesFor(act); let idx = index">
                      <td style="color: #6B7280; font-weight: 600;">{{ idx + 1 }}</td>
                      <td style="font-weight: 700; white-space: nowrap;">{{ sub.code }}</td>
                      <td style="font-weight: 700; color: var(--tohfa-amber, #E48932); white-space: nowrap;">{{ sub.name }}</td>
                      <td style="color: var(--tohfa-ink, #1D2420);">{{ sub.description }}</td>
                      <td>
                        <span
                          [class.badge-optimal]="sub.status === 'Active'"
                          [class.badge-applied]="sub.status !== 'Active'"
                          style="font-size: 10px; padding: 3px 9px; border-radius: 6px;"
                        >
                          {{ sub.status }}
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>

        <!-- Bottom Activity Usage Summary -->
        <div class="mint-summary-card">
          <div style="display: flex; align-items: center; gap: 8px; font-size: 13.5px; font-weight: 800; color: var(--tohfa-ink, #1D2420);">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#16A34A" stroke-width="2.2">
              <line x1="18" y1="20" x2="18" y2="10"></line>
              <line x1="12" y1="20" x2="12" y2="4"></line>
              <line x1="6" y1="20" x2="6" y2="14"></line>
            </svg>
            <span>Activity Usage Summary</span>
          </div>

          <div class="mint-stat-grid-4">
            <div class="stat-card" style="padding: 12px 14px;">
              <div class="stat-icon-wrap" style="width: 38px; height: 38px;">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                  <polyline points="14 2 14 8 20 8"></polyline>
                </svg>
              </div>
              <div class="stat-content">
                <span class="stat-label">Total Logs</span>
                <span class="stat-val" style="font-size: 18px;">{{ act.totalLogs || 128 }}</span>
              </div>
            </div>

            <div class="stat-card" style="padding: 12px 14px;">
              <div class="stat-icon-wrap" style="width: 38px; height: 38px;">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
                  <circle cx="9" cy="7" r="4"></circle>
                  <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
                  <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
                </svg>
              </div>
              <div class="stat-content">
                <span class="stat-label">Active Farmers</span>
                <span class="stat-val" style="font-size: 18px;">{{ act.activeFarmers || 72 }}</span>
              </div>
            </div>

            <div class="stat-card" style="padding: 12px 14px;">
              <div class="stat-icon-wrap" style="width: 38px; height: 38px;">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <rect x="3" y="3" width="18" height="18" rx="2"></rect>
                  <path d="M3 9h18"></path>
                  <path d="M9 21V9"></path>
                </svg>
              </div>
              <div class="stat-content">
                <span class="stat-label">Total Area (Acres)</span>
                <span class="stat-val" style="font-size: 18px;">{{ act.totalAreaAcres || '346.5' }}</span>
              </div>
            </div>

            <div class="stat-card" style="padding: 12px 14px;">
              <div class="stat-icon-wrap" style="width: 38px; height: 38px;">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                  <line x1="16" y1="2" x2="16" y2="6"></line>
                  <line x1="8" y1="2" x2="8" y2="6"></line>
                  <line x1="3" y1="10" x2="21" y2="10"></line>
                </svg>
              </div>
              <div class="stat-content">
                <span class="stat-label">Last Activity Logged</span>
                <span class="stat-val" style="font-size: 16px;">{{ act.lastActivityLogged || '17 Sep 2026' }}</span>
              </div>
            </div>
          </div>
        </div>
      }
    </ng-container>

    <!-- ========================================================================= -->
    <!-- SCREEN 7C: EDIT ACTIVITY TYPE (Exact Uploaded Screenshot 2)               -->
    <!-- ========================================================================= -->
    <ng-container *ngIf="currentView() === 'edit_diary_activity'">
      <div class="detail-header-bar">
        <div style="display: flex; align-items: center; gap: 12px;">
          <button
            type="button"
            class="detail-icon-back-btn"
            title="Back"
            (click)="cancelEditDiaryActivity()"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <line x1="19" y1="12" x2="5" y2="12"></line>
              <polyline points="12 19 5 12 12 5"></polyline>
            </svg>
          </button>
          <h1 class="page-title" style="font-size: 20px;">Edit Activity Type</h1>
          <span
            [class.badge-optimal]="editDiaryDraft.status === 'Active'"
            [class.badge-applied]="editDiaryDraft.status !== 'Active'"
            style="font-size: 11px; padding: 4px 12px; border-radius: 999px;"
          >
            {{ editDiaryDraft.status }}
          </span>
        </div>

        <div style="display: flex; align-items: center; gap: 10px;">
          <button
            type="button"
            class="detail-action-btn-outline edit"
            (click)="switchEditDiaryToView()"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#E48932" stroke-width="2.2">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
              <circle cx="12" cy="12" r="3"></circle>
            </svg>
            <span>View</span>
          </button>
          <button
            type="button"
            class="btn-primary"
            (click)="saveEditDiaryActivity()"
            style="display: inline-flex; align-items: center; gap: 7px; padding: 8px 18px; font-size: 12.5px; font-weight: 700; border-radius: 10px;"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
              <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path>
              <polyline points="17 21 17 13 7 13 7 21"></polyline>
              <polyline points="7 3 7 8 15 8"></polyline>
            </svg>
            <span>Save Changes</span>
          </button>
        </div>
      </div>

      <!-- Card 1: Activity Type Details -->
      <div class="form-card-panel" style="padding: 22px 24px; border-radius: 14px;">
        <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 18px; padding-bottom: 14px; border-bottom: 1px solid #EFECE3;">
          <span class="edit-orange-badge">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M7 20h10"></path>
              <path d="M10 20c5.5-2.5.8-6.4 3-10"></path>
              <path d="M9.5 9.4c1.1.8 1.8 2.2 2.3 3.7-2 .4-3.5.4-4.8-.3"></path>
            </svg>
          </span>
          <h3 style="font-size: 14.5px; font-weight: 800; color: var(--tohfa-ink, #1D2420); margin: 0;">Activity Type Details</h3>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1.25fr; gap: 24px; align-items: start;">
          <div>
            <div class="form-group" style="margin-bottom: 16px;">
              <label class="form-label" style="font-size: 12px;">Activity Code <span style="color: #B3261E;">*</span></label>
              <input type="text" [(ngModel)]="editDiaryDraft.activityCode" class="event-form-input" />
            </div>

            <div class="form-group" style="margin-bottom: 16px;">
              <label class="form-label" style="font-size: 12px;">Category Name <span style="color: #B3261E;">*</span></label>
              <select [(ngModel)]="editDiaryDraft.categoryName" class="event-form-input" style="font-weight: 600;">
                <option value="Land Prep">Land Prep</option>
                <option value="Sowing">Sowing</option>
                <option value="Nutrient">Nutrient</option>
                <option value="Water">Water</option>
                <option value="Weed Management">Weed Management</option>
                <option value="Pest Management">Pest Management</option>
                <option value="Harvesting">Harvesting</option>
                <option value="Post-Harvest Handling">Post-Harvest Handling</option>
              </select>
            </div>

            <div>
              <label class="form-label" style="font-size: 12px; display: block; margin-bottom: 8px;">Status</label>
              <div style="display: flex; align-items: center; gap: 10px;">
                <button
                  type="button"
                  class="toggle-switch-pill"
                  [class.active]="editDiaryDraft.status === 'Active'"
                  (click)="editDiaryDraft.status = editDiaryDraft.status === 'Active' ? 'Retired' : 'Active'"
                >
                  <span class="toggle-knob"></span>
                </button>
                <span style="font-size: 12.5px; font-weight: 700; color: var(--tohfa-ink, #1D2420);">
                  {{ editDiaryDraft.status }}
                </span>
              </div>
            </div>
          </div>

          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 12px;">Description</label>
            <textarea
              class="form-textarea"
              [(ngModel)]="editDiaryDraft.description"
              style="height: 118px; min-height: 118px; border-radius: 10px; padding: 12px 14px; font-size: 12.5px;"
              placeholder="Enter activity category description..."
            ></textarea>
          </div>
        </div>
      </div>

      <!-- Card 2: Sub-Activities Editable Table -->
      <div class="form-card-panel" style="padding: 22px 24px; border-radius: 14px; margin-bottom: 18px;">
        <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 16px; flex-wrap: wrap;">
          <div style="display: flex; align-items: center; gap: 12px;">
            <span class="edit-orange-badge">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
                <polyline points="2 17 12 22 22 17"></polyline>
                <polyline points="2 12 12 17 22 12"></polyline>
              </svg>
            </span>
            <h3 style="font-size: 14.5px; font-weight: 800; color: var(--tohfa-ink, #1D2420); margin: 0;">
              Sub-Activities ({{ editDiaryDraft.subActivities.length }})
            </h3>
          </div>

          <button
            type="button"
            class="detail-action-btn-outline edit"
            style="border-color: #E2B88E; color: #7A3E0E;"
            (click)="addEditSubActivityRow()"
          >
            + Add Sub-Activity
          </button>
        </div>

        <div class="table-card" style="margin-bottom: 0; border-radius: 10px;">
          <table class="custom-table">
            <thead>
              <tr style="background: #FDF3EB;">
                <th style="width: 36px;">#</th>
                <th style="width: 150px;">Sub-Activity Code <span style="color: #B3261E;">*</span></th>
                <th style="width: 190px;">Sub-Activity Name <span style="color: #B3261E;">*</span></th>
                <th>Description</th>
                <th style="width: 120px;">Status</th>
                <th style="width: 68px; text-align: center;">Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngFor="let sub of editDiaryDraft.subActivities; let idx = index">
                <td style="color: #6B7280; font-weight: 600;">{{ idx + 1 }}</td>
                <td>
                  <input type="text" [(ngModel)]="sub.code" class="table-inline-input" />
                </td>
                <td>
                  <input type="text" [(ngModel)]="sub.name" class="table-inline-input" />
                </td>
                <td>
                  <input type="text" [(ngModel)]="sub.description" class="table-inline-input" />
                </td>
                <td>
                  <div style="display: flex; align-items: center; gap: 8px;">
                    <button
                      type="button"
                      class="toggle-switch-pill"
                      [class.active]="sub.status === 'Active'"
                      (click)="sub.status = sub.status === 'Active' ? 'Retired' : 'Active'"
                    >
                      <span class="toggle-knob"></span>
                    </button>
                    <span style="font-size: 11.5px; font-weight: 700; color: var(--tohfa-ink, #1D2420);">{{ sub.status }}</span>
                  </div>
                </td>
                <td style="text-align: center;">
                  <button
                    type="button"
                    (click)="removeEditSubActivityRow(idx)"
                    title="Delete sub-activity"
                    style="background: none; border: none; color: #B3261E; cursor: pointer; padding: 4px; display: inline-flex; align-items: center; justify-content: center;"
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                      <polyline points="3 6 5 6 21 6"></polyline>
                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                    </svg>
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Bottom Action Bar -->
      <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;">
        <button
          type="button"
          class="btn-back-link"
          (click)="cancelEditDiaryActivity()"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
            <line x1="19" y1="12" x2="5" y2="12"></line>
            <polyline points="12 19 5 12 12 5"></polyline>
          </svg>
          <span>Back</span>
        </button>

        <div style="display: flex; align-items: center; gap: 10px;">
          <button
            type="button"
            class="btn-secondary"
            (click)="cancelEditDiaryActivity()"
            style="padding: 10px 22px; font-size: 12.5px; font-weight: 700; border-radius: 10px; background: #ffffff; border: 1px solid #D9D2C5; color: var(--tohfa-ink, #1D2420);"
          >
            Cancel
          </button>
          <button
            type="button"
            class="btn-primary"
            (click)="saveEditDiaryActivity()"
            style="display: inline-flex; align-items: center; gap: 7px; padding: 10px 22px; font-size: 12.5px; font-weight: 700; border-radius: 10px;"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
              <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path>
              <polyline points="17 21 17 13 7 13 7 21"></polyline>
              <polyline points="7 3 7 8 15 8"></polyline>
            </svg>
            <span>Save Changes</span>
          </button>
        </div>
      </div>
    </ng-container>

    <!-- ========================================================================= -->
    <!-- SCREEN 8: CREATE / EDIT EVENT (SA-M4-S03o)                                -->
    <!-- ========================================================================= -->
    <ng-container *ngIf="currentView() === 'create_event'">
      <div class="page-header" style="margin-bottom: 18px;">
        <div class="page-title-row">
          <button
            type="button"
            class="btn-back-link"
            (click)="cancelEventForm()"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <line x1="19" y1="12" x2="5" y2="12"></line>
              <polyline points="12 19 5 12 12 5"></polyline>
            </svg>
            <span>{{ eventFormOrigin() === 'view_platform_event' ? 'Back to Event View' : 'Back to Platform Events' }}</span>
          </button>
          <h1 class="page-title" style="font-size: 20px; display: flex; align-items: center; gap: 10px;">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1">
              <rect x="3" y="4" width="18" height="18" rx="2"></rect>
              <line x1="16" y1="2" x2="16" y2="6"></line>
              <line x1="8" y1="2" x2="8" y2="6"></line>
              <line x1="3" y1="10" x2="21" y2="10"></line>
            </svg>
            <span>{{ editingEventId() ? 'Edit Event (' + editingEventId() + ')' : 'Create Event' }}</span>
          </h1>
        </div>
      </div>

      <!-- Section 1 · Event information -->
      <div class="form-card-panel" style="padding: 24px 26px; border-radius: 14px;">
        <h3 class="form-section-header">Section 1 · Event information</h3>

        <div class="form-grid-2col" style="gap: 22px; margin-bottom: 18px;">
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 12px;">Event Title <span style="color: #B3261E;">*</span></label>
            <input
              type="text"
              [(ngModel)]="newEvent.title"
              class="event-form-input"
              placeholder="e.g. Nilgiris Organic Farming Workshop"
            />
          </div>

          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 12px;">Event Type <span style="color: #B3261E;">*</span></label>
            <div class="input-with-action" style="gap: 10px;">
              <input
                type="text"
                [(ngModel)]="newEvent.type"
                class="event-form-input"
                style="flex: 1;"
                placeholder="e.g. Training"
              />
              <button type="button" class="btn-event-type-add" (click)="addCustomEventType()">+ Add</button>
            </div>
            @if (customEventTypes.length > 0) {
              <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px;">
                <button
                  *ngFor="let preset of customEventTypes"
                  type="button"
                  (click)="newEvent.type = preset"
                  style="font-size: 10.5px; font-weight: 600; padding: 3px 9px; border-radius: 999px; border: 1px solid #E4E0D3; background: #FAF9F5; color: #5C6B63; cursor: pointer;"
                >
                  {{ preset }}
                </button>
              </div>
            }
          </div>
        </div>

        <div class="form-grid-2col" style="gap: 22px; margin-bottom: 18px; align-items: start;">
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 12px;">Event Banner</label>
            <label class="upload-banner-box-compact">
              <input
                type="file"
                accept="image/*"
                style="display: none;"
                (change)="onEventBannerSelected($event)"
              />
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#8A4E15" stroke-width="1.9">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                <polyline points="17 8 12 3 7 8"></polyline>
                <line x1="12" y1="3" x2="12" y2="15"></line>
              </svg>
              <span style="font-size: 12.5px; font-weight: 700; color: #7A3E0E;">
                {{ newEvent.bannerUrl || 'Upload' }}
              </span>
            </label>
          </div>

          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 12px;">Description</label>
            <textarea
              class="form-textarea"
              style="height: 112px; min-height: 112px; border-radius: 12px; padding: 12px 14px; font-size: 12.5px;"
              [(ngModel)]="newEvent.description"
              placeholder="Describe the objective, agenda, and key takeaways for farmers..."
            ></textarea>
            <span style="font-size: 11px; color: #8E8B80; margin-top: 4px;">
              Visible to targeted farmers on the event card and calendar.
            </span>
          </div>
        </div>

        <div class="form-grid-2col" style="gap: 22px; margin-bottom: 0;">
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 12px;">Event Location</label>
            <input
              type="text"
              [(ngModel)]="newEvent.location"
              class="event-form-input"
              placeholder="e.g. Coonoor Farmers Training Hall"
            />
          </div>

          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 12px;">Event Registration Link</label>
            <input
              type="text"
              [(ngModel)]="newEvent.registrationLink"
              class="event-form-input"
              placeholder="https://tohfa.org/events/register"
            />
          </div>
        </div>
      </div>

      <!-- Section 2 · Schedule -->
      <div class="form-card-panel" style="padding: 24px 26px; border-radius: 14px;">
        <h3 class="form-section-header">Section 2 · Schedule</h3>

        <div class="form-grid-2col" style="gap: 18px 22px; margin-bottom: 0;">
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 12px;">Start Date</label>
            <input type="date" [(ngModel)]="newEvent.startDate" class="event-form-input" />
          </div>
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 12px;">End Date</label>
            <input type="date" [(ngModel)]="newEvent.endDate" class="event-form-input" />
          </div>
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 12px;">Start Time</label>
            <input type="time" [(ngModel)]="newEvent.startTime" class="event-form-input" />
          </div>
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 12px;">End Time</label>
            <input type="time" [(ngModel)]="newEvent.endTime" class="event-form-input" />
          </div>
        </div>
      </div>

      <!-- Section 3 · Audience & visibility -->
      <div class="form-card-panel" style="padding: 24px 26px; border-radius: 14px; margin-bottom: 0;">
        <h3 class="form-section-header">Section 3 · Audience & visibility</h3>

        <div class="audience-visibility-row">
          <div class="form-group" style="margin-bottom: 0; flex: 0 0 340px; max-width: 100%;">
            <label class="form-label" style="font-size: 12px;">Target Audience</label>
            <select [(ngModel)]="newEvent.targetAudience" class="event-form-input" style="font-weight: 600;">
              <option>All Farmers</option>
              <option>Vegetable Farmers</option>
              <option>Organic Certified Only</option>
              <option>Selected Zones (Coonoor, Kotagiri)</option>
              <option>Coonoor Zone Only</option>
              <option>Kotagiri Zone Only</option>
              <option>Ooty Central Zone Only</option>
            </select>
          </div>

          <div class="audience-confirm-check">
            <input
              type="checkbox"
              id="audience_confirm"
              [(ngModel)]="newEvent.confirmed"
              style="width: 18px; height: 18px; border-radius: 5px; accent-color: var(--tohfa-amber, #E48932); cursor: pointer;"
            />
            <label for="audience_confirm" style="font-size: 12.5px; font-weight: 700; color: var(--tohfa-ink, #1D2420); cursor: pointer;">
              I have confirmed the target audience (needed to publish).
            </label>
          </div>
        </div>
      </div>

      <div style="display: flex; justify-content: flex-end; gap: 12px; margin-top: 22px;">
        <button
          type="button"
          class="btn-primary"
          (click)="saveEvent()"
          style="padding: 11px 28px; font-size: 13px; font-weight: 700; border-radius: 10px;"
        >
          Save & Publish
        </button>
        <button
          type="button"
          class="btn-secondary"
          (click)="cancelEventForm()"
          style="padding: 11px 26px; font-size: 13px; font-weight: 700; border-radius: 10px; background: #ffffff; border: 1px solid #D9D2C5; color: var(--tohfa-ink, #1D2420);"
        >
          Cancel
        </button>
      </div>
    </ng-container>

    <!-- ========================================================================= -->
    <!-- SCREEN 8B: VIEW PLATFORM EVENT (Screenshot 4)                             -->
    <!-- ========================================================================= -->
    <ng-container *ngIf="currentView() === 'view_platform_event'">
      @if (viewingPlatformEvent(); as ev) {
        <div class="detail-header-bar">
          <div style="display: flex; align-items: center; gap: 12px;">
            <button
              type="button"
              class="detail-icon-back-btn"
              title="Back to Platform Events"
              (click)="cropDataTab.set('platform_events'); setProduceView('crop_data', { subtab: 'platform_events' })"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                <line x1="19" y1="12" x2="5" y2="12"></line>
                <polyline points="12 19 5 12 12 5"></polyline>
              </svg>
            </button>
            <h1 class="page-title" style="font-size: 20px;">View Platform Event</h1>
            <span
              [class.badge-harvest]="ev.status === 'Draft'"
              [class.badge-optimal]="ev.status === 'Published'"
              [class.badge-planned]="ev.status === 'Upcoming'"
              style="font-size: 11px; padding: 4px 12px; border-radius: 999px;"
            >
              {{ ev.status }}
            </span>
          </div>

          <div style="display: flex; align-items: center; gap: 10px;">
            <button
              type="button"
              class="detail-action-btn-outline edit"
              (click)="editPlatformEvent(ev, 'view_platform_event')"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#E48932" stroke-width="2.2">
                <path d="M12 20h9"></path>
                <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"></path>
              </svg>
              <span>Edit</span>
            </button>
            <button
              type="button"
              class="detail-action-btn-outline danger"
              (click)="removePlatformEventAndBack(ev)"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="3 6 5 6 21 6"></polyline>
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
              </svg>
              <span>Remove</span>
            </button>
          </div>
        </div>

        <!-- Hero Card -->
        <div class="detail-hero-card">
          <div class="hero-icon-tile amber">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
              <line x1="16" y1="2" x2="16" y2="6"></line>
              <line x1="8" y1="2" x2="8" y2="6"></line>
              <line x1="3" y1="10" x2="21" y2="10"></line>
            </svg>
          </div>
          <div>
            <span class="hero-code-pill">{{ ev.eventId }}</span>
            <h2 style="font-size: 18px; font-weight: 800; color: var(--tohfa-ink, #1D2420); margin: 0 0 4px 0;">
              {{ ev.eventTitle }}
            </h2>
            <p style="font-size: 12px; color: var(--tohfa-slate, #5C6B63); margin: 0;">
              {{ ev.description || ('Training and engagement session on ' + ev.eventTitle.toLowerCase() + '.') }}
            </p>
          </div>
        </div>

        <!-- 6 Metadata Cards -->
        <div class="meta-strip-grid-6">
          <div class="meta-strip-card">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#5C6B63" stroke-width="2" style="flex-shrink: 0; margin-top: 2px;">
              <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
              <polyline points="2 17 12 22 22 17"></polyline>
              <polyline points="2 12 12 17 22 12"></polyline>
            </svg>
            <div>
              <span class="stat-label" style="display: block;">Event Type</span>
              <span style="font-size: 12px; font-weight: 800; color: var(--tohfa-ink, #1D2420); display: block; margin-top: 2px;">{{ ev.eventType }}</span>
            </div>
          </div>
          <div class="meta-strip-card">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#5C6B63" stroke-width="2" style="flex-shrink: 0; margin-top: 2px;">
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
              <line x1="16" y1="2" x2="16" y2="6"></line>
              <line x1="8" y1="2" x2="8" y2="6"></line>
              <line x1="3" y1="10" x2="21" y2="10"></line>
            </svg>
            <div>
              <span class="stat-label" style="display: block;">Start</span>
              <span style="font-size: 12px; font-weight: 800; color: var(--tohfa-ink, #1D2420); display: block; margin-top: 2px;">{{ ev.start }}</span>
            </div>
          </div>
          <div class="meta-strip-card">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#5C6B63" stroke-width="2" style="flex-shrink: 0; margin-top: 2px;">
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
              <line x1="16" y1="2" x2="16" y2="6"></line>
              <line x1="8" y1="2" x2="8" y2="6"></line>
              <line x1="3" y1="10" x2="21" y2="10"></line>
            </svg>
            <div>
              <span class="stat-label" style="display: block;">End</span>
              <span style="font-size: 12px; font-weight: 800; color: var(--tohfa-ink, #1D2420); display: block; margin-top: 2px;">{{ ev.end }}</span>
            </div>
          </div>
          <div class="meta-strip-card">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#5C6B63" stroke-width="2" style="flex-shrink: 0; margin-top: 2px;">
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
              <circle cx="9" cy="7" r="4"></circle>
              <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
              <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
            </svg>
            <div>
              <span class="stat-label" style="display: block;">Target Audience</span>
              <span style="font-size: 11.5px; font-weight: 800; color: var(--tohfa-ink, #1D2420); display: block; margin-top: 2px;">{{ ev.targetAudience }}</span>
            </div>
          </div>
          <div class="meta-strip-card">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#5C6B63" stroke-width="2" style="flex-shrink: 0; margin-top: 2px;">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
              <circle cx="12" cy="7" r="4"></circle>
            </svg>
            <div>
              <span class="stat-label" style="display: block;">Created By</span>
              <span style="font-size: 12px; font-weight: 800; color: var(--tohfa-ink, #1D2420); display: block; margin-top: 2px;">{{ ev.createdBy }}</span>
            </div>
          </div>
          <div class="meta-strip-card">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#5C6B63" stroke-width="2" style="flex-shrink: 0; margin-top: 2px;">
              <polyline points="23 4 23 10 17 10"></polyline>
              <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path>
            </svg>
            <div>
              <span class="stat-label" style="display: block;">Last Updated</span>
              <span style="font-size: 12px; font-weight: 800; color: var(--tohfa-ink, #1D2420); display: block; margin-top: 2px;">{{ ev.lastUpdated }}</span>
            </div>
          </div>
        </div>

        <!-- 2-Column Main Grid -->
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 18px; align-items: start;">
          <!-- Left Column -->
          <div style="display: flex; flex-direction: column; gap: 18px;">
            <div class="tohfa-section-card" style="margin-bottom: 0;">
              <div class="tohfa-section-card-head">
                <h3 class="tohfa-section-card-title">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path>
                    <rect x="8" y="2" width="8" height="4" rx="1" ry="1"></rect>
                  </svg>
                  <span>Event Details</span>
                </h3>
              </div>
              <div class="tohfa-section-card-body">
                <div class="kv-colon-row">
                  <span class="kv-lbl">Event ID</span>
                  <span style="color: #9AA294;">:</span>
                  <span class="kv-val">{{ ev.eventId }}</span>
                </div>
                <div class="kv-colon-row">
                  <span class="kv-lbl">Event Title</span>
                  <span style="color: #9AA294;">:</span>
                  <span class="kv-val">{{ ev.eventTitle }}</span>
                </div>
                <div class="kv-colon-row">
                  <span class="kv-lbl">Description</span>
                  <span style="color: #9AA294;">:</span>
                  <span class="kv-val" style="font-weight: 600;">
                    {{ ev.description || ('Training and engagement session on ' + ev.eventTitle.toLowerCase() + '.') }}
                  </span>
                </div>
                <div class="kv-colon-row">
                  <span class="kv-lbl">Event Type</span>
                  <span style="color: #9AA294;">:</span>
                  <span class="kv-val">{{ ev.eventType }}</span>
                </div>
                <div class="kv-colon-row">
                  <span class="kv-lbl">Status</span>
                  <span style="color: #9AA294;">:</span>
                  <span>
                    <span
                      [class.badge-harvest]="ev.status === 'Draft'"
                      [class.badge-optimal]="ev.status === 'Published'"
                      [class.badge-planned]="ev.status === 'Upcoming'"
                      style="font-size: 10px; padding: 3px 10px; border-radius: 6px;"
                    >
                      {{ ev.status }}
                    </span>
                  </span>
                </div>
              </div>
            </div>

            <!-- Event Activity Summary -->
            <div class="mint-summary-card">
              <div style="display: flex; align-items: center; gap: 8px; font-size: 13.5px; font-weight: 800; color: var(--tohfa-ink, #1D2420);">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#16A34A" stroke-width="2.2">
                  <line x1="18" y1="20" x2="18" y2="10"></line>
                  <line x1="12" y1="20" x2="12" y2="4"></line>
                  <line x1="6" y1="20" x2="6" y2="14"></line>
                </svg>
                <span>Event Activity Summary</span>
              </div>

              <div class="mint-stat-grid-3">
                <div class="stat-card" style="padding: 12px 14px;">
                  <div class="stat-icon-wrap" style="width: 38px; height: 38px;">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
                      <circle cx="9" cy="7" r="4"></circle>
                      <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
                      <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
                    </svg>
                  </div>
                  <div class="stat-content">
                    <span class="stat-label">Total Registrations</span>
                    <span class="stat-val" style="font-size: 18px;">{{ ev.registrations ?? 86 }}</span>
                  </div>
                </div>

                <div class="stat-card" style="padding: 12px 14px;">
                  <div class="stat-icon-wrap" style="width: 38px; height: 38px;">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                      <circle cx="12" cy="12" r="10"></circle>
                      <polyline points="9 12 11 14 15 10"></polyline>
                    </svg>
                  </div>
                  <div class="stat-content">
                    <span class="stat-label">Attended</span>
                    <span class="stat-val" style="font-size: 18px;">{{ ev.attended ?? 72 }}</span>
                  </div>
                </div>

                <div class="stat-card" style="padding: 12px 14px;">
                  <div class="stat-icon-wrap" style="width: 38px; height: 38px;">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                      <circle cx="12" cy="12" r="10"></circle>
                      <line x1="15" y1="9" x2="9" y2="15"></line>
                      <line x1="9" y1="9" x2="15" y2="15"></line>
                    </svg>
                  </div>
                  <div class="stat-content">
                    <span class="stat-label">Not Attended</span>
                    <span class="stat-val" style="font-size: 18px;">{{ ev.notAttended ?? 14 }}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Right Column -->
          <div style="display: flex; flex-direction: column; gap: 18px;">
            <div class="tohfa-section-card" style="margin-bottom: 0;">
              <div class="tohfa-section-card-head">
                <h3 class="tohfa-section-card-title">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <circle cx="12" cy="12" r="10"></circle>
                    <line x1="12" y1="16" x2="12" y2="12"></line>
                    <line x1="12" y1="8" x2="12.01" y2="8"></line>
                  </svg>
                  <span>Additional Information</span>
                </h3>
              </div>
              <div class="tohfa-section-card-body">
                <div class="kv-colon-row">
                  <span class="kv-lbl">Total Registrations</span>
                  <span style="color: #9AA294;">:</span>
                  <span class="kv-val">{{ ev.registrations ?? 86 }}</span>
                </div>
                <div class="kv-colon-row">
                  <span class="kv-lbl">Venue</span>
                  <span style="color: #9AA294;">:</span>
                  <span class="kv-val" style="font-weight: 600;">{{ ev.venue || 'Coonoor Training Center, Coonoor' }}</span>
                </div>
                <div class="kv-colon-row">
                  <span class="kv-lbl">Mode</span>
                  <span style="color: #9AA294;">:</span>
                  <span class="kv-val" style="font-weight: 600;">{{ ev.mode || 'Offline' }}</span>
                </div>
                <div class="kv-colon-row">
                  <span class="kv-lbl">Capacity</span>
                  <span style="color: #9AA294;">:</span>
                  <span class="kv-val" style="font-weight: 600;">{{ ev.capacity ?? 100 }}</span>
                </div>
                <div class="kv-colon-row">
                  <span class="kv-lbl">Resources</span>
                  <span style="color: #9AA294;">:</span>
                  <span class="kv-val" style="font-weight: 600;">{{ ev.resources || 'Training materials, soil testing kits, handouts' }}</span>
                </div>
              </div>
            </div>

            <div class="tohfa-section-card" style="margin-bottom: 0;">
              <div class="tohfa-section-card-head">
                <h3 class="tohfa-section-card-title">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path>
                    <circle cx="12" cy="10" r="3"></circle>
                  </svg>
                  <span>Zones & Audience</span>
                </h3>
              </div>
              <div class="tohfa-section-card-body">
                <div class="zones-highlight-bar">
                  <span style="font-size: 12px; font-weight: 800; color: #8A4E15;">
                    Selected Zones ({{ (ev.selectedZones || ['Coonoor Zone', 'Kotagiri Zone']).length }})
                  </span>
                  <span
                    *ngFor="let zoneName of (ev.selectedZones || ['Coonoor Zone', 'Kotagiri Zone'])"
                    class="zone-chip-pill"
                  >
                    {{ zoneName }}
                  </span>
                </div>
                <div class="kv-colon-row" style="border-bottom: none; padding-bottom: 0;">
                  <span class="kv-lbl">Target Audience</span>
                  <span style="color: #9AA294;">:</span>
                  <span class="kv-val">{{ ev.targetAudienceSummary || 'Farmers in selected zones' }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      }
    </ng-container>

    <!-- ========================================================================= -->
    <!-- SCREEN 8C: EDIT EVENT (Exact Uploaded Screenshot 1)                       -->
    <!-- ========================================================================= -->
    <ng-container *ngIf="currentView() === 'edit_platform_event'">
      <div class="detail-header-bar" style="margin-bottom: 18px;">
        <div style="display: flex; align-items: center; gap: 12px;">
          <button
            type="button"
            class="detail-icon-back-btn"
            title="Back"
            (click)="cancelEditPlatformEvent()"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <line x1="19" y1="12" x2="5" y2="12"></line>
              <polyline points="12 19 5 12 12 5"></polyline>
            </svg>
          </button>
          <h1 class="page-title" style="font-size: 20px; display: flex; align-items: center; gap: 9px;">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1">
              <rect x="3" y="4" width="18" height="18" rx="2"></rect>
              <line x1="16" y1="2" x2="16" y2="6"></line>
              <line x1="8" y1="2" x2="8" y2="6"></line>
              <line x1="3" y1="10" x2="21" y2="10"></line>
            </svg>
            <span>Edit Event</span>
          </h1>
          <span
            [class.badge-harvest]="editEventDraft.status === 'Draft'"
            [class.badge-optimal]="editEventDraft.status === 'Published'"
            [class.badge-planned]="editEventDraft.status === 'Upcoming'"
            style="font-size: 11px; padding: 4px 12px; border-radius: 999px;"
          >
            {{ editEventDraft.status }}
          </span>
        </div>

        <div style="display: flex; align-items: center; gap: 10px;">
          <button
            type="button"
            class="detail-action-btn-outline edit"
            style="border-color: #E2B88E; color: #7A3E0E;"
            (click)="switchEditEventToView()"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#E48932" stroke-width="2.2">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
              <circle cx="12" cy="12" r="3"></circle>
            </svg>
            <span>View Event</span>
          </button>
          <button
            type="button"
            class="btn-primary"
            (click)="saveEditedPlatformEvent()"
            style="display: inline-flex; align-items: center; gap: 7px; padding: 8px 18px; font-size: 12.5px; font-weight: 700; border-radius: 10px;"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
              <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path>
              <polyline points="17 21 17 13 7 13 7 21"></polyline>
              <polyline points="7 3 7 8 15 8"></polyline>
            </svg>
            <span>Save Changes</span>
          </button>
          <button
            type="button"
            class="btn-secondary"
            (click)="cancelEditPlatformEvent()"
            style="padding: 8px 18px; font-size: 12.5px; font-weight: 700; border-radius: 10px; background: #ffffff; border: 1px solid #D9D2C5; color: var(--tohfa-ink, #1D2420);"
          >
            Cancel
          </button>
        </div>
      </div>

      <!-- Section 1 · Event information -->
      <div class="form-card-panel" style="padding: 24px 26px; border-radius: 14px;">
        <h3 class="form-section-header">Section 1 · Event information</h3>

        <div class="form-grid-2col" style="gap: 22px; margin-bottom: 18px;">
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 12px;">Event Title <span style="color: #B3261E;">*</span></label>
            <input type="text" [(ngModel)]="editEventDraft.title" class="event-form-input" />
          </div>

          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 12px;">Event Type <span style="color: #B3261E;">*</span></label>
            <div class="input-with-action" style="gap: 10px;">
              <select [(ngModel)]="editEventDraft.type" class="event-form-input" style="flex: 1; font-weight: 600;">
                <option *ngFor="let et of eventTypeOptions" [value]="et">{{ et }}</option>
              </select>
              <button type="button" class="btn-event-type-add" (click)="addEventTypeOption()">+ Add</button>
            </div>
          </div>
        </div>

        <div class="form-grid-2col" style="gap: 22px; margin-bottom: 18px; align-items: start;">
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 12px;">Event Banner</label>
            @if (editEventDraft.hasBanner) {
              <div class="edit-banner-preview">
                @if (editEventDraft.bannerDataUrl) {
                  <img
                    [src]="editEventDraft.bannerDataUrl"
                    alt="Event banner preview"
                    style="position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover;"
                  />
                  <div style="position: absolute; inset: 0; background: linear-gradient(90deg, rgba(20, 38, 12, 0.72), rgba(20, 38, 12, 0.2));"></div>
                }
                <div style="position: relative; z-index: 1;">
                  <div style="font-size: 10.5px; font-weight: 800; color: #E2F3D5; letter-spacing: 0.4px; margin-bottom: 4px;">
                    TOHFA
                  </div>
                  <div style="font-size: 16px; font-weight: 800; color: #ffffff; line-height: 1.2; max-width: 240px;">
                    {{ editEventDraft.title || 'Event Banner' }}
                  </div>
                  <div style="font-size: 11px; color: #F5F2EA; margin-top: 4px;">
                    Training for Farmers
                  </div>
                </div>
                <button
                  type="button"
                  class="banner-delete-btn"
                  title="Remove banner"
                  (click)="editEventDraft.hasBanner = false; editEventDraft.bannerDataUrl = ''"
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <polyline points="3 6 5 6 21 6"></polyline>
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                  </svg>
                </button>
                <label class="banner-change-btn">
                  <input type="file" accept="image/*" style="display: none;" (change)="onEditBannerSelected($event)" />
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                    <polyline points="17 8 12 3 7 8"></polyline>
                    <line x1="12" y1="3" x2="12" y2="15"></line>
                  </svg>
                  <span>Change Banner</span>
                </label>
              </div>
            } @else {
              <label class="upload-banner-box-compact" style="height: 120px;">
                <input type="file" accept="image/*" style="display: none;" (change)="onEditBannerSelected($event)" />
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#8A4E15" stroke-width="1.9">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                  <polyline points="17 8 12 3 7 8"></polyline>
                  <line x1="12" y1="3" x2="12" y2="15"></line>
                </svg>
                <span style="font-size: 12.5px; font-weight: 700; color: #7A3E0E;">Upload</span>
              </label>
            }
          </div>

          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 12px;">Description</label>
            <textarea
              class="form-textarea"
              [(ngModel)]="editEventDraft.description"
              style="height: 120px; min-height: 120px; border-radius: 12px; padding: 12px 14px; font-size: 12.5px;"
            ></textarea>
          </div>
        </div>

        <div class="form-grid-2col" style="gap: 22px; margin-bottom: 0;">
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 12px;">Event Location</label>
            <input type="text" [(ngModel)]="editEventDraft.location" class="event-form-input" />
          </div>

          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 12px;">Event Registration Link</label>
            <div style="position: relative;">
              <svg
                style="position: absolute; left: 12px; top: 50%; transform: translateY(-50%); color: #5C6B63;"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
              >
                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>
                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>
              </svg>
              <input
                type="text"
                [(ngModel)]="editEventDraft.registrationLink"
                class="event-form-input"
                style="padding-left: 36px;"
              />
            </div>
          </div>
        </div>
      </div>

      <!-- Section 2 · Schedule -->
      <div class="form-card-panel" style="padding: 24px 26px; border-radius: 14px;">
        <h3 class="form-section-header">Section 2 · Schedule</h3>

        <div class="form-grid-2col" style="gap: 18px 22px; margin-bottom: 0;">
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 12px;">Start Date</label>
            <input type="date" [(ngModel)]="editEventDraft.startDate" class="event-form-input" />
          </div>
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 12px;">End Date</label>
            <input type="date" [(ngModel)]="editEventDraft.endDate" class="event-form-input" />
          </div>
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 12px;">Start Time</label>
            <input type="time" [(ngModel)]="editEventDraft.startTime" class="event-form-input" />
          </div>
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" style="font-size: 12px;">End Time</label>
            <input type="time" [(ngModel)]="editEventDraft.endTime" class="event-form-input" />
          </div>
        </div>
      </div>

      <!-- Section 3 · Audience & visibility -->
      <div class="form-card-panel" style="padding: 24px 26px; border-radius: 14px; margin-bottom: 0;">
        <h3 class="form-section-header">Section 3 · Audience & visibility</h3>

        <div class="audience-visibility-row">
          <div class="form-group" style="margin-bottom: 0; flex: 0 0 340px; max-width: 100%;">
            <label class="form-label" style="font-size: 12px;">Target Audience</label>
            <select [(ngModel)]="editEventDraft.targetAudience" class="event-form-input" style="font-weight: 600;">
              <option>All Farmers</option>
              <option>Vegetable Farmers</option>
              <option>Organic Certified Only</option>
              <option>Selected Zones (Coonoor, Kotagiri)</option>
              <option>Selected Zones (Ooty, Coonoor)</option>
              <option>Selected Zones (Kotagiri, Gudalur)</option>
              <option>Farmer Admins</option>
            </select>
          </div>

          <div class="audience-confirm-check">
            <input
              type="checkbox"
              id="edit_audience_confirm"
              [(ngModel)]="editEventDraft.confirmed"
              style="width: 18px; height: 18px; border-radius: 5px; accent-color: var(--tohfa-amber, #E48932); cursor: pointer;"
            />
            <label for="edit_audience_confirm" style="font-size: 12.5px; font-weight: 700; color: var(--tohfa-ink, #1D2420); cursor: pointer;">
              I have confirmed the target audience (needed to publish).
            </label>
          </div>
        </div>
      </div>

      <div style="display: flex; justify-content: flex-end; gap: 12px; margin-top: 22px;">
        <button
          type="button"
          class="btn-primary"
          (click)="saveEditedPlatformEvent()"
          style="display: inline-flex; align-items: center; gap: 7px; padding: 11px 24px; font-size: 13px; font-weight: 700; border-radius: 10px;"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
            <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path>
            <polyline points="17 21 17 13 7 13 7 21"></polyline>
            <polyline points="7 3 7 8 15 8"></polyline>
          </svg>
          <span>Save Changes</span>
        </button>
        <button
          type="button"
          class="btn-secondary"
          (click)="cancelEditPlatformEvent()"
          style="padding: 11px 24px; font-size: 13px; font-weight: 700; border-radius: 10px; background: #ffffff; border: 1px solid #D9D2C5; color: var(--tohfa-ink, #1D2420);"
        >
          Cancel
        </button>
      </div>
    </ng-container>

    <!-- ========================================================================= -->
    <!-- SCREEN 9: PRODUCT LISTINGS (24 pending · 8 farmers)                       -->
    <!-- ========================================================================= -->
    <ng-container *ngIf="currentView() === 'product_listings'">
      <div class="page-header" style="margin-bottom: 16px;">
        <div style="display: flex; align-items: center; gap: 14px;">
          <div
            class="crop-type-badge-box"
            style="width: 42px; height: 42px; border-radius: 10px; background: #FBEEDE; color: #E48932;"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"></path>
              <path d="m3.3 7 8.7 5 8.7-5"></path>
              <path d="M12 22V12"></path>
            </svg>
          </div>
          <div>
            <h1 class="page-title" style="font-size: 20px; line-height: 1.2;">Product Listings</h1>
            <p class="page-subtitle" style="margin-top: 2px; font-size: 11.5px;">24 pending · 8 farmers</p>
          </div>
        </div>

        <div style="display: flex; align-items: center; gap: 10px;">
          <button
            *ngIf="listingsFromDashboard()"
            type="button"
            class="btn-back-link"
            style="margin-bottom: 0; background: #ffffff; border: 1px solid var(--tohfa-border, #E4E0D3); color: var(--tohfa-ink, #1D2420); padding: 7px 14px; border-radius: 8px; font-size: 12px; font-weight: 600;"
            (click)="backToDashboardFromListings()"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="15 18 9 12 15 6"></polyline>
            </svg>
            Back to Dashboard
          </button>
          <button
            type="button"
            class="crop-type-info-btn"
            style="width: 36px; height: 36px; border-radius: 10px; background: #FBEEDE; border: 1px solid #F0DFC8; color: #E48932;"
            title="Reset Filters"
            (click)="resetListingFilters()"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="4" y1="21" x2="4" y2="14"></line>
              <line x1="4" y1="10" x2="4" y2="3"></line>
              <line x1="12" y1="21" x2="12" y2="12"></line>
              <line x1="12" y1="8" x2="12" y2="3"></line>
              <line x1="20" y1="21" x2="20" y2="16"></line>
              <line x1="20" y1="12" x2="20" y2="3"></line>
            </svg>
          </button>
        </div>
      </div>

      <!-- Single-Row Filter Bar -->
      <div class="pl-filter-bar">
        <div style="position: relative; flex: 1 1 220px; min-width: 190px;">
          <input
            type="text"
            [(ngModel)]="listingSearchQuery"
            (ngModelChange)="listingPage.set(1)"
            placeholder="Listing ID, Farmer, Product, Crop"
            style="width: 100%; height: 38px; padding: 0 12px 0 34px; background: #ffffff; border: 1px solid var(--tohfa-border, #E4E0D3); border-radius: 8px; font-family: inherit; font-size: 11.5px; color: #1D2420; outline: none; box-sizing: border-box;"
          />
          <svg style="position: absolute; left: 10px; top: 50%; transform: translateY(-50%); color: #9AA294;" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
        </div>

        <select [(ngModel)]="listingFarmerFilter" (ngModelChange)="listingPage.set(1)" class="pl-filter-select">
          <option value="All">All Farmers</option>
          <option value="Ramesh">Ramesh</option>
          <option value="Kumar">Kumar</option>
          <option value="Suresh Chakravarthi">Suresh Chakravarthi</option>
          <option value="Lakshmi">Lakshmi</option>
          <option value="Venkatesan">Venkatesan</option>
          <option value="Murugan">Murugan</option>
          <option value="Revathi">Revathi</option>
          <option value="Selvi">Selvi</option>
        </select>

        <select [(ngModel)]="listingProductFilter" (ngModelChange)="listingPage.set(1)" class="pl-filter-select">
          <option value="All">All Products</option>
          <option value="Tomato">Tomato</option>
          <option value="Carrot">Carrot</option>
          <option value="Beans">Beans</option>
          <option value="Onion">Onion</option>
          <option value="Potato">Potato</option>
          <option value="Cabbage">Cabbage</option>
        </select>

        <select [(ngModel)]="listingGradeFilter" (ngModelChange)="listingPage.set(1)" class="pl-filter-select">
          <option value="All">All Grades</option>
          <option value="Grade 1">Grade 1</option>
          <option value="Grade 2">Grade 2</option>
        </select>

        <select [(ngModel)]="listingStatusFilter" (ngModelChange)="listingPage.set(1)" class="pl-filter-select">
          <option value="All">All Status</option>
          <option value="Pending View">Pending View</option>
          <option value="Pending Review">Pending Review</option>
          <option value="Approved">Approved</option>
          <option value="Rejected">Rejected</option>
        </select>

        <button
          type="button"
          class="btn-secondary"
          (click)="resetListingFilters()"
          style="height: 38px; padding: 0 13px; font-family: inherit; font-size: 11.5px; font-weight: 700; color: #1D2420; border-radius: 8px; background: #ffffff; border: 1px solid var(--tohfa-border, #E4E0D3); white-space: nowrap; flex-shrink: 0;"
        >
          ↻ Reset
        </button>

        <button
          type="button"
          (click)="exportProductListingsCsv()"
          style="height: 38px; padding: 0 16px; font-family: inherit; font-size: 11.5px; font-weight: 700; color: #ffffff; background: var(--tohfa-amber, #E48932); border: none; border-radius: 8px; display: inline-flex; align-items: center; gap: 6px; cursor: pointer; white-space: nowrap; flex-shrink: 0;"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
            <polyline points="7 10 12 15 17 10"></polyline>
            <line x1="12" y1="15" x2="12" y2="3"></line>
          </svg>
          <span>Export</span>
        </button>
      </div>

      <!-- Listings Table -->
      <div class="table-card" style="margin-bottom: 14px; border-radius: 12px;">
        <table class="custom-table">
          <thead>
            <tr>
              <th>#</th>
              <th>LISTING ID</th>
              <th>FARMER</th>
              <th>PRODUCT</th>
              <th>GRADE</th>
              <th>QUANTITY</th>
              <th>PRICE/KG</th>
              <th>SUBMITTED</th>
              <th>STATUS</th>
              <th>ACTIONS</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let item of paginatedProductListings()" (click)="openFarmerProduceList(item)" style="cursor: pointer;">
              <td style="color: #6B7280; font-weight: 600;">{{ item.id }}</td>
              <td style="color: #2563EB; font-weight: 700; white-space: nowrap;">{{ item.listingId }}</td>
              <td>
                <div style="display: flex; align-items: center; gap: 8px; max-width: 115px;">
                  <span class="farmer-mini-avatar">{{ item.farmer.charAt(0) }}</span>
                  <span style="font-weight: 600; color: var(--tohfa-ink, #1D2420); line-height: 1.25;">{{ item.farmer }}</span>
                </div>
              </td>
              <td style="font-weight: 700;">{{ item.product }}</td>
              <td><span style="font-size: 11px; font-weight: 600; color: #5C6B63; white-space: nowrap;">{{ item.grade }}</span></td>
              <td style="font-weight: 700; white-space: nowrap;">{{ item.quantity }}</td>
              <td style="font-weight: 700; color: var(--tohfa-ink, #1D2420); white-space: nowrap;">{{ item.pricePerKg }}</td>
              <td style="color: #6B7280; font-size: 11px; white-space: nowrap;">{{ item.submitted }}</td>
              <td>
                <span
                  [class.table-badge-neutral]="item.status === 'Pending View'"
                  [class.table-badge-pending]="item.status === 'Pending Review'"
                  [class.table-badge-approved]="item.status === 'Approved'"
                  [class.table-badge-rejected]="item.status === 'Rejected'"
                >
                  {{ item.status }}
                </span>
              </td>
              <td>
                <button
                  type="button"
                  class="btn-secondary"
                  (click)="$event.stopPropagation(); openFarmerProduceList(item)"
                  style="padding: 5px 11px; font-size: 11px; font-weight: 700; color: var(--tohfa-ink, #1D2420); display: inline-flex; align-items: center; gap: 5px; background: #ffffff; border: 1px solid var(--tohfa-border, #E4E0D3); border-radius: 7px; white-space: nowrap;"
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                    <circle cx="12" cy="12" r="3"></circle>
                  </svg>
                  <span>View</span>
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Pagination Footer -->
      <div class="compare-footer-row" style="margin-top: 12px;">
        <span>
          Showing {{ listingRangeStart() }} – {{ listingRangeEnd() }} of {{ filteredProductListings().length }} listings
        </span>
        <div style="display: flex; align-items: center; gap: 12px;">
          <span style="font-size: 11px; color: var(--tohfa-slate, #5C6B63);">
            Rows per page: <strong style="color: var(--tohfa-ink, #1D2420);">15</strong>
          </span>
          <div class="compare-page-row">
            <button
              type="button"
              class="compare-page-btn"
              [disabled]="listingPage() <= 1"
              (click)="setListingPage(listingPage() - 1)"
            >
              ‹
            </button>
            <button
              *ngFor="let p of listingPageNumbers()"
              type="button"
              class="compare-page-btn"
              [class.active]="listingPage() === p"
              (click)="setListingPage(p)"
            >
              {{ p }}
            </button>
            <button
              type="button"
              class="compare-page-btn"
              [disabled]="listingPage() >= listingTotalPages()"
              (click)="setListingPage(listingPage() + 1)"
            >
              ›
            </button>
          </div>
        </div>
      </div>
    </ng-container>

    <!-- ========================================================================= -->
    <!-- SCREEN 10: FARMER PRODUCE LIST (Ramesh Kumar Farm - Screenshot 5)         -->
    <!-- ========================================================================= -->
    <ng-container *ngIf="currentView() === 'listing_farmer_detail'">
      <div class="page-header" style="margin-bottom: 18px;">
        <div class="page-title-row">
          <button type="button" class="btn-back-link" (click)="setProduceView('product_listings')">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <line x1="19" y1="12" x2="5" y2="12"></line>
              <polyline points="12 19 5 12 12 5"></polyline>
            </svg>
            <span>Back to Product Listings</span>
          </button>
          <div style="display: flex; align-items: center; gap: 12px;">
            <div class="crop-type-badge-box" style="width: 36px; height: 36px; background: #FBEEDE; color: #8A4E15;">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M7 20h10"></path>
                <path d="M10 20c5.5-2.5.8-6.4 3-10"></path>
                <path d="M9.5 9.4c1.1.8 1.8 2.2 2.3 3.7-2 .4-3.5.4-4.8-.3"></path>
              </svg>
            </div>
            <h1 class="page-title" style="font-size: 20px;">{{ activeListingFarmer().farmTitle }}</h1>
          </div>
        </div>
      </div>

      <!-- Farmer Information -->
      <h3 style="font-size: 13.5px; font-weight: 800; color: var(--tohfa-brown, #8A4E15); margin: 0 0 10px 0;">Farmer Information</h3>
      <div class="crop-meta-card" style="padding: 16px 22px; margin-bottom: 20px;">
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 14px 32px;">
          <div style="padding-bottom: 12px; border-bottom: 1px solid #F3F0E7;">
            <span style="font-size: 11px; color: var(--tohfa-slate, #5C6B63); display: block; margin-bottom: 3px;">Farmer</span>
            <span style="font-size: 13px; font-weight: 800; color: var(--tohfa-ink, #1D2420);">{{ activeListingFarmer().farmerName }}</span>
          </div>
          <div style="padding-bottom: 12px; border-bottom: 1px solid #F3F0E7;">
            <span style="font-size: 11px; color: var(--tohfa-slate, #5C6B63); display: block; margin-bottom: 3px;">Farmer ID</span>
            <span style="font-size: 13px; font-weight: 800; color: var(--tohfa-ink, #1D2420);">{{ activeListingFarmer().farmerId }}</span>
          </div>
          <div>
            <span style="font-size: 11px; color: var(--tohfa-slate, #5C6B63); display: block; margin-bottom: 3px;">Zone</span>
            <span style="font-size: 13px; font-weight: 800; color: var(--tohfa-ink, #1D2420);">{{ activeListingFarmer().zone }}</span>
          </div>
          <div>
            <span style="font-size: 11px; color: var(--tohfa-slate, #5C6B63); display: block; margin-bottom: 3px;">Farming Method</span>
            <span style="font-size: 13px; font-weight: 800; color: var(--tohfa-ink, #1D2420);">{{ activeListingFarmer().method }}</span>
          </div>
        </div>
      </div>

      <!-- Produce List -->
      <h3 style="font-size: 13.5px; font-weight: 800; color: var(--tohfa-brown, #8A4E15); margin: 0 0 10px 0;">Produce List</h3>
      <div class="table-card" style="margin-bottom: 18px;">
        <table class="custom-table">
          <thead>
            <tr>
              <th>#</th>
              <th>PRODUCT</th>
              <th>GRADE</th>
              <th>QUANTITY</th>
              <th>PRICE/KG</th>
              <th>STATUS</th>
              <th>ACTIONS</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let item of farmerProduceItems">
              <td style="color: #6B7280; font-weight: 600;">{{ item.id }}</td>
              <td>
                <span style="display: inline-flex; align-items: center; gap: 7px; font-weight: 700; color: var(--tohfa-ink, #1D2420);">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" [attr.stroke]="item.produce === 'Tomato' ? '#B3261E' : '#1E8E5A'" stroke-width="2">
                    <circle cx="12" cy="13" r="7"></circle>
                    <path d="M12 6c0-1.5 1-2.5 2.5-2.5"></path>
                  </svg>
                  <span>{{ item.produce }}</span>
                </span>
              </td>
              <td><span style="font-size: 11px; font-weight: 600; color: #5C6B63;">{{ item.grade }}</span></td>
              <td style="font-weight: 700;">{{ item.quantity }}</td>
              <td style="font-weight: 700; color: var(--tohfa-ink, #1D2420);">{{ item.pricePerKg }}</td>
              <td>
                <span
                  [class.table-badge-neutral]="item.status === 'Pending View'"
                  [class.table-badge-approved]="item.status === 'Approved'"
                >
                  {{ item.status }}
                </span>
              </td>
              <td>
                <button
                  type="button"
                  class="btn-review-outline"
                  (click)="reviewFarmerProduce(item)"
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M12 20h9"></path>
                    <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"></path>
                  </svg>
                  <span>Review</span>
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Bottom Right Approve Button -->
      <div style="display: flex; justify-content: flex-end;">
        <button
          type="button"
          class="btn-primary"
          (click)="approveAllFarmerProduce()"
          style="padding: 10px 30px; font-size: 13px; font-weight: 700; border-radius: 9px;"
        >
          Approve
        </button>
      </div>
    </ng-container>

    <!-- ========================================================================= -->
    <!-- MODALS: CROP QUICK-PICKER, VIEW CROP, DEACTIVATE/ACTIVATE                -->
    <!-- ========================================================================= -->
    <!-- Modal 1: Quick-Add / Select Option for Crop Form Fields -->
    <div *ngIf="cropPickerField()" class="tohfa-modal-backdrop" (click)="cropPickerField.set(null)">
      <div class="tohfa-modal-card" style="max-width: 480px;" (click)="$event.stopPropagation()">
        <div class="tohfa-modal-header">
          <h3 style="margin: 0; font-size: 14px; font-weight: 800; color: var(--tohfa-ink, #1D2420);">
            Select or Add {{ activeCropPickerTitle }}
          </h3>
          <button type="button" (click)="cropPickerField.set(null)" style="background: none; border: none; font-size: 16px; cursor: pointer;">✕</button>
        </div>
        <div class="tohfa-modal-body">
          <div class="form-group">
            <label class="form-label">Search {{ activeCropPickerTitle }}</label>
            <input
              type="text"
              class="form-input"
              [ngModel]="cropPickerSearch()"
              (ngModelChange)="cropPickerSearch.set($event)"
              placeholder="Search existing options..."
            />
          </div>

          <div style="display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; max-height: 190px; overflow-y: auto;">
            <button
              type="button"
              *ngFor="let opt of filteredCropPickerOptions"
              class="crop-picker-chip"
              [class.selected]="isCropPickerOptionSelected(opt)"
              (click)="selectCropPickerOption(opt)"
            >
              <span>{{ opt }}</span>
              <span *ngIf="isCropPickerOptionSelected(opt)" style="font-size: 11px;">✓</span>
            </button>
            <span *ngIf="filteredCropPickerOptions.length === 0" style="font-size: 11.5px; color: var(--tohfa-slate, #5C6B63);">
              No matching presets. Add a custom value below.
            </span>
          </div>

          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label">Add Custom {{ activeCropPickerTitle }}</label>
            <div style="display: flex; gap: 8px;">
              <input
                type="text"
                class="form-input"
                [ngModel]="cropPickerCustomValue()"
                (ngModelChange)="cropPickerCustomValue.set($event)"
                (keydown.enter)="addCustomCropPickerOption()"
                placeholder="Type new value..."
              />
              <button type="button" class="btn-primary" style="white-space: nowrap;" (click)="addCustomCropPickerOption()">+ Add</button>
            </div>
          </div>
        </div>
        <div class="tohfa-modal-footer">
          <button type="button" class="btn-primary" (click)="cropPickerField.set(null)">Done</button>
        </div>
      </div>
    </div>

    <!-- Modal 2: View Crop Type -->
    <div *ngIf="showViewCropModal() && viewingCrop()" class="tohfa-modal-backdrop" (click)="showViewCropModal.set(false)">
      <div class="tohfa-modal-card" (click)="$event.stopPropagation()">
        <div class="tohfa-modal-header">
          <div style="display: flex; align-items: center; gap: 8px;">
            <span style="font-size: 16px;">🌱</span>
            <h3 style="margin: 0; font-size: 14px; font-weight: 800; color: var(--tohfa-ink, #1D2420);">
              {{ viewingCrop()?.name }} · {{ viewingCrop()?.cropId }}
            </h3>
          </div>
          <button type="button" (click)="showViewCropModal.set(false)" style="background: none; border: none; font-size: 16px; cursor: pointer;">✕</button>
        </div>
        <div class="tohfa-modal-body">
          <div class="kv-list">
            <div class="kv-row">
              <span class="kv-lbl">Crop ID</span>
              <span class="kv-val" style="font-weight: 800;">{{ viewingCrop()?.cropId }}</span>
            </div>
            <div class="kv-row">
              <span class="kv-lbl">Common Name</span>
              <span class="kv-val">{{ viewingCrop()?.name }}</span>
            </div>
            <div class="kv-row">
              <span class="kv-lbl">Vernacular / Local</span>
              <span class="kv-val">{{ viewingCrop()?.localName }}</span>
            </div>
            <div class="kv-row">
              <span class="kv-lbl">Category</span>
              <span class="kv-val">{{ viewingCrop()?.category }}</span>
            </div>
            <div class="kv-row">
              <span class="kv-lbl">Status</span>
              <span class="kv-val">
                <span
                  [class.badge-optimal]="viewingCrop()?.status === 'Active'"
                  [class.badge-applied]="viewingCrop()?.status === 'Inactive'"
                  style="font-size: 10px; padding: 2px 8px; border-radius: 4px;"
                >
                  {{ viewingCrop()?.status }}
                </span>
              </span>
            </div>
            <div class="kv-row">
              <span class="kv-lbl">Default Duration</span>
              <span class="kv-val">{{ viewingCrop()?.defaultDurationDays || 90 }} Days</span>
            </div>
            <div class="kv-row">
              <span class="kv-lbl">Created By</span>
              <span class="kv-val">{{ viewingCrop()?.createdBy }}</span>
            </div>
            <div class="kv-row">
              <span class="kv-lbl">Last Updated</span>
              <span class="kv-val">{{ viewingCrop()?.lastUpdated }}</span>
            </div>
          </div>
        </div>
        <div class="tohfa-modal-footer">
          <button type="button" class="btn-primary" (click)="switchToEditFromView()">Edit Crop</button>
          <button type="button" class="btn-back-link" (click)="showViewCropModal.set(false)">Close</button>
        </div>
      </div>
    </div>

    <!-- Modal 4: Deactivate / Activate Confirmation -->
    <div *ngIf="showDeactivateModal() && deactivatingCrop()" class="tohfa-modal-backdrop" (click)="showDeactivateModal.set(false)">
      <div class="tohfa-modal-card" style="max-width: 440px;" (click)="$event.stopPropagation()">
        <div class="tohfa-modal-header">
          <h3 style="margin: 0; font-size: 14px; font-weight: 800; color: var(--tohfa-ink, #1D2420);">
            {{ deactivatingCrop()?.status === 'Active' ? 'Deactivate' : 'Activate' }} Crop Type?
          </h3>
          <button type="button" (click)="showDeactivateModal.set(false)" style="background: none; border: none; font-size: 16px; cursor: pointer;">✕</button>
        </div>
        <div class="tohfa-modal-body">
          <p style="margin: 0; font-size: 12px; color: var(--tohfa-ink, #1D2420); line-height: 1.5;">
            Are you sure you want to {{ deactivatingCrop()?.status === 'Active' ? 'deactivate' : 'activate' }}
            <strong>{{ deactivatingCrop()?.name }} ({{ deactivatingCrop()?.cropId }})</strong>?
          </p>
          <p *ngIf="deactivatingCrop()?.status === 'Active'" style="margin: 8px 0 0 0; font-size: 11px; color: #DC2626;">
            Deactivated crops will not appear in farmers' active planting options.
          </p>
        </div>
        <div class="tohfa-modal-footer">
          <button type="button" class="btn-back-link" (click)="showDeactivateModal.set(false)">Cancel</button>
          <button
            type="button"
            [style.background]="deactivatingCrop()?.status === 'Active' ? '#DC2626' : 'var(--ok, #1E8E5A)'"
            style="color: #ffffff; border: none; padding: 8px 16px; border-radius: 8px; font-weight: 700; font-size: 12px; cursor: pointer;"
            (click)="confirmToggleStatus()"
          >
            Confirm {{ deactivatingCrop()?.status === 'Active' ? 'Deactivation' : 'Activation' }}
          </button>
        </div>
      </div>
    </div>

    <!-- Modal 4B: Retire / Activate Diary Activity Confirmation -->
    <div *ngIf="diaryStatusTarget() as actTarget" class="tohfa-modal-backdrop" (click)="diaryStatusTarget.set(null)">
      <div class="tohfa-modal-card" style="max-width: 440px;" (click)="$event.stopPropagation()">
        <div class="tohfa-modal-header">
          <h3 style="margin: 0; font-size: 14px; font-weight: 800; color: var(--tohfa-ink, #1D2420);">
            {{ actTarget.status === 'Active' ? 'Retire' : 'Activate' }} Activity Type?
          </h3>
          <button
            type="button"
            (click)="diaryStatusTarget.set(null)"
            style="background: none; border: none; color: var(--tohfa-ink, #1D2420); font-size: 16px; padding: 2px 6px; cursor: pointer;"
          >
            ✕
          </button>
        </div>
        <div class="tohfa-modal-body">
          <p style="margin: 0; font-size: 12px; color: var(--tohfa-ink, #1D2420); line-height: 1.5;">
            Are you sure you want to {{ actTarget.status === 'Active' ? 'retire' : 'activate' }}
            <strong>{{ actTarget.categoryName }} ({{ actTarget.activityCode }})</strong>?
          </p>
          <p *ngIf="actTarget.status === 'Active'" style="margin: 8px 0 0 0; font-size: 11px; color: #DC2626;">
            Retired activity types will no longer be selectable for new crop diary entries.
          </p>
          <p *ngIf="actTarget.status !== 'Active'" style="margin: 8px 0 0 0; font-size: 11px; color: var(--ok, #1E8E5A);">
            Activated activity types will become available again across crop diary logging.
          </p>
        </div>
        <div class="tohfa-modal-footer">
          <button type="button" class="btn-back-link" (click)="diaryStatusTarget.set(null)">Cancel</button>
          <button
            type="button"
            [style.background]="actTarget.status === 'Active' ? '#DC2626' : 'var(--ok, #1E8E5A)'"
            style="color: #ffffff; border: none; padding: 8px 16px; border-radius: 8px; font-weight: 700; font-size: 12px; cursor: pointer;"
            (click)="confirmToggleDiaryActivityStatus()"
          >
            Confirm {{ actTarget.status === 'Active' ? 'Retirement' : 'Activation' }}
          </button>
        </div>
      </div>
    </div>

    <!-- Modal 5: Compare Crop Cycles Modal (Screenshot 2) -->
    <div *ngIf="showCompareModal()" class="tohfa-modal-backdrop" (click)="showCompareModal.set(false)">
      <div class="tohfa-modal-card" style="max-width: 660px; border-radius: 16px;" (click)="$event.stopPropagation()">
        <div class="tohfa-modal-header" style="border-bottom: none; padding: 20px 24px 10px;">
          <div style="display: flex; align-items: center; gap: 10px;">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--tohfa-amber, #E48932)" stroke-width="2.2">
              <path d="M12 3v18"></path>
              <path d="M5 7h14"></path>
              <path d="M3 14l2-7 2 7a2 2 0 0 1-4 0Z"></path>
              <path d="M17 14l2-7 2 7a2 2 0 0 1-4 0Z"></path>
            </svg>
            <h3 style="margin: 0; font-size: 17px; font-weight: 800; color: var(--tohfa-ink, #1D2420);">
              Compare Crop Cycles
            </h3>
          </div>
          <button type="button" (click)="showCompareModal.set(false)" style="background: none; border: none; font-size: 16px; color: #5C6B63; cursor: pointer;">✕</button>
        </div>

        <div class="tohfa-modal-body" style="padding: 8px 24px 18px;">
          <div style="border: 1px solid #F0DFC8; border-radius: 12px; overflow: hidden;">
            <table class="custom-table compare-dialog-table" style="width: 100%;">
              <thead>
                <tr style="background: #FCF4EA;">
                  <th style="width: 190px; color: #8A4E15;">Field</th>
                  <th style="color: #8A4E15;">{{ getCompareItem(0)?.cropRecordId || 'CR-2026-0040' }}</th>
                  <th style="color: #8A4E15;">{{ getCompareItem(1)?.cropRecordId || 'CR-2026-0031' }}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style="color: var(--tohfa-slate, #5C6B63); font-weight: 600;">
                    <span style="display: inline-flex; align-items: center; gap: 8px;">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#E48932" stroke-width="2">
                        <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"></path>
                      </svg>
                      <span>Crop</span>
                    </span>
                  </td>
                  <td style="font-weight: 800; color: var(--tohfa-ink, #1D2420);">{{ compareCropName(0, 'Potato') }}</td>
                  <td style="font-weight: 800; color: var(--tohfa-ink, #1D2420);">{{ compareCropName(1, 'Cabbage') }}</td>
                </tr>
                <tr>
                  <td style="color: var(--tohfa-slate, #5C6B63); font-weight: 600;">
                    <span style="display: inline-flex; align-items: center; gap: 8px;">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#E48932" stroke-width="2">
                        <rect width="18" height="18" x="3" y="4" rx="2"></rect>
                        <line x1="16" y1="2" x2="16" y2="6"></line>
                        <line x1="8" y1="2" x2="8" y2="6"></line>
                        <line x1="3" y1="10" x2="21" y2="10"></line>
                      </svg>
                      <span>Season</span>
                    </span>
                  </td>
                  <td style="font-weight: 700;">{{ compareCropSeason(0, 'Winter 2026') }}</td>
                  <td style="font-weight: 700;">{{ compareCropSeason(1, 'Winter 2026') }}</td>
                </tr>
                <tr>
                  <td style="color: var(--tohfa-slate, #5C6B63); font-weight: 600;">
                    <span style="display: inline-flex; align-items: center; gap: 8px;">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#E48932" stroke-width="2">
                        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path>
                        <circle cx="12" cy="10" r="3"></circle>
                      </svg>
                      <span>Zone / Plot</span>
                    </span>
                  </td>
                  <td style="font-weight: 700;">{{ (getCompareItem(0)?.zone || 'Kotagiri') + ' · ' + (getCompareItem(0)?.plotId || 'PLT-00221-2') }}</td>
                  <td style="font-weight: 700;">{{ (getCompareItem(1)?.zone || 'Gudalur') + ' · ' + (getCompareItem(1)?.plotId || 'PLT-00127-2') }}</td>
                </tr>
                <tr>
                  <td style="color: var(--tohfa-slate, #5C6B63); font-weight: 600;">
                    <span style="display: inline-flex; align-items: center; gap: 8px;">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#E48932" stroke-width="2">
                        <path d="M6 2h12l2 18H4L6 2Z"></path>
                      </svg>
                      <span>Quantity</span>
                    </span>
                  </td>
                  <td style="font-weight: 800;">{{ getCompareItem(0)?.recordedQuantity || '5,225 KG' }}</td>
                  <td style="font-weight: 800;">{{ getCompareItem(1)?.recordedQuantity || '5,700 KG' }}</td>
                </tr>
                <tr>
                  <td style="color: var(--tohfa-slate, #5C6B63); font-weight: 600;">
                    <span style="display: inline-flex; align-items: center; gap: 8px;">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#E48932" stroke-width="2">
                        <line x1="18" y1="20" x2="18" y2="10"></line>
                        <line x1="12" y1="20" x2="12" y2="4"></line>
                        <line x1="6" y1="20" x2="6" y2="14"></line>
                      </svg>
                      <span>Yield</span>
                    </span>
                  </td>
                  <td style="font-weight: 800;">{{ getCompareItem(0)?.yieldPerAcre || '5,225 KG/acre' }}</td>
                  <td style="font-weight: 800;">{{ getCompareItem(1)?.yieldPerAcre || '5,700 KG/acre' }}</td>
                </tr>
                <tr>
                  <td style="color: var(--tohfa-slate, #5C6B63); font-weight: 600;">
                    <span style="display: inline-flex; align-items: center; gap: 8px;">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#E48932" stroke-width="2">
                        <circle cx="12" cy="12" r="10"></circle>
                        <polyline points="12 6 12 12 16 14"></polyline>
                      </svg>
                      <span>Planting to Harvest</span>
                    </span>
                  </td>
                  <td style="font-weight: 800; color: var(--tohfa-ink, #1D2420);">{{ getCompareItem(0)?.cycleDays || 103 }} days</td>
                  <td style="font-weight: 800; color: var(--tohfa-ink, #1D2420);">{{ getCompareItem(1)?.cycleDays || 88 }} days</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 14px; padding: 0 24px 22px;">
          <button
            type="button"
            class="btn-primary"
            (click)="exportCompareCsv()"
            style="display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 11px 18px; border-radius: 9px; font-size: 12.5px; font-weight: 700;"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
              <polyline points="7 10 12 15 17 10"></polyline>
              <line x1="12" y1="15" x2="12" y2="3"></line>
            </svg>
            <span>Export Details</span>
          </button>
          <button
            type="button"
            (click)="showCompareModal.set(false)"
            style="border: 1px solid var(--tohfa-amber, #E48932); background: #ffffff; color: var(--tohfa-ink, #1D2420); padding: 11px 18px; border-radius: 9px; font-family: inherit; font-size: 12.5px; font-weight: 700; cursor: pointer;"
          >
            Close
          </button>
        </div>
      </div>
    </div>

    <!-- Modal 6: Edit Farmer Crop Record -->
    @if (editingFarmerCrop(); as cropItem) {
      <div class="tohfa-modal-backdrop" (click)="editingFarmerCrop.set(null)">
        <div class="tohfa-modal-card" style="max-width: 500px;" (click)="$event.stopPropagation()">
          <div class="tohfa-modal-header">
            <h3 style="margin: 0; font-size: 15px; font-weight: 800; color: var(--tohfa-ink, #1D2420);">
              Edit Crop Record · {{ cropItem.cropRecord }}
            </h3>
            <button type="button" (click)="editingFarmerCrop.set(null)" style="background: none; border: none; font-size: 16px; cursor: pointer;">✕</button>
          </div>
          <div class="tohfa-modal-body">
            <div class="form-group">
              <label class="form-label">Crop Name</label>
              <input type="text" class="form-input" [(ngModel)]="cropEditDraft.crop" />
            </div>
            <div class="form-group">
              <label class="form-label">Category</label>
              <input type="text" class="form-input" [(ngModel)]="cropEditDraft.category" />
            </div>
            <div class="form-group">
              <label class="form-label">Zone / Plot</label>
              <input type="text" class="form-input" [(ngModel)]="cropEditDraft.zonePlot" />
            </div>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
              <div class="form-group">
                <label class="form-label">Planting Date</label>
                <input type="text" class="form-input" [(ngModel)]="cropEditDraft.plantingDate" />
              </div>
              <div class="form-group">
                <label class="form-label">Expected Harvest</label>
                <input type="text" class="form-input" [(ngModel)]="cropEditDraft.expectedHarvest" />
              </div>
            </div>
            <div class="form-group" style="margin-bottom: 0;">
              <label class="form-label">Status</label>
              <select class="form-input" [(ngModel)]="cropEditDraft.status">
                <option value="Planned">Planned</option>
                <option value="Growing">Growing</option>
                <option value="Harvest">Harvest</option>
              </select>
            </div>
          </div>
          <div class="tohfa-modal-footer">
            <button type="button" class="btn-back-link" (click)="editingFarmerCrop.set(null)">Cancel</button>
            <button
              type="button"
              (click)="saveEditedFarmerCrop()"
              style="background: var(--tohfa-amber, #E48932); color: #ffffff; border: none; padding: 8px 18px; border-radius: 8px; font-weight: 700; font-size: 12px; cursor: pointer;"
            >
              Save Crop Record
            </button>
          </div>
        </div>
      </div>
    }

    <!-- Modal 7: Update Growth Stage -->
    @if (updatingStageCrop(); as stageItem) {
      <div class="tohfa-modal-backdrop" (click)="updatingStageCrop.set(null)">
        <div class="tohfa-modal-card" style="max-width: 480px;" (click)="$event.stopPropagation()">
          <div class="tohfa-modal-header">
            <h3 style="margin: 0; font-size: 15px; font-weight: 800; color: var(--tohfa-ink, #1D2420);">
              Update Growth Stage · {{ stageItem.crop }} ({{ stageItem.cropRecord }})
            </h3>
            <button type="button" (click)="updatingStageCrop.set(null)" style="background: none; border: none; font-size: 16px; cursor: pointer;">✕</button>
          </div>
          <div class="tohfa-modal-body">
            <div style="display: flex; flex-direction: column; gap: 8px;">
              <button
                *ngFor="let st of growthStageOptions"
                type="button"
                class="crop-stage-option"
                [class.selected]="selectedStageDraft === st.label"
                (click)="selectedStageDraft = st.label"
              >
                <span>{{ st.label }}</span>
                <span style="font-size: 11px; color: #5C6B63;">{{ st.status }}</span>
              </button>
            </div>
          </div>
          <div class="tohfa-modal-footer">
            <button type="button" class="btn-back-link" (click)="updatingStageCrop.set(null)">Cancel</button>
            <button
              type="button"
              (click)="saveGrowthStageUpdate()"
              style="background: var(--tohfa-amber, #E48932); color: #ffffff; border: none; padding: 8px 18px; border-radius: 8px; font-weight: 700; font-size: 12px; cursor: pointer;"
            >
              Update Growth Stage
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class ListingsQueueComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly currentView = signal<ProduceViewMode>('calendar');
  readonly selectedDay = signal<number>(1);
  readonly calendarYear = signal<number>(2026);
  readonly calendarMonth = signal<number>(9); // 0-indexed: 9 = October 2026
  readonly selectedDateIso = signal<string>('2026-10-01');
  readonly calendarStageFilter = signal<'all' | 'planting' | 'growth' | 'exp_harvest' | 'past_harvest'>('all');
  readonly showAllMonthActivities = signal<boolean>(false);

  readonly calendarActivities: readonly CalendarActivityItem[] = [
    { id: 1, isoDate: '2026-09-18', dateLabel: '18 Sep 2026', stageCategory: 'past_harvest', activityType: 'Harvest completed', crop: 'Tomato', scientificName: 'Solanum lycopersicum', cropRecordId: 'CR-2026-0012', farmer: 'Ramesh Kumar', farmSubtitle: 'Ramesh Kumar Farm · Coonoor', zone: 'Coonoor', plotId: 'PLT-00124-1', status: 'Recorded' },
    { id: 2, isoDate: '2026-09-25', dateLabel: '25 Sep 2026', stageCategory: 'planting', activityType: 'Planting', crop: 'Carrot', scientificName: 'Daucus carota', cropRecordId: 'CR-2026-0015', farmer: 'Deepa S', farmSubtitle: 'Deepa Farm · Ooty', zone: 'Ooty', plotId: 'PLT-00201-1', status: 'Recorded' },
    { id: 3, isoDate: '2026-10-01', dateLabel: '1 Oct 2026', stageCategory: 'growth', activityType: 'Crop development', crop: 'Potato', scientificName: 'Solanum tuberosum', cropRecordId: 'CR-2026-0017', farmer: 'Selvi', farmSubtitle: 'Selvi Farm · Coonoor', zone: 'Coonoor', plotId: 'PLT-00131-1', status: 'Recorded' },
    { id: 4, isoDate: '2026-10-01', dateLabel: '1 Oct 2026', stageCategory: 'planting', activityType: 'Planting', crop: 'Cabbage', scientificName: 'Brassica oleracea', cropRecordId: 'CR-2026-0018', farmer: 'Arun', farmSubtitle: 'Arun Farm · Ooty', zone: 'Ooty', plotId: 'PLT-00215-2', status: 'Recorded' },
    { id: 5, isoDate: '2026-10-03', dateLabel: '3 Oct 2026', stageCategory: 'growth', activityType: 'Vegetative growth', crop: 'Carrot', scientificName: 'Daucus carota', cropRecordId: 'CR-2026-0019', farmer: 'Revathi', farmSubtitle: 'Revathi Farm · Coonoor', zone: 'Coonoor', plotId: 'PLT-00144-2', status: 'Recorded' },
    { id: 6, isoDate: '2026-10-06', dateLabel: '6 Oct 2026', stageCategory: 'growth', activityType: 'Flowering check', crop: 'French Beans', scientificName: 'Phaseolus vulgaris', cropRecordId: 'CR-2026-0020', farmer: 'Kumar', farmSubtitle: 'Kumar Farm · Kotagiri', zone: 'Kotagiri', plotId: 'PLT-00188-1', status: 'Recorded' },
    { id: 7, isoDate: '2026-10-09', dateLabel: '9 Oct 2026', stageCategory: 'growth', activityType: 'Crop development', crop: 'Broccoli', scientificName: 'Brassica oleracea var. italica', cropRecordId: 'CR-2026-0021', farmer: 'Vijay', farmSubtitle: 'Vijay Farm · Ooty', zone: 'Ooty', plotId: 'PLT-00222-3', status: 'Recorded' },
    { id: 8, isoDate: '2026-10-14', dateLabel: '14 Oct 2026', stageCategory: 'planting', activityType: 'Planting', crop: 'Beetroot', scientificName: 'Beta vulgaris', cropRecordId: 'CR-2026-0022', farmer: 'Lakshmi N', farmSubtitle: 'Lakshmi Farm · Gudalur', zone: 'Gudalur', plotId: 'PLT-00309-1', status: 'Recorded' },
    { id: 9, isoDate: '2026-10-20', dateLabel: '20 Oct 2026', stageCategory: 'exp_harvest', activityType: 'Expected harvest', crop: 'Tomato', scientificName: 'Solanum lycopersicum', cropRecordId: 'CR-2026-0017', farmer: 'Ramesh Kumar', farmSubtitle: 'Ramesh Kumar Farm · Coonoor', zone: 'Coonoor', plotId: 'PLT-00124-1', status: 'Scheduled' },
    { id: 10, isoDate: '2026-10-21', dateLabel: '21 Oct 2026', stageCategory: 'exp_harvest', activityType: 'Expected harvest', crop: 'Cabbage', scientificName: 'Brassica oleracea', cropRecordId: 'CR-2026-0018', farmer: 'Arun', farmSubtitle: 'Arun Farm · Ooty', zone: 'Ooty', plotId: 'PLT-00215-2', status: 'Scheduled' },
    { id: 11, isoDate: '2026-10-31', dateLabel: '31 Oct 2026', stageCategory: 'exp_harvest', activityType: 'Expected harvest', crop: 'Potato', scientificName: 'Solanum tuberosum', cropRecordId: 'CR-2026-0017', farmer: 'Selvi', farmSubtitle: 'Selvi Farm · Coonoor', zone: 'Coonoor', plotId: 'PLT-00131-1', status: 'Scheduled' },
    { id: 12, isoDate: '2026-11-05', dateLabel: '5 Nov 2026', stageCategory: 'exp_harvest', activityType: 'Expected harvest', crop: 'Carrot', scientificName: 'Daucus carota', cropRecordId: 'CR-2026-0019', farmer: 'Revathi', farmSubtitle: 'Revathi Farm · Coonoor', zone: 'Coonoor', plotId: 'PLT-00144-2', status: 'Scheduled' },
    { id: 13, isoDate: '2026-11-12', dateLabel: '12 Nov 2026', stageCategory: 'growth', activityType: 'Soil top-dressing', crop: 'Beetroot', scientificName: 'Beta vulgaris', cropRecordId: 'CR-2026-0022', farmer: 'Lakshmi N', farmSubtitle: 'Lakshmi Farm · Gudalur', zone: 'Gudalur', plotId: 'PLT-00309-1', status: 'Scheduled' },
  ];

  readonly calendarMonthLabel = computed(() => {
    const months = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ];
    return `${months[this.calendarMonth()]} ${this.calendarYear()}`;
  });

  readonly calendarLeadingEmpties = computed<number[]>(() => {
    const firstDay = new Date(this.calendarYear(), this.calendarMonth(), 1).getDay();
    const mondayStartOffset = (firstDay + 6) % 7;
    return Array.from({ length: mondayStartOffset }, (_, i) => i);
  });

  readonly calendarDayCells = computed<CalendarDayCell[]>(() => {
    const year = this.calendarYear();
    const month = this.calendarMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const stageFilter = this.calendarStageFilter();
    const pad = (n: number): string => String(n).padStart(2, '0');
    const prefix = `${year}-${pad(month + 1)}-`;
    const activeMonthItems = this.calendarActivities.filter((a) => a.isoDate.startsWith(prefix));

    const cells: CalendarDayCell[] = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${prefix}${pad(day)}`;
      const dayItems = activeMonthItems.filter(
        (a) => a.isoDate === iso && (stageFilter === 'all' || a.stageCategory === stageFilter),
      );
      cells.push({
        iso,
        day,
        hasPlanting: dayItems.some((a) => a.stageCategory === 'planting'),
        hasGrowthStage: dayItems.some((a) => a.stageCategory === 'growth'),
        hasExpectedHarvest: dayItems.some((a) => a.stageCategory === 'exp_harvest'),
        hasPastHarvest: dayItems.some((a) => a.stageCategory === 'past_harvest'),
      });
    }
    return cells;
  });

  readonly monthExpectedHarvestCount = computed(() => {
    const pad = (n: number): string => String(n).padStart(2, '0');
    const prefix = `${this.calendarYear()}-${pad(this.calendarMonth() + 1)}-`;
    return this.calendarActivities.filter(
      (a) => a.isoDate.startsWith(prefix) && a.stageCategory === 'exp_harvest',
    ).length;
  });

  readonly selectedDateLabel = computed(() => {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const [y, m, d] = this.selectedDateIso().split('-').map(Number);
    return `${d || 1} ${months[(m || 1) - 1]} ${y || 2026}`;
  });

  filteredCalendarActivities(): readonly CalendarActivityItem[] {
    const q = this.searchQuery.trim().toLowerCase();
    const stageFilter = this.calendarStageFilter();
    const pad = (n: number): string => String(n).padStart(2, '0');
    const monthPrefix = `${this.calendarYear()}-${pad(this.calendarMonth() + 1)}-`;

    return this.calendarActivities.filter((item) => {
      if (this.showAllMonthActivities()) {
        if (!item.isoDate.startsWith(monthPrefix)) return false;
      } else if (item.isoDate !== this.selectedDateIso()) {
        return false;
      }
      if (stageFilter !== 'all' && item.stageCategory !== stageFilter) return false;
      if (q) {
        return (
          item.crop.toLowerCase().includes(q) ||
          item.scientificName.toLowerCase().includes(q) ||
          item.activityType.toLowerCase().includes(q) ||
          item.farmer.toLowerCase().includes(q) ||
          item.zone.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }
  readonly activeCropTitle = signal<string>('Tomato · CR-2025-0001');
  readonly activeCropSubtitle = signal<string>('Ramesh Kumar Farm · Coonoor, plot 1');
  readonly activeCropDetail = signal<{
    cropRecord: string;
    farmerFarm: string;
    category: string;
    zonePlot: string;
    plantingDate: string;
    expectedHarvest: string;
    currentStage: string;
    stageNum: number;
    lastUpdated: string;
  }>({
    cropRecord: 'CR-2025-0001',
    farmerFarm: 'FMR-00124 · Ramesh Kumar',
    category: 'Horticultural – Vegetables',
    zonePlot: 'Coonoor · PLT-00124-1',
    plantingDate: '5 Mar 2025',
    expectedHarvest: '3 Jun 2025',
    currentStage: 'Harvest (7 of 7)',
    stageNum: 7,
    lastUpdated: '3 Jun 2025, 08:00 · Farmer entry',
  });

  activeGrowthStages(): readonly { step: number; name: string; date: string }[] {
    return [
      { step: 1, name: 'Land preparation', date: '26 Feb 2025' },
      { step: 2, name: 'Planting', date: this.activeCropDetail().plantingDate },
      { step: 3, name: 'Germination', date: '23 Mar 2025' },
      { step: 4, name: 'Vegetative growth', date: '10 Apr 2025' },
      { step: 5, name: 'Flowering', date: '28 Apr 2025' },
      { step: 6, name: 'Crop development', date: '16 May 2025' },
      { step: 7, name: 'Harvest', date: this.activeCropDetail().expectedHarvest },
    ];
  }
  readonly activeCropTab = signal<CropDetailTab>('Overview');
  readonly forecastSubTab = signal<'forecast' | 'insights'>('forecast');
  readonly forecastTimeFilter = signal<string>('All');
  readonly forecastZoneFilter = signal<string>('All');
  readonly forecastSearchQuery = signal<string>('');
  readonly forecastFiltersExpanded = signal<boolean>(false);
  readonly forecastOnlyWithQuantity = signal<boolean>(false);

  readonly filteredForecastRecords = computed(() => {
    const query = this.forecastSearchQuery().trim().toLowerCase();
    const zone = this.forecastZoneFilter();
    const timeWindow = this.forecastTimeFilter();
    const onlyWithQty = this.forecastOnlyWithQuantity();

    return this.forecastRecords.filter((row) => {
      if (zone !== 'All' && !row.zonePlot.toLowerCase().startsWith(zone.toLowerCase())) {
        return false;
      }
      if (onlyWithQty && row.expectedQuantity === 'Not entered') {
        return false;
      }
      if (timeWindow === 'Next 30 days' && row.id > 4) {
        return false;
      }
      if (timeWindow === 'Next 60 days' && row.id > 7) {
        return false;
      }
      if (timeWindow === 'Next 90 days' && row.id > 10) {
        return false;
      }
      if (query) {
        const hay = `${row.cropFarmer} ${row.zonePlot} ${row.expectedHarvest} ${row.actualHarvest}`.toLowerCase();
        if (!hay.includes(query)) {
          return false;
        }
      }
      return true;
    });
  });

  readonly forecastSummary = computed(() => {
    const rows = this.filteredForecastRecords();
    const calculatedCount = rows.filter((r) => r.expectedHarvest !== 'Unavailable').length;
    const recordedCount = rows.filter((r) => r.status === 'Recorded').length;
    let totalKg = 0;
    for (const row of rows) {
      const num = Number.parseInt(row.expectedQuantity.replace(/[^0-9]/g, ''), 10);
      if (!Number.isNaN(num)) {
        totalKg += num;
      }
    }
    return {
      totalRecords:
        this.forecastTimeFilter() === 'All' &&
          this.forecastZoneFilter() === 'All' &&
          !this.forecastOnlyWithQuantity() &&
          !this.forecastSearchQuery().trim()
          ? 43
          : rows.length,
      calculatedCount: `${calculatedCount} of ${rows.length}`,
      enteredYieldLabel: totalKg > 0 ? `${totalKg.toLocaleString('en-IN')} KG` : '0 KG',
      recordedCount,
    };
  });

  resetForecastFilters(): void {
    this.forecastTimeFilter.set('All');
    this.forecastZoneFilter.set('All');
    this.forecastOnlyWithQuantity.set(false);
    this.forecastSearchQuery.set('');
  }

  splitCropFarmer(value: string): { crop: string; farmer: string } {
    const [crop, ...rest] = value.split(' - ');
    return {
      crop: (crop ?? value).trim(),
      farmer: rest.join(' - ').trim() || 'Registered Farm',
    };
  }

  splitZonePlot(value: string): { zone: string; plot: string } {
    const [zone, ...rest] = value.split(' · ');
    return {
      zone: (zone ?? value).trim(),
      plot: rest.join(' · ').trim() || '—',
    };
  }
  readonly cropDataTab = signal<CropDataTab>('crop_types');
  readonly cropCategoryFilter = signal<string>('All');
  readonly cropTypeStages = [
    { name: 'Seedling', days: '20 days' },
    { name: 'Germination', days: '7 days' },
    { name: 'Vegetative', days: '25 days' },
    { name: 'Flowering', days: '15 days' },
    { name: 'Fruit-setting', days: '20 days' },
    { name: 'Ripening', days: '25 days' },
    { name: 'Harvest', days: '15 days' },
  ] as const;
  readonly selectedBreakdownGroup = signal<string>('Horticultural');
  readonly selectedBreakdownSubCat = signal<string>('Vegetables');
  readonly breakdownFiltersOpen = signal<boolean>(false);
  readonly breakdownZoneFilter = signal<string>('All');
  readonly breakdownStatusFilter = signal<string>('All');
  readonly cropHistorySearch = signal<string>('');
  readonly cropHistoryDateFilter = signal<string>('All');
  readonly cropHistoryTypeFilter = signal<string>('All');
  readonly cropHistorySourceFilter = signal<string>('All');

  readonly cropHistoryRecords = [
    {
      id: 1,
      date: '3 Jun 2025',
      recordType: 'Harvest stage recorded',
      details: 'Stage updated from Crop development to Harvest',
      isBoldDetail: false,
      recordedBy: 'Ramesh Kumar',
      source: 'Farmer entry',
      status: 'Recorded',
    },
    {
      id: 2,
      date: '30 May 2025',
      recordType: 'Harvest quantity recorded',
      details: '4,420 KG',
      isBoldDetail: true,
      recordedBy: 'Ramesh Kumar',
      source: 'Farmer entry',
      status: 'Recorded',
    },
    {
      id: 3,
      date: '16 May 2025',
      recordType: 'Growth stage recorded',
      details: 'Crop development',
      isBoldDetail: false,
      recordedBy: 'Ramesh Kumar',
      source: 'Farmer entry',
      status: 'Recorded',
    },
    {
      id: 4,
      date: '28 Apr 2025',
      recordType: 'Growth stage recorded',
      details: 'Flowering',
      isBoldDetail: false,
      recordedBy: 'Ramesh Kumar',
      source: 'Farmer entry',
      status: 'Recorded',
    },
    {
      id: 5,
      date: '10 Apr 2025',
      recordType: 'Growth stage recorded',
      details: 'Vegetative growth',
      isBoldDetail: false,
      recordedBy: 'Ramesh Kumar',
      source: 'Farmer entry',
      status: 'Recorded',
    },
    {
      id: 6,
      date: '23 Mar 2025',
      recordType: 'Growth stage recorded',
      details: 'Germination',
      isBoldDetail: false,
      recordedBy: 'Ramesh Kumar',
      source: 'Farmer entry',
      status: 'Recorded',
    },
    {
      id: 7,
      date: '5 Mar 2025',
      recordType: 'Planting recorded',
      details: 'Planting date 5 Mar 2025',
      isBoldDetail: false,
      recordedBy: 'Ramesh Kumar',
      source: 'Farmer entry',
      status: 'Recorded',
    },
    {
      id: 8,
      date: '26 Feb 2025',
      recordType: 'Land preparation recorded',
      details: 'Land preparation milestone',
      isBoldDetail: false,
      recordedBy: 'Ramesh Kumar',
      source: 'Farmer entry',
      status: 'Recorded',
    },
  ] as const;

  filteredCropHistoryRecords(): typeof this.cropHistoryRecords[number][] {
    const q = this.cropHistorySearch().toLowerCase().trim();
    const d = this.cropHistoryDateFilter();
    const t = this.cropHistoryTypeFilter();
    const s = this.cropHistorySourceFilter();
    return this.cropHistoryRecords.filter((rec) => {
      if (d !== 'All' && !rec.date.includes(d)) return false;
      if (t !== 'All' && rec.recordType !== t) return false;
      if (s !== 'All' && rec.source !== s) return false;
      if (q) {
        return (
          rec.recordType.toLowerCase().includes(q) ||
          rec.details.toLowerCase().includes(q) ||
          rec.date.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }

  exportCropHistoryCsv(): void {
    const header = ['#', 'Date', 'Record type', 'Details / change', 'Recorded by', 'Source', 'Status'];
    const lines = this.filteredCropHistoryRecords().map((r) =>
      [r.id, r.date, r.recordType, r.details, r.recordedBy, r.source, r.status]
        .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
        .join(','),
    );
    const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'crop-history.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  readonly showViewCropModal = signal<boolean>(false);
  readonly showDeactivateModal = signal<boolean>(false);
  readonly viewingCrop = signal<CropTypeItem | null>(null);
  readonly editingCrop = signal<CropTypeItem | null>(null);
  readonly deactivatingCrop = signal<CropTypeItem | null>(null);
  readonly cropFormMode = signal<'add' | 'edit'>('add');
  readonly cropFormReturnView = signal<ProduceViewMode>('crop_data');
  readonly cropFormValidationError = signal<string>('');
  readonly cropPickerField = signal<
    | 'category'
    | 'scientificName'
    | 'cropFamily'
    | 'classification'
    | 'variety'
    | 'suitableSeason'
    | 'suitableZone'
    | 'suitableSoil'
    | 'gradesSupported'
    | null
  >(null);
  readonly cropPickerSearch = signal<string>('');
  readonly cropPickerCustomValue = signal<string>('');
  readonly showCompareModal = signal<boolean>(false);
  readonly openFarmerCropMenuId = signal<string | null>(null);
  readonly editingFarmerCrop = signal<FarmerCropItem | null>(null);
  readonly updatingStageCrop = signal<FarmerCropItem | null>(null);

  @HostListener('document:click')
  onDocumentClick(): void {
    if (this.openFarmerCropMenuId() !== null) {
      this.openFarmerCropMenuId.set(null);
    }
  }

  cropEditDraft: {
    crop: string;
    category: string;
    zonePlot: string;
    plantingDate: string;
    expectedHarvest: string;
    status: 'Harvest' | 'Growing' | 'Planned';
  } = {
      crop: '',
      category: '',
      zonePlot: '',
      plantingDate: '',
      expectedHarvest: '',
      status: 'Growing',
    };

  selectedStageDraft = 'Harvest (7 of 7)';

  readonly growthStageOptions: readonly { label: string; status: 'Harvest' | 'Growing' | 'Planned' }[] = [
    { label: 'Land preparation (1 of 7)', status: 'Planned' },
    { label: 'Planting (2 of 7)', status: 'Planned' },
    { label: 'Germination (3 of 7)', status: 'Growing' },
    { label: 'Vegetative growth (4 of 7)', status: 'Growing' },
    { label: 'Flowering (5 of 7)', status: 'Growing' },
    { label: 'Crop development (6 of 7)', status: 'Growing' },
    { label: 'Harvest (7 of 7)', status: 'Harvest' },
  ];

  cropForm: {
    cropId: string;
    name: string;
    cropCode: string;
    category: string;
    localName: string;
    description: string;
    cropImageName: string;
    cropDocumentName: string;
    scientificName: string;
    cropFamily: string;
    classification: string;
    variety: string;
    suitableSeason: string;
    suitableZone: string;
    suitableSoil: string;
    harvestDays: string;
    gradesSupportedText: string;
    stages: CropStageDays;
    notes: string;
    status: 'Active' | 'Inactive';
  } = {
    cropId: '',
    name: '',
    cropCode: '',
    category: '',
    localName: '',
    description: '',
    cropImageName: '',
    cropDocumentName: '',
    scientificName: '',
    cropFamily: '',
    classification: '',
    variety: '',
    suitableSeason: '',
    suitableZone: '',
    suitableSoil: '',
    harvestDays: '',
    gradesSupportedText: '',
    stages: {
      seedling: null,
      germination: null,
      vegetative: null,
      flowering: null,
      fruitSetting: null,
      ripening: null,
      harvest: null,
    },
    notes: '',
    status: 'Active',
  };

  readonly cropPickerMeta: Record<
    | 'category'
    | 'scientificName'
    | 'cropFamily'
    | 'classification'
    | 'variety'
    | 'suitableSeason'
    | 'suitableZone'
    | 'suitableSoil'
    | 'gradesSupported',
    { title: string; options: string[]; multi?: boolean }
  > = {
    category: {
      title: 'Crop Category',
      options: ['Vegetable', 'Fruit', 'Spice', 'Herb', 'Leafy Green', 'Root Crop', 'Other'],
    },
    scientificName: {
      title: 'Scientific Name',
      options: [
        'Solanum lycopersicum',
        'Daucus carota',
        'Allium sativum',
        'Brassica oleracea',
        'Phaseolus vulgaris',
        'Solanum tuberosum',
        'Capsicum annuum',
      ],
    },
    cropFamily: {
      title: 'Crop Family',
      options: ['Solanaceae', 'Apiaceae', 'Amaryllidaceae', 'Brassicaceae', 'Fabaceae', 'Cucurbitaceae'],
    },
    classification: {
      title: 'Crop Type / Classification',
      options: ['Vegetable', 'Fruit', 'Spice', 'Fruiting Vegetable', 'Root Vegetable', 'Pod Vegetable', 'Bulb Spice'],
    },
    variety: {
      title: 'Species / Variety',
      options: [
        'Hybrid and Cherry varieties',
        'Arka Rakshak',
        'Indam 3',
        'Nantes Orange',
        'Ooty-1 Local',
        'Green French Beans',
        'Kufri Jyoti',
      ],
    },
    suitableSeason: {
      title: 'Suitable Season',
      options: ['Kharif & Rabi', 'Kharif (Jun – Sep)', 'Rabi (Oct – Feb)', 'Zaid / Summer (Mar – May)', 'All Seasons'],
    },
    suitableZone: {
      title: 'Suitable Zone',
      options: ['Nilgiris (Ooty, Coonoor, Kotagiri)', 'Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone', 'Gudalur Zone', 'Kundah Zone'],
    },
    suitableSoil: {
      title: 'Suitable Soil',
      options: ['Well-drained loamy soil', 'Red sandy loam', 'Rich organic hill soil', 'Slightly acidic laterite soil', 'Clay loam'],
    },
    gradesSupported: {
      title: 'Grades Supported',
      options: ['Grade 1', 'Grade 2', 'Grade 3', 'A – Premium', 'B – Standard', 'Export Grade'],
      multi: true,
    },
  };

  newActivity = {
    activityType: '',
    category: '',
    activityCrop: '',
    method: '',
    description: '',
    subActivities: [] as string[],
  };

  customEventTypes: string[] = [];

  newEvent = {
    title: '',
    type: '',
    bannerUrl: '',
    description: '',
    location: '',
    registrationLink: '',
    startDate: '2026-10-28',
    endDate: '2026-10-28',
    startTime: '',
    endTime: '',
    targetAudience: 'All Farmers',
    confirmed: false,
  };

  listingSearchQuery = '';
  listingFarmerFilter = 'All';
  listingProductFilter = 'All';
  listingGradeFilter = 'All';
  listingStatusFilter = 'All';
  readonly listingPage = signal(1);
  readonly listingPageSize = 15;

  readonly productListings = [
    { id: 1, listingId: 'LST-2026-0001', farmer: 'Ramesh', farmerId: 'FR-00241', zone: 'Coonoor', product: 'Tomato', grade: 'Grade 1', quantity: '50 KG', pricePerKg: '₹100/KG', submitted: '08:15 AM', status: 'Pending View' },
    { id: 2, listingId: 'LST-2026-0002', farmer: 'Ramesh', farmerId: 'FR-00241', zone: 'Coonoor', product: 'Carrot', grade: 'Grade 1', quantity: '30 KG', pricePerKg: '₹80/KG', submitted: '08:40 AM', status: 'Pending View' },
    { id: 3, listingId: 'LST-2026-0003', farmer: 'Ramesh', farmerId: 'FR-00241', zone: 'Coonoor', product: 'Beans', grade: 'Grade 2', quantity: '20 KG', pricePerKg: '₹60/KG', submitted: '09:05 AM', status: 'Pending View' },
    { id: 4, listingId: 'LST-2026-0004', farmer: 'Kumar', farmerId: 'FR-00189', zone: 'Ooty', product: 'Carrot', grade: 'Grade 2', quantity: '80 KG', pricePerKg: '₹70/KG', submitted: '09:20 AM', status: 'Pending Review' },
    { id: 5, listingId: 'LST-2026-0005', farmer: 'Kumar', farmerId: 'FR-00189', zone: 'Ooty', product: 'Onion', grade: 'Grade 1', quantity: '60 KG', pricePerKg: '₹50/KG', submitted: '09:35 AM', status: 'Approved' },
    { id: 6, listingId: 'LST-2026-0006', farmer: 'Suresh Chakravarthi', farmerId: 'FR-00204', zone: 'Kotagiri', product: 'Beans', grade: 'Grade 1', quantity: '30 KG', pricePerKg: '₹120/KG', submitted: '09:50 AM', status: 'Approved' },
    { id: 7, listingId: 'LST-2026-0007', farmer: 'Suresh Chakravarthi', farmerId: 'FR-00204', zone: 'Kotagiri', product: 'Tomato', grade: 'Grade 1', quantity: '45 KG', pricePerKg: '₹95/KG', submitted: '10:05 AM', status: 'Approved' },
    { id: 8, listingId: 'LST-2026-0008', farmer: 'Suresh Chakravarthi', farmerId: 'FR-00204', zone: 'Kotagiri', product: 'Potato', grade: 'Grade 2', quantity: '100 KG', pricePerKg: '₹40/KG', submitted: '10:20 AM', status: 'Approved' },
    { id: 9, listingId: 'LST-2026-0009', farmer: 'Suresh Chakravarthi', farmerId: 'FR-00204', zone: 'Kotagiri', product: 'Carrot', grade: 'Grade 1', quantity: '25 KG', pricePerKg: '₹85/KG', submitted: '10:35 AM', status: 'Rejected' },
    { id: 10, listingId: 'LST-2026-0010', farmer: 'Lakshmi', farmerId: 'FR-00312', zone: 'Gudalur', product: 'Beans', grade: 'Grade 1', quantity: '35 KG', pricePerKg: '₹65/KG', submitted: '10:50 AM', status: 'Approved' },
    { id: 11, listingId: 'LST-2026-0011', farmer: 'Lakshmi', farmerId: 'FR-00312', zone: 'Gudalur', product: 'Onion', grade: 'Grade 2', quantity: '55 KG', pricePerKg: '₹48/KG', submitted: '11:05 AM', status: 'Rejected' },
    { id: 12, listingId: 'LST-2026-0012', farmer: 'Lakshmi', farmerId: 'FR-00312', zone: 'Gudalur', product: 'Tomato', grade: 'Grade 1', quantity: '40 KG', pricePerKg: '₹98/KG', submitted: '11:20 AM', status: 'Pending Review' },
    { id: 13, listingId: 'LST-2026-0013', farmer: 'Venkatesan', farmerId: 'FR-00278', zone: 'Coonoor', product: 'Potato', grade: 'Grade 1', quantity: '70 KG', pricePerKg: '₹42/KG', submitted: '11:35 AM', status: 'Rejected' },
    { id: 14, listingId: 'LST-2026-0014', farmer: 'Venkatesan', farmerId: 'FR-00278', zone: 'Coonoor', product: 'Carrot', grade: 'Grade 1', quantity: '28 KG', pricePerKg: '₹92/KG', submitted: '11:50 AM', status: 'Approved' },
    { id: 15, listingId: 'LST-2026-0015', farmer: 'Venkatesan', farmerId: 'FR-00278', zone: 'Coonoor', product: 'Beans', grade: 'Grade 2', quantity: '18 KG', pricePerKg: '₹58/KG', submitted: '12:05 PM', status: 'Approved' },
    { id: 16, listingId: 'LST-2026-0016', farmer: 'Murugan', farmerId: 'FR-00192', zone: 'Kotagiri', product: 'Cabbage', grade: 'Grade 1', quantity: '65 KG', pricePerKg: '₹45/KG', submitted: '12:20 PM', status: 'Pending View' },
    { id: 17, listingId: 'LST-2026-0017', farmer: 'Murugan', farmerId: 'FR-00192', zone: 'Kotagiri', product: 'Tomato', grade: 'Grade 1', quantity: '42 KG', pricePerKg: '₹96/KG', submitted: '12:35 PM', status: 'Pending Review' },
    { id: 18, listingId: 'LST-2026-0018', farmer: 'Revathi', farmerId: 'FR-00305', zone: 'Ooty', product: 'Carrot', grade: 'Grade 1', quantity: '55 KG', pricePerKg: '₹84/KG', submitted: '12:50 PM', status: 'Approved' },
    { id: 19, listingId: 'LST-2026-0019', farmer: 'Revathi', farmerId: 'FR-00305', zone: 'Ooty', product: 'Beans', grade: 'Grade 1', quantity: '24 KG', pricePerKg: '₹110/KG', submitted: '01:05 PM', status: 'Pending View' },
    { id: 20, listingId: 'LST-2026-0020', farmer: 'Selvi', farmerId: 'FR-00167', zone: 'Coonoor', product: 'Potato', grade: 'Grade 2', quantity: '90 KG', pricePerKg: '₹38/KG', submitted: '01:20 PM', status: 'Approved' },
    { id: 21, listingId: 'LST-2026-0021', farmer: 'Selvi', farmerId: 'FR-00167', zone: 'Coonoor', product: 'Onion', grade: 'Grade 1', quantity: '48 KG', pricePerKg: '₹54/KG', submitted: '01:35 PM', status: 'Pending View' },
    { id: 22, listingId: 'LST-2026-0022', farmer: 'Ramesh', farmerId: 'FR-00241', zone: 'Coonoor', product: 'Cabbage', grade: 'Grade 1', quantity: '60 KG', pricePerKg: '₹44/KG', submitted: '01:50 PM', status: 'Pending Review' },
    { id: 23, listingId: 'LST-2026-0023', farmer: 'Kumar', farmerId: 'FR-00189', zone: 'Ooty', product: 'Tomato', grade: 'Grade 2', quantity: '36 KG', pricePerKg: '₹88/KG', submitted: '02:05 PM', status: 'Pending View' },
    { id: 24, listingId: 'LST-2026-0024', farmer: 'Venkatesan', farmerId: 'FR-00278', zone: 'Coonoor', product: 'Onion', grade: 'Grade 1', quantity: '52 KG', pricePerKg: '₹52/KG', submitted: '02:20 PM', status: 'Approved' },
  ];

  readonly activeListingFarmer = signal<{
    farmTitle: string;
    farmerName: string;
    farmerId: string;
    zone: string;
    method: string;
  }>({
    farmTitle: 'Ramesh Kumar Farm',
    farmerName: 'Ramesh Kumar',
    farmerId: 'FR-00241',
    zone: 'Coonoor',
    method: 'Organic',
  });

  readonly farmerProduceItems = [
    { id: 1, produce: 'Beans', grade: 'Grade 1', quantity: '75 KG', pricePerKg: '₹100/KG', status: 'Pending View' },
    { id: 2, produce: 'Tomato', grade: 'Grade 1', quantity: '50 KG', pricePerKg: '₹100/KG', status: 'Pending View' },
    { id: 3, produce: 'Carrot', grade: 'Grade 2', quantity: '80 KG', pricePerKg: '₹70/KG', status: 'Pending View' },
    { id: 4, produce: 'Beans', grade: 'Grade 2', quantity: '40 KG', pricePerKg: '₹85/KG', status: 'Pending View' },
  ];

  searchQuery = '';

  readonly cropTypesList: CropTypeItem[] = [
    {
      id: 1,
      cropId: 'CRP-001',
      name: 'Tomato',
      localName: 'Thakkali',
      category: 'Vegetable',
      status: 'Active',
      createdBy: 'Demo TOHFA Admin',
      lastUpdated: '20 Oct 2026',
      defaultDurationDays: 90,
      expectedYieldPerAcre: '4,500 KG',
    },
    {
      id: 2,
      cropId: 'CRP-005',
      name: 'Carrot',
      localName: 'Carrot',
      category: 'Vegetable',
      status: 'Active',
      createdBy: 'Demo TOHFA Admin',
      lastUpdated: '15 Oct 2026',
      defaultDurationDays: 75,
      expectedYieldPerAcre: '5,200 KG',
    },
    {
      id: 3,
      cropId: 'CRP-012',
      name: 'Garlic',
      localName: 'Poondu',
      category: 'Spice',
      status: 'Inactive',
      createdBy: 'Demo TOHFA Admin',
      lastUpdated: '2 Sep 2026',
      defaultDurationDays: 120,
      expectedYieldPerAcre: '1,800 KG',
    },
    {
      id: 4,
      cropId: 'CRP-002',
      name: 'Cabbage',
      localName: 'Muttalkose',
      category: 'Vegetable',
      status: 'Active',
      createdBy: 'Demo TOHFA Admin',
      lastUpdated: '18 Oct 2026',
      defaultDurationDays: 85,
      expectedYieldPerAcre: '6,000 KG',
    },
    {
      id: 5,
      cropId: 'CRP-003',
      name: 'Beans',
      localName: 'Pachai Payaru',
      category: 'Vegetable',
      status: 'Active',
      createdBy: 'Demo TOHFA Admin',
      lastUpdated: '17 Oct 2026',
      defaultDurationDays: 65,
      expectedYieldPerAcre: '2,400 KG',
    },
    {
      id: 6,
      cropId: 'CRP-007',
      name: 'Potato',
      localName: 'Urulai Kizhangu',
      category: 'Vegetable',
      status: 'Active',
      createdBy: 'Demo TOHFA Admin',
      lastUpdated: '12 Oct 2026',
      defaultDurationDays: 100,
      expectedYieldPerAcre: '5,500 KG',
    },
    {
      id: 7,
      cropId: 'CRP-010',
      name: 'Beans (French)',
      localName: 'Avarakkai',
      category: 'Vegetable',
      status: 'Active',
      createdBy: 'Demo TOHFA Admin',
      lastUpdated: '10 Oct 2026',
      defaultDurationDays: 70,
      expectedYieldPerAcre: '2,800 KG',
    },
    {
      id: 8,
      cropId: 'CRP-004',
      name: 'Chilli',
      localName: 'Milagai',
      category: 'Spice',
      status: 'Active',
      createdBy: 'Demo TOHFA Admin',
      lastUpdated: '8 Oct 2026',
      defaultDurationDays: 95,
      expectedYieldPerAcre: '3,100 KG',
    },
  ];

  readonly diaryActivities: DiaryActivityItem[] = [
    {
      id: 1,
      activityCode: 'DA01',
      categoryName: 'Land Prep',
      subActivityCount: 3,
      description: 'Land preparation activities before sowing.',
      status: 'Active',
      createdBy: 'Demo Super Admin',
      lastUpdated: '18 Sep 2026, 03:47 PM',
      createdOn: '18 Sep 2026, 10:24 AM',
      subActivities: [
        { code: 'DA01-1', name: 'Ploughing', description: 'Breaking and turning the soil.', status: 'Active' },
        { code: 'DA01-2', name: 'Leveling', description: 'Leveling the field for uniform sowing.', status: 'Active' },
        { code: 'DA01-3', name: 'Bed Preparation', description: 'Preparing raised beds or furrows.', status: 'Active' },
      ],
      totalLogs: 128,
      activeFarmers: 72,
      totalAreaAcres: '346.5',
      lastActivityLogged: '17 Sep 2026',
    },
    {
      id: 2,
      activityCode: 'DA02',
      categoryName: 'Sowing',
      subActivityCount: 2,
      description: 'Seed treatment, nursery raising, and field transplanting.',
      status: 'Active',
      createdBy: 'Demo Super Admin',
      lastUpdated: '18 Sep 2026',
      createdOn: '18 Sep 2026, 10:30 AM',
      subActivities: [
        { code: 'DA02-1', name: 'Seed Treatment', description: 'Organic bio-priming before sowing.', status: 'Active' },
        { code: 'DA02-2', name: 'Transplanting', description: 'Spacing seedlings cleanly in prepared rows.', status: 'Active' },
      ],
      totalLogs: 94,
      activeFarmers: 64,
      totalAreaAcres: '280.0',
      lastActivityLogged: '16 Sep 2026',
    },
    {
      id: 3,
      activityCode: 'DA03',
      categoryName: 'Nutrient',
      subActivityCount: 2,
      description: 'Organic manuring and soil nutrition schedule.',
      status: 'Active',
      createdBy: 'Demo Super Admin',
      lastUpdated: '18 Sep 2026',
      subActivities: [
        { code: 'DA03-1', name: 'Compost Application', description: 'Applying decomposed farmyard manure.', status: 'Active' },
        { code: 'DA03-2', name: 'Bio-Fertilizer Drench', description: 'Root zone microbial enrichment.', status: 'Active' },
      ],
      totalLogs: 86,
      activeFarmers: 58,
      totalAreaAcres: '264.0',
      lastActivityLogged: '15 Sep 2026',
    },
    {
      id: 4,
      activityCode: 'DA04',
      categoryName: 'Water',
      subActivityCount: 1,
      description: 'Irrigation scheduling and moisture conservation.',
      status: 'Active',
      createdBy: 'Demo Super Admin',
      lastUpdated: '18 Sep 2026',
      subActivities: [
        { code: 'DA04-1', name: 'Drip Irrigation', description: 'Timed root-zone drip watering cycle.', status: 'Active' },
      ],
      totalLogs: 112,
      activeFarmers: 68,
      totalAreaAcres: '310.2',
      lastActivityLogged: '17 Sep 2026',
    },
    {
      id: 5,
      activityCode: 'DA05',
      categoryName: 'Weed Management',
      subActivityCount: 4,
      description: 'Manual weeding, mulching, and inter-cultivation.',
      status: 'Active',
      createdBy: 'Demo Super Admin',
      lastUpdated: '18 Sep 2026',
      totalLogs: 76,
      activeFarmers: 49,
      totalAreaAcres: '215.5',
      lastActivityLogged: '14 Sep 2026',
    },
    {
      id: 6,
      activityCode: 'DA06',
      categoryName: 'Pest Management',
      subActivityCount: 3,
      description: 'Integrated pest monitoring and organic bio-control.',
      status: 'Active',
      createdBy: 'Demo Super Admin',
      lastUpdated: '18 Sep 2026',
      totalLogs: 68,
      activeFarmers: 44,
      totalAreaAcres: '198.0',
      lastActivityLogged: '16 Sep 2026',
    },
    {
      id: 7,
      activityCode: 'DA07',
      categoryName: 'Harvesting',
      subActivityCount: 3,
      description: 'Selective harvesting at optimal maturity stage.',
      status: 'Active',
      createdBy: 'Demo Super Admin',
      lastUpdated: '18 Sep 2026',
      totalLogs: 142,
      activeFarmers: 81,
      totalAreaAcres: '390.0',
      lastActivityLogged: '18 Sep 2026',
    },
    {
      id: 8,
      activityCode: 'DA08',
      categoryName: 'Post-Harvest Handling',
      subActivityCount: 3,
      description: 'Sorting, grading, washing, and farm-gate packing.',
      status: 'Active',
      createdBy: 'Demo Super Admin',
      lastUpdated: '18 Sep 2026',
      totalLogs: 105,
      activeFarmers: 62,
      totalAreaAcres: '302.4',
      lastActivityLogged: '18 Sep 2026',
    },
  ];

  readonly platformEvents: PlatformEventItem[] = [
    {
      id: 1,
      eventId: 'EVT-003',
      eventTitle: 'Soil health workshop',
      eventType: 'Training',
      start: '27 Nov 2026, 10:00',
      end: '27 Nov 2026, 13:00',
      targetAudience: 'Selected Zones (Coonoor, Kotagiri)',
      status: 'Draft',
      createdBy: 'Demo Super Admin',
      lastUpdated: '26 Oct 2026, 04:20 PM',
      description: 'Training event on soil testing, soil health, and organic practices.',
      venue: 'Coonoor Training Center, Coonoor',
      mode: 'Offline',
      capacity: 100,
      resources: 'Training materials, soil testing kits, handouts',
      registrations: 86,
      attended: 72,
      notAttended: 14,
      selectedZones: ['Coonoor Zone', 'Kotagiri Zone'],
      targetAudienceSummary: 'Farmers in selected zones',
    },
    {
      id: 2,
      eventId: 'EVT-001',
      eventTitle: 'Organic certification camp',
      eventType: 'Training',
      start: '9 Nov 2026, 10:00',
      end: '9 Nov 2026, 16:00',
      targetAudience: 'All Farmers',
      status: 'Published',
      createdBy: 'Demo Super Admin',
      lastUpdated: '26 Oct 2026',
      description: 'Guided documentation and inspection readiness camp for NPOP/PGS certification.',
      venue: 'TOHFA Main Hall, Ooty',
      mode: 'Offline',
      capacity: 150,
      resources: 'Certification forms, audit checklists, compliance kits',
      registrations: 124,
      attended: 110,
      notAttended: 14,
      selectedZones: ['All Zones'],
      targetAudienceSummary: 'All registered collective farmers',
    },
    {
      id: 3,
      eventId: 'EVT-004',
      eventTitle: 'Integrated pest management',
      eventType: 'Training',
      start: '15 Nov 2026, 09:30',
      end: '15 Nov 2026, 12:30',
      targetAudience: 'Vegetable Farmers',
      status: 'Upcoming',
      createdBy: 'Demo Super Admin',
      lastUpdated: '25 Oct 2026',
      description: 'Field demonstration on pheromone traps, neem sprays, and biological pest control.',
      venue: 'Kotagiri Demonstration Plot',
      mode: 'Offline',
      capacity: 80,
      resources: 'Traps, bio-input samples, field guides',
      registrations: 64,
      attended: 0,
      notAttended: 0,
      selectedZones: ['Kotagiri Zone', 'Coonoor Zone'],
      targetAudienceSummary: 'Vegetable crop growers',
    },
    {
      id: 4,
      eventId: 'EVT-005',
      eventTitle: 'Fertigation & irrigation demo',
      eventType: 'Training',
      start: '30 Nov 2026, 10:00',
      end: '30 Nov 2026, 15:00',
      targetAudience: 'Selected Zones (Ooty, Coonoor)',
      status: 'Published',
      createdBy: 'Demo Super Admin',
      lastUpdated: '24 Oct 2026',
      venue: 'Ooty Horticulture Kendra',
      mode: 'Offline',
      capacity: 90,
      registrations: 78,
      attended: 68,
      notAttended: 10,
      selectedZones: ['Ooty Zone', 'Coonoor Zone'],
      targetAudienceSummary: 'Farmers in Ooty & Coonoor zones',
    },
    {
      id: 5,
      eventId: 'EVT-006',
      eventTitle: 'Post-harvest handling & storage',
      eventType: 'Training',
      start: '5 Dec 2026, 10:00',
      end: '5 Dec 2026, 13:00',
      targetAudience: 'All Farmers',
      status: 'Draft',
      createdBy: 'Demo Super Admin',
      lastUpdated: '24 Oct 2026',
    },
    {
      id: 6,
      eventId: 'EVT-007',
      eventTitle: 'Market linkage & fair pricing',
      eventType: 'Training',
      start: '12 Dec 2026, 10:00',
      end: '12 Dec 2026, 14:00',
      targetAudience: 'Farmer Admins',
      status: 'Upcoming',
      createdBy: 'Demo Super Admin',
      lastUpdated: '23 Oct 2026',
    },
    {
      id: 7,
      eventId: 'EVT-008',
      eventTitle: 'Organic input orientation',
      eventType: 'Training',
      start: '18 Dec 2026, 09:30',
      end: '18 Dec 2026, 12:00',
      targetAudience: 'Selected Zones (Kotagiri, Gudalur)',
      status: 'Published',
      createdBy: 'Demo Super Admin',
      lastUpdated: '22 Oct 2026',
    },
    {
      id: 8,
      eventId: 'EVT-009',
      eventTitle: 'Rabi season crop planning',
      eventType: 'Training',
      start: '28 Dec 2026, 10:00',
      end: '28 Dec 2026, 13:00',
      targetAudience: 'All Farmers',
      status: 'Upcoming',
      createdBy: 'Demo Super Admin',
      lastUpdated: '22 Oct 2026',
    },
  ];

  readonly cropCompareList: CropCompareItem[] = [
    {
      id: 1,
      cropSeason: 'Potato (Winter 2026)',
      cropRecordId: 'CR-2026-0040',
      farmerIdName: 'FMR-0021 · Priya',
      zone: 'Kotagiri',
      plotId: 'PLT-0021-2',
      plantingDate: '17 Jun 2026',
      harvestDate: '28 Sep 2026',
      recordedQuantity: '5,225 KG',
      source: 'Farmer entry',
      status: 'Harvested',
      yieldPerAcre: '5,225 KG/acre',
      cycleDays: 103,
      selected: true,
    },
    {
      id: 2,
      cropSeason: 'Cabbage (Winter 2026)',
      cropRecordId: 'CR-2026-0031',
      farmerIdName: 'FMR-0017 · Senthil',
      zone: 'Gudalur',
      plotId: 'PLT-0017-2',
      plantingDate: '30 Jun 2026',
      harvestDate: '26 Sep 2026',
      recordedQuantity: '5,700 KG',
      source: 'Farmer entry',
      status: 'Harvested',
      yieldPerAcre: '5,700 KG/acre',
      cycleDays: 88,
      selected: true,
    },
    {
      id: 3,
      cropSeason: 'Carrot (Winter 2026)',
      cropRecordId: 'CR-2026-0024',
      farmerIdName: 'FMR-00146 · Sundar',
      zone: 'Gudalur',
      plotId: 'PLT-00146-1',
      plantingDate: '9 Jun 2026',
      harvestDate: '20 Sep 2026',
      recordedQuantity: '9,975 KG',
      source: 'Farmer entry',
      status: 'Harvested',
      yieldPerAcre: '4,980 KG/acre',
      cycleDays: 103,
      selected: false,
    },
    {
      id: 4,
      cropSeason: 'Tomato (Winter 2026)',
      cropRecordId: 'CR-2026-0019',
      farmerIdName: 'FMR-00124 · Ramesh Kumar',
      zone: 'Coonoor',
      plotId: 'PLT-00124-1',
      plantingDate: '12 Jun 2026',
      harvestDate: '22 Sep 2026',
      recordedQuantity: '6,420 KG',
      source: 'Farmer entry',
      status: 'Harvested',
      yieldPerAcre: '4,280 KG/acre',
      cycleDays: 102,
      selected: false,
    },
  ];

  readonly forecastRecords: ForecastCropRecord[] = [
    {
      id: 1,
      cropFarmer: 'Tomato - Ramesh Kumar',
      zonePlot: 'Coonoor · PLT-00124-1',
      plantingDate: '5 Mar 2025',
      currentStage: 'Harvest (7 of 7)',
      expectedHarvest: '3 Jun 2025',
      expectedHarvestSub: '(calculated)',
      actualHarvest: '30 May 2025',
      actualHarvestSub: '(recorded)',
      expectedQuantity: 'Not entered',
      lastUpdated: '3 Jun 2025, 08:00',
      status: 'Recorded',
    },
    {
      id: 2,
      cropFarmer: 'Carrot - Selvi',
      zonePlot: 'Coonoor · PLT-00131-1',
      plantingDate: '21 Mar 2025',
      currentStage: 'Harvest (7 of 7)',
      expectedHarvest: '29 Jun 2025',
      expectedHarvestSub: '(calculated)',
      actualHarvest: '2 Jul 2025',
      actualHarvestSub: '(recorded)',
      expectedQuantity: '6,483 KG',
      expectedQuantitySub: '(farmer-entered)',
      lastUpdated: '29 Jun 2025, 08:00',
      status: 'Recorded',
    },
    {
      id: 3,
      cropFarmer: 'Cabbage - Meena',
      zonePlot: 'Coonoor · PLT-00177-1',
      plantingDate: '6 Apr 2025',
      currentStage: 'Harvest (7 of 7)',
      expectedHarvest: '30 Jun 2025',
      expectedHarvestSub: '(calculated)',
      actualHarvest: '29 Jun 2025',
      actualHarvestSub: '(recorded)',
      expectedQuantity: 'Not entered',
      lastUpdated: '30 Jun 2025, 08:00',
      status: 'Recorded',
    },
    {
      id: 4,
      cropFarmer: 'Beans - Lakshmi',
      zonePlot: 'Coonoor · PLT-00203-1',
      plantingDate: '22 Apr 2025',
      currentStage: 'Harvest (7 of 7)',
      expectedHarvest: '26 Jun 2025',
      expectedHarvestSub: '(calculated)',
      actualHarvest: '2 Jul 2025',
      actualHarvestSub: '(recorded)',
      expectedQuantity: '5,371 KG',
      expectedQuantitySub: '(farmer-entered)',
      lastUpdated: '26 Jun 2025, 08:00',
      status: 'Recorded',
    },
    {
      id: 5,
      cropFarmer: 'Garlic - Kumar',
      zonePlot: 'Ooty · PLT-00089-1',
      plantingDate: '8 May 2025',
      currentStage: 'Harvest (7 of 7)',
      expectedHarvest: 'Unavailable',
      actualHarvest: '7 Sep 2025',
      actualHarvestSub: '(recorded)',
      expectedQuantity: 'Not entered',
      lastUpdated: '6 Aug 2025, 08:00',
      status: 'Recorded',
    },
    {
      id: 6,
      cropFarmer: 'Potato - Arun',
      zonePlot: 'Ooty · PLT-00215-1',
      plantingDate: '24 May 2025',
      currentStage: 'Harvest (7 of 7)',
      expectedHarvest: '1 Sep 2025',
      expectedHarvestSub: '(calculated)',
      actualHarvest: '30 Aug 2025',
      actualHarvestSub: '(recorded)',
      expectedQuantity: '7,623 KG',
      expectedQuantitySub: '(farmer-entered)',
      lastUpdated: '1 Sep 2025, 08:00',
      status: 'Recorded',
    },
    {
      id: 7,
      cropFarmer: 'Tomato - Vijay',
      zonePlot: 'Kotagiri · PLT-00152-1',
      plantingDate: '9 Jun 2025',
      currentStage: 'Harvest (7 of 7)',
      expectedHarvest: '7 Sep 2025',
      expectedHarvestSub: '(calculated)',
      actualHarvest: '12 Sep 2025',
      actualHarvestSub: '(recorded)',
      expectedQuantity: 'Not entered',
      lastUpdated: '7 Sep 2025, 08:00',
      status: 'Recorded',
    },
    {
      id: 8,
      cropFarmer: 'Carrot - Priya',
      zonePlot: 'Kotagiri · PLT-00221-1',
      plantingDate: '25 Jun 2025',
      currentStage: 'Harvest (7 of 7)',
      expectedHarvest: '3 Oct 2025',
      expectedHarvestSub: '(calculated)',
      actualHarvest: '4 Oct 2025',
      actualHarvestSub: '(recorded)',
      expectedQuantity: '12,569 KG',
      expectedQuantitySub: '(farmer-entered)',
      lastUpdated: '3 Oct 2025, 08:00',
      status: 'Recorded',
    },
    {
      id: 9,
      cropFarmer: 'Cabbage - Ganesan',
      zonePlot: 'Ooty · PLT-00140-1',
      plantingDate: '11 Jul 2025',
      currentStage: 'Harvest (7 of 7)',
      expectedHarvest: '4 Oct 2025',
      expectedHarvestSub: '(calculated)',
      actualHarvest: '1 Oct 2025',
      actualHarvestSub: '(recorded)',
      expectedQuantity: 'Not entered',
      lastUpdated: '4 Oct 2025, 08:00',
      status: 'Recorded',
    },
    {
      id: 10,
      cropFarmer: 'Beans - Kavitha',
      zonePlot: 'Kotagiri · PLT-00118-1',
      plantingDate: '27 Jul 2025',
      currentStage: 'Harvest (7 of 7)',
      expectedHarvest: '30 Sep 2025',
      expectedHarvestSub: '(calculated)',
      actualHarvest: '4 Oct 2025',
      actualHarvestSub: '(recorded)',
      expectedQuantity: '3,777 KG',
      expectedQuantitySub: '(farmer-entered)',
      lastUpdated: '30 Sep 2025, 08:00',
      status: 'Recorded',
    },
    {
      id: 11,
      cropFarmer: 'Garlic - Senthil',
      zonePlot: 'Gudalur · PLT-00127-1',
      plantingDate: '12 Aug 2025',
      currentStage: 'Harvest (7 of 7)',
      expectedHarvest: 'Unavailable',
      actualHarvest: '10 Dec 2025',
      actualHarvestSub: '(recorded)',
      expectedQuantity: 'Not entered',
      lastUpdated: '10 Nov 2025, 08:00',
      status: 'Recorded',
    },
    {
      id: 12,
      cropFarmer: 'Potato - Sundar',
      zonePlot: 'Gudalur · PLT-00146-1',
      plantingDate: '28 Aug 2025',
      currentStage: 'Harvest (7 of 7)',
      expectedHarvest: '6 Dec 2025',
      expectedHarvestSub: '(calculated)',
      actualHarvest: '2 Dec 2025',
      actualHarvestSub: '(recorded)',
      expectedQuantity: '15,015 KG',
      expectedQuantitySub: '(farmer-entered)',
      lastUpdated: '6 Dec 2025, 08:00',
      status: 'Recorded',
    },
    {
      id: 13,
      cropFarmer: 'Tomato - Ramesh Kumar',
      zonePlot: 'Coonoor · PLT-00124-1',
      plantingDate: '13 Sep 2025',
      currentStage: 'Harvest (7 of 7)',
      expectedHarvest: '12 Dec 2025',
      expectedHarvestSub: '(calculated)',
      actualHarvest: '15 Dec 2025',
      actualHarvestSub: '(recorded)',
      expectedQuantity: 'Not entered',
      lastUpdated: '12 Dec 2025, 08:00',
      status: 'Recorded',
    },
  ];

  readonly yieldTrends = [
    { period: '25-05', val: '4,420', count: 1, pct: 60 },
    { period: '25-06', val: '6,660', count: 1, pct: 90 },
    { period: '25-07', val: '3,081', count: 2, pct: 42 },
    { period: '25-09', val: '3,580', count: 2, pct: 48 },
    { period: '25-10', val: '4,315', count: 3, pct: 58 },
    { period: '25-12', val: '3,943', count: 3, pct: 53 },
    { period: '26-01', val: '4,315', count: 3, pct: 58 },
    { period: '26-08', val: '2,090', count: 1, pct: 28 },
    { period: '26-09', val: '4,972', count: 3, pct: 67 },
  ];

  readonly bestPerformingCrops = [
    { name: 'Cabbage', val: '6,210', count: 4, pct: 85 },
    { name: 'Potato', val: '5,473', count: 2, pct: 75 },
    { name: 'Tomato', val: '4,715', count: 3, pct: 65 },
    { name: 'Carrot', val: '4,263', count: 4, pct: 58 },
    { name: 'Beans', val: '2,151', count: 4, pct: 30 },
    { name: 'Garlic', val: '1,773', count: 2, pct: 24 },
  ];

  readonly seasonalPatterns = [
    { label: 'Summer 2025 · Beans', count: 2 },
    { label: 'Summer 2025 · Cabbage', count: 2 },
    { label: 'Summer 2025 · Carrot', count: 1 },
    { label: 'Summer 2025 · Garlic', count: 1 },
    { label: 'Summer 2025 · Potato', count: 1 },
    { label: 'Summer 2025 · Tomato', count: 1 },
    { label: 'Winter 2025 · Beans', count: 1 },
    { label: 'Winter 2025 · Cabbage', count: 1 },
    { label: 'Winter 2025 · Carrot', count: 2 },
    { label: 'Winter 2025 · Garlic', count: 1 },
    { label: 'Winter 2025 · Potato', count: 1 },
    { label: 'Winter 2025 · Tomato', count: 2 },
    { label: 'Winter 2026 · Beans', count: 1 },
    { label: 'Winter 2026 · Cabbage', count: 1 },
    { label: 'Winter 2026 · Carrot', count: 1 },
    { label: 'Winter 2026 · Potato', count: 1 },
  ];

  readonly plannedVsActual = [
    { cropRecord: 'Tomato · CR-2025-0001', diff: '4 days before' },
    { cropRecord: 'Carrot · CR-2025-0002', diff: '3 days after' },
    { cropRecord: 'Cabbage · CR-2025-0003', diff: '1 days before' },
    { cropRecord: 'Beans · CR-2025-0004', diff: '6 days after' },
    { cropRecord: 'Potato · CR-2025-0006', diff: '2 days after' },
    { cropRecord: 'Tomato · CR-2025-0007', diff: '5 days after' },
    { cropRecord: 'Carrot · CR-2025-0008', diff: '1 days after' },
    { cropRecord: 'Cabbage · CR-2026-0009', diff: '3 days before' },
  ];

  readonly revenuePerZone = [
    { name: 'Coonoor', revenue: '₹2,48,500', pct: 85 },
    { name: 'Ooty', revenue: '₹1,96,000', pct: 70 },
    { name: 'Kotagiri', revenue: '₹1,42,800', pct: 45 },
    { name: 'Gudalur', revenue: '₹98,700', pct: 32 },
  ];

  readonly farmerCropList = signal<readonly FarmerCropItem[]>([
    {
      id: 1,
      crop: 'Tomato',
      cropRecord: 'CR-2026-0017',
      category: 'Horticultural – Vegetables',
      zonePlot: 'Coonoor · PLT-00124-1',
      plantingDate: '5 Mar 2025',
      expectedHarvest: '3 Jun 2025',
      currentStage: 'Harvest (7 of 7)',
      status: 'Harvest',
    },
    {
      id: 2,
      crop: 'Cabbage',
      cropRecord: 'CR-2026-0018',
      category: 'Horticultural – Vegetables',
      zonePlot: 'Coonoor · PLT-00124-2',
      plantingDate: '10 Mar 2025',
      expectedHarvest: '20 Jun 2025',
      currentStage: 'Flowering (5 of 7)',
      status: 'Growing',
    },
    {
      id: 3,
      crop: 'Carrot',
      cropRecord: 'CR-2026-0019',
      category: 'Horticultural – Vegetables',
      zonePlot: 'Coonoor · PLT-00124-3',
      plantingDate: '12 Mar 2025',
      expectedHarvest: '25 Jun 2025',
      currentStage: 'Vegetative growth (4 of 7)',
      status: 'Growing',
    },
    {
      id: 4,
      crop: 'Capsicum',
      cropRecord: 'CR-2026-0020',
      category: 'Horticultural – Vegetables',
      zonePlot: 'Coonoor · PLT-00124-4',
      plantingDate: '15 Mar 2025',
      expectedHarvest: '28 Jun 2025',
      currentStage: 'Germination (3 of 7)',
      status: 'Growing',
    },
    {
      id: 5,
      crop: 'Broccoli',
      cropRecord: 'CR-2026-0021',
      category: 'Horticultural – Vegetables',
      zonePlot: 'Coonoor · PLT-00124-5',
      plantingDate: '18 Mar 2025',
      expectedHarvest: '1 Jul 2025',
      currentStage: 'Planting (2 of 7)',
      status: 'Planned',
    },
    {
      id: 6,
      crop: 'Beans',
      cropRecord: 'CR-2026-0022',
      category: 'Horticultural – Vegetables',
      zonePlot: 'Coonoor · PLT-00124-6',
      plantingDate: '20 Mar 2025',
      expectedHarvest: '5 Jul 2025',
      currentStage: 'Land preparation (1 of 7)',
      status: 'Planned',
    },
  ]);

  toggleFarmerCropMenu(recordId: string, event: MouseEvent): void {
    event.stopPropagation();
    this.openFarmerCropMenuId.update((current) => (current === recordId ? null : recordId));
  }

  viewCropRowDetails(item: FarmerCropItem): void {
    this.openFarmerCropMenuId.set(null);
    const stageNum = Number.parseInt(/\((\d+)\s+of\s+7\)/.exec(item.currentStage)?.[1] ?? '7', 10);
    this.activeCropDetail.set({
      cropRecord: item.cropRecord,
      farmerFarm: 'FMR-00124 · Ramesh Kumar',
      category: item.category,
      zonePlot: item.zonePlot,
      plantingDate: item.plantingDate,
      expectedHarvest: item.expectedHarvest,
      currentStage: item.currentStage,
      stageNum: Number.isFinite(stageNum) ? stageNum : 7,
      lastUpdated: `${item.plantingDate}, 08:00 · Farmer entry`,
    });
    this.openCropDetail(item.crop + ' · ' + item.cropRecord, 'Ramesh Kumar Farm · ' + item.zonePlot);
  }

  openBreakdownCropDetail(row: CropRecord): void {
    const stageMatch = /Stage\s+(\d+)\s+of\s+7/i.exec(row.growthStage);
    const stageNum = Number.parseInt(stageMatch?.[1] ?? '5', 10);
    const recordId = `CR-2026-00${String(16 + row.id).padStart(2, '0')}`;
    this.activeCropDetail.set({
      cropRecord: recordId,
      farmerFarm: `FMR-00${123 + row.id} · ${row.farmName.replace(' Farm', '')}`,
      category: 'Horticultural – Vegetables',
      zonePlot: `${row.zone} · ${row.plotNo}`,
      plantingDate: row.plantingDate,
      expectedHarvest: row.expectedHarvest,
      currentStage: row.growthStage,
      stageNum: Number.isFinite(stageNum) ? stageNum : 5,
      lastUpdated: `${row.plantingDate}, 08:00 · Farmer entry`,
    });
    this.openCropDetail(`${row.crop} · ${recordId}`, `${row.farmName} · ${row.zone}, ${row.plotNo}`);
  }

  openEditFarmerCrop(item: FarmerCropItem): void {
    this.openFarmerCropMenuId.set(null);
    this.cropEditDraft = {
      crop: item.crop,
      category: item.category,
      zonePlot: item.zonePlot,
      plantingDate: item.plantingDate,
      expectedHarvest: item.expectedHarvest,
      status: item.status,
    };
    this.editingFarmerCrop.set(item);
  }

  saveEditedFarmerCrop(): void {
    const target = this.editingFarmerCrop();
    if (!target) return;
    this.farmerCropList.update((items) =>
      items.map((item) =>
        item.cropRecord === target.cropRecord ? { ...item, ...this.cropEditDraft } : item,
      ),
    );
    this.editingFarmerCrop.set(null);
  }

  openUpdateGrowthStage(item: FarmerCropItem): void {
    this.openFarmerCropMenuId.set(null);
    this.selectedStageDraft = item.currentStage;
    this.updatingStageCrop.set(item);
  }

  saveGrowthStageUpdate(): void {
    const target = this.updatingStageCrop();
    if (!target) return;
    const matched = this.growthStageOptions.find((st) => st.label === this.selectedStageDraft);
    const nextStatus = matched ? matched.status : target.status;
    this.farmerCropList.update((items) =>
      items.map((item) =>
        item.cropRecord === target.cropRecord
          ? { ...item, currentStage: this.selectedStageDraft, status: nextStatus }
          : item,
      ),
    );
    this.updatingStageCrop.set(null);
  }

  readonly cropRecords: CropRecord[] = [
    {
      id: 1,
      farmName: 'Ramesh Kumar Farm',
      crop: 'Tomato',
      zone: 'Coonoor',
      plotNo: 'P-01',
      plantingDate: '15 Jul 2026',
      growthStage: 'Stage 5 of 7 (Flowering)',
      expectedHarvest: '13 Oct 2026',
      progress: 71,
      status: 'Growing',
    },
    {
      id: 2,
      farmName: 'Selvi Farm',
      crop: 'Carrot',
      zone: 'Coonoor',
      plotNo: 'P-02',
      plantingDate: '02 Jul 2026',
      growthStage: 'Stage 5 of 7 (Flowering)',
      expectedHarvest: '10 Oct 2026',
      progress: 68,
      status: 'Growing',
    },
    {
      id: 3,
      farmName: 'Kumar Organic Farm',
      crop: 'Cabbage',
      zone: 'Coonoor',
      plotNo: 'P-03',
      plantingDate: '10 Jul 2026',
      growthStage: 'Stage 4 of 7 (Vegetative)',
      expectedHarvest: '20 Oct 2026',
      progress: 57,
      status: 'Growing',
    },
    {
      id: 4,
      farmName: 'Anandhi Farm',
      crop: 'Cauliflower',
      zone: 'Ooty',
      plotNo: 'P-01',
      plantingDate: '08 Jul 2026',
      growthStage: 'Stage 5 of 7 (Flowering)',
      expectedHarvest: '21 Oct 2026',
      progress: 72,
      status: 'Growing',
    },
    {
      id: 5,
      farmName: 'Mariyappan Farm',
      crop: 'Beans',
      zone: 'Ooty',
      plotNo: 'P-04',
      plantingDate: '12 Jul 2026',
      growthStage: 'Stage 3 of 7 (Vegetative)',
      expectedHarvest: '25 Oct 2026',
      progress: 43,
      status: 'Growing',
    },
    {
      id: 6,
      farmName: 'Suresh Farm',
      crop: 'Capsicum',
      zone: 'Coonoor',
      plotNo: 'P-05',
      plantingDate: '05 Jul 2026',
      growthStage: 'Stage 5 of 7 (Flowering)',
      expectedHarvest: '18 Oct 2026',
      progress: 70,
      status: 'Growing',
    },
    {
      id: 7,
      farmName: 'Lakshmi Farm',
      crop: 'Beetroot',
      zone: 'Kotagiri',
      plotNo: 'P-02',
      plantingDate: '01 Jul 2026',
      growthStage: 'Stage 4 of 7 (Vegetative)',
      expectedHarvest: '17 Oct 2026',
      progress: 60,
      status: 'Growing',
    },
    {
      id: 8,
      farmName: 'Murugan Farm',
      crop: 'Radish',
      zone: 'Kotagiri',
      plotNo: 'P-03',
      plantingDate: '06 Jul 2026',
      growthStage: 'Stage 6 of 7 (Maturity)',
      expectedHarvest: '15 Oct 2026',
      progress: 86,
      status: 'Maturing',
    },
    {
      id: 9,
      farmName: 'Revathi Farm',
      crop: 'Broccoli',
      zone: 'Coonoor',
      plotNo: 'P-06',
      plantingDate: '04 Jul 2026',
      growthStage: 'Stage 4 of 7 (Vegetative)',
      expectedHarvest: '22 Oct 2026',
      progress: 55,
      status: 'Growing',
    },
    {
      id: 10,
      farmName: 'Vijay Farm',
      crop: 'Green Peas',
      zone: 'Ooty',
      plotNo: 'P-07',
      plantingDate: '09 Jul 2026',
      growthStage: 'Stage 3 of 7 (Vegetative)',
      expectedHarvest: '26 Oct 2026',
      progress: 42,
      status: 'Growing',
    },
  ];

  readonly listingsFromDashboard = signal(false);

  ngOnInit(): void {
    this.route.queryParams.subscribe((params) => {
      this.listingsFromDashboard.set(params['from'] === 'dashboard');
      if (params['view'] === 'breakdown') {
        this.currentView.set('breakdown');
      } else if (params['view'] === 'crop_detail') {
        this.currentView.set('crop_detail');
        if (params['cropId']) {
          this.activeCropTitle.set('Tomato · ' + params['cropId']);
        }
      } else if (params['view'] === 'forecast' || params['view'] === 'forecast_insights') {
        this.currentView.set('forecast_insights');
        if (params['subtab'] === 'insights') {
          this.forecastSubTab.set('insights');
        }
      } else if (params['view'] === 'crop_data') {
        this.currentView.set('crop_data');
        if (params['subtab'] === 'diary_activity' || params['subtab'] === 'platform_events' || params['subtab'] === 'crop_types') {
          this.cropDataTab.set(params['subtab']);
        }
      } else if (params['view'] === 'crop_type_detail') {
        this.currentView.set('crop_type_detail');
        if (!this.viewingCrop() && this.cropTypesList.length > 0) {
          this.viewingCrop.set(this.cropTypesList[0] ?? null);
        }
      } else if (params['view'] === 'add_crop') {
        this.openAddCropModal();
      } else if (params['view'] === 'edit_crop') {
        const target =
          (params['cropId']
            ? this.cropTypesList.find((c) => c.cropId === params['cropId'])
            : undefined) ??
          this.viewingCrop() ??
          this.cropTypesList[0];
        if (target) {
          this.openEditCropModal(target);
        } else {
          this.openAddCropModal();
        }
      } else if (params['view'] === 'crop_compare') {
        this.currentView.set('crop_compare');
      } else if (params['view'] === 'add_activity_category') {
        this.currentView.set('add_activity_category');
      } else if (params['view'] === 'create_event') {
        this.currentView.set('create_event');
      } else if (params['view'] === 'view_diary_activity') {
        this.currentView.set('view_diary_activity');
        const codeParam = params['code'];
        if (codeParam) {
          const matched = this.diaryActivities.find((d) => d.activityCode === codeParam);
          if (matched) this.viewingDiaryActivity.set(matched);
        }
        if (!this.viewingDiaryActivity() && this.diaryActivities.length > 0) {
          this.viewingDiaryActivity.set(this.diaryActivities[0] ?? null);
        }
      } else if (params['view'] === 'edit_diary_activity') {
        this.currentView.set('edit_diary_activity');
        const codeParam = params['code'] || params['edit'];
        if (codeParam && this.editingDiaryCode() !== codeParam) {
          const matched = this.diaryActivities.find((d) => d.activityCode === codeParam);
          if (matched) {
            this.editingDiaryCode.set(matched.activityCode);
            this.editDiaryDraft = {
              activityCode: matched.activityCode,
              categoryName: matched.categoryName,
              description: matched.description && matched.description !== '—' ? matched.description : '',
              status: matched.status,
              subActivities: this.getSubActivitiesFor(matched).map((s) => ({ ...s })),
            };
          }
        }
      } else if (params['view'] === 'view_platform_event') {
        this.currentView.set('view_platform_event');
        const eventIdParam = params['eventId'];
        if (eventIdParam) {
          const matched = this.platformEvents.find((p) => p.eventId === eventIdParam);
          if (matched) this.viewingPlatformEvent.set(matched);
        }
        if (!this.viewingPlatformEvent() && this.platformEvents.length > 0) {
          this.viewingPlatformEvent.set(this.platformEvents[0] ?? null);
        }
      } else if (params['view'] === 'edit_platform_event') {
        this.currentView.set('edit_platform_event');
        const eventIdParam = params['eventId'] || params['edit'];
        if (eventIdParam && this.editingEventId() !== eventIdParam) {
          const matched = this.platformEvents.find((p) => p.eventId === eventIdParam);
          if (matched) {
            this.populateEditEventDraft(matched);
          }
        }
      } else if (params['view'] === 'product_listings') {
        this.currentView.set('product_listings');
      } else if (params['view'] === 'listing_farmer_detail') {
        this.currentView.set('listing_farmer_detail');
      } else {
        this.currentView.set('calendar');
      }

      if (params['tab']) {
        this.activeCropTab.set(params['tab'] as CropDetailTab);
      }
      const originParam = params['origin'] as ProduceViewMode | undefined;
      if (originParam === 'breakdown' || originParam === 'forecast_insights' || originParam === 'crop_compare' || originParam === 'calendar') {
        this.cropDetailOrigin.set(originParam);
      }
    });
  }

  readonly cropDetailOrigin = signal<ProduceViewMode>('calendar');

  backToDashboardFromListings(): void {
    void this.router.navigate(['/dashboard']);
  }
  readonly viewingDiaryActivity = signal<DiaryActivityItem | null>(null);
  readonly diaryStatusTarget = signal<DiaryActivityItem | null>(null);
  readonly viewingPlatformEvent = signal<PlatformEventItem | null>(null);
  readonly editingDiaryCode = signal<string | null>(null);
  readonly editingEventId = signal<string | null>(null);
  readonly diaryFormOrigin = signal<'crop_data' | 'view_diary_activity'>('crop_data');
  readonly eventFormOrigin = signal<'crop_data' | 'view_platform_event'>('crop_data');

  eventTypeOptions = ['Training', 'Certification Camp', 'Workshop', 'Market Linkage'];

  editDiaryDraft: {
    activityCode: string;
    categoryName: string;
    description: string;
    status: 'Active' | 'Retired';
    subActivities: DiarySubActivityItem[];
  } = {
      activityCode: 'DA01',
      categoryName: 'Land Prep',
      description: 'Land preparation activities before sowing.',
      status: 'Active',
      subActivities: [],
    };

  editEventDraft: {
    title: string;
    type: string;
    description: string;
    location: string;
    registrationLink: string;
    startDate: string;
    endDate: string;
    startTime: string;
    endTime: string;
    targetAudience: string;
    status: 'Draft' | 'Published' | 'Upcoming';
    confirmed: boolean;
    hasBanner: boolean;
    bannerDataUrl: string;
  } = {
      title: 'Organic Certification Camp',
      type: 'Training',
      description: 'Training session on organic certification standards, documentation, and compliance requirements for farmers.',
      location: 'TOHFA Training Centre, Ooty',
      registrationLink: 'https://tohfa.org/events/organic-certification-camp',
      startDate: '2026-11-09',
      endDate: '2026-11-09',
      startTime: '10:00',
      endTime: '16:00',
      targetAudience: 'All Farmers',
      status: 'Published',
      confirmed: true,
      hasBanner: true,
      bannerDataUrl: '',
    };

  setProduceView(view: ProduceViewMode, extraParams?: Record<string, string>): void {
    this.currentView.set(view);
    if (view === 'calendar') {
      this.router.navigate([], {
        relativeTo: this.route,
        queryParams: {},
      });
      return;
    }
    const queryParams: Record<string, string> = { view, ...extraParams };
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams,
    });
  }

  cropDetailBackLabel(): string {
    const origin = this.cropDetailOrigin();
    if (origin === 'breakdown') return 'Back to Breakdown';
    if (origin === 'forecast_insights') return 'Back to Forecast';
    if (origin === 'crop_compare') return 'Back to Crop Compare';
    return 'Back to Produce & Crops';
  }

  goBackFromCropDetail(): void {
    const origin = this.cropDetailOrigin();
    if (origin === 'forecast_insights') {
      this.setProduceView('forecast_insights', { subtab: this.forecastSubTab() });
      return;
    }
    this.setProduceView(origin === 'crop_detail' ? 'calendar' : origin);
  }

  openProductListings(): void {
    this.setProduceView('product_listings');
  }

  filteredCropRecords(): readonly CropRecord[] {
    const zone = this.breakdownZoneFilter();
    const status = this.breakdownStatusFilter();
    return this.cropRecords.filter((row) => {
      if (zone !== 'All' && row.zone !== zone) return false;
      if (status !== 'All' && row.status !== status) return false;
      return true;
    });
  }

  shiftCalendarMonth(delta: number): void {
    const next = new Date(this.calendarYear(), this.calendarMonth() + delta, 1);
    const pad = (n: number): string => String(n).padStart(2, '0');
    this.calendarYear.set(next.getFullYear());
    this.calendarMonth.set(next.getMonth());
    this.selectedDay.set(1);
    this.selectedDateIso.set(`${next.getFullYear()}-${pad(next.getMonth() + 1)}-01`);
  }

  selectCalendarDay(iso: string): void {
    const dayNum = Number(iso.split('-')[2] ?? '1');
    this.selectedDay.set(dayNum);
    this.selectedDateIso.set(iso);
    this.showAllMonthActivities.set(false);
  }

  toggleCalendarStageFilter(stage: 'planting' | 'growth' | 'exp_harvest' | 'past_harvest'): void {
    this.calendarStageFilter.update((cur) => (cur === stage ? 'all' : stage));
  }

  resetCalendarView(): void {
    this.searchQuery = '';
    this.calendarStageFilter.set('all');
    this.showAllMonthActivities.set(false);
  }

  selectDay(day: number): void {
    this.selectedDay.set(day);
  }

  openBreakdown(): void {
    this.setProduceView('breakdown');
  }

  openForecastInsights(tab: 'forecast' | 'insights' = 'forecast'): void {
    this.forecastSubTab.set(tab);
    this.setProduceView('forecast_insights', { subtab: tab });
  }

  openCropHistory(): void {
    this.cropDetailOrigin.set('calendar');
    this.activeCropTitle.set('Tomato · CR-2025-0001');
    this.activeCropSubtitle.set('Ramesh Kumar Farm · Coonoor, plot 1');
    this.activeCropTab.set('Crop history');
    this.setProduceView('crop_detail', { tab: 'Crop history', origin: 'calendar' });
  }

  openCropData(): void {
    this.setProduceView('crop_data');
  }

  openCropCompare(): void {
    this.setProduceView('crop_compare');
  }

  openFarmerProfile(tab?: string): void {
    const farmerText = this.activeCropDetail().farmerFarm;
    const matchedCode = /FMR-\d+/i.exec(farmerText)?.[0]?.toUpperCase() ?? 'FMR-00124';
    void this.router.navigate(['/farmers', matchedCode], {
      queryParams: tab ? { from: 'listings', tab } : { from: 'listings' },
    });
  }

  openCropDetail(title: string, subtitle: string): void {
    const matched = this.farmerCropList().find((item) => title.includes(item.cropRecord));
    if (matched) {
      const stageNum = Number.parseInt(/\((\d+)\s+of\s+7\)/.exec(matched.currentStage)?.[1] ?? '7', 10);
      this.activeCropDetail.set({
        cropRecord: matched.cropRecord,
        farmerFarm: 'FMR-00124 · Ramesh Kumar',
        category: matched.category,
        zonePlot: matched.zonePlot,
        plantingDate: matched.plantingDate,
        expectedHarvest: matched.expectedHarvest,
        currentStage: matched.currentStage,
        stageNum: Number.isFinite(stageNum) ? stageNum : 7,
        lastUpdated: `${matched.plantingDate}, 08:00 · Farmer entry`,
      });
    }
    const current = this.currentView();
    const origin: ProduceViewMode =
      current === 'breakdown' || current === 'forecast_insights' || current === 'crop_compare'
        ? current
        : current === 'crop_detail'
          ? this.cropDetailOrigin()
          : 'calendar';
    this.cropDetailOrigin.set(origin);
    this.activeCropTitle.set(title);
    this.activeCropSubtitle.set(subtitle);
    this.activeCropTab.set('Overview');
    this.setProduceView('crop_detail', { origin });
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  filteredCropTypes(): CropTypeItem[] {
    const filter = this.cropCategoryFilter();
    const query = this.searchQuery.trim().toLowerCase();
    return this.cropTypesList.filter((item) => {
      const matchCat = filter === 'All' || item.category === filter;
      const matchQuery =
        !query ||
        item.name.toLowerCase().includes(query) ||
        item.cropId.toLowerCase().includes(query) ||
        item.localName.toLowerCase().includes(query);
      return matchCat && matchQuery;
    });
  }

  filteredDiaryActivities(): DiaryActivityItem[] {
    const query = this.searchQuery.trim().toLowerCase();
    if (!query) return this.diaryActivities;
    return this.diaryActivities.filter(
      (item) =>
        item.activityCode.toLowerCase().includes(query) ||
        item.categoryName.toLowerCase().includes(query) ||
        item.description.toLowerCase().includes(query),
    );
  }

  filteredPlatformEvents(): PlatformEventItem[] {
    const query = this.searchQuery.trim().toLowerCase();
    if (!query) return this.platformEvents;
    return this.platformEvents.filter(
      (ev) =>
        ev.eventId.toLowerCase().includes(query) ||
        ev.eventTitle.toLowerCase().includes(query) ||
        ev.eventType.toLowerCase().includes(query),
    );
  }

  openCropTypeDetail(crop: CropTypeItem): void {
    this.viewingCrop.set(crop);
    this.setProduceView('crop_type_detail');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  toggleDiaryActivityStatus(item: DiaryActivityItem): void {
    this.diaryStatusTarget.set(item);
  }

  confirmToggleDiaryActivityStatus(): void {
    const item = this.diaryStatusTarget();
    if (!item) {
      return;
    }
    const idx = this.diaryActivities.findIndex((d) => d.activityCode === item.activityCode);
    const target = idx !== -1 ? this.diaryActivities[idx] : undefined;
    if (target) {
      target.status = target.status === 'Active' ? 'Retired' : 'Active';
      target.lastUpdated = 'Just now';
      if (this.viewingDiaryActivity()?.activityCode === target.activityCode) {
        this.viewingDiaryActivity.set({ ...target });
      }
    }
    this.diaryStatusTarget.set(null);
  }

  removePlatformEvent(ev: PlatformEventItem): void {
    const idx = this.platformEvents.findIndex((p) => p.eventId === ev.eventId);
    if (idx !== -1) {
      this.platformEvents.splice(idx, 1);
    }
  }

  triggerDocUpload(label: string): void {
    alert(`Ready to upload replacement for ${label}`);
  }

  activeCropCount(): number {
    return this.cropTypesList.filter((c) => c.status === 'Active').length;
  }

  inactiveCropCount(): number {
    return this.cropTypesList.filter((c) => c.status === 'Inactive').length;
  }

  activeDiaryCount(): number {
    return this.diaryActivities.filter((d) => d.status === 'Active').length;
  }

  totalSubActivitiesCount(): number {
    return this.diaryActivities.reduce((sum, d) => sum + d.subActivityCount, 0);
  }

  retiredDiaryCount(): number {
    return this.diaryActivities.filter((d) => d.status === 'Retired').length;
  }

  upcomingEventsCount(): number {
    return this.platformEvents.filter((e) => e.status === 'Upcoming').length;
  }

  publishedEventsCount(): number {
    return this.platformEvents.filter((e) => e.status === 'Published').length;
  }

  draftEventsCount(): number {
    return this.platformEvents.filter((e) => e.status === 'Draft').length;
  }

  selectedCompareCount(): number {
    return this.cropCompareList.filter((c) => c.selected).length;
  }

  addSubActivity(): void {
    const act = prompt('Enter sub-activity name:', 'Manual Inspection & Weeding');
    if (act) {
      this.newActivity.subActivities.push(act);
    }
  }

  filteredCropCompareList(): CropCompareItem[] {
    const query = this.searchQuery.trim().toLowerCase();
    if (!query) return this.cropCompareList;
    return this.cropCompareList.filter(
      (item) =>
        item.cropSeason.toLowerCase().includes(query) ||
        item.cropRecordId.toLowerCase().includes(query) ||
        item.farmerIdName.toLowerCase().includes(query) ||
        item.zone.toLowerCase().includes(query),
    );
  }

  exportCompareCsv(): void {
    const c0 = this.getCompareItem(0);
    const c1 = this.getCompareItem(1);
    const rows = [
      ['Field', c0?.cropRecordId ?? 'CR-2026-0040', c1?.cropRecordId ?? 'CR-2026-0031'],
      ['Crop', this.compareCropName(0, 'Potato'), this.compareCropName(1, 'Cabbage')],
      ['Season', this.compareCropSeason(0, 'Winter 2026'), this.compareCropSeason(1, 'Winter 2026')],
      ['Zone / Plot', `${c0?.zone ?? 'Kotagiri'} · ${c0?.plotId ?? 'PLT-00221-2'}`, `${c1?.zone ?? 'Gudalur'} · ${c1?.plotId ?? 'PLT-00127-2'}`],
      ['Quantity', c0?.recordedQuantity ?? '5,225 KG', c1?.recordedQuantity ?? '5,700 KG'],
      ['Yield', c0?.yieldPerAcre ?? '5,225 KG/acre', c1?.yieldPerAcre ?? '5,700 KG/acre'],
      ['Planting to Harvest', `${c0?.cycleDays ?? 103} days`, `${c1?.cycleDays ?? 88} days`],
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'crop-compare-cycles.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  getSubActivitiesFor(act: DiaryActivityItem): DiarySubActivityItem[] {
    if (act.subActivities && act.subActivities.length > 0) {
      return act.subActivities;
    }
    return Array.from({ length: act.subActivityCount || 1 }, (_, i) => ({
      code: `${act.activityCode}-${i + 1}`,
      name: `${act.categoryName} Step ${i + 1}`,
      description: `Standard field operation ${i + 1} for ${act.categoryName.toLowerCase()}.`,
      status: act.status,
    }));
  }

  openViewDiaryActivity(item: DiaryActivityItem): void {
    this.viewingDiaryActivity.set(item);
    this.setProduceView('view_diary_activity', { code: item.activityCode });
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  openAddDiaryActivity(): void {
    this.editingDiaryCode.set(null);
    this.diaryFormOrigin.set('crop_data');
    this.newActivity = {
      activityType: '',
      category: '',
      activityCrop: '',
      method: '',
      description: '',
      subActivities: [],
    };
    this.setProduceView('add_activity_category');
  }

  openEditDiaryActivity(item: DiaryActivityItem, origin: 'crop_data' | 'view_diary_activity' = 'crop_data'): void {
    this.editingDiaryCode.set(item.activityCode);
    this.diaryFormOrigin.set(origin);
    this.editDiaryDraft = {
      activityCode: item.activityCode,
      categoryName: item.categoryName,
      description: item.description && item.description !== '—' ? item.description : '',
      status: item.status,
      subActivities: this.getSubActivitiesFor(item).map((s) => ({ ...s })),
    };
    this.setProduceView('edit_diary_activity', { code: item.activityCode });
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  addEditSubActivityRow(): void {
    const nextNum = this.editDiaryDraft.subActivities.length + 1;
    const baseCode = this.editDiaryDraft.activityCode.trim() || 'DA';
    this.editDiaryDraft.subActivities.push({
      code: `${baseCode}-${nextNum}`,
      name: '',
      description: '',
      status: 'Active',
    });
  }

  removeEditSubActivityRow(index: number): void {
    this.editDiaryDraft.subActivities.splice(index, 1);
  }

  switchEditDiaryToView(): void {
    const code = this.editingDiaryCode();
    const target = this.diaryActivities.find((d) => d.activityCode === code) ?? this.viewingDiaryActivity();
    if (target) {
      this.openViewDiaryActivity(target);
    }
  }

  cancelEditDiaryActivity(): void {
    const activeDiary = this.viewingDiaryActivity();
    if (this.diaryFormOrigin() === 'view_diary_activity' && activeDiary) {
      this.setProduceView('view_diary_activity', { code: activeDiary.activityCode });
      return;
    }
    this.cropDataTab.set('diary_activity');
    this.setProduceView('crop_data', { subtab: 'diary_activity' });
  }

  saveEditDiaryActivity(): void {
    const originalCode = this.editingDiaryCode();
    const target = this.diaryActivities.find((d) => d.activityCode === originalCode);
    if (target) {
      target.activityCode = this.editDiaryDraft.activityCode.trim() || target.activityCode;
      target.categoryName = this.editDiaryDraft.categoryName.trim() || target.categoryName;
      target.description = this.editDiaryDraft.description.trim() || target.description;
      target.status = this.editDiaryDraft.status;
      target.subActivities = this.editDiaryDraft.subActivities
        .filter((s) => s.code.trim() || s.name.trim())
        .map((s) => ({
          code: s.code.trim() || `${target.activityCode}-1`,
          name: s.name.trim() || 'Untitled Sub-Activity',
          description: s.description.trim() || '—',
          status: s.status,
        }));
      target.subActivityCount = Math.max(1, target.subActivities.length);
      target.lastUpdated = 'Just now';
      this.viewingDiaryActivity.set({ ...target });
      this.editingDiaryCode.set(null);
      if (this.diaryFormOrigin() === 'view_diary_activity') {
        this.setProduceView('view_diary_activity', { code: target.activityCode });
        return;
      }
    }
    this.cropDataTab.set('diary_activity');
    this.setProduceView('crop_data', { subtab: 'diary_activity' });
  }

  removeSubActivity(index: number): void {
    this.newActivity.subActivities.splice(index, 1);
  }

  cancelActivityForm(): void {
    const activeDiary = this.viewingDiaryActivity();
    if (this.diaryFormOrigin() === 'view_diary_activity' && activeDiary) {
      this.setProduceView('view_diary_activity', { code: activeDiary.activityCode });
      return;
    }
    this.cropDataTab.set('diary_activity');
    this.setProduceView('crop_data', { subtab: 'diary_activity' });
  }

  saveActivity(): void {
    const editCode = this.editingDiaryCode();
    const typedName = this.newActivity.activityType.trim();
    if (editCode) {
      const target = this.diaryActivities.find((d) => d.activityCode === editCode);
      if (target) {
        target.categoryName = typedName || target.categoryName;
        target.description = this.newActivity.description.trim() || target.description;
        target.subActivities = this.newActivity.subActivities.map((name, i) => ({
          code: `${target.activityCode}-${i + 1}`,
          name,
          description: `${name} field operation for ${target.categoryName}.`,
          status: target.status,
        }));
        target.subActivityCount = Math.max(1, target.subActivities.length || target.subActivityCount);
        target.lastUpdated = 'Just now';
        if (this.viewingDiaryActivity()?.activityCode === editCode) {
          this.viewingDiaryActivity.set({ ...target });
        }
      }
      this.editingDiaryCode.set(null);
      const activeDiary = this.viewingDiaryActivity();
      if (this.diaryFormOrigin() === 'view_diary_activity' && activeDiary) {
        this.setProduceView('view_diary_activity', { code: activeDiary.activityCode });
        return;
      }
    } else if (typedName) {
      const nextIdx = this.diaryActivities.length + 1;
      const code = `DA0${nextIdx}`;
      this.diaryActivities.unshift({
        id: nextIdx,
        activityCode: code,
        categoryName: typedName,
        subActivityCount: Math.max(1, this.newActivity.subActivities.length),
        description: this.newActivity.description.trim() || '—',
        status: 'Active',
        createdBy: 'Demo Super Admin',
        lastUpdated: 'Just now',
        subActivities: this.newActivity.subActivities.map((name, i) => ({
          code: `${code}-${i + 1}`,
          name,
          description: `${name} field operation for ${typedName}.`,
          status: 'Active',
        })),
      });
    }
    this.cropDataTab.set('diary_activity');
    this.setProduceView('crop_data', { subtab: 'diary_activity' });
  }

  openViewPlatformEvent(ev: PlatformEventItem): void {
    this.viewingPlatformEvent.set(ev);
    this.setProduceView('view_platform_event', { eventId: ev.eventId });
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  openCreateEvent(): void {
    this.editingEventId.set(null);
    this.eventFormOrigin.set('crop_data');
    this.newEvent = {
      title: '',
      type: '',
      bannerUrl: '',
      description: '',
      location: '',
      registrationLink: '',
      startDate: '2026-10-28',
      endDate: '2026-10-28',
      startTime: '',
      endTime: '',
      targetAudience: 'All Farmers',
      confirmed: false,
    };
    this.setProduceView('create_event');
  }

  private populateEditEventDraft(ev: PlatformEventItem): void {
    this.editingEventId.set(ev.eventId);
    if (ev.eventType && !this.eventTypeOptions.includes(ev.eventType)) {
      this.eventTypeOptions = [...this.eventTypeOptions, ev.eventType];
    }
    const slug = ev.eventTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    this.editEventDraft = {
      title: ev.eventTitle,
      type: ev.eventType || 'Training',
      description: ev.description || `Training session on ${ev.eventTitle.toLowerCase()} for farmers.`,
      location: ev.venue || 'TOHFA Training Centre, Ooty',
      registrationLink: `https://tohfa.org/events/${slug || 'event'}`,
      startDate: '2026-11-09',
      endDate: '2026-11-09',
      startTime: '10:00',
      endTime: '16:00',
      targetAudience: ev.targetAudience,
      status: ev.status,
      confirmed: ev.status === 'Published',
      hasBanner: true,
      bannerDataUrl: '',
    };
  }

  editPlatformEvent(ev: PlatformEventItem, origin: 'crop_data' | 'view_platform_event' = 'crop_data'): void {
    this.eventFormOrigin.set(origin);
    this.populateEditEventDraft(ev);
    this.setProduceView('edit_platform_event', { eventId: ev.eventId });
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  addEventTypeOption(): void {
    const name = prompt('Enter new event type:', 'Field Demonstration');
    const cleaned = name?.trim();
    if (cleaned) {
      if (!this.eventTypeOptions.includes(cleaned)) {
        this.eventTypeOptions = [...this.eventTypeOptions, cleaned];
      }
      this.editEventDraft.type = cleaned;
    }
  }

  onEditBannerSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        this.editEventDraft.bannerDataUrl = reader.result;
        this.editEventDraft.hasBanner = true;
      }
    };
    reader.readAsDataURL(file);
  }

  switchEditEventToView(): void {
    const id = this.editingEventId();
    const target = this.platformEvents.find((p) => p.eventId === id) ?? this.viewingPlatformEvent();
    if (target) {
      this.openViewPlatformEvent(target);
    }
  }

  cancelEditPlatformEvent(): void {
    const activeEvent = this.viewingPlatformEvent();
    if (this.eventFormOrigin() === 'view_platform_event' && activeEvent) {
      this.setProduceView('view_platform_event', { eventId: activeEvent.eventId });
      return;
    }
    this.cropDataTab.set('platform_events');
    this.setProduceView('crop_data', { subtab: 'platform_events' });
  }

  saveEditedPlatformEvent(): void {
    const originalId = this.editingEventId();
    const target = this.platformEvents.find((p) => p.eventId === originalId);
    if (target) {
      target.eventTitle = this.editEventDraft.title.trim() || target.eventTitle;
      target.eventType = this.editEventDraft.type.trim() || target.eventType;
      const desc = this.editEventDraft.description.trim();
      if (desc) {
        target.description = desc;
      }
      const venue = this.editEventDraft.location.trim();
      if (venue) {
        target.venue = venue;
      }
      target.start = `${this.editEventDraft.startDate || '2026-11-09'}, ${this.editEventDraft.startTime || '10:00'}`;
      target.end = `${this.editEventDraft.endDate || '2026-11-09'}, ${this.editEventDraft.endTime || '16:00'}`;
      target.targetAudience = this.editEventDraft.targetAudience || target.targetAudience;
      target.status = this.editEventDraft.confirmed ? 'Published' : 'Draft';
      target.lastUpdated = 'Just now';
      this.viewingPlatformEvent.set({ ...target });
      this.editingEventId.set(null);
      if (this.eventFormOrigin() === 'view_platform_event') {
        this.setProduceView('view_platform_event', { eventId: target.eventId });
        return;
      }
    }
    this.cropDataTab.set('platform_events');
    this.setProduceView('crop_data', { subtab: 'platform_events' });
  }

  cancelEventForm(): void {
    const activeEvent = this.viewingPlatformEvent();
    if (this.eventFormOrigin() === 'view_platform_event' && activeEvent) {
      this.setProduceView('view_platform_event', { eventId: activeEvent.eventId });
      return;
    }
    this.cropDataTab.set('platform_events');
    this.setProduceView('crop_data', { subtab: 'platform_events' });
  }

  removePlatformEventAndBack(ev: PlatformEventItem): void {
    this.removePlatformEvent(ev);
    this.viewingPlatformEvent.set(null);
    this.cropDataTab.set('platform_events');
    this.setProduceView('crop_data', { subtab: 'platform_events' });
  }

  addCustomEventType(): void {
    const typed = this.newEvent.type.trim();
    if (typed && !this.customEventTypes.includes(typed)) {
      this.customEventTypes = [...this.customEventTypes, typed];
    }
  }

  onEventBannerSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      this.newEvent.bannerUrl = file.name;
    }
  }

  saveEvent(): void {
    const title = this.newEvent.title.trim();
    const editId = this.editingEventId();
    if (editId) {
      const target = this.platformEvents.find((p) => p.eventId === editId);
      if (target) {
        target.eventTitle = title || target.eventTitle;
        target.eventType = this.newEvent.type.trim() || target.eventType;
        const desc = this.newEvent.description.trim();
        if (desc) {
          target.description = desc;
        }
        const venue = this.newEvent.location.trim();
        if (venue) {
          target.venue = venue;
        }
        target.start = `${this.newEvent.startDate || '2026-11-27'}, ${this.newEvent.startTime || '10:00'}`;
        target.end = `${this.newEvent.endDate || '2026-11-27'}, ${this.newEvent.endTime || '13:00'}`;
        target.targetAudience = this.newEvent.targetAudience || target.targetAudience;
        target.status = this.newEvent.confirmed ? 'Published' : 'Draft';
        target.lastUpdated = 'Just now';
        if (this.viewingPlatformEvent()?.eventId === editId) {
          this.viewingPlatformEvent.set({ ...target });
        }
      }
      this.editingEventId.set(null);
      const activeEvent = this.viewingPlatformEvent();
      if (this.eventFormOrigin() === 'view_platform_event' && activeEvent) {
        this.setProduceView('view_platform_event', { eventId: activeEvent.eventId });
        return;
      }
    } else if (title) {
      const nextId = this.platformEvents.length + 1;
      this.platformEvents.unshift({
        id: nextId,
        eventId: `EVT-00${nextId + 1}`,
        eventTitle: title,
        eventType: this.newEvent.type.trim() || 'Training',
        start: `${this.newEvent.startDate || '2026-10-28'}, ${this.newEvent.startTime || '10:00'}`,
        end: `${this.newEvent.endDate || '2026-10-28'}, ${this.newEvent.endTime || '13:00'}`,
        targetAudience: this.newEvent.targetAudience || 'All Farmers',
        status: this.newEvent.confirmed ? 'Published' : 'Draft',
        createdBy: 'Demo Super Admin',
        lastUpdated: 'Just now',
        description: this.newEvent.description.trim() || `Training event on ${title.toLowerCase()}.`,
        venue: this.newEvent.location.trim() || 'Coonoor Training Center',
        mode: 'Offline',
        capacity: 100,
        resources: 'Training materials, handouts',
        registrations: 0,
        attended: 0,
        notAttended: 0,
        selectedZones: ['All Zones'],
        targetAudienceSummary: this.newEvent.targetAudience || 'All Farmers',
      });
    }
    this.cropDataTab.set('platform_events');
    this.setProduceView('crop_data', { subtab: 'platform_events' });
  }

  resetListingFilters(): void {
    this.listingSearchQuery = '';
    this.listingFarmerFilter = 'All';
    this.listingProductFilter = 'All';
    this.listingGradeFilter = 'All';
    this.listingStatusFilter = 'All';
    this.listingPage.set(1);
  }

  filteredProductListings() {
    return this.productListings.filter((item) => {
      const matchFarmer = this.listingFarmerFilter === 'All' || item.farmer === this.listingFarmerFilter;
      const matchProduct = this.listingProductFilter === 'All' || item.product.toLowerCase().includes(this.listingProductFilter.toLowerCase());
      const matchGrade = this.listingGradeFilter === 'All' || item.grade === this.listingGradeFilter;
      const matchStatus = this.listingStatusFilter === 'All' || item.status === this.listingStatusFilter;
      const query = this.listingSearchQuery.trim().toLowerCase();
      const matchQuery =
        !query ||
        item.listingId.toLowerCase().includes(query) ||
        item.farmer.toLowerCase().includes(query) ||
        item.product.toLowerCase().includes(query);
      return matchFarmer && matchProduct && matchGrade && matchStatus && matchQuery;
    });
  }

  listingTotalPages(): number {
    return Math.max(1, Math.ceil(this.filteredProductListings().length / this.listingPageSize));
  }

  listingPageNumbers(): number[] {
    return Array.from({ length: this.listingTotalPages() }, (_, i) => i + 1);
  }

  setListingPage(page: number): void {
    const clamped = Math.max(1, Math.min(page, this.listingTotalPages()));
    this.listingPage.set(clamped);
  }

  paginatedProductListings() {
    const total = this.filteredProductListings();
    const page = Math.min(this.listingPage(), Math.max(1, Math.ceil(total.length / this.listingPageSize)));
    const startIdx = (page - 1) * this.listingPageSize;
    return total.slice(startIdx, startIdx + this.listingPageSize);
  }

  listingRangeStart(): number {
    const total = this.filteredProductListings().length;
    if (total === 0) return 0;
    const page = Math.min(this.listingPage(), this.listingTotalPages());
    return (page - 1) * this.listingPageSize + 1;
  }

  listingRangeEnd(): number {
    const total = this.filteredProductListings().length;
    if (total === 0) return 0;
    const page = Math.min(this.listingPage(), this.listingTotalPages());
    return Math.min(page * this.listingPageSize, total);
  }

  exportProductListingsCsv(): void {
    const header = ['#', 'Listing ID', 'Farmer', 'Product', 'Grade', 'Quantity', 'Price/KG', 'Submitted', 'Status'];
    const lines = this.filteredProductListings().map((i) =>
      [i.id, i.listingId, i.farmer, i.product, i.grade, i.quantity, i.pricePerKg, i.submitted, i.status]
        .map((c) => `"${String(c).replace(/"/g, '""')}"`)
        .join(','),
    );
    const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'product-listings.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  openFarmerProduceList(listing?: { farmer?: string; farmerId?: string; zone?: string }): void {
    if (listing?.farmer) {
      const displayName = listing.farmer === 'Ramesh' ? 'Ramesh Kumar' : listing.farmer;
      this.activeListingFarmer.set({
        farmTitle: `${displayName} Farm`,
        farmerName: displayName,
        farmerId: listing.farmerId || 'FR-00241',
        zone: listing.zone || 'Coonoor',
        method: 'Organic',
      });
    }
    this.setProduceView('listing_farmer_detail');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  reviewFarmerProduce(item: { produce: string; quantity: string; status?: string }): void {
    item.status = 'Approved';
  }

  approveAllFarmerProduce(): void {
    for (const item of this.farmerProduceItems) {
      item.status = 'Approved';
    }
    this.setProduceView('product_listings');
  }

  selectedCompareItems(): CropCompareItem[] {
    return this.cropCompareList.filter((c) => c.selected);
  }

  getCompareItem(index: number): CropCompareItem | undefined {
    return this.selectedCompareItems()[index];
  }

  compareCropName(index: number, fallback: string): string {
    const item = this.getCompareItem(index);
    if (!item) return fallback;
    return item.cropSeason.split(' (')[0] || fallback;
  }

  compareCropSeason(index: number, fallback: string): string {
    const item = this.getCompareItem(index);
    if (!item) return fallback;
    const parts = item.cropSeason.split(' (');
    return parts[1] ? parts[1].replace(')', '') : fallback;
  }

  toggleCompareItem(item: CropCompareItem): void {
    item.selected = !item.selected;
  }

  get cropFormTotalDays(): number {
    const s = this.cropForm.stages;
    return (
      (Number(s.seedling) || 0) +
      (Number(s.germination) || 0) +
      (Number(s.vegetative) || 0) +
      (Number(s.flowering) || 0) +
      (Number(s.fruitSetting) || 0) +
      (Number(s.ripening) || 0) +
      (Number(s.harvest) || 0)
    );
  }

  get activeCropPickerTitle(): string {
    const f = this.cropPickerField();
    return f ? this.cropPickerMeta[f].title : '';
  }

  get filteredCropPickerOptions(): string[] {
    const f = this.cropPickerField();
    if (!f) return [];
    const q = this.cropPickerSearch().trim().toLowerCase();
    const opts = this.cropPickerMeta[f].options;
    return q ? opts.filter((o) => o.toLowerCase().includes(q)) : opts;
  }

  getResolvedCropMeta(crop: CropTypeItem): {
    cropCode: string;
    description: string;
    scientificName: string;
    cropFamily: string;
    classification: string;
    variety: string;
    suitableSeason: string;
    suitableZone: string;
    suitableSoil: string;
    harvestDays: string;
    gradesSupported: string[];
    stages: CropStageDays;
    stageList: { name: string; days: string }[];
    totalStageDays: number;
    notes: string;
    cropImageName: string;
    cropDocumentName: string;
  } {
    const defaultStages: CropStageDays = {
      seedling: 20,
      germination: 7,
      vegetative: 25,
      flowering: 15,
      fruitSetting: 20,
      ripening: 25,
      harvest: 15,
    };
    const stages = crop.stages ? { ...defaultStages, ...crop.stages } : defaultStages;
    const stagePairs: { name: string; val: number | null }[] = [
      { name: 'Seedling', val: stages.seedling },
      { name: 'Germination', val: stages.germination },
      { name: 'Vegetative', val: stages.vegetative },
      { name: 'Flowering', val: stages.flowering },
      { name: 'Fruit-setting', val: stages.fruitSetting },
      { name: 'Ripening', val: stages.ripening },
      { name: 'Harvest', val: stages.harvest },
    ];
    const totalStageDays = stagePairs.reduce((acc, s) => acc + (Number(s.val) || 0), 0);
    const defaultCode = crop.name === 'Tomato' ? 'TOM001' : crop.cropId;
    return {
      cropCode: crop.cropCode || defaultCode,
      description:
        crop.description ||
        `Fresh market ${crop.name.toLowerCase()} with high yield, rich color and excellent shelf life.`,
      scientificName:
        crop.scientificName || (crop.name === 'Tomato' ? 'Solanum lycopersicum' : 'Botanical specimen'),
      cropFamily: crop.cropFamily || (crop.name === 'Tomato' ? 'Solanaceae' : 'Horticultural Family'),
      classification: crop.classification || crop.category,
      variety: crop.variety || 'Hybrid and Cherry varieties',
      suitableSeason: crop.suitableSeason || 'Kharif & Rabi',
      suitableZone: crop.suitableZone || 'Nilgiris (Ooty, Coonoor, Kotagiri)',
      suitableSoil: crop.suitableSoil || 'Well-drained loamy soil',
      harvestDays: crop.harvestDays || `${crop.defaultDurationDays || 90} – 110 days`,
      gradesSupported:
        crop.gradesSupported && crop.gradesSupported.length > 0
          ? crop.gradesSupported
          : ['Grade 1', 'Grade 2', 'Grade 3'],
      stages,
      stageList: stagePairs.map((s) => ({ name: s.name, days: `${Number(s.val) || 0} days` })),
      totalStageDays,
      notes:
        crop.notes ||
        'Suitable for protected and open-field cultivation; maintain regular irrigation and monitor fruit borer.',
      cropImageName: crop.cropImageName || `${crop.name.toLowerCase()}_crop.jpg`,
      cropDocumentName: crop.cropDocumentName || `${crop.name.toLowerCase()}_cultivation_guide.pdf`,
    };
  }

  openAddCropModal(): void {
    this.cropFormMode.set('add');
    this.cropFormReturnView.set('crop_data');
    this.cropFormValidationError.set('');
    this.editingCrop.set(null);
    this.cropForm = {
      cropId: '',
      name: '',
      cropCode: '',
      category: '',
      localName: '',
      description: '',
      cropImageName: '',
      cropDocumentName: '',
      scientificName: '',
      cropFamily: '',
      classification: '',
      variety: '',
      suitableSeason: '',
      suitableZone: '',
      suitableSoil: '',
      harvestDays: '',
      gradesSupportedText: '',
      stages: {
        seedling: null,
        germination: null,
        vegetative: null,
        flowering: null,
        fruitSetting: null,
        ripening: null,
        harvest: null,
      },
      notes: '',
      status: 'Active',
    };
    this.setProduceView('add_crop');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  generateCropCode(): void {
    if (this.cropFormMode() === 'edit') return;
    const prefix =
      this.cropForm.name
        .trim()
        .replace(/[^a-zA-Z]/g, '')
        .slice(0, 3)
        .toUpperCase() || 'CRP';
    const nextNum = this.cropTypesList.length + 1;
    const suffix = String(nextNum).padStart(3, '0');
    this.cropForm.cropCode = `${prefix}${suffix}`;
  }

  openCropPickerModal(
    field:
      | 'category'
      | 'scientificName'
      | 'cropFamily'
      | 'classification'
      | 'variety'
      | 'suitableSeason'
      | 'suitableZone'
      | 'suitableSoil'
      | 'gradesSupported',
  ): void {
    this.cropPickerSearch.set('');
    this.cropPickerCustomValue.set('');
    this.cropPickerField.set(field);
  }

  isCropPickerOptionSelected(option: string): boolean {
    const field = this.cropPickerField();
    if (!field) return false;
    if (field === 'gradesSupported') {
      const selected = this.cropForm.gradesSupportedText
        .split(',')
        .map((g) => g.trim().toLowerCase())
        .filter(Boolean);
      return selected.includes(option.toLowerCase());
    }
    return this.cropForm[field].trim().toLowerCase() === option.toLowerCase();
  }

  selectCropPickerOption(option: string): void {
    const field = this.cropPickerField();
    if (!field) return;
    if (field === 'gradesSupported') {
      const current = this.cropForm.gradesSupportedText
        .split(',')
        .map((g) => g.trim())
        .filter(Boolean);
      const existsIdx = current.findIndex((g) => g.toLowerCase() === option.toLowerCase());
      if (existsIdx >= 0) {
        current.splice(existsIdx, 1);
      } else {
        current.push(option);
      }
      this.cropForm.gradesSupportedText = current.join(', ');
      return;
    }
    this.cropForm[field] = option;
    this.cropPickerField.set(null);
  }

  addCustomCropPickerOption(): void {
    const field = this.cropPickerField();
    const val = this.cropPickerCustomValue().trim();
    if (!field || !val) return;
    const meta = this.cropPickerMeta[field];
    if (!meta.options.some((o) => o.toLowerCase() === val.toLowerCase())) {
      meta.options.unshift(val);
    }
    this.cropPickerCustomValue.set('');
    this.selectCropPickerOption(val);
  }

  onCropImageSelected(event: Event): void {
    const input = event.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (file) {
      this.cropForm.cropImageName = file.name;
    }
  }

  onCropDocumentSelected(event: Event): void {
    const input = event.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (file) {
      this.cropForm.cropDocumentName = file.name;
    }
  }

  cancelCropForm(): void {
    this.cropFormValidationError.set('');
    this.setProduceView(this.cropFormReturnView());
  }

  saveCropForm(): void {
    const name = this.cropForm.name.trim();
    const code = this.cropForm.cropCode.trim();
    const category = this.cropForm.category.trim();
    const scientificName = this.cropForm.scientificName.trim();
    const cropFamily = this.cropForm.cropFamily.trim();
    const classification = this.cropForm.classification.trim();
    const variety = this.cropForm.variety.trim();
    const suitableSeason = this.cropForm.suitableSeason.trim();

    if (
      !name ||
      !code ||
      !category ||
      !scientificName ||
      !cropFamily ||
      !classification ||
      !variety ||
      !suitableSeason
    ) {
      this.cropFormValidationError.set('Please fill in all required fields marked with *.');
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    const parsedGrades = this.cropForm.gradesSupportedText
      .split(',')
      .map((g) => g.trim())
      .filter(Boolean);
    const totalDays = this.cropFormTotalDays;
    const stagesSnapshot: CropStageDays = {
      seedling: Number(this.cropForm.stages.seedling) || 0,
      germination: Number(this.cropForm.stages.germination) || 0,
      vegetative: Number(this.cropForm.stages.vegetative) || 0,
      flowering: Number(this.cropForm.stages.flowering) || 0,
      fruitSetting: Number(this.cropForm.stages.fruitSetting) || 0,
      ripening: Number(this.cropForm.stages.ripening) || 0,
      harvest: Number(this.cropForm.stages.harvest) || 0,
    };

    const description = this.cropForm.description.trim();
    const suitableZone = this.cropForm.suitableZone.trim();
    const suitableSoil = this.cropForm.suitableSoil.trim();
    const harvestDays = this.cropForm.harvestDays.trim();
    const notes = this.cropForm.notes.trim();
    const sharedDetails: Partial<CropTypeItem> = {
      scientificName,
      cropFamily,
      classification,
      variety,
      suitableSeason,
      gradesSupported: parsedGrades.length > 0 ? parsedGrades : ['Grade 1', 'Grade 2', 'Grade 3'],
      stages: stagesSnapshot,
      ...(description ? { description } : {}),
      ...(suitableZone ? { suitableZone } : {}),
      ...(suitableSoil ? { suitableSoil } : {}),
      ...(harvestDays ? { harvestDays } : {}),
      ...(notes ? { notes } : {}),
      ...(this.cropForm.cropImageName ? { cropImageName: this.cropForm.cropImageName } : {}),
      ...(this.cropForm.cropDocumentName ? { cropDocumentName: this.cropForm.cropDocumentName } : {}),
    };

    if (this.cropFormMode() === 'add') {
      const nextIdNum = this.cropTypesList.length + 1;
      const padId = nextIdNum < 10 ? `00${nextIdNum}` : `0${nextIdNum}`;
      const newItem: CropTypeItem = {
        id: nextIdNum,
        cropId: `CRP-${padId}`,
        cropCode: code,
        name,
        localName: this.cropForm.localName.trim() || name,
        category,
        status: 'Active',
        createdBy: 'Demo TOHFA Admin',
        lastUpdated: 'Just now',
        defaultDurationDays: totalDays > 0 ? totalDays : 90,
        expectedYieldPerAcre: '4,500 KG',
        ...sharedDetails,
      };
      this.cropTypesList.unshift(newItem);
      this.cropFormValidationError.set('');
      this.setProduceView('crop_data');
      this.cropDataTab.set('crop_types');
      return;
    }

    const existing = this.editingCrop();
    if (!existing) return;
    const updated: CropTypeItem = {
      ...existing,
      ...sharedDetails,
      name,
      cropCode: existing.cropCode || code,
      localName: this.cropForm.localName.trim() || name,
      category,
      defaultDurationDays: totalDays > 0 ? totalDays : existing.defaultDurationDays || 90,
      lastUpdated: 'Just now',
    };
    const idx = this.cropTypesList.findIndex((c) => c.cropId === existing.cropId);
    if (idx !== -1) {
      this.cropTypesList[idx] = updated;
    }
    if (this.viewingCrop()?.cropId === existing.cropId) {
      this.viewingCrop.set(updated);
    }
    this.cropFormValidationError.set('');
    this.setProduceView(this.cropFormReturnView());
  }

  openViewCropModal(crop: CropTypeItem): void {
    this.viewingCrop.set(crop);
    this.showViewCropModal.set(true);
  }

  openEditCropModal(crop: CropTypeItem, returnView: ProduceViewMode = 'crop_data'): void {
    const resolved = this.getResolvedCropMeta(crop);
    this.editingCrop.set({ ...crop });
    this.cropFormMode.set('edit');
    this.cropFormReturnView.set(returnView);
    this.cropFormValidationError.set('');
    this.cropForm = {
      cropId: crop.cropId,
      name: crop.name,
      cropCode: resolved.cropCode,
      category: crop.category,
      localName: crop.localName,
      description: resolved.description,
      cropImageName: resolved.cropImageName,
      cropDocumentName: resolved.cropDocumentName,
      scientificName: resolved.scientificName,
      cropFamily: resolved.cropFamily,
      classification: resolved.classification,
      variety: resolved.variety,
      suitableSeason: resolved.suitableSeason,
      suitableZone: resolved.suitableZone,
      suitableSoil: resolved.suitableSoil,
      harvestDays: resolved.harvestDays,
      gradesSupportedText: resolved.gradesSupported.join(', '),
      stages: { ...resolved.stages },
      notes: resolved.notes,
      status: crop.status,
    };
    this.setProduceView('edit_crop');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  switchToEditFromView(): void {
    const crop = this.viewingCrop();
    if (crop) {
      this.showViewCropModal.set(false);
      this.openEditCropModal(crop, 'crop_data');
    }
  }

  openToggleCropModal(crop: CropTypeItem): void {
    this.deactivatingCrop.set(crop);
    this.showDeactivateModal.set(true);
  }

  confirmToggleStatus(): void {
    const crop = this.deactivatingCrop();
    if (!crop) return;
    const idx = this.cropTypesList.findIndex((c) => c.cropId === crop.cropId);
    const targetCrop = idx !== -1 ? this.cropTypesList[idx] : undefined;
    if (targetCrop) {
      targetCrop.status = crop.status === 'Active' ? 'Inactive' : 'Active';
      targetCrop.lastUpdated = 'Just now';
    }
    this.showDeactivateModal.set(false);
  }
}

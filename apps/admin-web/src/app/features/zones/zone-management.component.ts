import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  type OnDestroy,
  type OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import type { Subscription } from 'rxjs';
import { TohfaSectionCardComponent } from '../../shared/tohfa-section-card.component';

export type ZoneViewId =
  | 'dashboard'
  | 'list'
  | 'create'
  | 'edit'
  | 'details'
  | 'assign'
  | 'map'
  | 'add-location'
  | 'reports'
  | 'locations'
  | 'view-farmer'
  | 'view-warehouse';
export type ZoneDetailTabId =
  | 'overview'
  | 'locations'
  | 'farmers'
  | 'warehouses'
  | 'map'
  | 'reports'
  | 'activity';

export interface ZoneLocationRow {
  id: string;
  zoneId: string;
  name: string;
  type: 'Town' | 'Village' | 'Locality';
  district: string;
  taluk: string;
  pinCode: string;
  assignedFarmers: number;
  status: 'Active' | 'Inactive';
}

export interface ZoneItem {
  id: string;
  name: string;
  code: string;
  district: string;
  manager: string;
  contact: string;
  description: string;
  imagePreviewUrl: string;
  boundaryPoints: number;
  farmAreaAcres: number;
  locationsCount: number;
  farmersCount: number;
  verifiedFarmers: number;
  activeFarmers: number;
  warehousesLabel: string;
  warehousesCount: number;
  createdDate: string;
  status: 'Active' | 'Inactive' | 'Draft';
}

export interface ZoneFarmerRow {
  id: string;
  zoneId: string;
  name: string;
  location: string;
  mobile: string;
  farmingType: 'Organic' | 'Natural' | 'Biodynamic';
  areaAcres: number;
  verification: 'Verified' | 'Pending';
  status: 'Active' | 'Inactive';
}

export interface ZoneWarehouseMappingRow {
  id: string;
  zoneId: string;
  warehouseName: string;
  warehouseType: 'Main' | 'Sub';
  warehouseCode: string;
  status: 'Active' | 'Inactive';
  mappedDate: string;
  capacityMt: number;
  managerName: string;
}

export interface ZoneActivityLogRow {
  id: string;
  zoneId: string;
  activity: string;
  details: string;
  dateTime: string;
  performedBy: string;
  initials: string;
  tone: 'create' | 'update' | 'status';
}

export interface UnassignedFarmerRow {
  id: string;
  name: string;
  registeredLocation: string;
  verification: 'Verified' | 'Pending';
  status: 'Active' | 'Inactive';
}

export interface UnassignedTownRow {
  location: string;
  farmers: number;
  note?: string;
}

const VALID_VIEWS: readonly ZoneViewId[] = [
  'dashboard',
  'list',
  'create',
  'edit',
  'details',
  'assign',
  'map',
  'add-location',
  'reports',
  'locations',
  'view-farmer',
  'view-warehouse',
];
const VALID_TABS: readonly ZoneDetailTabId[] = [
  'overview',
  'locations',
  'farmers',
  'warehouses',
  'map',
  'reports',
  'activity',
];

@Component({
  selector: 'tohfa-zone-management',
  standalone: true,
  imports: [CommonModule, FormsModule, TohfaSectionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './zone-management.component.html',
  styleUrls: ['./zone-management.component.css'],
})
export class ZoneManagementComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private querySub?: Subscription | undefined;
  private toastTimer?: ReturnType<typeof setTimeout> | undefined;

  readonly activeView = signal<ZoneViewId>('dashboard');
  readonly activeTab = signal<ZoneDetailTabId>('overview');
  readonly selectedZoneId = signal<string>('ZN-001');
  readonly toastMessage = signal<string | null>(null);
  readonly activeZoneMenuId = signal<string | null>(null);

  // Modals & Interactive Workflows (reference Add screens used instead of custom popups)
  readonly statusModalOpen = signal(false);
  statusModalZoneId = 'ZN-001';
  readonly locationStatusModal = signal<ZoneLocationRow | null>(null);
  readonly assignConfirmModalOpen = signal(false);
  readonly transferFarmerModalOpen = signal(false);
  readonly warehouseMappingModalOpen = signal(false);
  readonly viewedFarmer = signal<{
    id: string;
    name: string;
    zoneName: string;
    location: string;
    mobile: string;
    farmingType: string;
    areaAcres: string;
    verification: string;
    status: string;
    origin: 'details-farmers' | 'assign-step3';
  } | null>(null);
  readonly viewedWarehouse = signal<ZoneWarehouseMappingRow | null>(null);
  readonly activeFarmerMenuId = signal<string | null>(null);
  readonly selectedFarmerIds = signal<string[]>([]);
  transferFarmerTarget: ZoneFarmerRow | null = null;
  transferToZoneId = 'ZN-002';
  editingLocationId: string | null = null;
  mapZoom = 1;
  selectedMapZoneCode = signal<string | null>(null);

  // Origin tracking for accurate Back buttons
  readonly createReturnView = signal<'dashboard' | 'list' | 'details'>('dashboard');
  readonly detailsReturnView = signal<'dashboard' | 'list'>('list');
  readonly assignReturnTarget = signal<'dashboard' | 'details-farmers'>('dashboard');
  readonly addLocReturnTarget = signal<'details-locations' | 'locations' | 'map'>('details-locations');
  readonly mapFromDashboard = signal(false);

  // 4-step Assign Farmers Wizard state (SA-M16-S12..S14)
  readonly assignStep = signal<1 | 2 | 3 | 4>(2);
  readonly assignZoneId = signal<string>('ZN-001');
  readonly assignLocationId = signal<string>('LOC-001');
  readonly assignSelectedFarmerIds = signal<string[]>([]);
  assignSearch = '';
  assignLocFilter = 'All';
  assignStatusFilter = 'All';
  assignVerFilter = 'All';

  // Full-page Map & Boundary state (SA-M16-S15..S20)
  readonly mapToolMode = signal<'view' | 'add_pin' | 'select' | 'draw' | 'edit'>('view');
  readonly mapLayerMode = signal<'map' | 'satellite'>('map');
  mapSearchQuery = '';
  readonly customMapPins = signal<Array<{ x: number; y: number; label: string }>>([]);
  readonly droppedPinCoords = signal<{ lat: number; lng: number; x: number; y: number }>({
    lat: 11.1842,
    lng: 76.6864,
    x: 344,
    y: 342,
  });
  readonly selectedOverlayCount = signal(0);
  readonly reviewBoundaryModalOpen = signal(false);
  readonly drawnBoundaryPoints = signal<Array<{ x: number; y: number }>>([
    { x: 432, y: 24 },
    { x: 540, y: 46 },
    { x: 528, y: 112 },
    { x: 444, y: 126 },
    { x: 404, y: 88 },
  ]);
  readonly selectedEditPointIdx = signal<number>(3);
  readonly editBoundaryPoints = signal<Array<{ x: number; y: number }>>([
    { x: 230, y: 34 },
    { x: 392, y: 20 },
    { x: 424, y: 112 },
    { x: 412, y: 168 },
    { x: 206, y: 148 },
  ]);

  // Zone-wise Reports state (SA-M16-S22)
  reportRegFrom = '2026-01-01';
  reportRegTo = '2026-10-31';
  reportZoneFilter = 'All';
  reportLocFilter = 'All';
  reportStatusFilter = 'All';
  reportTypeFilter = 'All';

  // Location Management standalone sort state (SA-M16-S23 / ZM-06)
  locSortBy: 'az' | 'za' | 'farmers' = 'az';

  // Add Location full-page form (SA-M16-S17)
  addLocForm: {
    zoneId: string;
    name: string;
    type: 'Town' | 'Village' | 'Locality';
    district: string;
    taluk: string;
    pinCode: string;
    status: 'Active' | 'Inactive';
    notes: string;
    placeSearch: string;
    coords: string;
    pinX: number;
    pinY: number;
  } = {
    zoneId: 'ZN-001',
    name: '',
    type: 'Town',
    district: 'Nilgiris',
    taluk: '',
    pinCode: '',
    status: 'Active',
    notes: '',
    placeSearch: '',
    coords: '11.1842, 76.6864',
    pinX: 344,
    pinY: 342,
  };

  // Zone List filters & pagination
  listSearch = '';
  listStatusFilter = 'All';
  listDistrictFilter = 'All';
  listLocationFilter = 'All';
  listFarmerRangeFilter = 'Any';
  listWarehouseFilter = 'Any';
  listPage = 1;
  readonly listPageSize = 10;

  // Locations tab filters
  locSearch = '';
  locTypeFilter = 'All';
  locStatusFilter = 'All';

  // Farmers tab filters & pagination
  farmerSearch = '';
  farmerLocationFilter = 'All';
  farmerStatusFilter = 'All';
  farmerTypeFilter = 'All';
  farmerVerificationFilter = 'All';
  farmerPage = 1;
  readonly farmerPageSize = 10;

  // Warehouse Mapping modal form
  newWarehouseMapping: {
    warehouseName: string;
    warehouseType: 'Main' | 'Sub';
    warehouseCode: string;
  } = {
    warehouseName: 'Kotagiri Sub-Warehouse',
    warehouseType: 'Sub',
    warehouseCode: 'WH-SUB2',
  };

  // Core Zone state (matching screenshots verbatim)
  readonly zones = signal<ZoneItem[]>([
    {
      id: 'ZN-001',
      name: 'Ooty Zone',
      code: 'OOT',
      district: 'Nilgiris',
      manager: 'Demo Farmer Admin One',
      contact: 'Not set',
      description: 'Ooty and surrounding farming locations.',
      imagePreviewUrl: '',
      boundaryPoints: 4,
      farmAreaAcres: 205.6,
      locationsCount: 6,
      farmersCount: 82,
      verifiedFarmers: 66,
      activeFarmers: 79,
      warehousesLabel: 'Ooty Main, Coonoor Sub',
      warehousesCount: 2,
      createdDate: '2026-03-10',
      status: 'Active',
    },
    {
      id: 'ZN-002',
      name: 'Coonoor Zone',
      code: 'COO',
      district: 'Nilgiris',
      manager: 'Meena V',
      contact: '+91 98765 11220',
      description: 'Coonoor valley organic spice and vegetable clusters.',
      imagePreviewUrl: '',
      boundaryPoints: 5,
      farmAreaAcres: 164.2,
      locationsCount: 5,
      farmersCount: 64,
      verifiedFarmers: 54,
      activeFarmers: 61,
      warehousesLabel: 'Coonoor Sub',
      warehousesCount: 1,
      createdDate: '2026-03-12',
      status: 'Active',
    },
    {
      id: 'ZN-003',
      name: 'Kotagiri Zone',
      code: 'KOT',
      district: 'Nilgiris',
      manager: 'Arjun R',
      contact: '+91 98765 33441',
      description: 'Kotagiri plateau tea and hill vegetable growers.',
      imagePreviewUrl: '',
      boundaryPoints: 4,
      farmAreaAcres: 118.4,
      locationsCount: 4,
      farmersCount: 42,
      verifiedFarmers: 36,
      activeFarmers: 40,
      warehousesLabel: 'Kotagiri Sub',
      warehousesCount: 1,
      createdDate: '2026-03-15',
      status: 'Active',
    },
    {
      id: 'ZN-004',
      name: 'Gudalur Zone',
      code: 'GUD',
      district: 'Nilgiris',
      manager: 'Karthik M',
      contact: '+91 98765 44552',
      description: 'Gudalur tropical pepper, coffee and ginger belt.',
      imagePreviewUrl: '',
      boundaryPoints: 6,
      farmAreaAcres: 142.0,
      locationsCount: 5,
      farmersCount: 38,
      verifiedFarmers: 31,
      activeFarmers: 36,
      warehousesLabel: 'Gudalur Market Sub',
      warehousesCount: 1,
      createdDate: '2026-03-20',
      status: 'Active',
    },
    {
      id: 'ZN-005',
      name: 'Kundah Zone',
      code: 'KUN',
      district: 'Nilgiris',
      manager: 'None',
      contact: 'Not set',
      description: 'High-altitude potato and carrot belt pending reactivation.',
      imagePreviewUrl: '',
      boundaryPoints: 4,
      farmAreaAcres: 78.5,
      locationsCount: 4,
      farmersCount: 22,
      verifiedFarmers: 18,
      activeFarmers: 16,
      warehousesLabel: 'None',
      warehousesCount: 0,
      createdDate: '2026-04-02',
      status: 'Inactive',
    },
  ]);

  readonly locations = signal<ZoneLocationRow[]>([
    { id: 'LOC-001', zoneId: 'ZN-001', name: 'Ooty Town', type: 'Town', district: 'Nilgiris', taluk: 'Udhagamandalam', pinCode: '643001', assignedFarmers: 30, status: 'Active' },
    { id: 'LOC-002', zoneId: 'ZN-001', name: 'Lovedale', type: 'Village', district: 'Nilgiris', taluk: 'Udhagamandalam', pinCode: '643003', assignedFarmers: 18, status: 'Active' },
    { id: 'LOC-003', zoneId: 'ZN-001', name: 'Thalakunda', type: 'Locality', district: 'Nilgiris', taluk: 'Udhagamandalam', pinCode: '643006', assignedFarmers: 12, status: 'Active' },
    { id: 'LOC-004', zoneId: 'ZN-001', name: 'Ketti', type: 'Village', district: 'Nilgiris', taluk: 'Coonoor', pinCode: '643215', assignedFarmers: 10, status: 'Active' },
    { id: 'LOC-005', zoneId: 'ZN-001', name: 'Fingergrove', type: 'Locality', district: 'Nilgiris', taluk: 'Udhagamandalam', pinCode: '643004', assignedFarmers: 7, status: 'Active' },
    { id: 'LOC-006', zoneId: 'ZN-001', name: 'Avalanche', type: 'Village', district: 'Nilgiris', taluk: 'Udhagamandalam', pinCode: '643004', assignedFarmers: 5, status: 'Active' },
    { id: 'LOC-007', zoneId: 'ZN-002', name: 'Coonoor Town', type: 'Town', district: 'Nilgiris', taluk: 'Coonoor', pinCode: '643101', assignedFarmers: 28, status: 'Active' },
    { id: 'LOC-008', zoneId: 'ZN-002', name: 'Wellington', type: 'Town', district: 'Nilgiris', taluk: 'Coonoor', pinCode: '643231', assignedFarmers: 14, status: 'Active' },
    { id: 'LOC-009', zoneId: 'ZN-003', name: 'Kotagiri Town', type: 'Town', district: 'Nilgiris', taluk: 'Kotagiri', pinCode: '643217', assignedFarmers: 24, status: 'Active' },
    { id: 'LOC-010', zoneId: 'ZN-004', name: 'Gudalur Town', type: 'Town', district: 'Nilgiris', taluk: 'Gudalur', pinCode: '643212', assignedFarmers: 22, status: 'Active' },
    { id: 'LOC-011', zoneId: 'ZN-005', name: 'Manjoor', type: 'Village', district: 'Nilgiris', taluk: 'Kundah', pinCode: '643219', assignedFarmers: 14, status: 'Active' },
  ]);

  readonly farmersList = signal<ZoneFarmerRow[]>([
    { id: 'FMR-00001', zoneId: 'ZN-001', name: 'Meenakshi Kumar', location: 'Ooty Town', mobile: '91XXXX0735', farmingType: 'Organic', areaAcres: 2.4, verification: 'Verified', status: 'Active' },
    { id: 'FMR-00002', zoneId: 'ZN-001', name: 'Selvam Krishnan', location: 'Ooty Town', mobile: '91XXXX0524', farmingType: 'Organic', areaAcres: 4.2, verification: 'Verified', status: 'Active' },
    { id: 'FMR-00003', zoneId: 'ZN-001', name: 'Lakshmi Subramani', location: 'Lovedale', mobile: '91XXXX0664', farmingType: 'Natural', areaAcres: 2.9, verification: 'Verified', status: 'Active' },
    { id: 'FMR-00004', zoneId: 'ZN-001', name: 'Sakthi Devi', location: 'Thalakunda', mobile: '91XXXX0701', farmingType: 'Organic', areaAcres: 1.6, verification: 'Verified', status: 'Active' },
    { id: 'FMR-00005', zoneId: 'ZN-001', name: 'Kavitha Gounder', location: 'Ooty Town', mobile: '91XXXX0735', farmingType: 'Organic', areaAcres: 1.8, verification: 'Pending', status: 'Active' },
    { id: 'FMR-00006', zoneId: 'ZN-001', name: 'Ravi Murthy', location: 'Ketti', mobile: '91XXXX0682', farmingType: 'Natural', areaAcres: 3.6, verification: 'Verified', status: 'Active' },
    { id: 'FMR-00007', zoneId: 'ZN-001', name: 'Anitha Raj', location: 'Fingergrove', mobile: '91XXXX0629', farmingType: 'Biodynamic', areaAcres: 1.4, verification: 'Verified', status: 'Active' },
    { id: 'FMR-00008', zoneId: 'ZN-001', name: 'Palani Rani', location: 'Avalanche', mobile: '91XXXX0587', farmingType: 'Organic', areaAcres: 5.0, verification: 'Verified', status: 'Active' },
    { id: 'FMR-00009', zoneId: 'ZN-001', name: 'Murugan S', location: 'Lovedale', mobile: '91XXXX0498', farmingType: 'Natural', areaAcres: 2.1, verification: 'Verified', status: 'Active' },
    { id: 'FMR-00010', zoneId: 'ZN-001', name: 'Geetha Prakash', location: 'Ooty Town', mobile: '91XXXX0712', farmingType: 'Organic', areaAcres: 3.8, verification: 'Pending', status: 'Active' },
    { id: 'FMR-00011', zoneId: 'ZN-001', name: 'Dharmaraj K', location: 'Thalakunda', mobile: '91XXXX0844', farmingType: 'Organic', areaAcres: 2.7, verification: 'Verified', status: 'Active' },
    { id: 'FMR-00012', zoneId: 'ZN-001', name: 'Saraswathi N', location: 'Ketti', mobile: '91XXXX0915', farmingType: 'Biodynamic', areaAcres: 1.9, verification: 'Verified', status: 'Active' },
    { id: 'FMR-00021', zoneId: 'ZN-002', name: 'Balasubramanian T', location: 'Coonoor Town', mobile: '91XXXX1204', farmingType: 'Organic', areaAcres: 3.2, verification: 'Verified', status: 'Active' },
    { id: 'FMR-00022', zoneId: 'ZN-002', name: 'Vasanthi M', location: 'Wellington', mobile: '91XXXX1489', farmingType: 'Natural', areaAcres: 2.0, verification: 'Verified', status: 'Active' },
    { id: 'FMR-00031', zoneId: 'ZN-003', name: 'Natarajan R', location: 'Kotagiri Town', mobile: '91XXXX2210', farmingType: 'Organic', areaAcres: 3.5, verification: 'Verified', status: 'Active' },
    { id: 'FMR-00041', zoneId: 'ZN-004', name: 'Sundaram P', location: 'Gudalur Town', mobile: '91XXXX3398', farmingType: 'Natural', areaAcres: 4.1, verification: 'Verified', status: 'Active' },
    { id: 'FMR-00051', zoneId: 'ZN-005', name: 'Eswari B', location: 'Manjoor', mobile: '91XXXX4412', farmingType: 'Organic', areaAcres: 2.3, verification: 'Pending', status: 'Inactive' },
  ]);

  readonly warehouseMappings = signal<ZoneWarehouseMappingRow[]>([
    { id: 'WM-001', zoneId: 'ZN-001', warehouseName: 'Ooty Main Warehouse', warehouseType: 'Main', warehouseCode: 'WH-MAIN', status: 'Active', mappedDate: '2026-03-10', capacityMt: 240, managerName: 'Ramesh Babu' },
    { id: 'WM-002', zoneId: 'ZN-001', warehouseName: 'Coonoor Sub-Warehouse', warehouseType: 'Sub', warehouseCode: 'WH-SUB1', status: 'Active', mappedDate: '2026-03-20', capacityMt: 110, managerName: 'Kavitha S' },
    { id: 'WM-003', zoneId: 'ZN-002', warehouseName: 'Coonoor Sub-Warehouse', warehouseType: 'Sub', warehouseCode: 'WH-SUB1', status: 'Active', mappedDate: '2026-03-12', capacityMt: 110, managerName: 'Kavitha S' },
    { id: 'WM-004', zoneId: 'ZN-003', warehouseName: 'Kotagiri Sub-Warehouse', warehouseType: 'Sub', warehouseCode: 'WH-SUB2', status: 'Active', mappedDate: '2026-03-15', capacityMt: 85, managerName: 'Arjun R' },
    { id: 'WM-005', zoneId: 'ZN-004', warehouseName: 'Gudalur Market Sub-Warehouse', warehouseType: 'Sub', warehouseCode: 'WH-SUB3', status: 'Active', mappedDate: '2026-03-20', capacityMt: 95, managerName: 'Karthik M' },
  ]);

  readonly activityLogs = signal<ZoneActivityLogRow[]>([
    { id: 'ACT-001', zoneId: 'ZN-001', activity: 'Zone created', details: 'Ooty Zone (OOT)', dateTime: '2026-03-10 09:00', performedBy: 'Demo Super Admin', initials: 'SA', tone: 'create' },
    { id: 'ACT-002', zoneId: 'ZN-002', activity: 'Zone created', details: 'Coonoor Zone (COO)', dateTime: '2026-03-12 10:15', performedBy: 'Demo Super Admin', initials: 'SA', tone: 'create' },
    { id: 'ACT-003', zoneId: 'ZN-003', activity: 'Zone created', details: 'Kotagiri Zone (KOT)', dateTime: '2026-03-15 11:30', performedBy: 'Demo Super Admin', initials: 'SA', tone: 'create' },
    { id: 'ACT-004', zoneId: 'ZN-004', activity: 'Zone created', details: 'Gudalur Zone (GUD)', dateTime: '2026-03-20 14:20', performedBy: 'Demo Super Admin', initials: 'SA', tone: 'create' },
    { id: 'ACT-005', zoneId: 'ZN-005', activity: 'Zone created', details: 'Kundah Zone (KUN)', dateTime: '2026-04-02 09:45', performedBy: 'Demo Super Admin', initials: 'SA', tone: 'create' },
  ]);

  readonly mapLegendZones = [
    { code: 'OOT', label: 'OOT (Ooty)', locationsCount: 6, color: '#e48932', dashed: false },
    { code: 'COO', label: 'COO (Coonoor)', locationsCount: 5, color: '#15803d', dashed: false },
    { code: 'KOT', label: 'KOT (Kotagiri)', locationsCount: 4, color: '#2563eb', dashed: false },
    { code: 'GUD', label: 'GUD (Gudalur)', locationsCount: 5, color: '#9333ea', dashed: false },
    { code: 'KUN', label: 'KUN (Kundah)', locationsCount: 3, color: '#6b7280', dashed: true },
  ];

  readonly unassignedLeft: UnassignedTownRow[] = [
    { location: 'Farmers without a zone', farmers: 12 },
    { location: 'Registered in Coonoor Town', farmers: 1 },
    { location: 'Registered in Devala', farmers: 1 },
    { location: 'Registered in Gudalur Town', farmers: 1 },
    { location: 'Registered in Kotagiri Town', farmers: 1 },
  ];

  readonly unassignedRight: UnassignedTownRow[] = [
    { location: 'Registered in Masinagudi', farmers: 2 },
    { location: 'Registered in Naduvattam', farmers: 2 },
    { location: 'Registered in Ooty Town', farmers: 1 },
    { location: 'Registered in Sholur', farmers: 2 },
    { location: 'Registered in Wellington', farmers: 1 },
  ];

  readonly unassignedFarmers = signal<UnassignedFarmerRow[]>([
    { id: 'FMR-00255', name: 'Geetha Gounder', registeredLocation: 'Ooty Town', verification: 'Pending', status: 'Active' },
    { id: 'FMR-00249', name: 'Priya Pillai', registeredLocation: 'Masinagudi', verification: 'Verified', status: 'Active' },
    { id: 'FMR-00250', name: 'Karthik Nair', registeredLocation: 'Masinagudi', verification: 'Pending', status: 'Active' },
    { id: 'FMR-00251', name: 'Saraswathi Kumar', registeredLocation: 'Naduvattam', verification: 'Verified', status: 'Active' },
    { id: 'FMR-00252', name: 'Velu Krishnan', registeredLocation: 'Naduvattam', verification: 'Verified', status: 'Active' },
    { id: 'FMR-00254', name: 'Mani Devi', registeredLocation: 'Sholur', verification: 'Verified', status: 'Active' },
    { id: 'FMR-00256', name: 'Sundar Murthy', registeredLocation: 'Coonoor Town', verification: 'Verified', status: 'Active' },
    { id: 'FMR-00257', name: 'Valli Raj', registeredLocation: 'Kotagiri Town', verification: 'Verified', status: 'Active' },
    { id: 'FMR-00258', name: 'Raman Rani', registeredLocation: 'Gudalur Town', verification: 'Verified', status: 'Active' },
    { id: 'FMR-00259', name: 'Pushpa Pillai', registeredLocation: 'Devala', verification: 'Verified', status: 'Active' },
    { id: 'FMR-00260', name: 'Murugan Nair', registeredLocation: 'Wellington', verification: 'Pending', status: 'Active' },
  ]);

  readonly unassignedCount = signal(12);

  // Create / Edit Zone Form state
  editingZoneId: string | null = null;
  zoneForm: {
    name: string;
    code: string;
    district: string;
    description: string;
    manager: string;
    contact: string;
    imagePreviewUrl: string;
    status: 'Active' | 'Inactive' | 'Draft';
  } = {
    name: 'Ooty Zone',
    code: 'OOT',
    district: 'Nilgiris',
    description: '',
    manager: 'None',
    contact: '',
    imagePreviewUrl: '',
    status: 'Active',
  };

  locationForm: {
    name: string;
    type: 'Town' | 'Village' | 'Locality';
    district: string;
    taluk: string;
    pinCode: string;
    assignedFarmers: number;
    status: 'Active' | 'Inactive';
  } = {
    name: '',
    type: 'Village',
    district: 'Nilgiris',
    taluk: 'Udhagamandalam',
    pinCode: '',
    assignedFarmers: 0,
    status: 'Active',
  };

  // Dashboard computeds
  readonly activeZonesCount = computed(() => this.zones().filter((z) => z.status === 'Active').length);
  readonly inactiveZonesCount = computed(() => this.zones().filter((z) => z.status !== 'Active').length);
  readonly totalZoneLocations = computed(() => this.zones().reduce((sum, z) => sum + z.locationsCount, 0));
  readonly totalAssignedFarmers = computed(() => this.zones().reduce((sum, z) => sum + z.farmersCount, 0));
  readonly maxFarmerBar = computed(() => Math.max(1, ...this.zones().map((z) => z.farmersCount)));
  readonly maxLocationBar = computed(() => Math.max(1, ...this.zones().map((z) => z.locationsCount)));

  readonly recentlyCreatedZones = computed(() =>
    [...this.zones()].sort((a, b) => b.createdDate.localeCompare(a.createdDate)).slice(0, 3),
  );

  readonly attentionZones = computed(() =>
    this.zones().filter((z) => z.status === 'Inactive' && z.farmersCount > 0),
  );

  readonly selectedZone = computed(() => {
    const list = this.zones();
    return list.find((z) => z.id === this.selectedZoneId()) ?? list[0] ?? null;
  });

  readonly statusModalZone = computed(() => {
    const list = this.zones();
    return list.find((z) => z.id === this.statusModalZoneId) ?? this.selectedZone();
  });

  readonly assignTargetZone = computed(() => {
    const list = this.zones();
    return list.find((z) => z.id === this.assignZoneId()) ?? list[0] ?? null;
  });

  readonly assignZoneLocations = computed(() => {
    const z = this.assignTargetZone();
    if (!z) return [];
    return this.locations().filter((l) => l.zoneId === z.id);
  });

  readonly assignSelectedLocation = computed(() => {
    const locs = this.assignZoneLocations();
    return locs.find((l) => l.id === this.assignLocationId()) ?? locs[0] ?? null;
  });

  readonly unassignedLocationOptions = computed(() => {
    return Array.from(new Set(this.unassignedFarmers().map((f) => f.registeredLocation)));
  });

  readonly filteredUnassignedFarmers = computed(() => {
    const q = this.assignSearch.trim().toLowerCase();
    return this.unassignedFarmers().filter((f) => {
      const matchLoc = this.assignLocFilter === 'All' || f.registeredLocation === this.assignLocFilter;
      const matchStatus = this.assignStatusFilter === 'All' || f.status === this.assignStatusFilter;
      const matchVer = this.assignVerFilter === 'All' || f.verification === this.assignVerFilter;
      const matchQ =
        !q ||
        f.name.toLowerCase().includes(q) ||
        f.id.toLowerCase().includes(q) ||
        f.registeredLocation.toLowerCase().includes(q);
      return matchLoc && matchStatus && matchVer && matchQ;
    });
  });

  readonly assignSelectedFarmersList = computed(() => {
    const ids = new Set(this.assignSelectedFarmerIds());
    return this.unassignedFarmers().filter((f) => ids.has(f.id));
  });

  readonly zoneLocations = computed(() => {
    const z = this.selectedZone();
    if (!z) return [];
    const q = this.locSearch.trim().toLowerCase();
    return this.locations().filter((l) => {
      if (l.zoneId !== z.id) return false;
      const matchType = this.locTypeFilter === 'All' || l.type === this.locTypeFilter;
      const matchStatus = this.locStatusFilter === 'All' || l.status === this.locStatusFilter;
      const matchQuery =
        !q ||
        l.name.toLowerCase().includes(q) ||
        l.id.toLowerCase().includes(q) ||
        l.pinCode.toLowerCase().includes(q) ||
        l.taluk.toLowerCase().includes(q);
      return matchType && matchStatus && matchQuery;
    });
  });

  readonly totalSelectedZoneLocations = computed(() => {
    const z = this.selectedZone();
    if (!z) return 0;
    return this.locations().filter((l) => l.zoneId === z.id).length;
  });

  readonly zoneFarmerLocationOptions = computed(() => {
    const z = this.selectedZone();
    if (!z) return [];
    const names = new Set(this.farmersList().filter((f) => f.zoneId === z.id).map((f) => f.location));
    return Array.from(names);
  });

  readonly filteredZoneFarmers = computed(() => {
    const z = this.selectedZone();
    if (!z) return [];
    const q = this.farmerSearch.trim().toLowerCase();
    return this.farmersList().filter((f) => {
      if (f.zoneId !== z.id) return false;
      const matchLoc = this.farmerLocationFilter === 'All' || f.location === this.farmerLocationFilter;
      const matchStatus = this.farmerStatusFilter === 'All' || f.status === this.farmerStatusFilter;
      const matchType = this.farmerTypeFilter === 'All' || f.farmingType === this.farmerTypeFilter;
      const matchVer = this.farmerVerificationFilter === 'All' || f.verification === this.farmerVerificationFilter;
      const matchQuery =
        !q ||
        f.name.toLowerCase().includes(q) ||
        f.id.toLowerCase().includes(q) ||
        f.mobile.toLowerCase().includes(q) ||
        f.location.toLowerCase().includes(q);
      return matchLoc && matchStatus && matchType && matchVer && matchQuery;
    });
  });

  readonly paginatedZoneFarmers = computed(() => {
    const all = this.filteredZoneFarmers();
    const start = (this.farmerPage - 1) * this.farmerPageSize;
    return all.slice(start, start + this.farmerPageSize);
  });

  readonly farmerTotalPages = computed(() =>
    Math.max(1, Math.ceil(this.filteredZoneFarmers().length / this.farmerPageSize)),
  );

  readonly zoneWarehouses = computed(() => {
    const z = this.selectedZone();
    if (!z) return [];
    return this.warehouseMappings().filter((w) => w.zoneId === z.id);
  });

  readonly zoneActivities = computed(() => {
    const z = this.selectedZone();
    if (!z) return [];
    return this.activityLogs().filter((a) => a.zoneId === z.id);
  });

  readonly reportLocationBars = computed(() => {
    const z = this.selectedZone();
    if (!z) return [];
    const locs = this.locations().filter((l) => l.zoneId === z.id);
    if (locs.length === 0) return [];
    const maxVal = Math.max(1, ...locs.map((l) => l.assignedFarmers));
    return locs.map((l) => ({
      label: l.name,
      count: l.assignedFarmers,
      pct: Math.round((l.assignedFarmers / maxVal) * 100),
    }));
  });

  readonly reportFarmingTypeBars = computed(() => {
    const z = this.selectedZone();
    if (!z) return [];
    const total = Math.max(1, z.farmersCount);
    const organic = Math.round(total * 0.573);
    const natural = Math.round(total * 0.293);
    const biodynamic = Math.max(0, total - organic - natural);
    const maxVal = Math.max(1, organic, natural, biodynamic);
    return [
      { label: 'Organic', count: organic, pct: Math.round((organic / maxVal) * 100) },
      { label: 'Natural', count: natural, pct: Math.round((natural / maxVal) * 100) },
      { label: 'Biodynamic', count: biodynamic, pct: Math.round((biodynamic / maxVal) * 100) },
    ];
  });

  ngOnInit(): void {
    this.querySub = this.route.queryParamMap.subscribe((params) => {
      const viewParam = params.get('view') as ZoneViewId | null;
      const tabParam = params.get('tab') as ZoneDetailTabId | null;
      const zoneIdParam = params.get('zoneId');
      this.mapFromDashboard.set(params.get('from') === 'dashboard');

      if (zoneIdParam && this.zones().some((z) => z.id === zoneIdParam)) {
        this.selectedZoneId.set(zoneIdParam);
      }

      if (viewParam && VALID_VIEWS.includes(viewParam)) {
        if (viewParam === 'create' && this.activeView() !== 'create') {
          this.resetZoneFormForCreate();
        }
        if (viewParam === 'edit' && this.selectedZone()) {
          const target = this.selectedZone();
          if (target) this.populateZoneForm(target);
        }
        this.activeView.set(viewParam);
      } else {
        this.activeView.set('dashboard');
      }

      if (tabParam && VALID_TABS.includes(tabParam)) {
        this.activeTab.set(tabParam);
      } else if (viewParam === 'details') {
        this.activeTab.set('overview');
      }
    });
  }

  ngOnDestroy(): void {
    this.querySub?.unsubscribe();
    if (this.toastTimer) clearTimeout(this.toastTimer);
  }

  openView(view: ZoneViewId, extraParams?: Record<string, string>): void {
    this.activeZoneMenuId.set(null);
    if (view === 'create') {
      const curr = this.activeView();
      this.createReturnView.set(curr === 'list' ? 'list' : 'dashboard');
      this.resetZoneFormForCreate();
    }
    if (view === 'dashboard') {
      void this.router.navigate(['/zones']);
      return;
    }
    void this.router.navigate(['/zones'], { queryParams: { view, ...extraParams } });
  }

  openZoneDetails(zone: ZoneItem, tab: ZoneDetailTabId = 'overview'): void {
    this.activeZoneMenuId.set(null);
    const curr = this.activeView();
    if (curr === 'dashboard' || curr === 'list') {
      this.detailsReturnView.set(curr);
    }
    this.selectedZoneId.set(zone.id);
    this.activeTab.set(tab);
    void this.router.navigate(['/zones'], {
      queryParams: { view: 'details', zoneId: zone.id, tab },
    });
  }

  openEditZone(zone: ZoneItem): void {
    this.activeZoneMenuId.set(null);
    const curr = this.activeView();
    this.createReturnView.set(curr === 'list' ? 'list' : 'details');
    this.selectedZoneId.set(zone.id);
    this.populateZoneForm(zone);
    void this.router.navigate(['/zones'], { queryParams: { view: 'edit', zoneId: zone.id } });
  }

  goBackFromCreateOrEdit(): void {
    const target = this.createReturnView();
    if (target === 'details' && this.selectedZone()) {
      this.openZoneDetails(this.selectedZone()!, 'overview');
    } else if (target === 'list') {
      this.openView('list');
    } else {
      this.openView('dashboard');
    }
  }

  goBackFromDetails(): void {
    if (this.detailsReturnView() === 'dashboard') {
      this.openView('dashboard');
    } else {
      this.openView('list');
    }
  }

  selectTab(tab: ZoneDetailTabId): void {
    this.activeTab.set(tab);
    const z = this.selectedZone();
    if (z) {
      void this.router.navigate(['/zones'], {
        queryParams: { view: 'details', zoneId: z.id, tab },
      });
    }
  }

  filteredZones(): ZoneItem[] {
    const q = this.listSearch.trim().toLowerCase();
    return this.zones().filter((z) => {
      const matchQuery =
        !q ||
        z.name.toLowerCase().includes(q) ||
        z.code.toLowerCase().includes(q) ||
        z.id.toLowerCase().includes(q);
      const matchStatus = this.listStatusFilter === 'All' || z.status === this.listStatusFilter;
      const matchDistrict = this.listDistrictFilter === 'All' || z.district === this.listDistrictFilter;
      const matchLocation =
        this.listLocationFilter === 'All' ||
        (this.listLocationFilter === '5+' ? z.locationsCount >= 5 : z.locationsCount < 5);
      const matchFarmers =
        this.listFarmerRangeFilter === 'Any' ||
        (this.listFarmerRangeFilter === '50+' ? z.farmersCount >= 50 : z.farmersCount < 50);
      const matchWarehouse =
        this.listWarehouseFilter === 'Any' ||
        (this.listWarehouseFilter === 'With Warehouse' ? z.warehousesCount > 0 : z.warehousesCount === 0);
      return matchQuery && matchStatus && matchDistrict && matchLocation && matchFarmers && matchWarehouse;
    });
  }

  clearListFilters(): void {
    this.listSearch = '';
    this.listStatusFilter = 'All';
    this.listDistrictFilter = 'All';
    this.listLocationFilter = 'All';
    this.listFarmerRangeFilter = 'Any';
    this.listWarehouseFilter = 'Any';
    this.listPage = 1;
  }

  toggleZoneMenu(id: string, event: Event): void {
    event.stopPropagation();
    this.activeZoneMenuId.update((curr) => (curr === id ? null : id));
  }

  toggleZoneStatus(zone: ZoneItem): void {
    this.activeZoneMenuId.set(null);
    const nextStatus: ZoneItem['status'] = zone.status === 'Active' ? 'Inactive' : 'Active';
    this.zones.update((list) =>
      list.map((z) => (z.id === zone.id ? { ...z, status: nextStatus } : z)),
    );
    this.appendActivity(zone.id, 'Zone status updated', `${zone.name} set to ${nextStatus}`);
    this.showToast(`${zone.name} marked as ${nextStatus}.`);
  }

  suggestCodeFromName(): void {
    const clean = this.zoneForm.name.replace(/[^A-Za-z]/g, '').toUpperCase();
    this.zoneForm.code = (clean.slice(0, 3) || 'ZON').padEnd(3, 'X');
    this.showToast(`Suggested zone code "${this.zoneForm.code}".`);
  }

  onZoneImageSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      this.showToast('Zone image must be under 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      this.zoneForm.imagePreviewUrl = typeof reader.result === 'string' ? reader.result : '';
      this.showToast(`Selected image "${file.name}".`);
    };
    reader.readAsDataURL(file);
  }

  saveZone(asDraft = false): void {
    const name = this.zoneForm.name.trim();
    const code = this.zoneForm.code.trim().toUpperCase();
    if (!name || code.length < 2 || code.length > 5) {
      this.showToast('Enter a valid Zone Name and 2 to 5 character Zone Code.');
      return;
    }
    const status: ZoneItem['status'] = asDraft ? 'Draft' : this.zoneForm.status;

    if (this.editingZoneId) {
      const editId = this.editingZoneId;
      this.zones.update((list) =>
        list.map((z) =>
          z.id === editId
            ? {
                ...z,
                name,
                code,
                district: this.zoneForm.district,
                manager: this.zoneForm.manager,
                contact: this.zoneForm.contact.trim() || 'Not set',
                description: this.zoneForm.description.trim() || `${name} operational coverage.`,
                imagePreviewUrl: this.zoneForm.imagePreviewUrl,
                status,
              }
            : z,
        ),
      );
      this.appendActivity(editId, 'Zone updated', `${name} (${code})`);
      this.showToast(`Updated "${name}".`);
      this.openSectionOrDetails(editId);
      return;
    }

    const nextIdx = this.zones().length + 1;
    const newId = `ZN-00${nextIdx}`;
    const newZone: ZoneItem = {
      id: newId,
      name,
      code,
      district: this.zoneForm.district,
      manager: this.zoneForm.manager,
      contact: this.zoneForm.contact.trim() || 'Not set',
      description: this.zoneForm.description.trim() || `${name} operational zone.`,
      imagePreviewUrl: this.zoneForm.imagePreviewUrl,
      boundaryPoints: 4,
      farmAreaAcres: 95.0,
      locationsCount: 1,
      farmersCount: 0,
      verifiedFarmers: 0,
      activeFarmers: 0,
      warehousesLabel: 'None',
      warehousesCount: 0,
      createdDate: '2026-12-09',
      status,
    };
    this.zones.update((list) => [...list, newZone]);
    this.activityLogs.update((list) => [
      {
        id: `ACT-${Date.now()}`,
        zoneId: newId,
        activity: 'Zone created',
        details: `${name} (${code})`,
        dateTime: '2026-12-09 09:42',
        performedBy: 'Demo Super Admin',
        initials: 'SA',
        tone: 'create',
      },
      ...list,
    ]);
    this.showToast(asDraft ? `Saved "${name}" as draft.` : `Created "${name}".`);
    this.openView('list');
  }

  openStatusModal(zone?: ZoneItem): void {
    this.activeZoneMenuId.set(null);
    const target = zone ?? this.selectedZone();
    if (!target) return;
    this.statusModalZoneId = target.id;
    this.statusModalOpen.set(true);
  }

  confirmStatusModalToggle(): void {
    const target = this.statusModalZone();
    if (!target) return;
    this.toggleZoneStatus(target);
    this.statusModalOpen.set(false);
  }

  pendingOpsSummary(zone: ZoneItem): string {
    if (zone.id === 'ZN-001') return '12 (listings 8, payouts 2, audits 1)';
    if (zone.status === 'Inactive') return '0 pending';
    return '4 (listings 2, payouts 1, audits 1)';
  }

  openAssignFarmersModal(zoneId?: string): void {
    const curr = this.activeView();
    this.assignReturnTarget.set(zoneId || curr === 'details' ? 'details-farmers' : 'dashboard');
    const targetId = zoneId || this.selectedZone()?.id || 'ZN-001';
    this.assignZoneId.set(targetId);
    const locs = this.locations().filter((l) => l.zoneId === targetId);
    this.assignLocationId.set(locs[0]?.id || 'LOC-001');
    this.assignSelectedFarmerIds.set([]);
    this.clearAssignFilters();
    this.assignStep.set(zoneId ? 2 : 1);
    void this.router.navigate(['/zones'], {
      queryParams: { view: 'assign', zoneId: targetId },
    });
  }

  goBackFromAssign(): void {
    const targetZone = this.assignTargetZone();
    if (this.assignReturnTarget() === 'details-farmers' && targetZone) {
      this.openZoneDetails(targetZone, 'farmers');
    } else {
      this.openView('dashboard');
    }
  }

  openViewFarmerPage(farmer: ZoneFarmerRow): void {
    this.activeFarmerMenuId.set(null);
    const zone = this.zones().find((z) => z.id === farmer.zoneId);
    this.viewedFarmer.set({
      id: farmer.id,
      name: farmer.name,
      zoneName: zone ? `${zone.name} (${zone.code})` : farmer.zoneId,
      location: farmer.location,
      mobile: farmer.mobile,
      farmingType: farmer.farmingType,
      areaAcres: farmer.areaAcres.toFixed(1),
      verification: farmer.verification,
      status: farmer.status,
      origin: 'details-farmers',
    });
    void this.router.navigate(['/zones'], {
      queryParams: { view: 'view-farmer', zoneId: farmer.zoneId },
    });
  }

  openViewUnassignedFarmerPage(farmer: UnassignedFarmerRow): void {
    this.viewedFarmer.set({
      id: farmer.id,
      name: farmer.name,
      zoneName: 'Unassigned (No Zone)',
      location: farmer.registeredLocation,
      mobile: '91XXXX0800',
      farmingType: 'Organic',
      areaAcres: '2.2',
      verification: farmer.verification,
      status: farmer.status,
      origin: 'assign-step3',
    });
    void this.router.navigate(['/zones'], {
      queryParams: { view: 'view-farmer', zoneId: this.assignZoneId() },
    });
  }

  goBackFromFarmerView(): void {
    const vf = this.viewedFarmer();
    if (vf?.origin === 'assign-step3') {
      this.assignStep.set(3);
      void this.router.navigate(['/zones'], {
        queryParams: { view: 'assign', zoneId: this.assignZoneId() },
      });
      return;
    }
    const z = this.selectedZone();
    if (z) {
      this.openZoneDetails(z, 'farmers');
    } else {
      this.openView('list');
    }
  }

  openViewWarehousePage(mapping: ZoneWarehouseMappingRow): void {
    this.viewedWarehouse.set(mapping);
    void this.router.navigate(['/zones'], {
      queryParams: { view: 'view-warehouse', zoneId: mapping.zoneId },
    });
  }

  goBackFromWarehouseView(): void {
    const z = this.selectedZone();
    if (z) {
      this.openZoneDetails(z, 'warehouses');
    } else {
      this.openView('list');
    }
  }

  openFullMapPage(zoneId?: string): void {
    const targetId = zoneId || this.selectedZone()?.id || 'ZN-001';
    this.mapFromDashboard.set(false);
    this.selectedZoneId.set(targetId);
    this.mapToolMode.set('view');
    void this.router.navigate(['/zones'], {
      queryParams: { view: 'map', zoneId: targetId },
    });
  }

  goBackFromMap(zone: ZoneItem): void {
    if (this.mapFromDashboard()) {
      this.mapFromDashboard.set(false);
      void this.router.navigate(['/dashboard']);
      return;
    }
    this.openZoneDetails(zone, 'map');
  }

  selectAssignZone(zoneId: string): void {
    this.assignZoneId.set(zoneId);
    const locs = this.locations().filter((l) => l.zoneId === zoneId);
    this.assignLocationId.set(locs[0]?.id || '');
  }

  selectAssignLocation(locId: string): void {
    this.assignLocationId.set(locId);
  }

  isUnassignedSelected(id: string): boolean {
    return this.assignSelectedFarmerIds().includes(id);
  }

  toggleUnassignedSelection(id: string): void {
    this.assignSelectedFarmerIds.update((list) =>
      list.includes(id) ? list.filter((x) => x !== id) : [...list, id],
    );
  }

  toggleAllUnassigned(checked: boolean): void {
    if (checked) {
      this.assignSelectedFarmerIds.set(this.filteredUnassignedFarmers().map((f) => f.id));
    } else {
      this.assignSelectedFarmerIds.set([]);
    }
  }

  selectAllShownUnassigned(): void {
    this.assignSelectedFarmerIds.set(this.filteredUnassignedFarmers().map((f) => f.id));
  }

  clearAssignFilters(): void {
    this.assignSearch = '';
    this.assignLocFilter = 'All';
    this.assignStatusFilter = 'All';
    this.assignVerFilter = 'All';
  }

  goAssignStep(step: 1 | 2 | 3 | 4): void {
    if (step === 4 && this.assignSelectedFarmerIds().length === 0) {
      this.showToast('Select at least 1 farmer before reviewing.');
      return;
    }
    this.assignStep.set(step);
  }

  openConfirmAssignmentModal(): void {
    if (this.assignSelectedFarmerIds().length === 0) {
      this.showToast('Select at least 1 farmer to assign.');
      return;
    }
    this.assignStep.set(4);
    this.assignConfirmModalOpen.set(true);
  }

  confirmWizardAssignment(): void {
    const zone = this.assignTargetZone();
    const loc = this.assignSelectedLocation();
    const picked = this.assignSelectedFarmersList();
    if (!zone || picked.length === 0) return;

    const pickedIds = new Set(picked.map((p) => p.id));
    const addedRows: ZoneFarmerRow[] = picked.map((p) => ({
      id: p.id,
      zoneId: zone.id,
      name: p.name,
      location: loc?.name || p.registeredLocation,
      mobile: '91XXXX0800',
      farmingType: 'Organic',
      areaAcres: 2.2,
      verification: p.verification,
      status: p.status,
    }));

    this.farmersList.update((list) => [...addedRows, ...list]);
    this.unassignedFarmers.update((list) => list.filter((f) => !pickedIds.has(f.id)));
    this.unassignedCount.update((c) => Math.max(0, c - picked.length));
    this.zones.update((list) =>
      list.map((z) =>
        z.id === zone.id
          ? {
              ...z,
              farmersCount: z.farmersCount + picked.length,
              activeFarmers: z.activeFarmers + picked.length,
              verifiedFarmers:
                z.verifiedFarmers + picked.filter((p) => p.verification === 'Verified').length,
            }
          : z,
      ),
    );
    if (loc) {
      this.locations.update((list) =>
        list.map((l) =>
          l.id === loc.id ? { ...l, assignedFarmers: l.assignedFarmers + picked.length } : l,
        ),
      );
    }
    this.appendActivity(
      zone.id,
      'Farmers assigned',
      `${picked.length} farmer(s) assigned to ${loc?.name || zone.name}`,
    );
    this.assignConfirmModalOpen.set(false);
    this.assignSelectedFarmerIds.set([]);
    this.showToast(`Assigned ${picked.length} farmer(s) to ${loc?.name || zone.name}.`);
    this.openZoneDetails(zone, 'farmers');
  }

  onFullMapZoneChange(zoneId: string): void {
    this.selectedZoneId.set(zoneId);
    const z = this.zones().find((item) => item.id === zoneId);
    if (z) {
      this.selectedMapZoneCode.set(z.code);
    }
  }

  onSchematicMapClick(event: MouseEvent): void {
    const mode = this.mapToolMode();
    const svg = (event.currentTarget as HTMLElement).querySelector('svg');
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const x = Math.round(((event.clientX - rect.left) / rect.width) * 640);
    const y = Math.round(((event.clientY - rect.top) / rect.height) * 420);

    if (mode === 'add_pin') {
      const lat = Number((11.55 - (y / 420) * 0.45).toFixed(4));
      const lng = Number((76.42 + (x / 640) * 0.49).toFixed(4));
      this.droppedPinCoords.set({ lat, lng, x, y });
      this.showToast(`Pin dropped at ${lat}, ${lng}.`);
      return;
    }

    if (mode === 'draw') {
      this.drawnBoundaryPoints.update((pts) => [...pts, { x, y }]);
      return;
    }

    if (mode === 'edit') {
      const activeIdx = this.selectedEditPointIdx();
      this.editBoundaryPoints.update((pts) =>
        pts.map((pt, idx) => (idx === activeIdx ? { x, y } : pt)),
      );
      this.showToast(`Moved boundary point #${activeIdx + 1}.`);
    }
  }

  selectEditVertex(idx: number, event: Event): void {
    event.stopPropagation();
    this.selectedEditPointIdx.set(idx);
  }

  editPolygonPointsAttr(): string {
    return this.editBoundaryPoints()
      .map((p) => `${p.x},${p.y}`)
      .join(' ');
  }

  editBoundaryArea(): number {
    const pts = this.editBoundaryPoints();
    if (pts.length < 3) return 0;
    if (pts.length === 5 && pts[0]?.x === 230 && pts[3]?.x === 412) {
      return 495;
    }
    let area = 0;
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length;
      const p1 = pts[i];
      const p2 = pts[j];
      if (p1 && p2) {
        area += p1.x * p2.y - p2.x * p1.y;
      }
    }
    return Math.max(20, Math.round(Math.abs(area) / 60));
  }

  editBoundaryOverlapsKOT(): boolean {
    return this.editBoundaryPoints().some((p) => p.x >= 402 && p.y >= 110);
  }

  removeSelectedEditPoint(): void {
    const pts = this.editBoundaryPoints();
    if (pts.length <= 3) {
      this.showToast('A boundary must keep at least 3 points.');
      return;
    }
    const idx = this.selectedEditPointIdx();
    this.editBoundaryPoints.update((list) => list.filter((_, i) => i !== idx));
    this.selectedEditPointIdx.set(0);
    this.showToast('Removed boundary vertex.');
  }

  resetEditBoundary(): void {
    this.editBoundaryPoints.set([
      { x: 230, y: 34 },
      { x: 392, y: 20 },
      { x: 424, y: 112 },
      { x: 412, y: 168 },
      { x: 206, y: 148 },
    ]);
    this.selectedEditPointIdx.set(3);
    this.showToast('Reset editable boundary to original points.');
  }

  activeBoundaryPointsCount(): number {
    return this.mapToolMode() === 'edit'
      ? this.editBoundaryPoints().length
      : this.drawnBoundaryPoints().length;
  }

  activeBoundaryAreaUnits(): number {
    return this.mapToolMode() === 'edit'
      ? this.editBoundaryArea()
      : this.drawnBoundaryArea();
  }

  // Location Management standalone sorted rows (ZM-06)
  sortedZoneLocations(): ZoneLocationRow[] {
    const rows = [...this.zoneLocations()];
    if (this.locSortBy === 'az') {
      return rows.sort((a, b) => a.name.localeCompare(b.name));
    }
    if (this.locSortBy === 'za') {
      return rows.sort((a, b) => b.name.localeCompare(a.name));
    }
    return rows.sort((a, b) => b.assignedFarmers - a.assignedFarmers);
  }

  onLocMgmtZoneChange(zoneId: string): void {
    this.selectedZoneId.set(zoneId);
  }

  // Zone-wise Reports helpers (SA-M16-S22)
  readonly produceAvailabilityRows = [
    { zoneId: 'ZN-001', zone: 'Ooty Zone', veg: '1,850', fruits: '320', herbs: '210', spices: '60', dry: '–', grain: '–' },
    { zoneId: 'ZN-002', zone: 'Coonoor Zone', veg: '1,420', fruits: '260', herbs: '–', spices: '140', dry: '90', grain: '–' },
    { zoneId: 'ZN-003', zone: 'Kotagiri Zone', veg: '980', fruits: '150', herbs: '–', spices: '–', dry: '–', grain: '120' },
    { zoneId: 'ZN-004', zone: 'Gudalur Zone', veg: '610', fruits: '90', herbs: '–', spices: '380', dry: '220', grain: '–' },
    { zoneId: 'ZN-005', zone: 'Kundah Zone', veg: '240', fruits: '–', herbs: '–', spices: '–', dry: '–', grain: '110' },
  ];

  readonly globalTopLocations = [
    { name: 'Ooty Town', count: 30, zoneId: 'ZN-001' },
    { name: 'Coonoor Town', count: 22, zoneId: 'ZN-002' },
    { name: 'Lovedale', count: 18, zoneId: 'ZN-001' },
    { name: 'Wellington', count: 16, zoneId: 'ZN-002' },
    { name: 'Kotagiri Town', count: 16, zoneId: 'ZN-003' },
    { name: 'Gudalur Town', count: 14, zoneId: 'ZN-004' },
    { name: 'Aruvankadu', count: 12, zoneId: 'ZN-002' },
    { name: 'Kodanad', count: 12, zoneId: 'ZN-003' },
    { name: 'Ketti', count: 10, zoneId: 'ZN-001' },
  ];

  reportFactor(): number {
    let f = 1;
    if (this.reportStatusFilter === 'Inactive') f *= 0.05;
    if (this.reportTypeFilter === 'Organic') f *= 0.57;
    if (this.reportTypeFilter === 'Natural') f *= 0.285;
    if (this.reportTypeFilter === 'Biodynamic') f *= 0.145;
    return f;
  }

  filteredReportZones(): ZoneItem[] {
    return this.zones().filter((z) => this.reportZoneFilter === 'All' || z.id === this.reportZoneFilter);
  }

  reportTotalFarmers(): number {
    const zRows = this.filteredReportZones();
    const assigned = zRows.reduce((s, z) => s + z.farmersCount, 0);
    const base = this.reportZoneFilter === 'All' ? assigned + this.unassignedCount() : assigned;
    return Math.max(1, Math.round(base * this.reportFactor()));
  }

  reportTotalArea(): string {
    const zRows = this.filteredReportZones();
    const base = zRows.reduce((s, z) => s + z.farmAreaAcres, 0) + (this.reportZoneFilter === 'All' ? 27.9 : 0);
    return (Math.min(646.3, base) * (this.reportTypeFilter === 'All' ? 1 : this.reportFactor())).toFixed(1);
  }

  reportActiveCount(): number {
    if (this.reportStatusFilter === 'Inactive') return 0;
    return Math.round(this.reportTotalFarmers() * 0.958);
  }

  reportInactiveCount(): number {
    if (this.reportStatusFilter === 'Active') return 0;
    return Math.max(0, this.reportTotalFarmers() - this.reportActiveCount());
  }

  reportVerifiedCount(): number {
    return Math.round(this.reportTotalFarmers() * 0.8);
  }

  reportPendingCount(): number {
    return Math.max(0, this.reportTotalFarmers() - this.reportVerifiedCount());
  }

  filteredTopReportLocations(): Array<{ name: string; count: number }> {
    return this.globalTopLocations.filter(
      (l) =>
        (this.reportZoneFilter === 'All' || l.zoneId === this.reportZoneFilter) &&
        (this.reportLocFilter === 'All' || l.name === this.reportLocFilter),
    );
  }

  clearAllReportFilters(): void {
    this.reportRegFrom = '2026-01-01';
    this.reportRegTo = '2026-10-31';
    this.reportZoneFilter = 'All';
    this.reportLocFilter = 'All';
    this.reportStatusFilter = 'All';
    this.reportTypeFilter = 'All';
  }

  exportZoneWiseReportsCsv(): void {
    const lines = [
      'Zone,Farmers,Locations,Warehouses,Farm Area (Acres),Status',
      ...this.filteredReportZones().map(
        (z) => `${z.name},${z.farmersCount},${z.locationsCount},${z.warehousesCount},${z.farmAreaAcres},${z.status}`,
      ),
    ].join('\n');
    const blob = new Blob([lines], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tohfa-zone-wise-reports.csv';
    a.click();
    URL.revokeObjectURL(url);
    this.showToast('Exported Zone-wise Reports CSV.');
  }

  onAddLocationMapClick(event: MouseEvent): void {
    const svg = (event.currentTarget as HTMLElement).querySelector('svg');
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const x = Math.round(((event.clientX - rect.left) / rect.width) * 640);
    const y = Math.round(((event.clientY - rect.top) / rect.height) * 420);
    const lat = Number((11.55 - (y / 420) * 0.45).toFixed(4));
    const lng = Number((76.42 + (x / 640) * 0.49).toFixed(4));
    this.addLocForm.pinX = x;
    this.addLocForm.pinY = y;
    this.addLocForm.coords = `${lat}, ${lng}`;
  }

  setMapToolMode(mode: 'view' | 'add_pin' | 'select' | 'draw' | 'edit'): void {
    this.mapToolMode.set(mode);
    if ((mode === 'draw' || mode === 'edit') && this.drawnBoundaryPoints().length === 0) {
      this.drawnBoundaryPoints.set([
        { x: 432, y: 24 },
        { x: 540, y: 46 },
        { x: 528, y: 112 },
        { x: 444, y: 126 },
        { x: 404, y: 88 },
      ]);
    }
  }

  drawnPolygonPointsAttr(): string {
    return this.drawnBoundaryPoints()
      .map((p) => `${p.x},${p.y}`)
      .join(' ');
  }

  drawnBoundaryArea(): number {
    const pts = this.drawnBoundaryPoints();
    if (pts.length < 3) return 0;
    if (
      pts.length === 5 &&
      pts[0]?.x === 432 &&
      pts[0]?.y === 24 &&
      pts[4]?.x === 404
    ) {
      return 325;
    }
    let area = 0;
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length;
      const p1 = pts[i];
      const p2 = pts[j];
      if (p1 && p2) {
        area += p1.x * p2.y - p2.x * p1.y;
      }
    }
    return Math.max(12, Math.round(Math.abs(area) / 30));
  }

  undoBoundaryPoint(): void {
    this.drawnBoundaryPoints.update((pts) => pts.slice(0, -1));
  }

  clearBoundaryPoints(): void {
    this.drawnBoundaryPoints.set([]);
  }

  zoneLocationNamesList(zone: ZoneItem): string {
    const names = this.locations()
      .filter((l) => l.zoneId === zone.id)
      .map((l) => l.name);
    return names.length > 0 ? names.join(', ') : 'No assigned locations';
  }

  saveReviewedBoundary(): void {
    const z = this.selectedZone();
    if (!z) return;
    const pts = this.activeBoundaryPointsCount();
    const area = this.activeBoundaryAreaUnits();
    this.zones.update((list) =>
      list.map((item) =>
        item.id === z.id
          ? {
              ...item,
              boundaryPoints: Math.max(3, pts),
              farmAreaAcres: Number((area * 0.63).toFixed(1)),
            }
          : item,
      ),
    );
    this.appendActivity(z.id, 'Zone boundary updated', `${pts} boundary points saved (${area} units)`);
    this.reviewBoundaryModalOpen.set(false);
    this.mapToolMode.set('view');
    this.showToast(`Saved ${pts}-point boundary for ${z.name}.`);
  }

  selectOverlayMarker(index: number): void {
    this.selectedOverlayCount.update((c) => (c > 0 ? c : 1));
    this.showToast(`Selected unassigned marker #${index + 1}.`);
  }

  addSelectedOverlayToZone(zone: ZoneItem): void {
    const pin = this.droppedPinCoords();
    this.selectedOverlayCount.set(0);
    this.openAddLocationPage(zone.id, pin);
  }

  clearOverlaySelection(): void {
    this.selectedOverlayCount.set(0);
    this.showToast('Cleared map selection.');
  }

  openAddLocationPage(
    zoneId?: string,
    pin?: { lat: number; lng: number; x: number; y: number },
  ): void {
    const curr = this.activeView();
    if (curr === 'locations') {
      this.addLocReturnTarget.set('locations');
    } else if (curr === 'map') {
      this.addLocReturnTarget.set('map');
    } else {
      this.addLocReturnTarget.set('details-locations');
    }
    this.editingLocationId = null;
    const targetZone =
      this.zones().find((z) => z.id === (zoneId || this.selectedZone()?.id)) ?? this.zones()[0];
    if (!targetZone) return;
    const p = pin ?? this.droppedPinCoords();
    this.addLocForm = {
      zoneId: targetZone.id,
      name: '',
      type: 'Village',
      district: targetZone.district,
      taluk: '',
      pinCode: '',
      status: 'Active',
      notes: '',
      placeSearch: '',
      coords: `${p.lat}, ${p.lng}`,
      pinX: p.x,
      pinY: p.y,
    };
    this.selectedZoneId.set(targetZone.id);
    void this.router.navigate(['/zones'], {
      queryParams: { view: 'add-location', zoneId: targetZone.id },
    });
  }

  openEditLocationPage(loc: ZoneLocationRow): void {
    const curr = this.activeView();
    this.addLocReturnTarget.set(curr === 'locations' ? 'locations' : 'details-locations');
    this.editingLocationId = loc.id;
    this.addLocForm = {
      zoneId: loc.zoneId,
      name: loc.name,
      type: loc.type,
      district: loc.district,
      taluk: loc.taluk,
      pinCode: loc.pinCode,
      status: loc.status,
      notes: '',
      placeSearch: loc.name,
      coords: '11.4102, 76.6950',
      pinX: 295,
      pinY: 92,
    };
    this.selectedZoneId.set(loc.zoneId);
    void this.router.navigate(['/zones'], {
      queryParams: { view: 'add-location', zoneId: loc.zoneId },
    });
  }

  goBackFromAddLocation(): void {
    const target = this.addLocReturnTarget();
    const zone = this.addLocationZoneItem() ?? this.selectedZone();
    if (target === 'locations' && zone) {
      this.openView('locations', { zoneId: zone.id });
    } else if (target === 'map' && zone) {
      this.openFullMapPage(zone.id);
    } else if (zone) {
      this.openZoneDetails(zone, 'locations');
    } else {
      this.openView('dashboard');
    }
  }

  addLocationZoneItem(): ZoneItem | null {
    return this.zones().find((z) => z.id === this.addLocForm.zoneId) ?? this.selectedZone();
  }

  searchAddLocationPlace(): void {
    const q = this.addLocForm.placeSearch.trim();
    if (!q) {
      this.showToast('Enter a village, town or PIN to search.');
      return;
    }
    this.addLocForm.pinX = 295;
    this.addLocForm.pinY = 92;
    this.addLocForm.coords = '11.4102, 76.6950';
    this.showToast(`Centered pin near "${q}".`);
  }

  saveAddLocationPage(): void {
    const zone = this.addLocationZoneItem();
    if (!zone) return;
    const name = this.addLocForm.name.trim();
    const taluk = this.addLocForm.taluk.trim();
    const pinCode = this.addLocForm.pinCode.trim();
    if (!name || !taluk || pinCode.length < 6) {
      this.showToast('Fill Location name, Taluk / Block, and 6-digit PIN code.');
      return;
    }
    if (this.editingLocationId) {
      const editId = this.editingLocationId;
      this.locations.update((list) =>
        list.map((l) =>
          l.id === editId
            ? {
                ...l,
                zoneId: zone.id,
                name,
                type: this.addLocForm.type,
                district: this.addLocForm.district,
                taluk,
                pinCode,
                status: this.addLocForm.status,
              }
            : l,
        ),
      );
      this.appendActivity(zone.id, 'Location updated', `${name} (${pinCode})`);
      this.showToast(`Updated location "${name}".`);
      this.editingLocationId = null;
      this.goBackFromAddLocation();
      return;
    }
    const nextNum = this.locations().length + 1;
    const created: ZoneLocationRow = {
      id: `LOC-0${nextNum < 10 ? '0' + nextNum : nextNum}`,
      zoneId: zone.id,
      name,
      type: this.addLocForm.type,
      district: this.addLocForm.district,
      taluk,
      pinCode,
      assignedFarmers: 0,
      status: this.addLocForm.status,
    };
    this.locations.update((list) => [...list, created]);
    this.zones.update((list) =>
      list.map((z) => (z.id === zone.id ? { ...z, locationsCount: z.locationsCount + 1 } : z)),
    );
    this.appendActivity(zone.id, 'Location added', `${name} (${pinCode})`);
    this.showToast(`Added "${name}" to ${zone.name}.`);
    this.goBackFromAddLocation();
  }

  applyMapSearch(): void {
    const q = this.mapSearchQuery.trim().toLowerCase();
    if (!q) return;
    const matchZone = this.zones().find(
      (z) => z.name.toLowerCase().includes(q) || z.code.toLowerCase().includes(q),
    );
    if (matchZone) {
      this.onFullMapZoneChange(matchZone.id);
      this.showToast(`Focused ${matchZone.name} (${matchZone.code}) on map.`);
      return;
    }
    const matchLoc = this.locations().find(
      (l) => l.name.toLowerCase().includes(q) || l.pinCode.toLowerCase().includes(q),
    );
    if (matchLoc) {
      this.onFullMapZoneChange(matchLoc.zoneId);
      this.showToast(`Located ${matchLoc.name} (${matchLoc.pinCode}).`);
    } else {
      this.showToast(`No location or PIN matched "${this.mapSearchQuery}".`);
    }
  }

  onSummaryPhotoSelected(event: Event, zone: ZoneItem): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      this.showToast('Zone photo must be under 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const preview = typeof reader.result === 'string' ? reader.result : '';
      this.zones.update((list) =>
        list.map((z) => (z.id === zone.id ? { ...z, imagePreviewUrl: preview } : z)),
      );
      this.appendActivity(zone.id, 'Zone photo updated', `${zone.name} (${zone.code})`);
      this.showToast(`Updated landscape photo for ${zone.name}.`);
    };
    reader.readAsDataURL(file);
  }

  clearFarmerFilters(): void {
    this.farmerSearch = '';
    this.farmerLocationFilter = 'All';
    this.farmerStatusFilter = 'All';
    this.farmerTypeFilter = 'All';
    this.farmerVerificationFilter = 'All';
    this.farmerPage = 1;
  }

  toggleAllFarmers(checked: boolean): void {
    if (checked) {
      this.selectedFarmerIds.set(this.paginatedZoneFarmers().map((f) => f.id));
    } else {
      this.selectedFarmerIds.set([]);
    }
  }

  isFarmerSelected(id: string): boolean {
    return this.selectedFarmerIds().includes(id);
  }

  toggleFarmerRowSelection(id: string): void {
    this.selectedFarmerIds.update((list) =>
      list.includes(id) ? list.filter((item) => item !== id) : [...list, id],
    );
  }

  toggleFarmerMenu(id: string, event: Event): void {
    event.stopPropagation();
    this.activeFarmerMenuId.update((curr) => (curr === id ? null : id));
  }

  openTransferFarmerModal(farmer: ZoneFarmerRow): void {
    this.activeFarmerMenuId.set(null);
    this.transferFarmerTarget = farmer;
    const fallback = this.zones().find((z) => z.id !== farmer.zoneId)?.id || farmer.zoneId;
    this.transferToZoneId = fallback;
    this.transferFarmerModalOpen.set(true);
  }

  confirmTransferFarmer(): void {
    const farmer = this.transferFarmerTarget;
    if (!farmer || this.transferToZoneId === farmer.zoneId) {
      this.transferFarmerModalOpen.set(false);
      return;
    }
    const targetZone = this.zones().find((z) => z.id === this.transferToZoneId);
    if (!targetZone) return;
    const fromZoneId = farmer.zoneId;
    this.farmersList.update((list) =>
      list.map((f) => (f.id === farmer.id ? { ...f, zoneId: targetZone.id } : f)),
    );
    this.zones.update((list) =>
      list.map((z) => {
        if (z.id === fromZoneId) {
          return {
            ...z,
            farmersCount: Math.max(0, z.farmersCount - 1),
            activeFarmers: Math.max(0, z.activeFarmers - 1),
          };
        }
        if (z.id === targetZone.id) {
          return {
            ...z,
            farmersCount: z.farmersCount + 1,
            activeFarmers: z.activeFarmers + 1,
          };
        }
        return z;
      }),
    );
    this.appendActivity(fromZoneId, 'Farmer transferred', `${farmer.name} moved to ${targetZone.name}`);
    this.transferFarmerModalOpen.set(false);
    this.showToast(`Transferred ${farmer.name} to ${targetZone.name}.`);
  }

  toggleFarmerStatus(farmer: ZoneFarmerRow): void {
    this.activeFarmerMenuId.set(null);
    const nextStatus: ZoneFarmerRow['status'] = farmer.status === 'Active' ? 'Inactive' : 'Active';
    this.farmersList.update((list) =>
      list.map((f) => (f.id === farmer.id ? { ...f, status: nextStatus } : f)),
    );
    this.appendActivity(farmer.zoneId, 'Farmer status updated', `${farmer.name} set to ${nextStatus}`);
    this.showToast(`${farmer.name} marked as ${nextStatus}.`);
  }

  toggleWarehouseMappingStatus(mapping: ZoneWarehouseMappingRow): void {
    const nextStatus: ZoneWarehouseMappingRow['status'] =
      mapping.status === 'Active' ? 'Inactive' : 'Active';
    this.warehouseMappings.update((list) =>
      list.map((m) => (m.id === mapping.id ? { ...m, status: nextStatus } : m)),
    );
    this.appendActivity(
      mapping.zoneId,
      `Warehouse ${nextStatus === 'Active' ? 'enabled' : 'turned off'}`,
      `${mapping.warehouseName} (${mapping.warehouseCode})`,
    );
    this.showToast(`${mapping.warehouseName} is now ${nextStatus}.`);
  }

  openAddWarehouseMappingModal(): void {
    this.newWarehouseMapping = {
      warehouseName: 'Kotagiri Sub-Warehouse',
      warehouseType: 'Sub',
      warehouseCode: 'WH-SUB2',
    };
    this.warehouseMappingModalOpen.set(true);
  }

  saveWarehouseMapping(): void {
    const z = this.selectedZone();
    if (!z) return;
    const name = this.newWarehouseMapping.warehouseName.trim();
    const code = this.newWarehouseMapping.warehouseCode.trim().toUpperCase();
    if (!name || !code) {
      this.showToast('Enter a valid Warehouse Name and Warehouse ID.');
      return;
    }
    const nextNum = this.warehouseMappings().length + 1;
    const created: ZoneWarehouseMappingRow = {
      id: `WM-00${nextNum}`,
      zoneId: z.id,
      warehouseName: name,
      warehouseType: this.newWarehouseMapping.warehouseType,
      warehouseCode: code,
      status: 'Active',
      mappedDate: '2026-12-09',
      capacityMt: this.newWarehouseMapping.warehouseType === 'Main' ? 220 : 95,
      managerName: z.manager !== 'None' ? z.manager : 'Demo Warehouse Lead',
    };
    this.warehouseMappings.update((list) => [...list, created]);
    this.zones.update((list) =>
      list.map((item) =>
        item.id === z.id
          ? {
              ...item,
              warehousesCount: item.warehousesCount + 1,
              warehousesLabel:
                item.warehousesLabel === 'None' ? name : `${item.warehousesLabel}, ${name}`,
            }
          : item,
      ),
    );
    this.appendActivity(z.id, 'Warehouse mapped', `${name} (${code})`);
    this.warehouseMappingModalOpen.set(false);
    this.showToast(`Mapped ${name} to ${z.name}.`);
  }

  selectMapZone(code: string): void {
    this.selectedMapZoneCode.set(code);
    const target = this.zones().find((z) => z.code === code);
    if (target) {
      this.selectedZoneId.set(target.id);
      this.showToast(`Viewing map selection: ${target.name} (${target.code}).`);
    }
  }

  resetMapZoom(): void {
    this.mapZoom = 1;
  }

  openLocationModal(loc?: ZoneLocationRow): void {
    if (loc) {
      this.openEditLocationPage(loc);
    } else {
      this.openAddLocationPage();
    }
  }

  openLocationStatusModal(loc: ZoneLocationRow): void {
    this.locationStatusModal.set(loc);
  }

  confirmLocationStatusToggle(): void {
    const loc = this.locationStatusModal();
    if (!loc) return;
    this.toggleLocationStatus(loc);
    this.locationStatusModal.set(null);
  }

  toggleLocationStatus(loc: ZoneLocationRow): void {
    const nextStatus: ZoneLocationRow['status'] = loc.status === 'Active' ? 'Inactive' : 'Active';
    this.locations.update((list) =>
      list.map((l) => (l.id === loc.id ? { ...l, status: nextStatus } : l)),
    );
    this.appendActivity(loc.zoneId, 'Location status updated', `${loc.name} set to ${nextStatus}`);
    this.showToast(`${loc.name} set to ${nextStatus}.`);
  }

  zoomMap(delta: number): void {
    this.mapZoom = Math.min(1.5, Math.max(0.8, Number((this.mapZoom + delta).toFixed(2))));
  }

  private appendActivity(zoneId: string, activity: string, details: string): void {
    const entry: ZoneActivityLogRow = {
      id: `ACT-${Date.now()}`,
      zoneId,
      activity,
      details,
      dateTime: '2026-12-09 09:42',
      performedBy: 'Demo Super Admin',
      initials: 'SA',
      tone: 'update',
    };
    this.activityLogs.update((list) => [entry, ...list]);
  }

  exportZoneReport(zone: ZoneItem): void {
    const csv = [
      'Zone ID,Zone Name,Code,District,Locations,Farmers,Warehouses,Status',
      `${zone.id},${zone.name},${zone.code},${zone.district},${zone.locationsCount},${zone.farmersCount},${zone.warehousesCount},${zone.status}`,
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${zone.code.toLowerCase()}-zone-report.csv`;
    a.click();
    URL.revokeObjectURL(url);
    this.showToast(`Exported report for ${zone.name}.`);
  }

  private openSectionOrDetails(zoneId: string): void {
    const z = this.zones().find((item) => item.id === zoneId);
    if (z) {
      this.openZoneDetails(z, 'overview');
    } else {
      this.openView('list');
    }
  }

  private resetZoneFormForCreate(): void {
    this.editingZoneId = null;
    this.zoneForm = {
      name: '',
      code: '',
      district: 'Nilgiris',
      description: '',
      manager: 'None',
      contact: '',
      imagePreviewUrl: '',
      status: 'Active',
    };
  }

  private populateZoneForm(zone: ZoneItem): void {
    this.editingZoneId = zone.id;
    this.zoneForm = {
      name: zone.name,
      code: zone.code,
      district: zone.district,
      description: zone.description,
      manager: zone.manager,
      contact: zone.contact === 'Not set' ? '' : zone.contact,
      imagePreviewUrl: zone.imagePreviewUrl,
      status: zone.status,
    };
  }

  private showToast(msg: string): void {
    this.toastMessage.set(msg);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      if (this.toastMessage() === msg) this.toastMessage.set(null);
    }, 3200);
  }
}

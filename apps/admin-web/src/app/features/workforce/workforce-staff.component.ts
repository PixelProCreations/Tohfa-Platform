import { CommonModule } from '@angular/common';
import { Component, type OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TohfaActionCardComponent } from '../../shared/tohfa-action-card.component';
import { TohfaKpiCardComponent } from '../../shared/tohfa-kpi-card.component';
import { TohfaSectionCardComponent } from '../../shared/tohfa-section-card.component';

export type WorkforceView =
  | 'dashboard'
  | 'staff_list'
  | 'create_staff'
  | 'today_attendance'
  | 'attendance_history'
  | 'staff_detail'
  | 'attendance_correction';

export type StaffRoleCategory = 'admin' | 'warehouse' | 'driver';
export type StaffAccountStatus = 'Active' | 'Pending' | 'Inactive';
export type AttendanceStatus = 'Present' | 'Absent' | 'On Leave' | 'Not Marked';

export interface StaffMember {
  id: string;
  name: string;
  roleTitle: string;
  roleCategory: StaffRoleCategory;
  warehouse: string;
  mobile: string;
  maskedMobile: string;
  email: string;
  status: StaffAccountStatus;
  attendance: AttendanceStatus;
  featuredDashboard?: boolean;
  joinedDate: string;
  aadhaarVerified: boolean;
  bankConfigured: boolean;
  shift: string;
  checkInTime?: string | undefined;
  checkOutTime?: string | undefined;
  employeeCode?: string | undefined;
  lastLogin?: string | undefined;
  responsibilities?: string[] | undefined;
  presentDays?: number | undefined;
  absentDays?: number | undefined;
  leaveDays?: number | undefined;
}

export interface AttendanceHistoryRow {
  id: string;
  date: string;
  staffId: string;
  staffName: string;
  role: string;
  shift: string;
  checkIn: string;
  checkOut: string;
  status: 'Present' | 'Absent' | 'On Leave';
  warehouse: string;
}

export interface ModulePermissionRow {
  key: string;
  label: string;
  icon: string;
  viewOnly?: boolean;
  view: boolean;
  add: boolean;
  edit: boolean;
  delete: boolean;
  approve: boolean;
}

const ROLE_DESCRIPTIONS: Record<string, string> = {
  'Sub Warehouse Admin (SWA)':
    'SWA manages day-to-day warehouse operations, inventory, orders, returns, and warehouse staff for an assigned sub warehouse.',
  'Warehouse Admin (WA)':
    'Warehouse Admin oversees primary hub intake, quality approvals, stock transfers, and sub-warehouse reporting.',
  'Warehouse Staff':
    'Warehouse Staff handle goods receipt weighing, grading checks, batch labelling, and dispatch packing.',
  'Inventory Staff':
    'Inventory Staff manage bin storage, cold-room stock counts, FIFO rotation, and wastage logging.',
  Driver:
    'Drivers manage farm-gate pickups, inter-warehouse stock runs, customer delivery PODs, and vehicle logs.',
  'Admin Staff':
    'Admin Staff manage back-office records, billing reconciliation, farmer support, and operational reports.',
};

interface WizardStepMeta {
  step: number;
  label: string;
  shortBackLabel: string;
  nextButtonLabel: string;
  title: string;
  subtitle: string;
  icon: string;
}

const WIZARD_STEPS: WizardStepMeta[] = [
  {
    step: 1,
    label: 'Personal Details',
    shortBackLabel: 'Personal Details',
    nextButtonLabel: 'Continue to Contact Details',
    title: '1. Personal Details',
    subtitle: "Enter the staff member's basic personal information.",
    icon: 'person',
  },
  {
    step: 2,
    label: 'Contact Details',
    shortBackLabel: 'Contact Details',
    nextButtonLabel: 'Continue to ID Proof & Verification',
    title: '2. Contact Details',
    subtitle: "Add the staff member's contact and communication information.",
    icon: 'call',
  },
  {
    step: 3,
    label: 'ID Proof & Verification',
    shortBackLabel: 'ID Proof & Verification',
    nextButtonLabel: 'Continue to Bank Account Details',
    title: '3. ID Proof & Verification',
    subtitle: "Upload and verify the staff member's identity proof and address proof.",
    icon: 'badge',
  },
  {
    step: 4,
    label: 'Bank Account Details',
    shortBackLabel: 'Bank Account Details',
    nextButtonLabel: 'Continue to Employment Details',
    title: '4. Bank Account Details',
    subtitle: "Add the staff member's bank account details for salary and payments.",
    icon: 'account_balance',
  },
  {
    step: 5,
    label: 'Employment Details',
    shortBackLabel: 'Employment Details',
    nextButtonLabel: 'Continue to Role & Access Management',
    title: '5. Employment Details',
    subtitle: "Add the staff member's employment information, work assignment, and compensation details.",
    icon: 'work',
  },
  {
    step: 6,
    label: 'Role & Access Management',
    shortBackLabel: 'Role & Access Management',
    nextButtonLabel: 'Continue to Emergency Contact',
    title: '6. Role & Access Management',
    subtitle: 'Assign a role and configure module-level access permissions for the staff member.',
    icon: 'vpn_key',
  },
  {
    step: 7,
    label: 'Emergency Contact',
    shortBackLabel: 'Emergency Contact',
    nextButtonLabel: 'Continue to Documents Upload',
    title: '7. Emergency Contact',
    subtitle: 'Add emergency contact details for the staff member in case of any urgent situation.',
    icon: 'call',
  },
  {
    step: 8,
    label: 'Documents Upload',
    shortBackLabel: 'Documents Upload',
    nextButtonLabel: 'Create Staff Account',
    title: '8. Documents Upload',
    subtitle: "Upload and verify the required documents for the staff member's account.",
    icon: 'description',
  },
];

function createSeedStaff(): StaffMember[] {
  // Exact 32 staff breakdown matching screenshots:
  // 11 admin accounts, 14 warehouse staff (13 active), 7 drivers (6 active)
  // Attendance: 22 Present, 5 Absent, 3 On Leave, 2 Not Marked | Status: 30 Active, 2 Pending
  return [
    {
      id: 'STF-0004',
      name: 'Mahesh T',
      roleTitle: 'Driver',
      roleCategory: 'driver',
      warehouse: 'Ooty Warehouse',
      mobile: '+91 98765 0231',
      maskedMobile: '•••• 0231',
      email: 'mahesh.t@tohfa.org',
      status: 'Active',
      attendance: 'Present',
      featuredDashboard: true,
      joinedDate: '12 Mar 2025',
      aadhaarVerified: true,
      bankConfigured: true,
      shift: 'Morning (6 AM - 2 PM)',
      checkInTime: '06:04 AM',
    },
    {
      id: 'STF-0005',
      name: 'Arun Kumar',
      roleTitle: 'Driver',
      roleCategory: 'driver',
      warehouse: 'Ooty Warehouse',
      mobile: '+91 98765 0245',
      maskedMobile: '•••• 0245',
      email: 'arun.k@tohfa.org',
      status: 'Active',
      attendance: 'Absent',
      joinedDate: '19 Mar 2025',
      aadhaarVerified: true,
      bankConfigured: true,
      shift: 'Morning (6 AM - 2 PM)',
    },
    {
      id: 'STF-0006',
      name: 'Manoj',
      roleTitle: 'Driver',
      roleCategory: 'driver',
      warehouse: 'Ooty Warehouse',
      mobile: '+91 98765 0289',
      maskedMobile: '•••• 0289',
      email: 'manoj@tohfa.org',
      status: 'Pending',
      attendance: 'On Leave',
      joinedDate: '28 Sep 2026',
      aadhaarVerified: true,
      bankConfigured: false,
      shift: 'General (9 AM - 6 PM)',
    },
    {
      id: 'ADM-0009',
      name: 'Priya Nair',
      roleTitle: 'Warehouse Admin',
      roleCategory: 'admin',
      warehouse: 'Coonoor Warehouse',
      mobile: '+91 98765 0149',
      maskedMobile: '•••• 0149',
      email: 'priya.nair@tohfa.org',
      status: 'Active',
      attendance: 'Present',
      featuredDashboard: true,
      joinedDate: '04 Jan 2025',
      aadhaarVerified: true,
      bankConfigured: true,
      shift: 'General (9 AM - 6 PM)',
      checkInTime: '08:52 AM',
    },
    {
      id: 'STF-0007',
      name: 'Ravi Shankar',
      roleTitle: 'Warehouse Staff',
      roleCategory: 'warehouse',
      warehouse: 'Coonoor Warehouse',
      mobile: '+91 98765 0321',
      maskedMobile: '•••• 0321',
      email: 'ravi.shankar@tohfa.org',
      status: 'Active',
      attendance: 'Not Marked',
      joinedDate: '14 Apr 2025',
      aadhaarVerified: true,
      bankConfigured: true,
      shift: 'General (9 AM - 6 PM)',
    },
    {
      id: 'STF-0008',
      name: 'Suresh B',
      roleTitle: 'Warehouse Staff',
      roleCategory: 'warehouse',
      warehouse: 'Ooty Warehouse',
      mobile: '+91 98765 0375',
      maskedMobile: '•••• 0375',
      email: 'suresh.b@tohfa.org',
      status: 'Active',
      attendance: 'Present',
      joinedDate: '02 May 2025',
      aadhaarVerified: true,
      bankConfigured: true,
      shift: 'Morning (6 AM - 2 PM)',
      checkInTime: '06:11 AM',
    },
    {
      id: 'ADM-0010',
      name: 'Kavitha R',
      roleTitle: 'Sub Warehouse Admin',
      roleCategory: 'admin',
      warehouse: 'Kotagiri Warehouse',
      mobile: '+91 98765 0462',
      maskedMobile: '•••• 0462',
      email: 'kavitha.r@tohfa.org',
      status: 'Active',
      attendance: 'Absent',
      joinedDate: '18 Feb 2025',
      aadhaarVerified: true,
      bankConfigured: true,
      shift: 'General (9 AM - 6 PM)',
    },
    {
      id: 'STF-0011',
      name: 'Vignesh P',
      roleTitle: 'Inventory Staff',
      roleCategory: 'warehouse',
      warehouse: 'Coonoor Warehouse',
      mobile: '+91 98765 0581',
      maskedMobile: '•••• 0581',
      email: 'vignesh.p@tohfa.org',
      status: 'Pending',
      attendance: 'Not Marked',
      joinedDate: '01 Oct 2026',
      aadhaarVerified: false,
      bankConfigured: true,
      shift: 'General (9 AM - 6 PM)',
    },
    {
      id: 'STF-0012',
      name: 'Divya S',
      roleTitle: 'Admin Staff',
      roleCategory: 'admin',
      warehouse: 'Head Office',
      mobile: '+91 98765 0612',
      maskedMobile: '•••• 0612',
      email: 'divya.s@tohfa.org',
      status: 'Active',
      attendance: 'Present',
      joinedDate: '11 Jun 2025',
      aadhaarVerified: true,
      bankConfigured: true,
      shift: 'General (9 AM - 6 PM)',
      checkInTime: '09:01 AM',
    },
    {
      id: 'STF-0013',
      name: 'Karthik M',
      roleTitle: 'Driver',
      roleCategory: 'driver',
      warehouse: 'Kotagiri Warehouse',
      mobile: '+91 98765 0734',
      maskedMobile: '•••• 0734',
      email: 'karthik.m@tohfa.org',
      status: 'Active',
      attendance: 'On Leave',
      joinedDate: '23 Jul 2025',
      aadhaarVerified: true,
      bankConfigured: true,
      shift: 'Morning (6 AM - 2 PM)',
    },
    { id: 'ADM-0001', name: 'Raghavan N', roleTitle: 'Operations Admin', roleCategory: 'admin', warehouse: 'Head Office', mobile: '+91 98765 0101', maskedMobile: '•••• 0101', email: 'raghavan.n@tohfa.org', status: 'Active', attendance: 'Present', joinedDate: '10 Nov 2024', aadhaarVerified: true, bankConfigured: true, shift: 'General (9 AM - 6 PM)', checkInTime: '08:48 AM' },
    { id: 'ADM-0002', name: 'Meenakshi K', roleTitle: 'Accounts Admin', roleCategory: 'admin', warehouse: 'Head Office', mobile: '+91 98765 0102', maskedMobile: '•••• 0102', email: 'meenakshi.k@tohfa.org', status: 'Active', attendance: 'Present', joinedDate: '15 Nov 2024', aadhaarVerified: true, bankConfigured: true, shift: 'General (9 AM - 6 PM)', checkInTime: '08:59 AM' },
    { id: 'ADM-0003', name: 'Prakash Raj', roleTitle: 'Warehouse Admin', roleCategory: 'admin', warehouse: 'Ooty Warehouse', mobile: '+91 98765 0103', maskedMobile: '•••• 0103', email: 'prakash.r@tohfa.org', status: 'Active', attendance: 'Present', joinedDate: '22 Nov 2024', aadhaarVerified: true, bankConfigured: true, shift: 'General (9 AM - 6 PM)', checkInTime: '08:45 AM' },
    { id: 'ADM-0004', name: 'Anitha V', roleTitle: 'Quality Admin', roleCategory: 'admin', warehouse: 'Coonoor Warehouse', mobile: '+91 98765 0104', maskedMobile: '•••• 0104', email: 'anitha.v@tohfa.org', status: 'Active', attendance: 'Present', joinedDate: '03 Dec 2024', aadhaarVerified: true, bankConfigured: true, shift: 'General (9 AM - 6 PM)', checkInTime: '09:02 AM' },
    { id: 'ADM-0005', name: 'Balaji S', roleTitle: 'Procurement Admin', roleCategory: 'admin', warehouse: 'Ooty Warehouse', mobile: '+91 98765 0105', maskedMobile: '•••• 0105', email: 'balaji.s@tohfa.org', status: 'Active', attendance: 'Present', joinedDate: '12 Dec 2024', aadhaarVerified: true, bankConfigured: true, shift: 'General (9 AM - 6 PM)', checkInTime: '08:55 AM' },
    { id: 'ADM-0006', name: 'Shalini M', roleTitle: 'Admin Staff', roleCategory: 'admin', warehouse: 'Head Office', mobile: '+91 98765 0106', maskedMobile: '•••• 0106', email: 'shalini.m@tohfa.org', status: 'Active', attendance: 'Present', joinedDate: '18 Dec 2024', aadhaarVerified: true, bankConfigured: true, shift: 'General (9 AM - 6 PM)', checkInTime: '09:05 AM' },
    { id: 'ADM-0007', name: 'Deepak P', roleTitle: 'Dispatch Admin', roleCategory: 'admin', warehouse: 'Kotagiri Warehouse', mobile: '+91 98765 0107', maskedMobile: '•••• 0107', email: 'deepak.p@tohfa.org', status: 'Active', attendance: 'Absent', joinedDate: '07 Jan 2025', aadhaarVerified: true, bankConfigured: true, shift: 'General (9 AM - 6 PM)' },
    { id: 'ADM-0008', name: 'Keerthana J', roleTitle: 'Admin Staff', roleCategory: 'admin', warehouse: 'Head Office', mobile: '+91 98765 0108', maskedMobile: '•••• 0108', email: 'keerthana.j@tohfa.org', status: 'Active', attendance: 'Present', joinedDate: '19 Jan 2025', aadhaarVerified: true, bankConfigured: true, shift: 'General (9 AM - 6 PM)', checkInTime: '08:57 AM' },
    { id: 'STF-0014', name: 'Senthil Kumar', roleTitle: 'Warehouse Staff', roleCategory: 'warehouse', warehouse: 'Ooty Warehouse', mobile: '+91 98765 0811', maskedMobile: '•••• 0811', email: 'senthil.k@tohfa.org', status: 'Active', attendance: 'Present', joinedDate: '04 Feb 2025', aadhaarVerified: true, bankConfigured: true, shift: 'Morning (6 AM - 2 PM)', checkInTime: '06:08 AM' },
    { id: 'STF-0015', name: 'Murugan R', roleTitle: 'Warehouse Staff', roleCategory: 'warehouse', warehouse: 'Ooty Warehouse', mobile: '+91 98765 0822', maskedMobile: '•••• 0822', email: 'murugan.r@tohfa.org', status: 'Active', attendance: 'Present', joinedDate: '14 Feb 2025', aadhaarVerified: true, bankConfigured: true, shift: 'Morning (6 AM - 2 PM)', checkInTime: '06:15 AM' },
    { id: 'STF-0016', name: 'Dinesh Babu', roleTitle: 'Inventory Staff', roleCategory: 'warehouse', warehouse: 'Coonoor Warehouse', mobile: '+91 98765 0833', maskedMobile: '•••• 0833', email: 'dinesh.b@tohfa.org', status: 'Active', attendance: 'Present', joinedDate: '26 Feb 2025', aadhaarVerified: true, bankConfigured: true, shift: 'General (9 AM - 6 PM)', checkInTime: '08:58 AM' },
    { id: 'STF-0017', name: 'Harish K', roleTitle: 'Warehouse Staff', roleCategory: 'warehouse', warehouse: 'Kotagiri Warehouse', mobile: '+91 98765 0844', maskedMobile: '•••• 0844', email: 'harish.k@tohfa.org', status: 'Active', attendance: 'Present', joinedDate: '05 Mar 2025', aadhaarVerified: true, bankConfigured: true, shift: 'General (9 AM - 6 PM)', checkInTime: '08:54 AM' },
    { id: 'STF-0018', name: 'Naveen C', roleTitle: 'Inventory Staff', roleCategory: 'warehouse', warehouse: 'Ooty Warehouse', mobile: '+91 98765 0855', maskedMobile: '•••• 0855', email: 'naveen.c@tohfa.org', status: 'Active', attendance: 'Absent', joinedDate: '21 Mar 2025', aadhaarVerified: true, bankConfigured: true, shift: 'General (9 AM - 6 PM)' },
    { id: 'STF-0019', name: 'Praveen G', roleTitle: 'Warehouse Staff', roleCategory: 'warehouse', warehouse: 'Coonoor Warehouse', mobile: '+91 98765 0866', maskedMobile: '•••• 0866', email: 'praveen.g@tohfa.org', status: 'Active', attendance: 'Present', joinedDate: '03 Apr 2025', aadhaarVerified: true, bankConfigured: true, shift: 'Morning (6 AM - 2 PM)', checkInTime: '06:12 AM' },
    { id: 'STF-0020', name: 'Santhosh V', roleTitle: 'Warehouse Staff', roleCategory: 'warehouse', warehouse: 'Kotagiri Warehouse', mobile: '+91 98765 0877', maskedMobile: '•••• 0877', email: 'santhosh.v@tohfa.org', status: 'Active', attendance: 'Present', joinedDate: '11 May 2025', aadhaarVerified: true, bankConfigured: true, shift: 'General (9 AM - 6 PM)', checkInTime: '09:00 AM' },
    { id: 'STF-0021', name: 'Gokul Raj', roleTitle: 'Inventory Staff', roleCategory: 'warehouse', warehouse: 'Ooty Warehouse', mobile: '+91 98765 0888', maskedMobile: '•••• 0888', email: 'gokul.r@tohfa.org', status: 'Active', attendance: 'Present', joinedDate: '19 May 2025', aadhaarVerified: true, bankConfigured: true, shift: 'General (9 AM - 6 PM)', checkInTime: '08:51 AM' },
    { id: 'STF-0022', name: 'Muthu Selvam', roleTitle: 'Warehouse Staff', roleCategory: 'warehouse', warehouse: 'Coonoor Warehouse', mobile: '+91 98765 0899', maskedMobile: '•••• 0899', email: 'muthu.s@tohfa.org', status: 'Active', attendance: 'Present', joinedDate: '28 Jun 2025', aadhaarVerified: true, bankConfigured: true, shift: 'Morning (6 AM - 2 PM)', checkInTime: '06:09 AM' },
    { id: 'STF-0023', name: 'Elango T', roleTitle: 'Warehouse Staff', roleCategory: 'warehouse', warehouse: 'Kotagiri Warehouse', mobile: '+91 98765 0901', maskedMobile: '•••• 0901', email: 'elango.t@tohfa.org', status: 'Active', attendance: 'On Leave', joinedDate: '09 Jul 2025', aadhaarVerified: true, bankConfigured: true, shift: 'General (9 AM - 6 PM)' },
    { id: 'STF-0024', name: 'Yuvaraj D', roleTitle: 'Inventory Staff', roleCategory: 'warehouse', warehouse: 'Ooty Warehouse', mobile: '+91 98765 0912', maskedMobile: '•••• 0912', email: 'yuvaraj.d@tohfa.org', status: 'Active', attendance: 'Present', joinedDate: '17 Aug 2025', aadhaarVerified: true, bankConfigured: true, shift: 'General (9 AM - 6 PM)', checkInTime: '08:56 AM' },
    { id: 'STF-0025', name: 'Vasanth K', roleTitle: 'Driver', roleCategory: 'driver', warehouse: 'Ooty Warehouse', mobile: '+91 98765 0923', maskedMobile: '•••• 0923', email: 'vasanth.k@tohfa.org', status: 'Active', attendance: 'Present', joinedDate: '02 Sep 2025', aadhaarVerified: true, bankConfigured: true, shift: 'Morning (6 AM - 2 PM)', checkInTime: '06:03 AM' },
    { id: 'STF-0026', name: 'Saravanan P', roleTitle: 'Driver', roleCategory: 'driver', warehouse: 'Coonoor Warehouse', mobile: '+91 98765 0934', maskedMobile: '•••• 0934', email: 'saravanan.p@tohfa.org', status: 'Active', attendance: 'Absent', joinedDate: '14 Sep 2025', aadhaarVerified: true, bankConfigured: true, shift: 'Morning (6 AM - 2 PM)' },
    { id: 'STF-0027', name: 'Ramesh Babu', roleTitle: 'Driver', roleCategory: 'driver', warehouse: 'Coonoor Warehouse', mobile: '+91 98765 0945', maskedMobile: '•••• 0945', email: 'ramesh.b@tohfa.org', status: 'Active', attendance: 'Present', joinedDate: '29 Sep 2025', aadhaarVerified: true, bankConfigured: true, shift: 'Morning (6 AM - 2 PM)', checkInTime: '06:10 AM' },
  ];
}

@Component({
  selector: 'app-workforce-staff',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    TohfaKpiCardComponent,
    TohfaActionCardComponent,
    TohfaSectionCardComponent,
  ],
  styles: [
    `
      :host {
        display: block;
        color: var(--tohfa-ink, #1d2420);
        font-family: var(--font, 'Poppins', sans-serif);
      }

      .wf-page {
        display: flex;
        flex-direction: column;
        gap: 18px;
      }

      /* Top Header Row */
      .wf-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        flex-wrap: wrap;
      }

      .wf-header-left {
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .wf-icon-badge {
        width: 40px;
        height: 40px;
        border-radius: 10px;
        background: var(--tohfa-amber-tint, #fbeede);
        border: 1px solid var(--tohfa-amber-border, #f6d9b3);
        color: var(--tohfa-amber, #e48932);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .wf-icon-badge .material-symbols-outlined {
        font-size: 20px;
      }

      .wf-title {
        margin: 0;
        font-size: 20px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        line-height: 1.25;
      }

      .wf-subtitle {
        margin: 2px 0 0;
        font-size: 12.5px;
        color: var(--tohfa-slate, #5c6b63);
        font-weight: 400;
      }

      .wf-header-actions {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      /* Buttons - explicit styling to override global styles.css button rule */
      .btn-primary {
        background: var(--tohfa-amber, #e48932);
        color: #ffffff;
        border: 1px solid var(--tohfa-amber, #e48932);
        border-radius: 9px;
        padding: 9px 18px;
        font-family: inherit;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 7px;
        transition: background-color 0.16s ease, border-color 0.16s ease;
      }

      .btn-primary:hover {
        background: var(--tohfa-amber-hover, #cc7623);
        border-color: var(--tohfa-amber-hover, #cc7623);
      }

      .btn-primary:disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }

      .btn-outline {
        background: #ffffff;
        color: var(--tohfa-ink, #1d2420);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        padding: 9px 16px;
        font-family: inherit;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 7px;
        transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease;
      }

      .btn-outline:hover {
        background: #faf7f0;
        border-color: var(--tohfa-amber-border, #f6d9b3);
        color: var(--tohfa-brown, #8a4e15);
      }

      .btn-outline-amber {
        background: #ffffff;
        color: var(--tohfa-brown, #8a4e15);
        border: 1px solid #d9822b;
        border-radius: 9px;
        padding: 9px 16px;
        font-family: inherit;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 7px;
        transition: background-color 0.15s ease;
      }

      .btn-outline-amber:hover {
        background: var(--tohfa-amber-tint, #fbeede);
      }

      .btn-sm {
        padding: 6px 12px;
        font-size: 12px;
        border-radius: 8px;
      }

      .wf-row-actions {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        white-space: nowrap;
      }

      .btn-primary .material-symbols-outlined,
      .btn-outline .material-symbols-outlined,
      .btn-outline-amber .material-symbols-outlined {
        font-size: 17px;
      }

      /* 6 KPI Row on Dashboard */
      .kpi-grid-6 {
        display: grid;
        grid-template-columns: repeat(6, minmax(0, 1fr));
        gap: 12px;
      }

      .kpi-grid-4 {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 14px;
      }

      @media (max-width: 1320px) {
        .kpi-grid-6 {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
      }

      @media (max-width: 780px) {
        .kpi-grid-6,
        .kpi-grid-4 {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }

      /* 2-Column Distribution Row */
      .dist-grid {
        display: grid;
        grid-template-columns: 1.2fr 1fr;
        gap: 16px;
      }

      @media (max-width: 980px) {
        .dist-grid {
          grid-template-columns: 1fr;
        }
      }

      .bar-list {
        display: flex;
        flex-direction: column;
        gap: 14px;
        padding: 4px 0;
      }

      .bar-row {
        display: grid;
        grid-template-columns: 128px minmax(0, 1fr) 36px;
        align-items: center;
        gap: 14px;
        cursor: pointer;
        padding: 3px 4px;
        border-radius: 6px;
        transition: background-color 0.14s ease;
      }

      .bar-row:hover {
        background: #faf8f2;
      }

      .bar-label {
        font-size: 12.5px;
        font-weight: 500;
        color: var(--tohfa-ink, #1d2420);
        white-space: nowrap;
      }

      .bar-track {
        height: 9px;
        background: #f0eee6;
        border-radius: 999px;
        overflow: hidden;
      }

      .bar-fill-amber {
        height: 100%;
        background: var(--tohfa-amber, #e48932);
        border-radius: 999px;
        transition: width 0.25s ease;
      }

      .bar-fill-green {
        height: 100%;
        background: #147a4b;
        border-radius: 999px;
        transition: width 0.25s ease;
      }

      .bar-fill-red {
        height: 100%;
        background: #b91c1c;
        border-radius: 999px;
        transition: width 0.25s ease;
      }

      .bar-count {
        font-size: 13px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        text-align: right;
        font-variant-numeric: tabular-nums;
      }

      .dist-subnote {
        font-size: 12px;
        font-weight: 400;
        color: var(--tohfa-slate, #5c6b63);
        margin-left: 6px;
      }

      /* Dashboard Search + Filter Strip */
      .dash-filter-strip {
        display: flex;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;
      }

      .dash-search-box {
        flex: 1;
        min-width: 240px;
        position: relative;
        display: flex;
        align-items: center;
      }

      .dash-search-icon {
        position: absolute;
        left: 13px;
        font-size: 18px;
        color: var(--tohfa-muted, #9aa294);
        pointer-events: none;
      }

      .dash-search-input {
        width: 100%;
        height: 40px;
        padding: 0 14px 0 38px;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        background: #ffffff;
        font-family: inherit;
        font-size: 13px;
        color: var(--tohfa-ink, #1d2420);
        outline: none;
        box-sizing: border-box;
      }

      .dash-search-input:focus {
        border-color: var(--tohfa-amber, #e48932);
      }

      .icon-filter-btn {
        width: 40px;
        height: 40px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        color: var(--tohfa-slate, #5c6b63);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: border-color 0.15s ease, color 0.15s ease, background-color 0.15s ease;
      }

      .icon-filter-btn:hover,
      .icon-filter-btn.active {
        background: var(--tohfa-amber-tint, #fbeede);
        border-color: var(--tohfa-amber, #e48932);
        color: var(--tohfa-brown, #8a4e15);
      }

      .icon-filter-btn .material-symbols-outlined {
        font-size: 18px;
      }

      .role-summary-inline {
        font-size: 12.5px;
        font-weight: 500;
        color: var(--tohfa-slate, #5c6b63);
        white-space: nowrap;
        margin-left: auto;
      }

      .quick-chip-row {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }

      .chip-btn {
        background: #ffffff;
        color: var(--tohfa-slate, #5c6b63);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 999px;
        padding: 5px 13px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }

      .chip-btn:hover {
        background: #faf7f0;
        color: var(--tohfa-brown, #8a4e15);
      }

      .chip-btn.active {
        background: var(--tohfa-amber-tint, #fbeede);
        border-color: var(--tohfa-amber, #e48932);
        color: var(--tohfa-brown-deep, #5c3410);
      }

      /* Quick Actions 3-Col Grid */
      .qa-grid-3 {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 14px;
      }

      @media (max-width: 820px) {
        .qa-grid-3 {
          grid-template-columns: 1fr;
        }
      }

      /* Staff List Filter Toolbar */
      .staff-filter-bar {
        display: grid;
        grid-template-columns: minmax(220px, 1.5fr) repeat(4, minmax(135px, 1fr));
        gap: 12px;
        align-items: center;
      }

      @media (max-width: 1120px) {
        .staff-filter-bar {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }

      .select-box {
        position: relative;
        display: flex;
        align-items: center;
      }

      .select-prefix-icon {
        position: absolute;
        left: 11px;
        font-size: 17px;
        color: var(--tohfa-slate, #5c6b63);
        pointer-events: none;
      }

      .select-chevron-icon {
        position: absolute;
        right: 10px;
        font-size: 18px;
        color: var(--tohfa-slate, #5c6b63);
        pointer-events: none;
      }

      .filter-select {
        width: 100%;
        height: 40px;
        padding: 0 32px 0 34px;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        background: #ffffff;
        font-family: inherit;
        font-size: 12.5px;
        font-weight: 500;
        color: var(--tohfa-ink, #1d2420);
        appearance: none;
        -webkit-appearance: none;
        cursor: pointer;
        outline: none;
        box-sizing: border-box;
      }

      .filter-select:focus {
        border-color: var(--tohfa-amber, #e48932);
      }

      /* Data Tables (Directory & Staff List) */
      .table-card {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 14px;
        overflow: hidden;
      }

      .table-scroll {
        width: 100%;
        overflow-x: auto;
      }

      .wf-table {
        width: 100%;
        border-collapse: collapse;
        min-width: 820px;
      }

      .wf-table thead th {
        background: #faf3eb;
        color: #7c4d19;
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        text-align: left;
        padding: 13px 16px;
        border-bottom: 1px solid #ede5d8;
        white-space: nowrap;
      }

      .wf-table tbody td {
        padding: 13px 16px;
        font-size: 13px;
        color: var(--tohfa-ink, #1d2420);
        border-bottom: 1px solid #f2efe7;
        vertical-align: middle;
        white-space: nowrap;
      }

      .wf-table tbody tr:last-child td {
        border-bottom: none;
      }

      .wf-table tbody tr:hover td {
        background: #fcfaf5;
      }

      .staff-id-text {
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        font-variant-numeric: tabular-nums;
      }

      .staff-name-cell {
        display: inline-flex;
        align-items: center;
        gap: 9px;
      }

      .staff-avatar-chip {
        width: 26px;
        height: 26px;
        border-radius: 50%;
        background: #f9ede0;
        color: var(--tohfa-amber, #e48932);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .staff-avatar-chip .material-symbols-outlined {
        font-size: 15px;
      }

      .staff-name-strong {
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
      }

      .mobile-inline {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-variant-numeric: tabular-nums;
        color: var(--tohfa-ink, #1d2420);
      }

      .mobile-inline .material-symbols-outlined {
        font-size: 14px;
        color: var(--tohfa-muted, #9aa294);
      }

      /* Status Badges */
      .status-pill {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 4px 10px;
        border-radius: 6px;
        font-size: 11.5px;
        font-weight: 600;
        line-height: 1.2;
      }

      .status-active {
        background: #e6f6ed;
        color: #16794c;
      }

      .status-pending {
        background: #fdf3dc;
        color: #b46d0e;
      }

      .status-inactive {
        background: #fdecec;
        color: #b91c1c;
      }

      /* Attendance Inline Select Pill */
      .att-pill-wrap {
        position: relative;
        display: inline-flex;
        align-items: center;
      }

      .att-dot-static {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12.5px;
        font-weight: 600;
      }

      .att-dot-static.present {
        color: #15803d;
      }

      .att-dot-static.absent {
        color: #b91c1c;
      }

      .att-dot-static.leave {
        color: #b46d0e;
      }

      .att-select {
        appearance: none;
        -webkit-appearance: none;
        border-radius: 999px;
        border: 1px solid transparent;
        padding: 5px 24px 5px 11px;
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
        outline: none;
      }

      .att-select.present {
        background: #e8f7ef;
        color: #16794c;
        border-color: #cdecd9;
      }

      .att-select.absent {
        background: #fdecec;
        color: #b91c1c;
        border-color: #f8d2d2;
      }

      .att-select.leave {
        background: #fdf3dc;
        color: #b46d0e;
        border-color: #f4dfac;
      }

      .att-select.unmarked {
        background: #f1f0ea;
        color: #5c6b63;
        border-color: #e1ded3;
      }

      .att-chevron {
        position: absolute;
        right: 7px;
        font-size: 14px;
        pointer-events: none;
        color: currentColor;
        opacity: 0.75;
      }

      /* Table Row Action Buttons */
      .row-actions {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        position: relative;
      }

      .eye-action-btn {
        width: 30px;
        height: 28px;
        border-radius: 7px;
        background: #fffaf3;
        color: #d97724;
        border: 1px solid #f2b77d;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: background-color 0.14s ease, border-color 0.14s ease;
      }

      .eye-action-btn:hover {
        background: var(--tohfa-amber-tint, #fbeede);
        border-color: var(--tohfa-amber, #e48932);
        color: var(--tohfa-brown, #8a4e15);
      }

      .eye-action-btn .material-symbols-outlined {
        font-size: 16px;
      }

      .kebab-btn {
        width: 26px;
        height: 28px;
        border-radius: 7px;
        background: transparent;
        color: var(--tohfa-slate, #5c6b63);
        border: 1px solid transparent;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }

      .kebab-btn:hover {
        background: #f4f1e8;
        color: var(--tohfa-ink, #1d2420);
      }

      .kebab-btn .material-symbols-outlined {
        font-size: 17px;
      }

      .row-menu-popover {
        position: absolute;
        right: 0;
        top: 32px;
        z-index: 30;
        min-width: 168px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        box-shadow: 0 8px 22px rgba(29, 36, 32, 0.12);
        padding: 6px;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .row-menu-item {
        width: 100%;
        text-align: left;
        background: transparent;
        color: var(--tohfa-ink, #1d2420);
        border: none;
        border-radius: 7px;
        padding: 7px 10px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 500;
        display: flex;
        align-items: center;
        gap: 8px;
        cursor: pointer;
      }

      .row-menu-item:hover {
        background: #faf3eb;
        color: var(--tohfa-brown, #8a4e15);
      }

      .row-menu-item .material-symbols-outlined {
        font-size: 15px;
      }

      /* Table Pagination Footer */
      .table-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 13px 18px;
        border-top: 1px solid #f0ede3;
        background: #ffffff;
        flex-wrap: wrap;
      }

      .table-count-label {
        font-size: 12.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
      }

      .pagination-row {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .page-nav-btn {
        background: #ffffff;
        color: var(--tohfa-ink, #1d2420);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 8px;
        padding: 6px 12px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }

      .page-nav-btn:hover:not(:disabled) {
        background: #faf7f0;
        border-color: var(--tohfa-amber, #e48932);
        color: var(--tohfa-brown, #8a4e15);
      }

      .page-nav-btn:disabled {
        color: #b4b9b0;
        cursor: not-allowed;
        background: #fcfbf8;
      }

      .page-num-btn {
        min-width: 32px;
        height: 32px;
        border-radius: 8px;
        background: #ffffff;
        color: var(--tohfa-ink, #1d2420);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        font-family: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      .page-num-btn:hover {
        border-color: var(--tohfa-amber, #e48932);
        color: var(--tohfa-brown, #8a4e15);
      }

      .page-num-btn.active {
        background: var(--tohfa-amber, #e48932);
        color: #ffffff;
        border-color: var(--tohfa-amber, #e48932);
      }

      /* 8-Step Wizard (Create Staff Account) */
      .stepper-card {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 14px;
        padding: 18px 20px;
        overflow-x: auto;
      }

      .stepper-track {
        display: grid;
        grid-template-columns: repeat(8, minmax(98px, 1fr));
        gap: 4px;
        align-items: start;
        min-width: 780px;
      }

      .step-node {
        position: relative;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 7px;
        text-align: center;
        cursor: pointer;
        background: transparent;
        border: none;
        padding: 0 4px;
        font-family: inherit;
      }

      .step-node:hover {
        background: transparent;
      }

      .step-node:not(:last-child)::after {
        content: '';
        position: absolute;
        top: 16px;
        left: calc(50% + 22px);
        right: calc(-50% + 22px);
        height: 2px;
        background: #e7e3d6;
      }

      .step-node.completed:not(:last-child)::after {
        background: #2f9461;
      }

      .step-circle {
        width: 32px;
        height: 32px;
        border-radius: 50%;
        border: 1.5px solid #dfdacf;
        background: #ffffff;
        color: #7c857d;
        font-size: 13px;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        position: relative;
        z-index: 1;
        transition: all 0.16s ease;
      }

      .step-node.active .step-circle {
        background: var(--tohfa-amber, #e48932);
        border-color: var(--tohfa-amber, #e48932);
        color: #ffffff;
      }

      .step-node.completed .step-circle {
        background: #147a4b;
        border-color: #147a4b;
        color: #ffffff;
      }

      .step-node.completed .step-circle .material-symbols-outlined {
        font-size: 16px;
      }

      .step-label {
        font-size: 11px;
        font-weight: 500;
        color: var(--tohfa-slate, #5c6b63);
        line-height: 1.25;
      }

      .step-node.active .step-label {
        color: var(--tohfa-amber, #e48932);
        font-weight: 700;
      }

      .step-node.completed .step-label {
        color: var(--tohfa-ink, #1d2420);
        font-weight: 600;
      }

      .wizard-layout {
        display: grid;
        grid-template-columns: minmax(0, 1fr) 310px;
        gap: 18px;
        align-items: start;
      }

      @media (max-width: 1060px) {
        .wizard-layout {
          grid-template-columns: 1fr;
        }
      }

      .wizard-form-card {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 14px;
        padding: 20px 22px;
        display: flex;
        flex-direction: column;
        gap: 18px;
      }

      .wizard-section-head {
        display: flex;
        align-items: center;
        gap: 11px;
        padding-bottom: 12px;
        border-bottom: 1px solid #f0ede3;
      }

      .wizard-section-icon {
        width: 34px;
        height: 34px;
        border-radius: 9px;
        background: var(--tohfa-amber-tint, #fbeede);
        color: var(--tohfa-amber, #e48932);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .wizard-section-icon .material-symbols-outlined {
        font-size: 18px;
      }

      .wizard-section-title {
        margin: 0;
        font-size: 14.5px;
        font-weight: 700;
        color: var(--tohfa-brown, #8a4e15);
      }

      .wizard-section-sub {
        margin: 2px 0 0;
        font-size: 12px;
        color: var(--tohfa-slate, #5c6b63);
      }

      /* Form Grids & Inputs */
      .form-grid-2 {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 16px 18px;
      }

      .form-grid-3 {
        display: grid;
        grid-template-columns: 1.5fr 1fr 1fr;
        gap: 16px;
      }

      @media (max-width: 780px) {
        .form-grid-2,
        .form-grid-3 {
          grid-template-columns: 1fr;
        }
      }

      .form-stack {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .field-group {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }

      .field-label {
        font-size: 12px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
      }

      .req-star {
        color: #c62828;
        margin-left: 2px;
      }

      .form-input,
      .form-select,
      .form-textarea {
        width: 100%;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 8px;
        background: #ffffff;
        font-family: inherit;
        font-size: 13px;
        color: var(--tohfa-ink, #1d2420);
        outline: none;
        box-sizing: border-box;
      }

      .form-input,
      .form-select {
        height: 40px;
        padding: 0 12px;
      }

      .form-select {
        appearance: none;
        -webkit-appearance: none;
        padding-right: 34px;
        cursor: pointer;
      }

      .form-textarea {
        min-height: 108px;
        padding: 10px 12px;
        resize: vertical;
      }

      .form-input:focus,
      .form-select:focus,
      .form-textarea:focus {
        border-color: var(--tohfa-amber, #e48932);
      }

      .input-icon-wrap {
        position: relative;
        display: flex;
        align-items: center;
      }

      .input-left-icon {
        position: absolute;
        left: 11px;
        font-size: 16px;
        color: var(--tohfa-muted, #9aa294);
        pointer-events: none;
      }

      .input-right-icon {
        position: absolute;
        right: 11px;
        font-size: 17px;
        color: var(--tohfa-muted, #9aa294);
        pointer-events: none;
      }

      .form-input.with-left-icon {
        padding-left: 34px;
      }

      .phone-input-group {
        display: grid;
        grid-template-columns: 74px minmax(0, 1fr);
        gap: 8px;
      }

      .textarea-box {
        position: relative;
      }

      .char-counter {
        position: absolute;
        right: 10px;
        bottom: 8px;
        font-size: 11px;
        color: var(--tohfa-muted, #9aa294);
        pointer-events: none;
      }

      /* Photo / Document Dropzone */
      .upload-dropzone {
        border: 1.5px dashed #d6cfc0;
        border-radius: 10px;
        background: #fcfbf8;
        padding: 20px 16px;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        gap: 7px;
      }

      .upload-dropzone-icon {
        font-size: 24px;
        color: var(--tohfa-muted, #9aa294);
      }

      .upload-dropzone-title {
        font-size: 12.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
      }

      .upload-dropzone-hint {
        font-size: 11px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .upload-choose-btn {
        background: #ffffff;
        color: var(--tohfa-brown, #8a4e15);
        border: 1px solid #d9822b;
        border-radius: 7px;
        padding: 6px 14px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
        margin-top: 2px;
      }

      .upload-choose-btn:hover {
        background: var(--tohfa-amber-tint, #fbeede);
      }

      .upload-choose-btn .material-symbols-outlined {
        font-size: 15px;
      }

      .uploaded-file-card {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 12px;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        background: #ffffff;
      }

      .uploaded-file-meta {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }

      .file-doc-icon {
        font-size: 19px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .file-name {
        font-size: 12.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .file-size {
        font-size: 11px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .uploaded-file-actions {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        flex-shrink: 0;
      }

      .verified-check-icon {
        font-size: 18px;
        color: #16794c;
      }

      .delete-file-btn {
        background: transparent;
        border: none;
        color: #c62828;
        padding: 4px;
        border-radius: 6px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }

      .delete-file-btn:hover {
        background: #fdecec;
      }

      .delete-file-btn .material-symbols-outlined {
        font-size: 17px;
      }

      .mandatory-heading {
        margin: 0 0 8px;
        font-size: 13px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .mandatory-tag {
        color: #c62828;
      }

      /* Verification Peach Callout */
      .verification-box {
        background: #fdf6ec;
        border: 1px solid #f4ddc0;
        border-radius: 10px;
        padding: 14px 16px;
        display: flex;
        flex-direction: column;
        gap: 9px;
      }

      .verification-head {
        display: flex;
        align-items: center;
        gap: 7px;
        font-size: 13px;
        font-weight: 700;
        color: var(--tohfa-brown, #8a4e15);
      }

      .verification-head .material-symbols-outlined {
        font-size: 17px;
      }

      .checkbox-row {
        display: inline-flex;
        align-items: center;
        gap: 9px;
        font-size: 12.5px;
        font-weight: 500;
        color: var(--tohfa-ink, #1d2420);
        cursor: pointer;
      }

      .checkbox-row input[type='checkbox'] {
        width: 16px;
        height: 16px;
        accent-color: var(--tohfa-amber, #e48932);
        cursor: pointer;
      }

      /* Right Sidebar Card (Account Setup) */
      .setup-sidebar-card {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 14px;
        padding: 18px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .setup-title-row {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 14px;
        font-weight: 700;
        color: var(--tohfa-brown, #8a4e15);
      }

      .setup-title-row .material-symbols-outlined {
        font-size: 18px;
      }

      .setup-progress-meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 12px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        margin-bottom: 6px;
      }

      .setup-progress-track {
        height: 6px;
        border-radius: 999px;
        background: #ede9dd;
        overflow: hidden;
      }

      .setup-progress-fill {
        height: 100%;
        background: var(--tohfa-amber, #e48932);
        border-radius: 999px;
        transition: width 0.22s ease;
      }

      .setup-status-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 12px;
        font-weight: 500;
        color: var(--tohfa-ink, #1d2420);
      }

      .setup-status-label {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      .setup-status-label .material-symbols-outlined {
        font-size: 16px;
        color: var(--tohfa-amber, #e48932);
      }

      .draft-pill {
        background: #fdf3dc;
        color: #b46d0e;
        padding: 3px 9px;
        border-radius: 6px;
        font-size: 11px;
        font-weight: 600;
      }

      .mint-info-box {
        background: #edf9f3;
        border: 1px solid #ccebd9;
        border-radius: 9px;
        padding: 11px 12px;
        display: flex;
        align-items: flex-start;
        gap: 8px;
        font-size: 11.5px;
        line-height: 1.45;
        color: #166541;
      }

      .mint-info-box .material-symbols-outlined {
        font-size: 16px;
        flex-shrink: 0;
        margin-top: 1px;
      }

      /* Wizard Footer Buttons Row */
      .wizard-footer-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
        padding-top: 4px;
      }

      .wizard-footer-right {
        display: flex;
        align-items: center;
        gap: 10px;
        margin-left: auto;
        flex-wrap: wrap;
      }

      /* Radio Pills, Banners, Compensation Card & Permission Matrix (Steps 4-6) */
      .radio-group-row {
        display: flex;
        align-items: center;
        gap: 18px;
        min-height: 40px;
        flex-wrap: wrap;
      }

      .radio-option {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        font-size: 13px;
        font-weight: 500;
        color: var(--tohfa-ink, #1d2420);
        cursor: pointer;
      }

      .radio-option input[type='radio'] {
        width: 16px;
        height: 16px;
        accent-color: var(--tohfa-amber, #e48932);
        cursor: pointer;
      }

      .blue-info-banner {
        background: #eaf3fb;
        border: 1px solid #cce2f5;
        border-radius: 10px;
        padding: 12px 15px;
        display: flex;
        align-items: flex-start;
        gap: 10px;
        color: #1f5587;
        font-size: 12px;
        line-height: 1.45;
      }

      .blue-info-banner .material-symbols-outlined {
        font-size: 17px;
        color: #2c71af;
        flex-shrink: 0;
        margin-top: 1px;
      }

      .blue-info-title {
        font-weight: 700;
        margin-bottom: 2px;
      }

      .status-select-pill {
        position: relative;
        display: flex;
        align-items: center;
      }

      .status-select-badge-overlay {
        position: absolute;
        left: 10px;
        pointer-events: none;
        padding: 3px 9px;
        border-radius: 6px;
        font-size: 11.5px;
        font-weight: 600;
      }

      .comp-subcard {
        background: #faf8f2;
        border: 1px solid #ece7da;
        border-radius: 12px;
        padding: 16px 18px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .comp-head-row {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 13.5px;
        font-weight: 700;
        color: var(--tohfa-brown, #8a4e15);
      }

      .comp-head-row .material-symbols-outlined {
        font-size: 18px;
        color: var(--tohfa-amber, #e48932);
      }

      .comp-grid-4 {
        display: grid;
        grid-template-columns: 1.1fr 1fr 1fr 1fr;
        gap: 14px;
        align-items: end;
      }

      @media (max-width: 900px) {
        .comp-grid-4 {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }

      .currency-prefix-wrap {
        position: relative;
        display: flex;
        align-items: center;
      }

      .currency-symbol {
        position: absolute;
        left: 11px;
        font-size: 13px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        pointer-events: none;
      }

      .form-input.with-currency {
        padding-left: 26px;
        font-weight: 600;
      }

      .comp-gross-strip {
        background: #f8ebda;
        border: 1px solid #f2d5b2;
        border-radius: 9px;
        padding: 11px 16px;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .comp-gross-label {
        font-size: 13px;
        font-weight: 700;
        color: var(--tohfa-brown-deep, #5c3410);
      }

      .comp-gross-val {
        font-size: 15px;
        font-weight: 700;
        color: var(--tohfa-amber, #e48932);
        font-variant-numeric: tabular-nums;
      }

      .role-desc-box {
        background: #fdf6ec;
        border: 1px solid #f3dfc4;
        border-radius: 10px;
        padding: 12px 15px;
        font-size: 12.5px;
        line-height: 1.45;
        color: var(--tohfa-brown-deep, #5c3410);
      }

      .scope-row-3 {
        display: grid;
        grid-template-columns: 1fr 1fr auto;
        gap: 14px;
        align-items: end;
      }

      @media (max-width: 820px) {
        .scope-row-3 {
          grid-template-columns: 1fr;
        }
      }

      .perm-header-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
        padding-top: 4px;
      }

      .perm-title-wrap {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        font-size: 13.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .perm-title-wrap .material-symbols-outlined {
        font-size: 17px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .perm-toolbar-actions {
        display: inline-flex;
        align-items: center;
        gap: 16px;
      }

      .perm-matrix-card {
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 11px;
        overflow: hidden;
      }

      .perm-table {
        width: 100%;
        border-collapse: collapse;
      }

      .perm-table thead th {
        background: #faf3eb;
        color: #7c4d19;
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        padding: 11px 14px;
        text-align: center;
        border-bottom: 1px solid #ebe3d5;
      }

      .perm-table thead th:first-child {
        text-align: left;
      }

      .perm-th-inline {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
      }

      .perm-th-inline .material-symbols-outlined {
        font-size: 14px;
      }

      .perm-table tbody td {
        padding: 11px 14px;
        border-bottom: 1px solid #f2efe7;
        text-align: center;
        vertical-align: middle;
        font-size: 12.5px;
      }

      .perm-table tbody td:first-child {
        text-align: left;
      }

      .perm-table tbody tr:last-child td {
        border-bottom: none;
      }

      .perm-module-cell {
        display: inline-flex;
        align-items: center;
        gap: 9px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
      }

      .perm-module-cell .material-symbols-outlined {
        font-size: 17px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .perm-checkbox {
        width: 17px;
        height: 17px;
        accent-color: var(--tohfa-amber, #e48932);
        cursor: pointer;
      }

      .perm-dash {
        color: var(--tohfa-muted, #9aa294);
        font-weight: 600;
      }

      .summary-kv-list {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding-top: 2px;
      }

      .summary-kv-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        font-size: 12px;
      }

      .summary-kv-key {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .summary-kv-key .material-symbols-outlined {
        font-size: 15px;
        color: var(--tohfa-muted, #9aa294);
      }

      .summary-kv-value {
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        text-align: right;
      }

      .summary-role-badge {
        background: #fdf0df;
        color: #8a4e15;
        border: 1px solid #f4d4ae;
        border-radius: 6px;
        padding: 3px 9px;
        font-size: 11px;
        font-weight: 600;
      }

      /* Step 7 Emergency Contact & Step 8 Documents Upload */
      .emergency-card {
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 12px;
        overflow: hidden;
        background: #ffffff;
      }

      .emergency-card-head {
        background: #faf3eb;
        border-bottom: 1px solid #ede5d8;
        padding: 11px 16px;
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 13px;
        font-weight: 700;
        color: var(--tohfa-brown, #8a4e15);
      }

      .emergency-card-head .material-symbols-outlined {
        font-size: 17px;
      }

      .emergency-card-body {
        padding: 16px;
      }

      .docs-section-title {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 13.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        margin-top: 4px;
      }

      .docs-section-title .material-symbols-outlined {
        font-size: 17px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .docs-list {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .doc-row-card {
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 11px;
        padding: 12px 16px;
        background: #ffffff;
        display: grid;
        grid-template-columns: minmax(210px, 1fr) minmax(260px, 1.05fr);
        align-items: center;
        gap: 16px;
      }

      @media (max-width: 780px) {
        .doc-row-card {
          grid-template-columns: 1fr;
        }
      }

      .doc-row-info {
        display: flex;
        align-items: center;
        gap: 11px;
        min-width: 0;
      }

      .doc-row-info .material-symbols-outlined {
        font-size: 19px;
        color: var(--tohfa-amber, #e48932);
        flex-shrink: 0;
      }

      .doc-row-title {
        font-size: 13px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .doc-row-sub {
        font-size: 11px;
        color: var(--tohfa-slate, #5c6b63);
        margin-top: 2px;
      }

      /* Today's Attendance Pastel KPIs, Staff Details & Attendance Correction */
      .att-loc-pill {
        background: #fdf2e4;
        border: 1px solid #f2d5b2;
        color: var(--tohfa-brown-deep, #5c3410);
        border-radius: 9px;
        height: 38px;
        padding: 0 32px 0 34px;
        font-family: inherit;
        font-size: 12.5px;
        font-weight: 600;
        appearance: none;
        -webkit-appearance: none;
        cursor: pointer;
        outline: none;
      }

      .att-pastel-grid {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 14px;
      }

      @media (max-width: 900px) {
        .att-pastel-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }

      .att-pastel-card {
        border-radius: 12px;
        padding: 16px 20px;
        display: flex;
        align-items: center;
        gap: 14px;
        cursor: pointer;
        border: 1px solid transparent;
        transition: transform 0.14s ease, box-shadow 0.14s ease;
      }

      .att-pastel-card:hover {
        transform: translateY(-1px);
        box-shadow: 0 4px 12px rgba(29, 36, 32, 0.06);
      }

      .att-card-mint {
        background: #e5f5ec;
        border-color: #c8ead7;
        color: #16794c;
      }

      .att-card-red {
        background: #fbe8e8;
        border-color: #f6cccc;
        color: #b91c1c;
      }

      .att-card-amber {
        background: #fdf4dc;
        border-color: #f4dfac;
        color: #c98a02;
      }

      .att-card-blue {
        background: #e2effb;
        border-color: #c4dff7;
        color: #2063a6;
      }

      .att-pastel-icon {
        font-size: 22px;
        opacity: 0.85;
      }

      .att-pastel-label {
        font-size: 12px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
      }

      .att-pastel-val {
        font-size: 24px;
        font-weight: 700;
        line-height: 1.15;
        margin-top: 2px;
        font-variant-numeric: tabular-nums;
      }

      .emp-cell-sub {
        font-size: 11px;
        color: var(--tohfa-slate, #5c6b63);
        margin-top: 1px;
      }

      .time-cell {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 12.5px;
        font-variant-numeric: tabular-nums;
        color: var(--tohfa-ink, #1d2420);
      }

      .time-cell .material-symbols-outlined {
        font-size: 14px;
        color: var(--tohfa-muted, #9aa294);
      }

      /* Staff Details Layout */
      .detail-grid-main {
        display: grid;
        grid-template-columns: minmax(0, 1.75fr) minmax(270px, 1fr);
        gap: 16px;
        align-items: start;
      }

      .detail-col-stack {
        display: flex;
        flex-direction: column;
        gap: 16px;
      }

      @media (max-width: 960px) {
        .detail-grid-main {
          grid-template-columns: 1fr;
        }
      }

      .detail-hero-card {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 14px;
        padding: 18px 20px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .detail-hero-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 14px;
        flex-wrap: wrap;
      }

      .detail-hero-person {
        display: flex;
        align-items: center;
        gap: 14px;
      }

      .detail-avatar-lg {
        width: 48px;
        height: 48px;
        border-radius: 50%;
        background: #f9ede0;
        color: var(--tohfa-amber, #e48932);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .detail-avatar-lg .material-symbols-outlined {
        font-size: 24px;
      }

      .detail-name-row {
        display: flex;
        align-items: center;
        gap: 9px;
      }

      .detail-person-name {
        margin: 0;
        font-size: 16.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .detail-role-sub {
        margin: 2px 0 0;
        font-size: 12.5px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .detail-hero-controls {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .detail-meta-strip {
        border-top: 1px solid #f0ede3;
        padding-top: 12px;
        display: flex;
        align-items: center;
        gap: 20px;
        flex-wrap: wrap;
        font-size: 12px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .detail-meta-strip strong {
        color: var(--tohfa-ink, #1d2420);
      }

      .detail-kv-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 16px 24px;
      }

      @media (max-width: 640px) {
        .detail-kv-grid {
          grid-template-columns: 1fr;
        }
      }

      .att-summary-tiles {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 12px;
      }

      @media (max-width: 680px) {
        .att-summary-tiles {
          grid-template-columns: 1fr;
        }
      }

      .att-tile {
        border-radius: 10px;
        padding: 13px 16px;
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .att-tile-present {
        background: #e6f6ed;
      }

      .att-tile-absent {
        background: #fdf4e7;
      }

      .att-tile-leave {
        background: #fdf6e0;
      }

      .att-tile-label {
        font-size: 11px;
        font-weight: 600;
        color: var(--tohfa-slate, #5c6b63);
      }

      .att-tile-val {
        font-size: 16px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        margin-top: 1px;
      }

      .chip-tags {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }

      .chip-tag {
        background: #f5f3ec;
        border: 1px solid #e7e2d4;
        color: var(--tohfa-ink, #1d2420);
        border-radius: 7px;
        padding: 6px 12px;
        font-size: 12px;
        font-weight: 600;
      }

      .timeline-list {
        display: flex;
        flex-direction: column;
        gap: 11px;
      }

      .timeline-item {
        display: flex;
        align-items: center;
        gap: 10px;
        font-size: 12.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
      }

      .timeline-dot {
        width: 9px;
        height: 9px;
        border-radius: 50%;
        background: #16794c;
        flex-shrink: 0;
      }

      .detail-danger-actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
      }

      .btn-danger-solid {
        background: #dc4a46;
        color: #ffffff;
        border: 1px solid #dc4a46;
        border-radius: 9px;
        padding: 10px 14px;
        font-family: inherit;
        font-size: 12.5px;
        font-weight: 600;
        cursor: pointer;
        text-align: center;
      }

      .btn-danger-solid:hover {
        background: #c13935;
      }

      .btn-danger-outline {
        background: #ffffff;
        color: #dc4a46;
        border: 1px solid #e8b3b1;
        border-radius: 9px;
        padding: 10px 14px;
        font-family: inherit;
        font-size: 12.5px;
        font-weight: 600;
        cursor: pointer;
        text-align: center;
      }

      .btn-danger-outline:hover {
        background: #fdecec;
      }

      /* Attendance Correction Layout */
      .corr-grid-main {
        display: grid;
        grid-template-columns: minmax(260px, 0.9fr) minmax(0, 1.75fr);
        gap: 16px;
        align-items: start;
      }

      @media (max-width: 940px) {
        .corr-grid-main {
          grid-template-columns: 1fr;
        }
      }

      .corr-record-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 9px 0;
        border-bottom: 1px solid #f2efe7;
        font-size: 12.5px;
      }

      .corr-record-row:last-child {
        border-bottom: none;
      }

      /* Success Modal */
      .success-modal-card {
        width: 100%;
        max-width: 520px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 16px;
        padding: 24px 26px 26px;
        box-shadow: 0 18px 44px rgba(29, 36, 32, 0.24);
        position: relative;
        text-align: center;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 14px;
      }

      .success-close-abs {
        position: absolute;
        right: 16px;
        top: 16px;
      }

      .success-circle-badge {
        width: 50px;
        height: 50px;
        border-radius: 50%;
        background: #e6f6ed;
        color: #16794c;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      .success-circle-badge .material-symbols-outlined {
        font-size: 26px;
      }

      .success-title {
        margin: 0;
        font-size: 18px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .success-sub {
        margin: -6px 0 0;
        font-size: 12.5px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .success-summary-box {
        width: 100%;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 11px;
        padding: 14px 16px;
        display: grid;
        grid-template-columns: 38px 1fr 1.2fr 1fr;
        gap: 10px;
        align-items: center;
        text-align: left;
        box-sizing: border-box;
      }

      .success-actions-row {
        width: 100%;
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
        margin-top: 4px;
      }

      /* Attendance History Filters & Review Correction Modal */
      .hist-filter-card {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 14px;
        padding: 16px 18px;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .hist-date-row {
        display: grid;
        grid-template-columns: 1fr 1fr auto;
        gap: 14px;
        align-items: end;
      }

      @media (max-width: 960px) {
        .hist-date-row {
          grid-template-columns: 1fr;
        }
      }

      .hist-preset-group {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }

      .preset-btn {
        background: #ffffff;
        color: var(--tohfa-ink, #1d2420);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 8px;
        padding: 8px 14px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }

      .preset-btn:hover {
        background: #faf7f0;
      }

      .preset-btn.active {
        background: #fdf2e4;
        border-color: var(--tohfa-amber, #e48932);
        color: var(--tohfa-brown-deep, #5c3410);
      }

      .att-pastel-grid-3 {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 14px;
      }

      @media (max-width: 820px) {
        .att-pastel-grid-3 {
          grid-template-columns: 1fr;
        }
      }

      .hist-group-strip {
        display: flex;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;
      }

      .group-seg-btn {
        background: #ffffff;
        color: var(--tohfa-ink, #1d2420);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        padding: 8px 14px;
        font-family: inherit;
        font-size: 12.5px;
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        gap: 7px;
        cursor: pointer;
      }

      .group-seg-btn.active {
        background: #fdf2e4;
        border-color: #e48932;
        color: var(--tohfa-brown-deep, #5c3410);
      }

      .group-seg-btn .material-symbols-outlined {
        font-size: 16px;
      }

      .hist-adv-grid {
        display: grid;
        grid-template-columns: 1.2fr 1.1fr 0.9fr 1.45fr 1fr auto;
        gap: 12px;
        align-items: end;
      }

      @media (max-width: 1240px) {
        .hist-adv-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }

      .status-tab-group {
        display: flex;
        align-items: center;
        gap: 6px;
        height: 40px;
      }

      .status-tab-pill {
        background: #ffffff;
        color: var(--tohfa-ink, #1d2420);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 7px;
        padding: 7px 11px;
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
        white-space: nowrap;
      }

      .status-tab-pill.active {
        background: var(--tohfa-amber, #e48932);
        border-color: var(--tohfa-amber, #e48932);
        color: #ffffff;
      }

      .staff-id-badge {
        display: inline-flex;
        align-items: center;
        padding: 3px 9px;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 6px;
        background: #faf9f5;
        font-size: 11.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        font-variant-numeric: tabular-nums;
      }

      .view-pill-btn {
        background: #ffffff;
        color: var(--tohfa-ink, #1d2420);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 7px;
        padding: 5px 11px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        cursor: pointer;
      }

      .view-pill-btn:hover {
        background: #fdf6ec;
        border-color: var(--tohfa-amber, #e48932);
        color: var(--tohfa-brown, #8a4e15);
      }

      .view-pill-btn .material-symbols-outlined {
        font-size: 15px;
      }

      .review-modal-list {
        width: 100%;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 12px;
        padding: 4px 16px;
        background: #ffffff;
        box-sizing: border-box;
      }

      .review-modal-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 0;
        border-bottom: 1px solid #f2efe7;
        font-size: 12.5px;
      }

      .review-modal-row:last-child {
        border-bottom: none;
      }

      .perm-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
      }

      @media (max-width: 680px) {
        .perm-grid {
          grid-template-columns: 1fr;
        }
      }

      .perm-item {
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        padding: 10px 12px;
        background: #fcfbf8;
        display: flex;
        align-items: center;
        gap: 9px;
        font-size: 12.5px;
        font-weight: 500;
        cursor: pointer;
      }

      .review-summary-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 12px;
        background: #faf8f2;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        padding: 14px;
      }

      @media (max-width: 780px) {
        .review-summary-grid {
          grid-template-columns: 1fr;
        }
      }

      .review-kv-label {
        font-size: 11px;
        color: var(--tohfa-slate, #5c6b63);
        font-weight: 500;
      }

      .review-kv-val {
        font-size: 13px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        margin-top: 2px;
      }

      /* Staff Profile Modal */
      .modal-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(29, 36, 32, 0.45);
        z-index: 60;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
      }

      .modal-card {
        width: 100%;
        max-width: 620px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 16px;
        box-shadow: 0 18px 40px rgba(29, 36, 32, 0.2);
        overflow: hidden;
      }

      .modal-head {
        background: #faf3eb;
        border-bottom: 1px solid #ebe5d8;
        padding: 16px 20px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }

      .modal-title {
        margin: 0;
        font-size: 15px;
        font-weight: 700;
        color: var(--tohfa-brown-deep, #5c3410);
      }

      .modal-close-btn {
        background: #ffffff;
        color: var(--tohfa-slate, #5c6b63);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        width: 30px;
        height: 30px;
        border-radius: 8px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }

      .modal-close-btn:hover {
        background: #fdecec;
        color: #b91c1c;
        border-color: #f6c8c8;
      }

      .modal-body {
        padding: 20px;
        display: flex;
        flex-direction: column;
        gap: 16px;
      }

      .profile-detail-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px;
      }

      .profile-field-box {
        background: #faf8f2;
        border: 1px solid #ede9dd;
        border-radius: 9px;
        padding: 10px 12px;
      }

      .modal-foot {
        padding: 14px 20px;
        border-top: 1px solid #f0ede3;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 10px;
        background: #fcfbf8;
      }

      /* Today Attendance Segmented Toggle */
      .att-toggle-group {
        display: inline-flex;
        gap: 5px;
      }

      .att-seg-btn {
        background: #ffffff;
        color: var(--tohfa-slate, #5c6b63);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 7px;
        padding: 4px 9px;
        font-family: inherit;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
      }

      .att-seg-btn.active-present {
        background: #e6f6ed;
        color: #16794c;
        border-color: #b9e5cb;
      }

      .att-seg-btn.active-absent {
        background: #fdecec;
        color: #b91c1c;
        border-color: #f6c7c7;
      }

      .att-seg-btn.active-leave {
        background: #fdf3dc;
        color: #b46d0e;
        border-color: #f2da9e;
      }

      .toast-banner {
        position: fixed;
        bottom: 24px;
        right: 24px;
        z-index: 80;
        background: #1d2420;
        color: #ffffff;
        padding: 11px 16px;
        border-radius: 10px;
        font-size: 12.5px;
        font-weight: 500;
        display: inline-flex;
        align-items: center;
        gap: 8px;
        box-shadow: 0 10px 24px rgba(0, 0, 0, 0.22);
      }

      .toast-banner .material-symbols-outlined {
        font-size: 18px;
        color: #4ade80;
      }
    `,
  ],
  template: `
    <div class="wf-page">
      <!-- =============================================================== -->
      <!-- VIEW 1: WORKFORCE & STAFF DASHBOARD                             -->
      <!-- =============================================================== -->
      <ng-container *ngIf="activeView() === 'dashboard'">
        <div class="wf-header">
          <div class="wf-header-left">
            <span class="wf-icon-badge">
              <span class="material-symbols-outlined" aria-hidden="true">badge</span>
            </span>
            <div>
              <h1 class="wf-title">Workforce &amp; Staff</h1>
            </div>
          </div>
        </div>

        <!-- 6 KPI Cards -->
        <div class="kpi-grid-6">
          <tohfa-kpi-card
            label="ADMIN STAFF"
            [value]="adminCount()"
            icon="manage_accounts"
            tone="amber"
            [clickable]="true"
            (cardClick)="openStaffWithRole('Admin')"
          />
          <tohfa-kpi-card
            label="WAREHOUSE STAFF"
            [value]="warehouseCount()"
            [subLabel]="warehouseActiveCount() + ' active'"
            icon="warehouse"
            tone="ok"
            [clickable]="true"
            (cardClick)="openStaffWithRole('Warehouse Staff')"
          />
          <tohfa-kpi-card
            label="ACTIVE DRIVERS"
            [value]="driverActiveCount() + ' of ' + driverCount()"
            icon="local_shipping"
            tone="info"
            [clickable]="true"
            (cardClick)="openStaffWithRole('Driver')"
          />
          <tohfa-kpi-card
            label="TODAY'S ATTENDANCE"
            [value]="presentCount() + ' of ' + trackedAttendanceTotal()"
            icon="event_available"
            tone="ok"
            [clickable]="true"
            (cardClick)="navigateView('today_attendance')"
          />
          <tohfa-kpi-card
            label="PENDING CORRECTIONS"
            value="Not configured"
            icon="pending_actions"
            tone="neutral"
            [clickable]="true"
            (cardClick)="navigateView('attendance_history')"
          />
          <tohfa-kpi-card
            label="NEEDS ATTENTION"
            [value]="pendingActivationCount() + ' pending activation'"
            icon="warning"
            tone="warn"
            [clickable]="true"
            (cardClick)="openStaffWithStatus('Pending')"
          />
        </div>

        <!-- Middle 2-Column Distribution Charts -->
        <div class="dist-grid">
          <tohfa-section-card title="Role distribution" icon="donut_large" headerTone="peach">
            <div class="bar-list">
              <div class="bar-row" (click)="openStaffWithRole('Warehouse Staff')">
                <span class="bar-label">Warehouse staff</span>
                <div class="bar-track">
                  <div class="bar-fill-amber" [style.width.%]="barPercent(warehouseCount(), maxRoleCount())"></div>
                </div>
                <span class="bar-count">{{ warehouseCount() }}</span>
              </div>
              <div class="bar-row" (click)="openStaffWithRole('Driver')">
                <span class="bar-label">Drivers</span>
                <div class="bar-track">
                  <div class="bar-fill-amber" [style.width.%]="barPercent(driverCount(), maxRoleCount())"></div>
                </div>
                <span class="bar-count">{{ driverCount() }}</span>
              </div>
              <div class="bar-row" (click)="openStaffWithRole('Admin')">
                <span class="bar-label">Admin accounts</span>
                <div class="bar-track">
                  <div class="bar-fill-amber" [style.width.%]="barPercent(adminCount(), maxRoleCount())"></div>
                </div>
                <span class="bar-count">{{ adminCount() }}</span>
              </div>
            </div>
          </tohfa-section-card>

          <tohfa-section-card title="Today's attendance (leave not tracked)" icon="event_note" headerTone="peach">
            <div class="bar-list">
              <div class="bar-row" (click)="openStaffWithAttendance('Present')">
                <span class="bar-label">Present</span>
                <div class="bar-track">
                  <div class="bar-fill-green" [style.width.%]="barPercent(presentCount(), trackedAttendanceTotal())"></div>
                </div>
                <span class="bar-count">{{ presentCount() }}</span>
              </div>
              <div class="bar-row" (click)="openStaffWithAttendance('Absent')">
                <span class="bar-label">Absent</span>
                <div class="bar-track">
                  <div class="bar-fill-red" [style.width.%]="barPercent(absentCount(), trackedAttendanceTotal())"></div>
                </div>
                <span class="bar-count">{{ absentCount() }}</span>
              </div>
            </div>
          </tohfa-section-card>
        </div>

        <!-- Search + Filter Strip + Inline Breakdown -->
        <div class="dash-filter-strip">
          <div class="dash-search-box">
            <span class="material-symbols-outlined dash-search-icon" aria-hidden="true">search</span>
            <input
              type="text"
              class="dash-search-input"
              placeholder="Search..."
              [ngModel]="dashSearch()"
              (ngModelChange)="dashSearch.set($event)"
            />
          </div>
          <button
            type="button"
            class="icon-filter-btn"
            [class.active]="dashFiltersOpen()"
            title="Filter directory"
            (click)="dashFiltersOpen.set(!dashFiltersOpen())"
          >
            <span class="material-symbols-outlined" aria-hidden="true">tune</span>
          </button>
          <span class="role-summary-inline">
            {{ adminCount() }} admin · {{ warehouseCount() }} warehouse staff · {{ driverCount() }} drivers
          </span>
        </div>

        <div class="quick-chip-row" *ngIf="dashFiltersOpen()">
          <button
            type="button"
            class="chip-btn"
            [class.active]="dashRoleChip() === 'all'"
            (click)="dashRoleChip.set('all')"
          >
            All Staff ({{ staffList().length }})
          </button>
          <button
            type="button"
            class="chip-btn"
            [class.active]="dashRoleChip() === 'admin'"
            (click)="dashRoleChip.set('admin')"
          >
            Admin ({{ adminCount() }})
          </button>
          <button
            type="button"
            class="chip-btn"
            [class.active]="dashRoleChip() === 'warehouse'"
            (click)="dashRoleChip.set('warehouse')"
          >
            Warehouse ({{ warehouseCount() }})
          </button>
          <button
            type="button"
            class="chip-btn"
            [class.active]="dashRoleChip() === 'driver'"
            (click)="dashRoleChip.set('driver')"
          >
            Drivers ({{ driverCount() }})
          </button>
        </div>

        <!-- Directory Table Card -->
        <tohfa-section-card
          title="Directory"
          headerTone="white"
          actionLabel="View all"
          [noPadding]="true"
          (actionClick)="navigateView('staff_list')"
        >
          <div class="table-scroll">
            <table class="wf-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>STAFF ID &amp; NAME</th>
                  <th>ROLE / ASSIGNMENT</th>
                  <th>MOBILE</th>
                  <th>TODAY'S ATTENDANCE</th>
                  <th>STATUS</th>
                  <th>ACTION</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let row of dashboardDirectoryRows(); let idx = index">
                  <td>{{ idx + 1 }}</td>
                  <td>
                    <span class="staff-id-text">{{ row.id }}</span>
                    <span> · </span>
                    <span class="staff-name-strong">{{ row.name }}</span>
                  </td>
                  <td>
                    <span *ngIf="row.id === 'STF-0004'; else roleLocTpl">
                      <span class="staff-name-strong">Warehouse staff</span> · Main Warehouse, Ooty
                    </span>
                    <ng-template #roleLocTpl>
                      <span class="staff-name-strong">{{ row.roleTitle }}</span> · {{ row.warehouse }}
                    </ng-template>
                  </td>
                  <td>
                    <span class="mobile-inline">
                      <span class="material-symbols-outlined" aria-hidden="true">call</span>
                      {{ row.maskedMobile }}
                    </span>
                  </td>
                  <td>
                    <span *ngIf="row.status === 'Pending'; else presentDotTpl">—</span>
                    <ng-template #presentDotTpl>
                      <span
                        class="att-dot-static"
                        [class.present]="row.attendance === 'Present'"
                        [class.absent]="row.attendance === 'Absent'"
                        [class.leave]="row.attendance === 'On Leave'"
                      >
                        ● {{ row.attendance }}
                      </span>
                    </ng-template>
                  </td>
                  <td>
                    <span
                      class="status-pill"
                      [class.status-active]="row.status === 'Active'"
                      [class.status-pending]="row.status === 'Pending'"
                      [class.status-inactive]="row.status === 'Inactive'"
                    >
                      {{ row.status === 'Pending' ? 'Pending activation' : row.status }}
                    </span>
                  </td>
                  <td>
                    <div class="row-actions">
                      <button
                        type="button"
                        class="eye-action-btn"
                        title="View staff profile"
                        (click)="openStaffProfile(row)"
                      >
                        <span class="material-symbols-outlined" aria-hidden="true">visibility</span>
                      </button>
                      <button
                        type="button"
                        class="kebab-btn"
                        title="More options"
                        (click)="toggleRowMenu(row.id, $event)"
                      >
                        <span class="material-symbols-outlined" aria-hidden="true">more_vert</span>
                      </button>
                      <div class="row-menu-popover" *ngIf="openMenuStaffId() === row.id">
                        <button type="button" class="row-menu-item" (click)="openStaffProfile(row)">
                          <span class="material-symbols-outlined" aria-hidden="true">person</span>
                          View Profile
                        </button>
                        <button
                          type="button"
                          class="row-menu-item"
                          *ngIf="row.status !== 'Active'"
                          (click)="activateStaff(row)"
                        >
                          <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
                          Activate Account
                        </button>
                        <button type="button" class="row-menu-item" (click)="updateAttendance(row, 'Present')">
                          <span class="material-symbols-outlined" aria-hidden="true">event_available</span>
                          Mark Present
                        </button>
                      </div>
                    </div>
                  </td>
                </tr>
                <tr *ngIf="dashboardDirectoryRows().length === 0">
                  <td colspan="7" style="text-align: center; padding: 26px; color: #5c6b63;">
                    No staff members match your current search.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </tohfa-section-card>

        <!-- Quick Actions -->
        <tohfa-section-card title="Quick Actions" headerTone="white">
          <div class="qa-grid-3">
            <tohfa-action-card
              label="Staff List"
              icon="person"
              layout="stacked"
              (actionClick)="navigateView('staff_list')"
            />
            <tohfa-action-card
              label="Today Attendance"
              icon="assignment_turned_in"
              layout="stacked"
              (actionClick)="navigateView('today_attendance')"
            />
            <tohfa-action-card
              label="Attendance History"
              icon="history"
              layout="stacked"
              (actionClick)="navigateView('attendance_history')"
            />
          </div>
        </tohfa-section-card>
      </ng-container>

      <!-- =============================================================== -->
      <!-- VIEW 2: STAFF LIST                                              -->
      <!-- =============================================================== -->
      <ng-container *ngIf="activeView() === 'staff_list'">
        <div class="wf-header">
          <div class="wf-header-left">
            <span class="wf-icon-badge">
              <span class="material-symbols-outlined" aria-hidden="true">groups</span>
            </span>
            <div>
              <h1 class="wf-title">{{ listRoleFilter() === 'Admin' ? 'Admin Staff' : 'Staff list' }}</h1>
              <p class="wf-subtitle">
                {{
                  listRoleFilter() === 'Admin'
                    ? 'Showing all admin staff accounts and roles across TOHFA.'
                    : 'Manage all admin, warehouse, and driver staff accounts, roles, and attendance.'
                }}
              </p>
            </div>
          </div>
          <div class="wf-header-actions">
            <button
              type="button"
              class="btn-outline"
              *ngIf="fromDashboard()"
              (click)="backToDashboard()"
            >
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
              Back to Dashboard
            </button>
            <button
              type="button"
              class="btn-outline"
              *ngIf="listRoleFilter() === 'Admin'"
              (click)="navigateView('staff_list')"
            >
              <span class="material-symbols-outlined" aria-hidden="true">filter_list_off</span>
              Show All Staff
            </button>
            <button type="button" class="btn-primary" (click)="openCreateWizard()">
              <span class="material-symbols-outlined" aria-hidden="true">person_add</span>
              Create Account
            </button>
          </div>
        </div>

        <!-- 5-Control Filter Bar -->
        <div class="staff-filter-bar">
          <div class="dash-search-box">
            <span class="material-symbols-outlined dash-search-icon" aria-hidden="true">search</span>
            <input
              type="text"
              class="dash-search-input"
              placeholder="Search by staff name, ID or mobile..."
              [ngModel]="listSearch()"
              (ngModelChange)="onListFilterChange('search', $event)"
            />
          </div>

          <div class="select-box">
            <span class="material-symbols-outlined select-prefix-icon" aria-hidden="true">work_outline</span>
            <select
              class="filter-select"
              [ngModel]="listRoleFilter()"
              (ngModelChange)="onListFilterChange('role', $event)"
            >
              <option value="all">All Roles</option>
              <option value="Admin">Admin Roles</option>
              <option value="Warehouse Staff">Warehouse Staff</option>
              <option value="Inventory Staff">Inventory Staff</option>
              <option value="Driver">Driver</option>
            </select>
            <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
          </div>

          <div class="select-box">
            <span class="material-symbols-outlined select-prefix-icon" aria-hidden="true">location_on</span>
            <select
              class="filter-select"
              [ngModel]="listLocationFilter()"
              (ngModelChange)="onListFilterChange('location', $event)"
            >
              <option value="all">All Locations</option>
              <option value="Ooty Warehouse">Ooty Warehouse</option>
              <option value="Coonoor Warehouse">Coonoor Warehouse</option>
              <option value="Kotagiri Warehouse">Kotagiri Warehouse</option>
              <option value="Head Office">Head Office</option>
            </select>
            <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
          </div>

          <div class="select-box">
            <span class="material-symbols-outlined select-prefix-icon" aria-hidden="true">verified_user</span>
            <select
              class="filter-select"
              [ngModel]="listStatusFilter()"
              (ngModelChange)="onListFilterChange('status', $event)"
            >
              <option value="all">All Status</option>
              <option value="Active">Active</option>
              <option value="Pending">Pending</option>
              <option value="Inactive">Inactive</option>
            </select>
            <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
          </div>

          <div class="select-box">
            <span class="material-symbols-outlined select-prefix-icon" aria-hidden="true">calendar_today</span>
            <select
              class="filter-select"
              [ngModel]="listAttendanceFilter()"
              (ngModelChange)="onListFilterChange('attendance', $event)"
            >
              <option value="all">All Attendance</option>
              <option value="Present">Present</option>
              <option value="Absent">Absent</option>
              <option value="On Leave">On Leave</option>
              <option value="Not Marked">Not Marked</option>
            </select>
            <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
          </div>
        </div>

        <!-- Staff Table + Pagination -->
        <div class="table-card">
          <div class="table-scroll">
            <table class="wf-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>STAFF ID</th>
                  <th>STAFF NAME</th>
                  <th>ROLE</th>
                  <th>WAREHOUSE / LOCATION</th>
                  <th>MOBILE</th>
                  <th>ACCOUNT STATUS</th>
                  <th>TODAY'S ATTENDANCE</th>
                  <th>ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let row of paginatedStaff(); let idx = index">
                  <td>{{ (currentPage() - 1) * pageSize + idx + 1 }}</td>
                  <td><span class="staff-id-text">{{ row.id }}</span></td>
                  <td>
                    <div class="staff-name-cell">
                      <span class="staff-avatar-chip">
                        <span class="material-symbols-outlined" aria-hidden="true">person</span>
                      </span>
                      <span class="staff-name-strong">{{ row.name }}</span>
                    </div>
                  </td>
                  <td>{{ row.roleTitle }}</td>
                  <td>{{ row.warehouse }}</td>
                  <td>{{ row.mobile }}</td>
                  <td>
                    <span
                      class="status-pill"
                      [class.status-active]="row.status === 'Active'"
                      [class.status-pending]="row.status === 'Pending'"
                      [class.status-inactive]="row.status === 'Inactive'"
                    >
                      {{ row.status }}
                    </span>
                  </td>
                  <td>
                    <div class="att-pill-wrap">
                      <select
                        class="att-select"
                        [ngClass]="attendanceClass(row.attendance)"
                        [ngModel]="row.attendance"
                        (ngModelChange)="updateAttendance(row, $event)"
                      >
                        <option value="Present">● Present</option>
                        <option value="Absent">● Absent</option>
                        <option value="On Leave">● On Leave</option>
                        <option value="Not Marked">● Not Marked</option>
                      </select>
                      <span class="material-symbols-outlined att-chevron" aria-hidden="true">expand_more</span>
                    </div>
                  </td>
                  <td>
                    <div class="row-actions">
                      <button
                        type="button"
                        class="eye-action-btn"
                        title="View staff profile"
                        (click)="openStaffProfile(row)"
                      >
                        <span class="material-symbols-outlined" aria-hidden="true">visibility</span>
                      </button>
                      <button
                        type="button"
                        class="kebab-btn"
                        title="Staff actions"
                        (click)="toggleRowMenu(row.id, $event)"
                      >
                        <span class="material-symbols-outlined" aria-hidden="true">more_vert</span>
                      </button>
                      <div class="row-menu-popover" *ngIf="openMenuStaffId() === row.id">
                        <button type="button" class="row-menu-item" (click)="openStaffProfile(row)">
                          <span class="material-symbols-outlined" aria-hidden="true">person</span>
                          View Profile
                        </button>
                        <button
                          type="button"
                          class="row-menu-item"
                          *ngIf="row.status !== 'Active'"
                          (click)="activateStaff(row)"
                        >
                          <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
                          Activate Account
                        </button>
                        <button
                          type="button"
                          class="row-menu-item"
                          *ngIf="row.status === 'Active'"
                          (click)="deactivateStaff(row)"
                        >
                          <span class="material-symbols-outlined" aria-hidden="true">block</span>
                          Mark Inactive
                        </button>
                      </div>
                    </div>
                  </td>
                </tr>
                <tr *ngIf="paginatedStaff().length === 0">
                  <td colspan="9" style="text-align: center; padding: 28px; color: #5c6b63;">
                    No staff records match your selected filters.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="table-footer">
            <span class="table-count-label">
              Showing {{ filteredStaff().length === 0 ? 0 : (currentPage() - 1) * pageSize + 1 }} -
              {{ Math.min(currentPage() * pageSize, filteredStaff().length) }} of {{ filteredStaff().length }} staff
            </span>

            <div class="pagination-row">
              <button
                type="button"
                class="page-nav-btn"
                [disabled]="currentPage() <= 1"
                (click)="goToPage(currentPage() - 1)"
              >
                &lt; Previous
              </button>
              <button
                type="button"
                class="page-num-btn"
                *ngFor="let p of pageNumbers()"
                [class.active]="p === currentPage()"
                (click)="goToPage(p)"
              >
                {{ p }}
              </button>
              <button
                type="button"
                class="page-nav-btn"
                [disabled]="currentPage() >= totalPages()"
                (click)="goToPage(currentPage() + 1)"
              >
                Next &gt;
              </button>
            </div>
          </div>
        </div>
      </ng-container>

      <!-- =============================================================== -->
      <!-- VIEW 3: CREATE STAFF ACCOUNT (8-STEP WIZARD)                    -->
      <!-- =============================================================== -->
      <ng-container *ngIf="activeView() === 'create_staff'">
        <div class="wf-header">
          <div class="wf-header-left">
            <span class="wf-icon-badge">
              <span class="material-symbols-outlined" aria-hidden="true">person_add</span>
            </span>
            <div>
              <h1 class="wf-title">Create Staff Account</h1>
              <p class="wf-subtitle">Add a new staff member and set up their account, role, and access.</p>
            </div>
          </div>
          <div class="wf-header-actions" *ngIf="fromDashboard()">
            <button type="button" class="btn-outline" (click)="backToDashboard()">
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
              Back to Dashboard
            </button>
          </div>
        </div>

        <!-- 8-Step Horizontal Stepper -->
        <div class="stepper-card">
          <div class="stepper-track">
            <button
              type="button"
              class="step-node"
              *ngFor="let s of wizardSteps"
              [class.active]="wizardStep() === s.step"
              [class.completed]="wizardStep() > s.step"
              (click)="wizardStep.set(s.step)"
            >
              <span class="step-circle">
                <span *ngIf="wizardStep() > s.step" class="material-symbols-outlined" aria-hidden="true">check</span>
                <span *ngIf="wizardStep() <= s.step">{{ s.step }}</span>
              </span>
              <span class="step-label">{{ s.label }}</span>
            </button>
          </div>
        </div>

        <!-- Form Card + Account Setup Right Sidebar -->
        <div class="wizard-layout">
          <div class="wizard-form-card">
            <div class="wizard-section-head">
              <span class="wizard-section-icon">
                <span class="material-symbols-outlined" aria-hidden="true">{{ currentStepMeta().icon }}</span>
              </span>
              <div>
                <h2 class="wizard-section-title">{{ currentStepMeta().title }}</h2>
                <p class="wizard-section-sub">{{ currentStepMeta().subtitle }}</p>
              </div>
            </div>

            <!-- STEP 1: PERSONAL DETAILS -->
            <ng-container *ngIf="wizardStep() === 1">
              <div class="form-grid-2">
                <!-- Left Column -->
                <div class="form-stack">
                  <div class="field-group">
                    <label class="field-label">Profile Photo <span class="req-star">*</span></label>
                    <div class="upload-dropzone">
                      <span class="material-symbols-outlined upload-dropzone-icon" aria-hidden="true">image</span>
                      <div class="upload-dropzone-title">
                        {{ draft.profilePhotoName || 'Upload Profile Photo' }}
                      </div>
                      <div class="upload-dropzone-hint">JPG, PNG up to 2 MB</div>
                      <label class="upload-choose-btn">
                        <span class="material-symbols-outlined" aria-hidden="true">upload</span>
                        Choose File
                        <input
                          type="file"
                          accept=".jpg,.jpeg,.png"
                          style="display: none;"
                          (change)="onFileSelected('profilePhoto', $event)"
                        />
                      </label>
                    </div>
                  </div>

                  <div class="field-group">
                    <label class="field-label">Date of Birth <span class="req-star">*</span></label>
                    <div class="input-icon-wrap">
                      <input
                        type="text"
                        class="form-input"
                        placeholder="DD MMM YYYY"
                        [(ngModel)]="draft.dob"
                      />
                      <span class="material-symbols-outlined input-right-icon" aria-hidden="true">calendar_today</span>
                    </div>
                  </div>

                  <div class="field-group">
                    <label class="field-label">Email Address <span class="req-star">*</span></label>
                    <input
                      type="email"
                      class="form-input"
                      placeholder="Enter email address"
                      [(ngModel)]="draft.email"
                    />
                  </div>

                  <div class="field-group">
                    <label class="field-label">Nationality <span class="req-star">*</span></label>
                    <div class="select-box">
                      <select class="form-select" [(ngModel)]="draft.nationality">
                        <option value="">Select nationality</option>
                        <option value="Indian">Indian</option>
                        <option value="Other">Other</option>
                      </select>
                      <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                    </div>
                  </div>

                  <div class="field-group">
                    <label class="field-label">Blood Group <span class="req-star">*</span></label>
                    <div class="select-box">
                      <select class="form-select" [(ngModel)]="draft.bloodGroup">
                        <option value="">Select blood group</option>
                        <option value="O+">O+</option>
                        <option value="O-">O-</option>
                        <option value="A+">A+</option>
                        <option value="A-">A-</option>
                        <option value="B+">B+</option>
                        <option value="B-">B-</option>
                        <option value="AB+">AB+</option>
                        <option value="AB-">AB-</option>
                      </select>
                      <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                    </div>
                  </div>
                </div>

                <!-- Right Column -->
                <div class="form-stack">
                  <div class="field-group">
                    <label class="field-label">Full Name <span class="req-star">*</span></label>
                    <input
                      type="text"
                      class="form-input"
                      placeholder="Enter full name"
                      [(ngModel)]="draft.fullName"
                    />
                  </div>

                  <div class="field-group">
                    <label class="field-label">Gender <span class="req-star">*</span></label>
                    <div class="select-box">
                      <select class="form-select" [(ngModel)]="draft.gender">
                        <option value="">Select gender</option>
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                        <option value="Other">Other</option>
                      </select>
                      <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                    </div>
                  </div>

                  <div class="field-group">
                    <label class="field-label">Mobile Number <span class="req-star">*</span></label>
                    <div class="phone-input-group">
                      <div class="select-box">
                        <select class="form-select" style="padding-left: 10px;" [(ngModel)]="draft.countryCode">
                          <option value="+91">+91</option>
                        </select>
                        <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                      </div>
                      <input
                        type="tel"
                        class="form-input"
                        placeholder="Enter mobile number"
                        [(ngModel)]="draft.mobile"
                      />
                    </div>
                  </div>

                  <div class="field-group">
                    <label class="field-label">Marital Status <span class="req-star">*</span></label>
                    <div class="select-box">
                      <select class="form-select" [(ngModel)]="draft.maritalStatus">
                        <option value="">Select marital status</option>
                        <option value="Single">Single</option>
                        <option value="Married">Married</option>
                        <option value="Other">Other</option>
                      </select>
                      <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                    </div>
                  </div>

                  <div class="field-group">
                    <label class="field-label">Preferred Language <span class="req-star">*</span></label>
                    <div class="select-box">
                      <select class="form-select" [(ngModel)]="draft.preferredLanguage">
                        <option value="">Select language</option>
                        <option value="Tamil">Tamil</option>
                        <option value="English">English</option>
                        <option value="Malayalam">Malayalam</option>
                        <option value="Kannada">Kannada</option>
                        <option value="Hindi">Hindi</option>
                      </select>
                      <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                    </div>
                  </div>
                </div>
              </div>
            </ng-container>

            <!-- STEP 2: CONTACT DETAILS -->
            <ng-container *ngIf="wizardStep() === 2">
              <div class="form-grid-2">
                <div class="form-stack">
                  <div class="field-group">
                    <label class="field-label">Primary Mobile Number <span class="req-star">*</span></label>
                    <div class="phone-input-group">
                      <div class="select-box">
                        <select class="form-select" style="padding-left: 10px;" [(ngModel)]="draft.countryCode">
                          <option value="+91">+91</option>
                        </select>
                        <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                      </div>
                      <input
                        type="tel"
                        class="form-input"
                        placeholder="Enter mobile number"
                        [(ngModel)]="draft.mobile"
                      />
                    </div>
                  </div>

                  <div class="field-group">
                    <label class="field-label">Alternate Mobile Number</label>
                    <div class="phone-input-group">
                      <div class="select-box">
                        <select class="form-select" style="padding-left: 10px;" [(ngModel)]="draft.altCountryCode">
                          <option value="+91">+91</option>
                        </select>
                        <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                      </div>
                      <input
                        type="tel"
                        class="form-input"
                        placeholder="Enter alternate mobile number"
                        [(ngModel)]="draft.altMobile"
                      />
                    </div>
                  </div>
                </div>

                <div class="field-group">
                  <label class="field-label">Current Address <span class="req-star">*</span></label>
                  <div class="textarea-box">
                    <textarea
                      class="form-textarea"
                      maxlength="250"
                      placeholder="Enter complete current address"
                      [(ngModel)]="draft.currentAddress"
                    ></textarea>
                    <span class="char-counter">{{ draft.currentAddress.length }} / 250</span>
                  </div>
                </div>
              </div>

              <div class="form-grid-3">
                <div class="field-group">
                  <label class="field-label">Primary Email Address <span class="req-star">*</span></label>
                  <div class="input-icon-wrap">
                    <span class="material-symbols-outlined input-left-icon" aria-hidden="true">mail</span>
                    <input
                      type="email"
                      class="form-input with-left-icon"
                      placeholder="Enter email address"
                      [(ngModel)]="draft.email"
                    />
                  </div>
                </div>

                <div class="field-group">
                  <label class="field-label">State <span class="req-star">*</span></label>
                  <div class="select-box">
                    <select class="form-select" [(ngModel)]="draft.state">
                      <option value="">Select state</option>
                      <option value="Tamil Nadu">Tamil Nadu</option>
                      <option value="Kerala">Kerala</option>
                      <option value="Karnataka">Karnataka</option>
                    </select>
                    <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                  </div>
                </div>

                <div class="field-group">
                  <label class="field-label">District <span class="req-star">*</span></label>
                  <div class="select-box">
                    <select class="form-select" [(ngModel)]="draft.district">
                      <option value="">Select district</option>
                      <option value="The Nilgiris">The Nilgiris</option>
                      <option value="Coimbatore">Coimbatore</option>
                      <option value="Erode">Erode</option>
                    </select>
                    <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                  </div>
                </div>

                <div class="field-group">
                  <label class="field-label">Alternate Email Address</label>
                  <div class="input-icon-wrap">
                    <span class="material-symbols-outlined input-left-icon" aria-hidden="true">mail</span>
                    <input
                      type="email"
                      class="form-input with-left-icon"
                      placeholder="Enter alternate email address"
                      [(ngModel)]="draft.altEmail"
                    />
                  </div>
                </div>

                <div class="field-group">
                  <label class="field-label">City / Town <span class="req-star">*</span></label>
                  <input
                    type="text"
                    class="form-input"
                    placeholder="Enter city or town"
                    [(ngModel)]="draft.city"
                  />
                </div>

                <div class="field-group">
                  <label class="field-label">PIN Code <span class="req-star">*</span></label>
                  <input
                    type="text"
                    class="form-input"
                    placeholder="Enter PIN code"
                    [(ngModel)]="draft.pinCode"
                  />
                </div>
              </div>

              <label class="checkbox-row">
                <input type="checkbox" [(ngModel)]="draft.sameAsCurrent" />
                Permanent Address is same as Current Address
              </label>

              <div class="field-group" *ngIf="!draft.sameAsCurrent">
                <label class="field-label">Permanent Address <span class="req-star">*</span></label>
                <textarea
                  class="form-textarea"
                  placeholder="Enter permanent address"
                  [(ngModel)]="draft.permanentAddress"
                ></textarea>
              </div>
            </ng-container>

            <!-- STEP 3: ID PROOF & VERIFICATION -->
            <ng-container *ngIf="wizardStep() === 3">
              <div class="form-grid-2">
                <!-- Left: Identity Proof -->
                <div class="form-stack">
                  <h3 class="mandatory-heading">
                    Identity Proof <span class="mandatory-tag">(Mandatory)</span>
                  </h3>

                  <div class="field-group">
                    <label class="field-label">Identity Proof Type <span class="req-star">*</span></label>
                    <div class="select-box">
                      <select class="form-select" [(ngModel)]="draft.idProofType">
                        <option value="Aadhaar Card">Aadhaar Card</option>
                        <option value="PAN Card">PAN Card</option>
                        <option value="Driving License">Driving License</option>
                        <option value="Passport">Passport</option>
                      </select>
                      <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                    </div>
                  </div>

                  <div class="field-group">
                    <label class="field-label">{{ draft.idProofType }} Number <span class="req-star">*</span></label>
                    <input
                      type="text"
                      class="form-input"
                      placeholder="1234 5678 9012"
                      [(ngModel)]="draft.idProofNumber"
                    />
                  </div>

                  <div class="field-group">
                    <label class="field-label">Upload {{ draft.idProofType }} <span class="req-star">*</span></label>
                    <div class="upload-dropzone">
                      <span class="material-symbols-outlined upload-dropzone-icon" aria-hidden="true">badge</span>
                      <div class="upload-dropzone-title">Drag &amp; drop file here or</div>
                      <label class="upload-choose-btn">
                        <span class="material-symbols-outlined" aria-hidden="true">upload</span>
                        Choose File
                        <input
                          type="file"
                          accept=".jpg,.jpeg,.png,.pdf"
                          style="display: none;"
                          (change)="onFileSelected('idProof', $event)"
                        />
                      </label>
                      <div class="upload-dropzone-hint">JPG, PNG or PDF (Max 5 MB)</div>
                    </div>
                  </div>

                  <div class="uploaded-file-card" *ngIf="draft.idProofFile">
                    <div class="uploaded-file-meta">
                      <span class="material-symbols-outlined file-doc-icon" aria-hidden="true">description</span>
                      <div>
                        <div class="file-name">{{ draft.idProofFile }}</div>
                        <div class="file-size">{{ draft.idProofSize }}</div>
                      </div>
                    </div>
                    <div class="uploaded-file-actions">
                      <span class="material-symbols-outlined verified-check-icon" aria-hidden="true">check_circle</span>
                      <button type="button" class="delete-file-btn" title="Remove file" (click)="removeUploadedFile('idProof')">
                        <span class="material-symbols-outlined" aria-hidden="true">delete</span>
                      </button>
                    </div>
                  </div>
                </div>

                <!-- Right: Address Proof -->
                <div class="form-stack">
                  <h3 class="mandatory-heading">
                    Address Proof <span class="mandatory-tag">(Mandatory)</span>
                  </h3>

                  <div class="field-group">
                    <label class="field-label">Address Proof Type <span class="req-star">*</span></label>
                    <div class="select-box">
                      <select class="form-select" [(ngModel)]="draft.addressProofType">
                        <option value="Voter ID Card">Voter ID Card</option>
                        <option value="Aadhaar Card">Aadhaar Card</option>
                        <option value="Ration Card">Ration Card</option>
                        <option value="Electricity Bill">Electricity Bill</option>
                      </select>
                      <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                    </div>
                  </div>

                  <div class="field-group">
                    <label class="field-label">Upload Address Proof <span class="req-star">*</span></label>
                    <div class="upload-dropzone">
                      <span class="material-symbols-outlined upload-dropzone-icon" aria-hidden="true">home_pin</span>
                      <div class="upload-dropzone-title">Drag &amp; drop file here or</div>
                      <label class="upload-choose-btn">
                        <span class="material-symbols-outlined" aria-hidden="true">upload</span>
                        Choose File
                        <input
                          type="file"
                          accept=".jpg,.jpeg,.png,.pdf"
                          style="display: none;"
                          (change)="onFileSelected('addressProof', $event)"
                        />
                      </label>
                      <div class="upload-dropzone-hint">JPG, PNG or PDF (Max 5 MB)</div>
                    </div>
                  </div>

                  <div class="uploaded-file-card" *ngIf="draft.addressProofFile">
                    <div class="uploaded-file-meta">
                      <span class="material-symbols-outlined file-doc-icon" aria-hidden="true">description</span>
                      <div>
                        <div class="file-name">{{ draft.addressProofFile }}</div>
                        <div class="file-size">{{ draft.addressProofSize }}</div>
                      </div>
                    </div>
                    <div class="uploaded-file-actions">
                      <span class="material-symbols-outlined verified-check-icon" aria-hidden="true">check_circle</span>
                      <button type="button" class="delete-file-btn" title="Remove file" (click)="removeUploadedFile('addressProof')">
                        <span class="material-symbols-outlined" aria-hidden="true">delete</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Verification Declaration Box -->
              <div class="verification-box">
                <div class="verification-head">
                  <span class="material-symbols-outlined" aria-hidden="true">verified_user</span>
                  Verification
                </div>
                <label class="checkbox-row">
                  <input type="checkbox" [(ngModel)]="draft.idVerified" />
                  I have verified that the details and uploaded documents are valid and belong to the staff member.
                </label>
              </div>
            </ng-container>

            <!-- STEP 4: BANK ACCOUNT DETAILS -->
            <ng-container *ngIf="wizardStep() === 4">
              <div class="form-grid-2">
                <!-- Left Column -->
                <div class="form-stack">
                  <div class="field-group">
                    <label class="field-label">Account Holder Name <span class="req-star">*</span></label>
                    <input
                      type="text"
                      class="form-input"
                      placeholder="Suresh Kumar T"
                      [(ngModel)]="draft.bankHolderName"
                    />
                  </div>

                  <div class="field-group">
                    <label class="field-label">Account Number <span class="req-star">*</span></label>
                    <input
                      type="text"
                      class="form-input"
                      placeholder="1234 5678 9012"
                      [(ngModel)]="draft.accountNumber"
                    />
                  </div>

                  <div class="field-group">
                    <label class="field-label">IFSC Code <span class="req-star">*</span></label>
                    <div class="input-icon-wrap">
                      <input
                        type="text"
                        class="form-input"
                        placeholder="SBIN0001234"
                        [(ngModel)]="draft.ifscCode"
                      />
                      <span class="material-symbols-outlined input-right-icon" aria-hidden="true">search</span>
                    </div>
                  </div>

                  <div class="field-group">
                    <label class="field-label">Branch Name</label>
                    <input
                      type="text"
                      class="form-input"
                      placeholder="Coimbatore Main Branch"
                      [(ngModel)]="draft.branchName"
                    />
                  </div>
                </div>

                <!-- Right Column -->
                <div class="form-stack">
                  <div class="field-group">
                    <label class="field-label">Bank Name <span class="req-star">*</span></label>
                    <div class="select-box">
                      <span class="material-symbols-outlined select-prefix-icon" aria-hidden="true">account_balance</span>
                      <select class="form-select" style="padding-left: 34px;" [(ngModel)]="draft.bankName">
                        <option value="State Bank of India (SBI)">State Bank of India (SBI)</option>
                        <option value="HDFC Bank">HDFC Bank</option>
                        <option value="ICICI Bank">ICICI Bank</option>
                        <option value="Canara Bank">Canara Bank</option>
                        <option value="Indian Bank">Indian Bank</option>
                      </select>
                      <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                    </div>
                  </div>

                  <div class="field-group">
                    <label class="field-label">Account Type <span class="req-star">*</span></label>
                    <div class="radio-group-row">
                      <label class="radio-option">
                        <input type="radio" name="accountType" value="Savings Account" [(ngModel)]="draft.accountType" />
                        Savings Account
                      </label>
                      <label class="radio-option">
                        <input type="radio" name="accountType" value="Current Account" [(ngModel)]="draft.accountType" />
                        Current Account
                      </label>
                    </div>
                  </div>

                  <div class="field-group">
                    <label class="field-label">Branch Address</label>
                    <div class="textarea-box">
                      <textarea
                        class="form-textarea"
                        style="min-height: 118px;"
                        maxlength="250"
                        placeholder="No. 23, Avinashi Road,&#10;Coimbatore - 641018, Tamil Nadu"
                        [(ngModel)]="draft.branchAddress"
                      ></textarea>
                      <span class="char-counter">{{ draft.branchAddress.length }} / 250</span>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Optional Bank Verification Banner -->
              <div class="blue-info-banner">
                <span class="material-symbols-outlined" aria-hidden="true">info</span>
                <div>
                  <div class="blue-info-title">Bank Account Verification (Optional)</div>
                  <div>You can verify the bank account by uploading a passbook, cancelled cheque, or bank statement.</div>
                </div>
              </div>

              <!-- Upload Bank Proof Row -->
              <div class="field-group">
                <label class="field-label">Upload Bank Proof</label>
                <div class="form-grid-2" style="align-items: center;">
                  <div class="upload-dropzone">
                    <span class="material-symbols-outlined upload-dropzone-icon" aria-hidden="true">description</span>
                    <div class="upload-dropzone-title">Drag &amp; drop file here or</div>
                    <label class="upload-choose-btn">
                      <span class="material-symbols-outlined" aria-hidden="true">upload</span>
                      Choose File
                      <input
                        type="file"
                        accept=".jpg,.jpeg,.png,.pdf"
                        style="display: none;"
                        (change)="onFileSelected('bankProof', $event)"
                      />
                    </label>
                    <div class="upload-dropzone-hint">Passbook, Cancelled Cheque, or Bank Statement (JPG, PNG or PDF, Max 5 MB)</div>
                  </div>

                  <div class="uploaded-file-card" *ngIf="draft.bankProofFile">
                    <div class="uploaded-file-meta">
                      <span class="material-symbols-outlined file-doc-icon" aria-hidden="true">description</span>
                      <div>
                        <div class="file-name">{{ draft.bankProofFile }}</div>
                        <div class="file-size">{{ draft.bankProofSize }}</div>
                      </div>
                    </div>
                    <div class="uploaded-file-actions">
                      <span class="material-symbols-outlined verified-check-icon" aria-hidden="true">check_circle</span>
                      <button type="button" class="delete-file-btn" title="Remove file" (click)="removeUploadedFile('bankProof')">
                        <span class="material-symbols-outlined" aria-hidden="true">delete</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </ng-container>

            <!-- STEP 5: EMPLOYMENT DETAILS -->
            <ng-container *ngIf="wizardStep() === 5">
              <div class="form-grid-2">
                <div class="field-group">
                  <label class="field-label">Employee ID <span class="req-star">*</span></label>
                  <input type="text" class="form-input" [(ngModel)]="draft.employeeCode" />
                </div>

                <div class="field-group">
                  <label class="field-label">Date of Joining <span class="req-star">*</span></label>
                  <div class="input-icon-wrap">
                    <input type="text" class="form-input" placeholder="27 Nov 2026" [(ngModel)]="draft.joiningDate" />
                    <span class="material-symbols-outlined input-right-icon" aria-hidden="true">calendar_today</span>
                  </div>
                </div>

                <div class="field-group">
                  <label class="field-label">Employment Type <span class="req-star">*</span></label>
                  <div class="radio-group-row">
                    <label class="radio-option">
                      <input type="radio" name="employmentType" value="Full-time" [(ngModel)]="draft.employmentType" />
                      Full-time
                    </label>
                    <label class="radio-option">
                      <input type="radio" name="employmentType" value="Part-time" [(ngModel)]="draft.employmentType" />
                      Part-time
                    </label>
                    <label class="radio-option">
                      <input type="radio" name="employmentType" value="Contract" [(ngModel)]="draft.employmentType" />
                      Contract
                    </label>
                  </div>
                </div>

                <div class="field-group">
                  <label class="field-label">Department <span class="req-star">*</span></label>
                  <div class="select-box">
                    <select class="form-select" [(ngModel)]="draft.department">
                      <option value="Operations">Operations</option>
                      <option value="Warehouse Management">Warehouse Management</option>
                      <option value="Logistics & Fleet">Logistics &amp; Fleet</option>
                      <option value="Administration">Administration</option>
                      <option value="Quality Control">Quality Control</option>
                    </select>
                    <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                  </div>
                </div>

                <div class="field-group">
                  <label class="field-label">Designation / Job Title <span class="req-star">*</span></label>
                  <div class="select-box">
                    <select class="form-select" [(ngModel)]="draft.designation">
                      <option value="Warehouse Executive">Warehouse Executive</option>
                      <option value="Sub Warehouse Admin">Sub Warehouse Admin</option>
                      <option value="Inventory Associate">Inventory Associate</option>
                      <option value="Fleet Driver">Fleet Driver</option>
                      <option value="Admin Officer">Admin Officer</option>
                    </select>
                    <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                  </div>
                </div>

                <div class="field-group">
                  <label class="field-label">Reporting Manager</label>
                  <div class="select-box">
                    <select class="form-select" [(ngModel)]="draft.reportingManager">
                      <option value="">Select reporting manager</option>
                      <option value="Priya Nair">Priya Nair (Warehouse Admin)</option>
                      <option value="Prakash Raj">Prakash Raj (Hub Lead)</option>
                      <option value="Raghavan N">Raghavan N (Operations Admin)</option>
                    </select>
                    <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                  </div>
                </div>

                <div class="field-group">
                  <label class="field-label">Work Location <span class="req-star">*</span></label>
                  <div class="select-box">
                    <select class="form-select" [(ngModel)]="draft.workLocation">
                      <option value="Koonur Main Office">Koonur Main Office</option>
                      <option value="Ooty Main Office">Ooty Main Office</option>
                      <option value="Kotagiri Hub">Kotagiri Hub</option>
                      <option value="Head Office">Head Office</option>
                    </select>
                    <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                  </div>
                </div>

                <div class="field-group">
                  <label class="field-label">Assigned Warehouse</label>
                  <div class="select-box">
                    <select class="form-select" [(ngModel)]="draft.warehouse">
                      <option value="Koonur Warehouse">Koonur Warehouse</option>
                      <option value="Ooty Warehouse">Ooty Warehouse</option>
                      <option value="Kotagiri Warehouse">Kotagiri Warehouse</option>
                      <option value="Head Office">Head Office</option>
                    </select>
                    <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                  </div>
                </div>

                <div class="field-group">
                  <label class="field-label">Work Shift</label>
                  <div class="select-box">
                    <select class="form-select" [(ngModel)]="draft.shift">
                      <option value="General Shift (9:00 AM - 6:00 PM)">General Shift (9:00 AM - 6:00 PM)</option>
                      <option value="Morning Shift (6:00 AM - 2:00 PM)">Morning Shift (6:00 AM - 2:00 PM)</option>
                      <option value="Evening Shift (2:00 PM - 10:00 PM)">Evening Shift (2:00 PM - 10:00 PM)</option>
                    </select>
                    <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                  </div>
                </div>

                <div class="field-group">
                  <label class="field-label">Weekly Off</label>
                  <div class="select-box">
                    <select class="form-select" [(ngModel)]="draft.weeklyOff">
                      <option value="Sunday">Sunday</option>
                      <option value="Saturday">Saturday</option>
                      <option value="Tuesday">Tuesday</option>
                    </select>
                    <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                  </div>
                </div>

                <div class="field-group">
                  <label class="field-label">Probation Period</label>
                  <div class="select-box">
                    <select class="form-select" [(ngModel)]="draft.probationPeriod">
                      <option value="3 Months">3 Months</option>
                      <option value="6 Months">6 Months</option>
                      <option value="None">None</option>
                    </select>
                    <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                  </div>
                </div>

                <div class="field-group">
                  <label class="field-label">Employment Status</label>
                  <div class="status-select-pill">
                    <span
                      class="status-select-badge-overlay"
                      [class.status-active]="draft.initialStatus === 'Active'"
                      [class.status-pending]="draft.initialStatus === 'Pending'"
                    >
                      {{ draft.initialStatus }}
                    </span>
                    <select class="form-select" style="color: transparent;" [(ngModel)]="draft.initialStatus">
                      <option value="Active" style="color: #1d2420;">Active</option>
                      <option value="Pending" style="color: #1d2420;">Pending</option>
                    </select>
                    <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                  </div>
                </div>
              </div>

              <!-- Compensation Details Sub-Card -->
              <div class="comp-subcard">
                <div class="comp-head-row">
                  <span class="material-symbols-outlined" aria-hidden="true">payments</span>
                  Compensation Details
                </div>

                <div class="comp-grid-4">
                  <div class="field-group">
                    <label class="field-label">Salary Type <span class="req-star">*</span></label>
                    <div class="radio-group-row">
                      <label class="radio-option">
                        <input type="radio" name="salaryType" value="Monthly" [(ngModel)]="draft.salaryType" />
                        Monthly
                      </label>
                      <label class="radio-option">
                        <input type="radio" name="salaryType" value="Daily" [(ngModel)]="draft.salaryType" />
                        Daily
                      </label>
                    </div>
                  </div>

                  <div class="field-group">
                    <label class="field-label">Basic Salary <span class="req-star">*</span></label>
                    <div class="currency-prefix-wrap">
                      <span class="currency-symbol">₹</span>
                      <input type="number" class="form-input with-currency" min="0" [(ngModel)]="draft.basicSalary" />
                    </div>
                  </div>

                  <div class="field-group">
                    <label class="field-label">Allowances</label>
                    <div class="currency-prefix-wrap">
                      <span class="currency-symbol">₹</span>
                      <input type="number" class="form-input with-currency" min="0" [(ngModel)]="draft.allowances" />
                    </div>
                  </div>

                  <div class="field-group">
                    <label class="field-label">Payment Frequency <span class="req-star">*</span></label>
                    <div class="select-box">
                      <select class="form-select" [(ngModel)]="draft.paymentFrequency">
                        <option value="Monthly">Monthly</option>
                        <option value="Bi-weekly">Bi-weekly</option>
                        <option value="Weekly">Weekly</option>
                      </select>
                      <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                    </div>
                  </div>
                </div>

                <div class="comp-gross-strip">
                  <span class="comp-gross-label">Gross Monthly Salary</span>
                  <span class="comp-gross-val">₹ {{ grossMonthlySalary() | number }}</span>
                </div>
              </div>

              <div class="blue-info-banner">
                <span class="material-symbols-outlined" aria-hidden="true">info</span>
                <span>Salary and payroll settings can be reviewed before account creation.</span>
              </div>
            </ng-container>

            <!-- STEP 6: ROLE & ACCESS MANAGEMENT -->
            <ng-container *ngIf="wizardStep() === 6">
              <div class="form-grid-2" style="align-items: end;">
                <div class="field-group">
                  <label class="field-label">Assign Role <span class="req-star">*</span></label>
                  <div class="select-box">
                    <span class="material-symbols-outlined select-prefix-icon" aria-hidden="true">manage_accounts</span>
                    <select
                      class="form-select"
                      style="padding-left: 34px;"
                      [(ngModel)]="draft.roleTitle"
                      (ngModelChange)="applyRoleDefaultPermissions()"
                    >
                      <option value="Sub Warehouse Admin (SWA)">Sub Warehouse Admin (SWA)</option>
                      <option value="Warehouse Admin (WA)">Warehouse Admin (WA)</option>
                      <option value="Warehouse Staff">Warehouse Staff</option>
                      <option value="Inventory Staff">Inventory Staff</option>
                      <option value="Driver">Driver</option>
                      <option value="Admin Staff">Admin Staff</option>
                    </select>
                    <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                  </div>
                </div>

                <div class="role-desc-box">
                  {{ roleDescription() }}
                </div>
              </div>

              <div class="scope-row-3">
                <div class="field-group">
                  <label class="field-label">Warehouse Scope <span class="req-star">*</span></label>
                  <div class="select-box">
                    <span class="material-symbols-outlined select-prefix-icon" aria-hidden="true">warehouse</span>
                    <select class="form-select" style="padding-left: 34px;" [(ngModel)]="draft.warehouseScope">
                      <option value="Koonur Warehouse (Sub Warehouse)">Koonur Warehouse (Sub Warehouse)</option>
                      <option value="Ooty Warehouse (Main Warehouse)">Ooty Warehouse (Main Warehouse)</option>
                      <option value="Kotagiri Warehouse (Sub Warehouse)">Kotagiri Warehouse (Sub Warehouse)</option>
                      <option value="All Warehouses (Platform-wide)">All Warehouses (Platform-wide)</option>
                    </select>
                    <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                  </div>
                </div>

                <div class="field-group">
                  <label class="field-label">Access Template</label>
                  <div class="select-box">
                    <select class="form-select" [(ngModel)]="draft.accessTemplate" (ngModelChange)="applyRoleDefaultPermissions()">
                      <option value="SWA - Default Access">SWA - Default Access</option>
                      <option value="Full Operations Access">Full Operations Access</option>
                      <option value="Read-Only Audit Access">Read-Only Audit Access</option>
                    </select>
                    <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                  </div>
                </div>

                <button type="button" class="btn-outline-amber" (click)="applyRoleDefaultPermissions()">
                  <span class="material-symbols-outlined" aria-hidden="true">refresh</span>
                  Use Role Default
                </button>
              </div>

              <!-- Module Permissions Matrix -->
              <div class="perm-header-row">
                <span class="perm-title-wrap">
                  <span class="material-symbols-outlined" aria-hidden="true">shield_person</span>
                  Module Permissions
                </span>
                <div class="perm-toolbar-actions">
                  <label class="checkbox-row">
                    <input
                      type="checkbox"
                      [checked]="allModulesSelected()"
                      (change)="toggleSelectAllPermissions($any($event.target).checked)"
                    />
                    Select All
                  </label>
                  <label class="checkbox-row" (click)="resetPermissions()">
                    <input type="checkbox" [checked]="false" (change)="resetPermissions()" />
                    Reset
                  </label>
                </div>
              </div>

              <div class="perm-matrix-card">
                <div class="table-scroll">
                  <table class="perm-table">
                    <thead>
                      <tr>
                        <th>MODULES ({{ modulePermissions.length }})</th>
                        <th>
                          <span class="perm-th-inline">
                            <span class="material-symbols-outlined" aria-hidden="true">visibility</span>
                            VIEW
                          </span>
                        </th>
                        <th>
                          <span class="perm-th-inline">
                            <span class="material-symbols-outlined" aria-hidden="true">add</span>
                            ADD
                          </span>
                        </th>
                        <th>
                          <span class="perm-th-inline">
                            <span class="material-symbols-outlined" aria-hidden="true">edit</span>
                            EDIT
                          </span>
                        </th>
                        <th>
                          <span class="perm-th-inline">
                            <span class="material-symbols-outlined" aria-hidden="true">delete</span>
                            DELETE
                          </span>
                        </th>
                        <th>
                          <span class="perm-th-inline">
                            <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
                            APPROVE
                          </span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr *ngFor="let mod of modulePermissions">
                        <td>
                          <span class="perm-module-cell">
                            <span class="material-symbols-outlined" aria-hidden="true">{{ mod.icon }}</span>
                            {{ mod.label }}
                          </span>
                        </td>
                        <td>
                          <input type="checkbox" class="perm-checkbox" [(ngModel)]="mod.view" />
                        </td>
                        <td>
                          <ng-container *ngIf="!mod.viewOnly; else dashCell">
                            <input type="checkbox" class="perm-checkbox" [(ngModel)]="mod.add" />
                          </ng-container>
                        </td>
                        <td>
                          <ng-container *ngIf="!mod.viewOnly; else dashCell">
                            <input type="checkbox" class="perm-checkbox" [(ngModel)]="mod.edit" />
                          </ng-container>
                        </td>
                        <td>
                          <ng-container *ngIf="!mod.viewOnly; else dashCell">
                            <input type="checkbox" class="perm-checkbox" [(ngModel)]="mod.delete" />
                          </ng-container>
                        </td>
                        <td>
                          <ng-container *ngIf="!mod.viewOnly; else dashCell">
                            <input type="checkbox" class="perm-checkbox" [(ngModel)]="mod.approve" />
                          </ng-container>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
              <ng-template #dashCell><span class="perm-dash">—</span></ng-template>

              <div class="blue-info-banner">
                <span class="material-symbols-outlined" aria-hidden="true">info</span>
                <span>Permissions are based on the selected role ({{ draft.roleTitle }}). You can customize access for this staff member.</span>
              </div>
            </ng-container>

            <!-- STEP 7: EMERGENCY CONTACT -->
            <ng-container *ngIf="wizardStep() === 7">
              <!-- Primary Emergency Contact -->
              <div class="emergency-card">
                <div class="emergency-card-head">
                  <span class="material-symbols-outlined" aria-hidden="true">person</span>
                  <span>Primary Emergency Contact <span class="req-star">*</span></span>
                </div>
                <div class="emergency-card-body">
                  <div class="form-grid-2">
                    <div class="field-group">
                      <label class="field-label">Contact Person Name <span class="req-star">*</span></label>
                      <input
                        type="text"
                        class="form-input"
                        placeholder="Ramesh Kumar T"
                        [(ngModel)]="draft.emergencyName"
                      />
                    </div>
                    <div class="field-group">
                      <label class="field-label">Relationship <span class="req-star">*</span></label>
                      <div class="select-box">
                        <select class="form-select" [(ngModel)]="draft.emergencyRelation">
                          <option value="Brother">Brother</option>
                          <option value="Spouse">Spouse</option>
                          <option value="Parent">Parent</option>
                          <option value="Sister">Sister</option>
                          <option value="Relative">Relative</option>
                        </select>
                        <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                      </div>
                    </div>
                    <div class="field-group">
                      <label class="field-label">Mobile Number <span class="req-star">*</span></label>
                      <div class="phone-input-group">
                        <div class="select-box">
                          <select class="form-select" style="padding-left: 10px;" [ngModel]="'91'" disabled>
                            <option value="91">+91</option>
                          </select>
                          <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                        </div>
                        <input
                          type="tel"
                          class="form-input"
                          placeholder="98765 43210"
                          [(ngModel)]="draft.emergencyPhone"
                        />
                      </div>
                    </div>
                    <div class="field-group">
                      <label class="field-label">Alternate Number (Optional)</label>
                      <div class="phone-input-group">
                        <div class="select-box">
                          <select class="form-select" style="padding-left: 10px;" [ngModel]="'91'" disabled>
                            <option value="91">+91</option>
                          </select>
                          <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                        </div>
                        <input
                          type="tel"
                          class="form-input"
                          placeholder="Enter alternate number"
                          [(ngModel)]="draft.emergencyAltPhone"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Secondary Emergency Contact (Optional) -->
              <div class="emergency-card">
                <div class="emergency-card-head">
                  <span class="material-symbols-outlined" aria-hidden="true">person</span>
                  <span>Secondary Emergency Contact (Optional)</span>
                </div>
                <div class="emergency-card-body">
                  <div class="form-grid-2">
                    <div class="field-group">
                      <label class="field-label">Contact Person Name</label>
                      <input
                        type="text"
                        class="form-input"
                        placeholder="Lakshmi T"
                        [(ngModel)]="draft.secondaryEmergencyName"
                      />
                    </div>
                    <div class="field-group">
                      <label class="field-label">Relationship</label>
                      <div class="select-box">
                        <select class="form-select" [(ngModel)]="draft.secondaryEmergencyRelation">
                          <option value="Spouse">Spouse</option>
                          <option value="Parent">Parent</option>
                          <option value="Brother">Brother</option>
                          <option value="Sister">Sister</option>
                          <option value="Relative">Relative</option>
                        </select>
                        <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                      </div>
                    </div>
                    <div class="field-group">
                      <label class="field-label">Mobile Number</label>
                      <div class="phone-input-group">
                        <div class="select-box">
                          <select class="form-select" style="padding-left: 10px;" [ngModel]="'91'" disabled>
                            <option value="91">+91</option>
                          </select>
                          <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                        </div>
                        <input
                          type="tel"
                          class="form-input"
                          placeholder="90987 65432"
                          [(ngModel)]="draft.secondaryEmergencyPhone"
                        />
                      </div>
                    </div>
                    <div class="field-group">
                      <label class="field-label">Alternate Number (Optional)</label>
                      <div class="phone-input-group">
                        <div class="select-box">
                          <select class="form-select" style="padding-left: 10px;" [ngModel]="'91'" disabled>
                            <option value="91">+91</option>
                          </select>
                          <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                        </div>
                        <input
                          type="tel"
                          class="form-input"
                          placeholder="Enter alternate number"
                          [(ngModel)]="draft.secondaryEmergencyAltPhone"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div class="blue-info-banner">
                <span class="material-symbols-outlined" aria-hidden="true">info</span>
                <span>Provide at least one emergency contact (Primary). The contact will be used in case of medical or other urgent situations.</span>
              </div>
            </ng-container>

            <!-- STEP 8: DOCUMENTS UPLOAD -->
            <ng-container *ngIf="wizardStep() === 8">
              <div class="upload-dropzone" style="padding: 24px 18px;">
                <span class="material-symbols-outlined upload-dropzone-icon" style="color: var(--tohfa-amber, #e48932); font-size: 30px;" aria-hidden="true">cloud_upload</span>
                <div class="upload-dropzone-title">Drag &amp; drop files here or</div>
                <label class="upload-choose-btn">
                  <span class="material-symbols-outlined" aria-hidden="true">upload</span>
                  Choose Files
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.jpg,.jpeg,.png"
                    style="display: none;"
                    (change)="onStep8BulkFilesSelected($event)"
                  />
                </label>
                <div class="upload-dropzone-hint">Supported formats: PDF, JPG, PNG (Max 5 MB per file)</div>
              </div>

              <div class="docs-section-title">
                <span class="material-symbols-outlined" aria-hidden="true">description</span>
                <span>Required Documents</span>
              </div>

              <div class="docs-list">
                <div class="doc-row-card" *ngFor="let doc of requiredDocuments">
                  <div class="doc-row-info">
                    <span class="material-symbols-outlined" aria-hidden="true">description</span>
                    <div>
                      <div class="doc-row-title">
                        {{ doc.title }} <span class="req-star" *ngIf="doc.required">*</span>
                      </div>
                      <div class="doc-row-sub">{{ doc.hint }}</div>
                    </div>
                  </div>

                  <div class="uploaded-file-card" *ngIf="doc.fileName; else chooseDocTpl">
                    <div class="uploaded-file-meta">
                      <span class="material-symbols-outlined file-doc-icon" aria-hidden="true">description</span>
                      <div>
                        <div class="file-name">{{ doc.fileName }}</div>
                        <div class="file-size">{{ doc.fileSize }}</div>
                      </div>
                    </div>
                    <div class="uploaded-file-actions">
                      <span class="material-symbols-outlined verified-check-icon" aria-hidden="true">check_circle</span>
                      <button type="button" class="delete-file-btn" title="Remove document" (click)="removeStep8Doc(doc.key)">
                        <span class="material-symbols-outlined" aria-hidden="true">delete</span>
                      </button>
                    </div>
                  </div>

                  <ng-template #chooseDocTpl>
                    <label class="upload-choose-btn" style="justify-self: end;">
                      <span class="material-symbols-outlined" aria-hidden="true">upload</span>
                      Choose File
                      <input
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png"
                        style="display: none;"
                        (change)="onStep8DocSelected(doc.key, $event)"
                      />
                    </label>
                  </ng-template>
                </div>
              </div>
            </ng-container>
          </div>

          <!-- Right Sidebar: Account Setup Card -->
          <aside class="setup-sidebar-card">
            <div class="setup-title-row">
              <span class="material-symbols-outlined" aria-hidden="true">settings</span>
              Account Setup
            </div>

            <div>
              <div class="setup-progress-meta">
                <span>Setup Progress</span>
                <span>{{ wizardStep() }} of 8</span>
              </div>
              <div class="setup-progress-track">
                <div class="setup-progress-fill" [style.width.%]="(wizardStep() / 8) * 100"></div>
              </div>
            </div>

            <ng-container *ngIf="wizardStep() < 6 || wizardStep() === 7; else summarySidebarTpl">
              <div class="setup-status-row">
                <span class="setup-status-label">
                  <span class="material-symbols-outlined" aria-hidden="true">person</span>
                  Staff Account Status
                </span>
                <span class="draft-pill">Draft</span>
              </div>

              <div class="mint-info-box">
                <span class="material-symbols-outlined" aria-hidden="true">info</span>
                <span>
                  {{
                    wizardStep() === 5
                      ? 'You can review all employment and salary details before submitting the staff account for creation.'
                      : wizardStep() === 7
                        ? 'You can review all emergency contact details before submitting the staff account for creation.'
                        : 'You can review all details before submitting the staff account for creation.'
                  }}
                </span>
              </div>
            </ng-container>

            <ng-template #summarySidebarTpl>
              <div class="setup-status-row" style="font-weight: 700;">
                <span class="setup-status-label">
                  <span class="material-symbols-outlined" aria-hidden="true">person</span>
                  Staff Account Summary
                </span>
              </div>

              <div class="summary-kv-list">
                <div class="summary-kv-item">
                  <span class="summary-kv-key">
                    <span class="material-symbols-outlined" aria-hidden="true">person</span>
                    Name
                  </span>
                  <span class="summary-kv-value">{{ draft.fullName || draft.bankHolderName || 'Suresh Kumar T' }}</span>
                </div>
                <div class="summary-kv-item">
                  <span class="summary-kv-key">
                    <span class="material-symbols-outlined" aria-hidden="true">badge</span>
                    Role
                  </span>
                  <span class="summary-role-badge">{{ draft.roleTitle }}</span>
                </div>
                <div class="summary-kv-item">
                  <span class="summary-kv-key">
                    <span class="material-symbols-outlined" aria-hidden="true">warehouse</span>
                    Warehouse
                  </span>
                  <span class="summary-kv-value">{{ draft.warehouse }}</span>
                </div>
                <div class="summary-kv-item">
                  <span class="summary-kv-key">
                    <span class="material-symbols-outlined" aria-hidden="true">verified_user</span>
                    Access
                  </span>
                  <span class="summary-kv-value">{{ selectedModulesCount() }} Modules · Custom Access</span>
                </div>
              </div>

              <div class="mint-info-box" *ngIf="wizardStep() === 6">
                <span class="material-symbols-outlined" aria-hidden="true">info</span>
                <div>
                  <div style="font-weight: 700; margin-bottom: 2px;">Role &amp; Access</div>
                  <div>You can review and update the role and permissions anytime after the account is created.</div>
                </div>
              </div>

              <div class="mint-info-box" *ngIf="wizardStep() === 8">
                <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
                <div>
                  <div style="font-weight: 700; margin-bottom: 2px;">All steps completed!</div>
                  <div>You can review the details and create the staff account now.</div>
                </div>
              </div>
            </ng-template>
          </aside>
        </div>

        <!-- Bottom Action Bar -->
        <div class="wizard-footer-bar">
          <button
            type="button"
            class="btn-outline-amber"
            *ngIf="wizardStep() > 1"
            (click)="prevWizardStep()"
          >
            <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
            Back to {{ prevStepBackLabel() }}
          </button>

          <div class="wizard-footer-right">
            <button type="button" class="btn-outline" (click)="navigateView('staff_list')">
              Cancel
            </button>
            <button type="button" class="btn-outline-amber" (click)="saveWizardDraft()">
              <span class="material-symbols-outlined" aria-hidden="true">save</span>
              Save as Draft
            </button>
            <button type="button" class="btn-primary" (click)="nextWizardStep()">
              {{ currentStepMeta().nextButtonLabel }}
              <span class="material-symbols-outlined" aria-hidden="true" *ngIf="wizardStep() < 8">arrow_forward</span>
              <span class="material-symbols-outlined" aria-hidden="true" *ngIf="wizardStep() === 8">check_circle</span>
            </button>
          </div>
        </div>
      </ng-container>

      <!-- =============================================================== -->
      <!-- VIEW 4: TODAY'S ATTENDANCE (SA-M12-S12)                         -->
      <!-- =============================================================== -->
      <ng-container *ngIf="activeView() === 'today_attendance'">
        <div class="wf-header">
          <div class="wf-header-left">
            <span class="wf-icon-badge">
              <span class="material-symbols-outlined" aria-hidden="true">event_note</span>
            </span>
            <div>
              <h1 class="wf-title">Today's Attendance</h1>
              <p class="wf-subtitle">View and manage staff attendance, check-in and check-out for today.</p>
            </div>
          </div>
          <div class="wf-header-actions">
            <div class="select-box">
              <span class="material-symbols-outlined select-prefix-icon" style="color: #8a4e15;" aria-hidden="true">warehouse</span>
              <select
                class="att-loc-pill"
                [ngModel]="todayZoneFilter()"
                (ngModelChange)="onTodayFilterChange('zone', $event)"
              >
                <option value="all">All Warehouses · 25 Sep 2026</option>
                <option value="Coonoor Warehouse">Coonoor Warehouse · 25 Sep 2026</option>
                <option value="Ooty Warehouse">Ooty Warehouse · 25 Sep 2026</option>
                <option value="Kotagiri Warehouse">Kotagiri Warehouse · 25 Sep 2026</option>
                <option value="Head Office">Head Office · 25 Sep 2026</option>
              </select>
              <span class="material-symbols-outlined select-chevron-icon" style="color: #8a4e15;" aria-hidden="true">expand_more</span>
            </div>
            <button type="button" class="btn-outline" (click)="refreshTodayAttendance()">
              <span class="material-symbols-outlined" aria-hidden="true">refresh</span>
              Refresh
            </button>
          </div>
        </div>

        <!-- 4 Pastel KPI Cards -->
        <div class="att-pastel-grid">
          <div class="att-pastel-card att-card-mint" (click)="onTodayFilterChange('status', 'Present')">
            <span class="material-symbols-outlined att-pastel-icon" aria-hidden="true">groups</span>
            <div>
              <div class="att-pastel-label">Present</div>
              <div class="att-pastel-val">{{ todayPresentCount() }}</div>
            </div>
          </div>
          <div class="att-pastel-card att-card-red" (click)="onTodayFilterChange('status', 'Absent')">
            <span class="material-symbols-outlined att-pastel-icon" aria-hidden="true">groups</span>
            <div>
              <div class="att-pastel-label">Absent</div>
              <div class="att-pastel-val">{{ todayAbsentCount() }}</div>
            </div>
          </div>
          <div class="att-pastel-card att-card-amber" (click)="onTodayFilterChange('status', 'On Leave')">
            <span class="material-symbols-outlined att-pastel-icon" aria-hidden="true">groups</span>
            <div>
              <div class="att-pastel-label">On Leave</div>
              <div class="att-pastel-val">{{ todayLeaveCount() }}</div>
            </div>
          </div>
          <div class="att-pastel-card att-card-blue" (click)="onTodayFilterChange('status', 'all')">
            <span class="material-symbols-outlined att-pastel-icon" aria-hidden="true">groups</span>
            <div>
              <div class="att-pastel-label">Total</div>
              <div class="att-pastel-val">{{ todayZoneStaff().length }}</div>
            </div>
          </div>
        </div>

        <!-- Filter Row -->
        <div class="staff-filter-bar">
          <div class="dash-search-box">
            <span class="material-symbols-outlined dash-search-icon" aria-hidden="true">search</span>
            <input
              type="text"
              class="dash-search-input"
              placeholder="Search employee.."
              [ngModel]="todaySearch()"
              (ngModelChange)="onTodayFilterChange('search', $event)"
            />
          </div>

          <div class="select-box">
            <select
              class="filter-select"
              style="padding-left: 12px;"
              [ngModel]="todayStatusFilter()"
              (ngModelChange)="onTodayFilterChange('status', $event)"
            >
              <option value="all">All Statuses</option>
              <option value="Present">Present</option>
              <option value="Absent">Absent</option>
              <option value="On Leave">On Leave</option>
              <option value="Not Marked">Not Marked</option>
            </select>
            <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
          </div>

          <div class="select-box">
            <select
              class="filter-select"
              style="padding-left: 12px;"
              [ngModel]="todayRoleFilter()"
              (ngModelChange)="onTodayFilterChange('role', $event)"
            >
              <option value="all">All Roles</option>
              <option value="Driver">Driver</option>
              <option value="Warehouse Staff">Warehouse Staff</option>
              <option value="Inventory Staff">Inventory Staff</option>
              <option value="Sub Warehouse Admin">Sub Warehouse Admin</option>
              <option value="Warehouse Admin">Warehouse Admin</option>
            </select>
            <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
          </div>

          <div class="select-box">
            <select
              class="filter-select"
              style="padding-left: 12px;"
              [ngModel]="todayZoneFilter()"
              (ngModelChange)="onTodayFilterChange('zone', $event)"
            >
              <option value="all">All Warehouses</option>
              <option value="Coonoor Warehouse">Coonoor Warehouse</option>
              <option value="Ooty Warehouse">Ooty Warehouse</option>
              <option value="Kotagiri Warehouse">Kotagiri Warehouse</option>
              <option value="Head Office">Head Office</option>
            </select>
            <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
          </div>

          <button
            type="button"
            class="icon-filter-btn"
            title="Reset attendance filters"
            (click)="resetTodayFilters()"
          >
            <span class="material-symbols-outlined" aria-hidden="true">tune</span>
          </button>
        </div>

        <!-- Attendance Table -->
        <div class="table-card">
          <div class="table-scroll">
            <table class="wf-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>EMPLOYEE NAME</th>
                  <th>ROLE</th>
                  <th>ATTENDANCE STATUS</th>
                  <th>CHECK-IN</th>
                  <th>CHECK-OUT</th>
                  <th>DATE</th>
                  <th>ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let row of paginatedTodayStaff(); let idx = index">
                  <td>{{ (todayPage() - 1) * todayPageSize + idx + 1 }}</td>
                  <td>
                    <div class="staff-name-cell" style="cursor: pointer;" (click)="openStaffProfile(row)">
                      <span class="staff-avatar-chip">
                        <span class="material-symbols-outlined" aria-hidden="true">person</span>
                      </span>
                      <div>
                        <div class="staff-name-strong">{{ row.name }}</div>
                        <div class="emp-cell-sub">{{ row.id }}</div>
                      </div>
                    </div>
                  </td>
                  <td>{{ row.roleTitle }}</td>
                  <td>
                    <span
                      class="status-pill"
                      [class.status-active]="row.attendance === 'Present'"
                      [class.status-inactive]="row.attendance === 'Absent'"
                      [class.status-pending]="row.attendance === 'On Leave' || row.attendance === 'Not Marked'"
                    >
                      ● {{ row.attendance }}
                    </span>
                  </td>
                  <td>
                    <span class="time-cell">
                      <span class="material-symbols-outlined" aria-hidden="true">schedule</span>
                      {{ row.checkInTime || '--:--' }}
                    </span>
                  </td>
                  <td>
                    <span class="time-cell">
                      <span class="material-symbols-outlined" aria-hidden="true">schedule</span>
                      {{ row.checkOutTime || '--:--' }}
                    </span>
                  </td>
                  <td>
                    <span class="time-cell">
                      <span class="material-symbols-outlined" aria-hidden="true">calendar_today</span>
                      25 Sep 2026
                    </span>
                  </td>
                  <td>
                    <div class="wf-row-actions">
                      <button
                        type="button"
                        class="btn-primary btn-sm"
                        (click)="openUpdateAttendanceModal(row)"
                      >
                        Update
                      </button>
                      <button
                        type="button"
                        class="btn-outline-amber btn-sm"
                        (click)="openCorrectionView(row, 'today_attendance', '25 Sep 2026')"
                      >
                        Correction
                      </button>
                    </div>
                  </td>
                </tr>
                <tr *ngIf="paginatedTodayStaff().length === 0">
                  <td colspan="8" style="text-align: center; padding: 26px; color: #5c6b63;">
                    No employees match your attendance filters.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="table-footer">
            <span class="table-count-label">
              Showing {{ filteredTodayStaff().length === 0 ? 0 : (todayPage() - 1) * todayPageSize + 1 }} -
              {{ Math.min(todayPage() * todayPageSize, filteredTodayStaff().length) }} of {{ filteredTodayStaff().length }} employees
            </span>

            <div class="pagination-row">
              <button
                type="button"
                class="page-nav-btn"
                [disabled]="todayPage() <= 1"
                (click)="todayPage.set(todayPage() - 1)"
              >
                &lt;
              </button>
              <button
                type="button"
                class="page-num-btn"
                *ngFor="let p of todayPageNumbers()"
                [class.active]="p === todayPage()"
                (click)="todayPage.set(p)"
              >
                {{ p }}
              </button>
              <button
                type="button"
                class="page-nav-btn"
                [disabled]="todayPage() >= todayTotalPages()"
                (click)="todayPage.set(todayPage() + 1)"
              >
                &gt;
              </button>
            </div>
          </div>
        </div>
      </ng-container>

      <!-- =============================================================== -->
      <!-- VIEW 5: ATTENDANCE HISTORY (SA-M12-S15)                         -->
      <!-- =============================================================== -->
      <ng-container *ngIf="activeView() === 'attendance_history'">
        <div class="wf-header">
          <div class="wf-header-left">
            <span class="wf-icon-badge">
              <span class="material-symbols-outlined" aria-hidden="true">history</span>
            </span>
            <div>
              <h1 class="wf-title">Attendance History</h1>
              <p class="wf-subtitle">View and track staff attendance records with date range and status summary.</p>
            </div>
          </div>
        </div>

        <!-- Date Range + Presets Bar -->
        <div class="hist-filter-card">
          <div class="hist-date-row">
            <div class="field-group">
              <label class="field-label">From</label>
              <div class="input-icon-wrap">
                <input type="text" class="form-input" [(ngModel)]="historyFromDate" />
                <span class="material-symbols-outlined input-right-icon" aria-hidden="true">calendar_today</span>
              </div>
            </div>
            <div class="field-group">
              <label class="field-label">To</label>
              <div class="input-icon-wrap">
                <input type="text" class="form-input" [(ngModel)]="historyToDate" />
                <span class="material-symbols-outlined input-right-icon" aria-hidden="true">calendar_today</span>
              </div>
            </div>
            <div class="hist-preset-group">
              <button
                type="button"
                class="preset-btn"
                [class.active]="historyPreset() === 'Today'"
                (click)="setHistoryPreset('Today')"
              >
                Today
              </button>
              <button
                type="button"
                class="preset-btn"
                [class.active]="historyPreset() === '7 Days'"
                (click)="setHistoryPreset('7 Days')"
              >
                7 Days
              </button>
              <button
                type="button"
                class="preset-btn"
                [class.active]="historyPreset() === 'This Month'"
                (click)="setHistoryPreset('This Month')"
              >
                This Month
              </button>
              <button
                type="button"
                class="preset-btn"
                [class.active]="historyPreset() === 'Custom'"
                (click)="setHistoryPreset('Custom')"
              >
                Custom
              </button>
            </div>
          </div>
        </div>

        <!-- 3 Pastel KPI Cards -->
        <div class="att-pastel-grid-3">
          <div class="att-pastel-card att-card-mint" (click)="historyStatus.set('Present'); historyPage.set(1)">
            <span class="material-symbols-outlined att-pastel-icon" aria-hidden="true">groups</span>
            <div>
              <div class="att-pastel-label">Present</div>
              <div class="att-pastel-val">184</div>
            </div>
          </div>
          <div class="att-pastel-card att-card-red" (click)="historyStatus.set('Absent'); historyPage.set(1)">
            <span class="material-symbols-outlined att-pastel-icon" aria-hidden="true">groups</span>
            <div>
              <div class="att-pastel-label">Absent</div>
              <div class="att-pastel-val">21</div>
            </div>
          </div>
          <div class="att-pastel-card att-card-amber" (click)="historyStatus.set('On Leave'); historyPage.set(1)">
            <span class="material-symbols-outlined att-pastel-icon" aria-hidden="true">groups</span>
            <div>
              <div class="att-pastel-label">Leave</div>
              <div class="att-pastel-val">15</div>
            </div>
          </div>
        </div>

        <!-- Grouping Tabs + Search Bar -->
        <div class="hist-group-strip">
          <button
            type="button"
            class="group-seg-btn"
            [class.active]="historyGroupMode() === 'date'"
            (click)="historyGroupMode.set('date')"
          >
            <span class="material-symbols-outlined" aria-hidden="true">calendar_today</span>
            Group by Date
          </button>
          <button
            type="button"
            class="group-seg-btn"
            [class.active]="historyGroupMode() === 'staff'"
            (click)="historyGroupMode.set('staff')"
          >
            <span class="material-symbols-outlined" aria-hidden="true">groups</span>
            Group by Staff
          </button>
          <div class="dash-search-box">
            <span class="material-symbols-outlined dash-search-icon" aria-hidden="true">search</span>
            <input
              type="text"
              class="dash-search-input"
              placeholder="Search staff.."
              [ngModel]="historySearch()"
              (ngModelChange)="historySearch.set($event); historyPage.set(1)"
            />
          </div>
          <button
            type="button"
            class="icon-filter-btn"
            [class.active]="historyAdvancedOpen()"
            title="Toggle detailed filters"
            (click)="historyAdvancedOpen.set(!historyAdvancedOpen())"
          >
            <span class="material-symbols-outlined" aria-hidden="true">tune</span>
          </button>
        </div>

        <!-- Detailed Filter Row -->
        <div class="hist-filter-card" *ngIf="historyAdvancedOpen()">
          <div class="hist-adv-grid">
            <div class="field-group">
              <label class="field-label">Attendance Date</label>
              <div class="select-box">
                <span class="material-symbols-outlined select-prefix-icon" aria-hidden="true">calendar_today</span>
                <select class="filter-select" [ngModel]="historyDateLabel()" (ngModelChange)="historyDateLabel.set($event)">
                  <option value="01 Sep 2026 - 25 Sep 2026">01 Sep 2026 - 25 Sep 2026</option>
                  <option value="20 Sep 2026 - 25 Sep 2026">20 Sep 2026 - 25 Sep 2026</option>
                </select>
                <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
              </div>
            </div>

            <div class="field-group">
              <label class="field-label">Staff Name</label>
              <div class="dash-search-box" style="min-width: 0;">
                <span class="material-symbols-outlined dash-search-icon" aria-hidden="true">search</span>
                <input
                  type="text"
                  class="dash-search-input"
                  placeholder="Search or select staff..."
                  [ngModel]="historyStaffName()"
                  (ngModelChange)="historyStaffName.set($event)"
                />
              </div>
            </div>

            <div class="field-group">
              <label class="field-label">Staff ID</label>
              <input
                type="text"
                class="form-input"
                placeholder="Enter staff ID..."
                [ngModel]="historyStaffId()"
                (ngModelChange)="historyStaffId.set($event)"
              />
            </div>

            <div class="field-group">
              <label class="field-label">Attendance Status</label>
              <div class="status-tab-group">
                <button
                  type="button"
                  class="status-tab-pill"
                  [class.active]="historyStatus() === 'all'"
                  (click)="historyStatus.set('all')"
                >
                  All
                </button>
                <button
                  type="button"
                  class="status-tab-pill"
                  [class.active]="historyStatus() === 'Present'"
                  (click)="historyStatus.set('Present')"
                >
                  Present
                </button>
                <button
                  type="button"
                  class="status-tab-pill"
                  [class.active]="historyStatus() === 'Absent'"
                  (click)="historyStatus.set('Absent')"
                >
                  Absent
                </button>
                <button
                  type="button"
                  class="status-tab-pill"
                  [class.active]="historyStatus() === 'On Leave'"
                  (click)="historyStatus.set('On Leave')"
                >
                  On Leave
                </button>
              </div>
            </div>

            <div class="field-group">
              <label class="field-label">Shift</label>
              <div class="select-box">
                <select
                  class="form-select"
                  [ngModel]="historyShift()"
                  (ngModelChange)="historyShift.set($event)"
                >
                  <option value="all">Select shift...</option>
                  <option value="09:00 AM - 06:00 PM">09:00 AM - 06:00 PM</option>
                  <option value="06:00 AM - 02:00 PM">06:00 AM - 02:00 PM</option>
                </select>
                <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
              </div>
            </div>

            <div style="display: flex; flex-direction: column; gap: 6px;">
              <button type="button" class="btn-primary btn-sm" style="justify-content: center;" (click)="applyHistoryFilters()">
                <span class="material-symbols-outlined" aria-hidden="true">filter_alt</span>
                Apply Filters
              </button>
              <button type="button" class="btn-outline btn-sm" style="justify-content: center;" (click)="resetHistoryFilters()">
                <span class="material-symbols-outlined" aria-hidden="true">refresh</span>
                Reset
              </button>
            </div>
          </div>
        </div>

        <!-- History Table -->
        <div class="table-card" *ngIf="historyGroupMode() === 'date'">
          <div class="table-scroll">
            <table class="wf-table">
              <thead>
                <tr>
                  <th>DATE ▾</th>
                  <th>STAFF NAME</th>
                  <th>STAFF ID</th>
                  <th>ROLE</th>
                  <th>SHIFT</th>
                  <th>CHECK-IN</th>
                  <th>CHECK-OUT</th>
                  <th>ATTENDANCE STATUS</th>
                  <th>ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let h of paginatedAttendanceHistory()">
                  <td>
                    <span class="time-cell">
                      <span class="material-symbols-outlined" aria-hidden="true">calendar_today</span>
                      <span class="staff-id-text">{{ h.date }}</span>
                    </span>
                  </td>
                  <td>
                    <div class="staff-name-cell">
                      <span class="staff-avatar-chip">
                        <span class="material-symbols-outlined" aria-hidden="true">person</span>
                      </span>
                      <span class="staff-name-strong">{{ h.staffName }}</span>
                    </div>
                  </td>
                  <td><span class="staff-id-badge">{{ h.staffId }}</span></td>
                  <td>{{ h.role }}</td>
                  <td>{{ h.shift }}</td>
                  <td><span class="staff-id-text">{{ h.checkIn }}</span></td>
                  <td><span class="staff-id-text">{{ h.checkOut }}</span></td>
                  <td>
                    <span
                      class="status-pill"
                      [class.status-active]="h.status === 'Present'"
                      [class.status-inactive]="h.status === 'Absent'"
                      [class.status-pending]="h.status === 'On Leave'"
                    >
                      ● {{ h.status }}
                    </span>
                  </td>
                  <td>
                    <div class="row-actions">
                      <button type="button" class="view-pill-btn" (click)="openHistoryStaffDetail(h)">
                        <span class="material-symbols-outlined" aria-hidden="true">visibility</span>
                        View
                      </button>
                      <button
                        type="button"
                        class="kebab-btn"
                        title="Record actions"
                        (click)="toggleRowMenu(h.id, $event)"
                      >
                        <span class="material-symbols-outlined" aria-hidden="true">more_vert</span>
                      </button>
                      <div class="row-menu-popover" *ngIf="openMenuStaffId() === h.id">
                        <button type="button" class="row-menu-item" (click)="openHistoryStaffDetail(h)">
                          <span class="material-symbols-outlined" aria-hidden="true">person</span>
                          View Staff Details
                        </button>
                        <button type="button" class="row-menu-item" (click)="openHistoryCorrection(h)">
                          <span class="material-symbols-outlined" aria-hidden="true">edit_calendar</span>
                          Request Correction
                        </button>
                      </div>
                    </div>
                  </td>
                </tr>
                <tr *ngIf="paginatedAttendanceHistory().length === 0">
                  <td colspan="9" style="text-align: center; padding: 26px; color: #5c6b63;">
                    No attendance history records match your filters.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="table-footer">
            <span class="table-count-label">
              Showing {{ filteredAttendanceHistory().length === 0 ? 0 : (historyPage() - 1) * historyPageSize + 1 }} -
              {{ Math.min(historyPage() * historyPageSize, filteredAttendanceHistory().length) }} of {{ filteredAttendanceHistory().length }} records
            </span>
            <div class="pagination-row">
              <button
                type="button"
                class="page-nav-btn"
                [disabled]="historyPage() <= 1"
                (click)="historyPage.set(historyPage() - 1)"
              >
                &lt;
              </button>
              <button
                type="button"
                class="page-num-btn"
                *ngFor="let p of historyPageNumbers()"
                [class.active]="p === historyPage()"
                (click)="historyPage.set(p)"
              >
                {{ p }}
              </button>
              <button
                type="button"
                class="page-nav-btn"
                [disabled]="historyPage() >= historyTotalPages()"
                (click)="historyPage.set(historyPage() + 1)"
              >
                &gt;
              </button>
            </div>
          </div>
        </div>

        <!-- Group by Staff View -->
        <div class="table-card" *ngIf="historyGroupMode() === 'staff'">
          <div class="table-scroll">
            <table class="wf-table">
              <thead>
                <tr>
                  <th>STAFF NAME</th>
                  <th>STAFF ID</th>
                  <th>ROLE</th>
                  <th>PRESENT DAYS</th>
                  <th>ABSENT DAYS</th>
                  <th>LEAVE DAYS</th>
                  <th>ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let g of groupedHistoryByStaff()">
                  <td>
                    <div class="staff-name-cell">
                      <span class="staff-avatar-chip">
                        <span class="material-symbols-outlined" aria-hidden="true">person</span>
                      </span>
                      <span class="staff-name-strong">{{ g.staffName }}</span>
                    </div>
                  </td>
                  <td><span class="staff-id-badge">{{ g.staffId }}</span></td>
                  <td>{{ g.role }}</td>
                  <td><span class="status-pill status-active">{{ g.present }}</span></td>
                  <td><span class="status-pill status-inactive">{{ g.absent }}</span></td>
                  <td><span class="status-pill status-pending">{{ g.leave }}</span></td>
                  <td>
                    <button type="button" class="view-pill-btn" (click)="openHistoryStaffDetailById(g.staffId)">
                      <span class="material-symbols-outlined" aria-hidden="true">visibility</span>
                      View
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </ng-container>

      <!-- =============================================================== -->
      <!-- VIEW 6: STAFF DETAILS (SA-M12-S13)                              -->
      <!-- =============================================================== -->
      <ng-container *ngIf="activeView() === 'staff_detail' && activeDetailStaff() as st">
        <div class="wf-header">
          <div class="wf-header-left">
            <span class="wf-icon-badge">
              <span class="material-symbols-outlined" aria-hidden="true">groups</span>
            </span>
            <div>
              <h1 class="wf-title">Staff Details</h1>
              <p class="wf-subtitle">View and manage staff member information, attendance, responsibilities, and account status.</p>
            </div>
          </div>
          <div class="wf-header-actions">
            <button type="button" class="btn-outline" (click)="navigateView('staff_list')">
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
              Staff List
            </button>
            <button type="button" class="btn-outline" (click)="editStaffInWizard(st)">
              <span class="material-symbols-outlined" aria-hidden="true">edit</span>
              Edit
            </button>
          </div>
        </div>

        <div class="detail-grid-main">
          <!-- Left Column -->
          <div class="detail-col-stack">
            <!-- Hero Summary Card -->
            <div class="detail-hero-card">
              <div class="detail-hero-top">
                <div class="detail-hero-person">
                  <span class="detail-avatar-lg">
                    <span class="material-symbols-outlined" aria-hidden="true">person</span>
                  </span>
                  <div>
                    <div class="detail-name-row">
                      <h2 class="detail-person-name">{{ st.name }}</h2>
                      <span
                        class="status-pill"
                        [class.status-active]="st.status === 'Active'"
                        [class.status-pending]="st.status === 'Pending'"
                        [class.status-inactive]="st.status === 'Inactive'"
                      >
                        {{ st.status }}
                      </span>
                    </div>
                    <p class="detail-role-sub">{{ st.roleTitle }}</p>
                  </div>
                </div>

                <div class="detail-hero-controls">
                  <div class="att-pill-wrap">
                    <select
                      class="att-select"
                      [ngClass]="attendanceClass(st.attendance)"
                      [ngModel]="st.attendance"
                      (ngModelChange)="updateAttendance(st, $event)"
                    >
                      <option value="Present">● Present</option>
                      <option value="Absent">● Absent</option>
                      <option value="On Leave">● On Leave</option>
                      <option value="Not Marked">● Not Marked</option>
                    </select>
                    <span class="material-symbols-outlined att-chevron" aria-hidden="true">expand_more</span>
                  </div>
                  <button type="button" class="btn-primary btn-sm" (click)="openUpdateAttendanceModal(st)">
                    Update
                  </button>
                </div>
              </div>

              <div class="detail-meta-strip">
                <span class="time-cell">
                  <span class="material-symbols-outlined" aria-hidden="true">calendar_today</span>
                  25 Sep 2026
                </span>
                <span class="time-cell">
                  <span class="material-symbols-outlined" aria-hidden="true">schedule</span>
                  Check-in: <strong>{{ st.checkInTime || '09:02 AM' }}</strong>
                </span>
                <span class="time-cell">
                  <span class="material-symbols-outlined" aria-hidden="true">schedule</span>
                  Check-out: <strong>{{ st.checkOutTime || '06:05 PM' }}</strong>
                </span>
              </div>
            </div>

            <!-- Profile Information -->
            <tohfa-section-card title="Profile Information" icon="description" headerTone="peach">
              <div class="detail-kv-grid">
                <div>
                  <div class="review-kv-label">Email Address</div>
                  <div class="review-kv-val">{{ st.email }}</div>
                </div>
                <div>
                  <div class="review-kv-label">Mobile Number</div>
                  <div class="review-kv-val">{{ st.mobile }}</div>
                </div>
                <div>
                  <div class="review-kv-label">Role</div>
                  <div class="review-kv-val">{{ st.roleTitle }}</div>
                </div>
                <div>
                  <div class="review-kv-label">Account Created</div>
                  <div class="review-kv-val">{{ st.joinedDate }}</div>
                </div>
                <div>
                  <div class="review-kv-label">Staff ID</div>
                  <div class="review-kv-val">{{ st.id }}</div>
                </div>
                <div>
                  <div class="review-kv-label">Last Login</div>
                  <div class="review-kv-val">{{ st.lastLogin || '02 Nov 2026, 09:24 AM' }}</div>
                </div>
                <div>
                  <div class="review-kv-label">Assigned zone / Warehouse</div>
                  <div class="review-kv-val">{{ st.warehouse }}</div>
                </div>
                <div>
                  <div class="review-kv-label">Status</div>
                  <div style="margin-top: 4px;">
                    <span
                      class="status-pill"
                      [class.status-active]="st.status === 'Active'"
                      [class.status-pending]="st.status === 'Pending'"
                      [class.status-inactive]="st.status === 'Inactive'"
                    >
                      {{ st.status }}
                    </span>
                  </div>
                </div>
              </div>
            </tohfa-section-card>

            <!-- Attendance Summary -->
            <tohfa-section-card
              title="Attendance Summary"
              icon="event_note"
              headerTone="peach"
              actionLabel="Edit"
              (actionClick)="openCorrectionView(st)"
            >
              <div class="att-summary-tiles">
                <div class="att-tile att-tile-present">
                  <span class="material-symbols-outlined" style="color: #16794c;" aria-hidden="true">event_available</span>
                  <div>
                    <div class="att-tile-label">Present</div>
                    <div class="att-tile-val">{{ st.presentDays ?? 22 }} days</div>
                  </div>
                </div>
                <div class="att-tile att-tile-absent">
                  <span class="material-symbols-outlined" style="color: #b46d0e;" aria-hidden="true">event_busy</span>
                  <div>
                    <div class="att-tile-label">Absent</div>
                    <div class="att-tile-val">{{ st.absentDays ?? 2 }} days</div>
                  </div>
                </div>
                <div class="att-tile att-tile-leave">
                  <span class="material-symbols-outlined" style="color: #c98a02;" aria-hidden="true">calendar_today</span>
                  <div>
                    <div class="att-tile-label">Leave</div>
                    <div class="att-tile-val">{{ st.leaveDays ?? 1 }} day</div>
                  </div>
                </div>
              </div>
            </tohfa-section-card>
          </div>

          <!-- Right Column -->
          <div class="detail-col-stack">
            <tohfa-section-card title="Responsibility Summary" icon="layers" headerTone="peach">
              <div class="chip-tags">
                <span class="chip-tag" *ngFor="let r of staffResponsibilities(st)">{{ r }}</span>
              </div>
            </tohfa-section-card>

            <tohfa-section-card title="Activity" icon="history" headerTone="peach">
              <div class="timeline-list">
                <div class="timeline-item">
                  <span class="timeline-dot"></span>
                  <span>Profile Created</span>
                </div>
                <div class="timeline-item">
                  <span class="timeline-dot"></span>
                  <span>Assigned to {{ st.warehouse.replace(' Warehouse', '') }}</span>
                </div>
                <div class="timeline-item">
                  <span class="timeline-dot"></span>
                  <span>Attendance Recorded</span>
                </div>
              </div>
            </tohfa-section-card>

            <div class="detail-danger-actions">
              <button
                type="button"
                class="btn-danger-solid"
                *ngIf="st.status === 'Active'"
                (click)="deactivateStaff(st)"
              >
                Deactivate
              </button>
              <button
                type="button"
                class="btn-primary"
                *ngIf="st.status !== 'Active'"
                (click)="activateStaff(st)"
              >
                Activate
              </button>
              <button type="button" class="btn-danger-outline" (click)="endActiveSessions(st)">
                End active sessions
              </button>
            </div>
          </div>
        </div>
      </ng-container>

      <!-- =============================================================== -->
      <!-- VIEW 7: ATTENDANCE CORRECTION                                   -->
      <!-- =============================================================== -->
      <ng-container *ngIf="activeView() === 'attendance_correction' && activeDetailStaff() as corrStaff">
        <div class="wf-header">
          <div class="wf-header-left">
            <span class="wf-icon-badge">
              <span class="material-symbols-outlined" aria-hidden="true">edit_calendar</span>
            </span>
            <div>
              <h1 class="wf-title">Attendance Correction</h1>
              <p class="wf-subtitle">Update and submit corrections for an employee's attendance record.</p>
            </div>
          </div>
          <div class="wf-header-actions">
            <button type="button" class="btn-outline btn-sm" (click)="cancelCorrection(corrStaff)">
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
              {{
                correctionReturnView() === 'today_attendance'
                  ? "Back to Today's Attendance"
                  : correctionReturnView() === 'attendance_history'
                    ? 'Back to History'
                    : 'Back to Profile'
              }}
            </button>
          </div>
        </div>

        <div class="corr-grid-main">
          <!-- Left Info Column -->
          <div class="detail-col-stack">
            <div class="detail-hero-card">
              <div class="detail-hero-person">
                <span class="detail-avatar-lg">
                  <span class="material-symbols-outlined" aria-hidden="true">person</span>
                </span>
                <div>
                  <div class="detail-person-name" style="font-size: 14.5px;">{{ corrStaff.name }}</div>
                  <div class="detail-name-row" style="margin-top: 3px;">
                    <span class="emp-cell-sub">ID: {{ corrStaff.id }}</span>
                    <span
                      class="status-pill"
                      [class.status-active]="corrStaff.status === 'Active'"
                      [class.status-pending]="corrStaff.status === 'Pending'"
                      [class.status-inactive]="corrStaff.status === 'Inactive'"
                    >
                      {{ corrStaff.status }}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <tohfa-section-card title="Attendance Record" icon="event_note" headerTone="peach">
              <div class="corr-record-row">
                <span style="color: #5c6b63;">Attendance Date</span>
                <strong>{{ correctionForm.originalDate }}</strong>
              </div>
              <div class="corr-record-row">
                <span style="color: #5c6b63;">Shift</span>
                <strong>{{ corrStaff.shift }}</strong>
              </div>
              <div class="corr-record-row">
                <span style="color: #5c6b63;">Current Status</span>
                <span
                  class="status-pill"
                  [class.status-active]="corrStaff.attendance === 'Present'"
                  [class.status-inactive]="corrStaff.attendance === 'Absent'"
                  [class.status-pending]="corrStaff.attendance === 'On Leave' || corrStaff.attendance === 'Not Marked'"
                >
                  {{ corrStaff.attendance }}
                </span>
              </div>
            </tohfa-section-card>
          </div>

          <!-- Right Correction Form -->
          <div class="detail-col-stack">
            <tohfa-section-card title="Correction Details" icon="description" headerTone="peach">
              <div class="form-stack">
                <div class="form-grid-2">
                  <div class="field-group">
                    <label class="field-label">Select Date <span class="req-star">*</span></label>
                    <div class="input-icon-wrap">
                      <input type="text" class="form-input" [(ngModel)]="correctionForm.date" />
                      <span class="material-symbols-outlined input-right-icon" aria-hidden="true">calendar_today</span>
                    </div>
                  </div>
                  <div class="field-group">
                    <label class="field-label">Updated Status <span class="req-star">*</span></label>
                    <div class="select-box">
                      <select class="form-select" [(ngModel)]="correctionForm.status">
                        <option value="Present">Present</option>
                        <option value="Absent">Absent</option>
                        <option value="On Leave">On Leave</option>
                      </select>
                      <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                    </div>
                  </div>
                  <div class="field-group">
                    <label class="field-label">Check-in Time <span class="req-star">*</span></label>
                    <div class="input-icon-wrap">
                      <input type="text" class="form-input" [(ngModel)]="correctionForm.checkIn" />
                      <span class="material-symbols-outlined input-right-icon" aria-hidden="true">schedule</span>
                    </div>
                  </div>
                  <div class="field-group">
                    <label class="field-label">Check-out Time <span class="req-star">*</span></label>
                    <div class="input-icon-wrap">
                      <input type="text" class="form-input" [(ngModel)]="correctionForm.checkOut" />
                      <span class="material-symbols-outlined input-right-icon" aria-hidden="true">schedule</span>
                    </div>
                  </div>
                </div>

                <div class="field-group">
                  <label class="field-label">Reason Category <span class="req-star">*</span></label>
                  <div class="select-box">
                    <select class="form-select" [(ngModel)]="correctionForm.category">
                      <option value="Missed Punch / Incorrect Marking">Missed Punch / Incorrect Marking</option>
                      <option value="Biometric Sync Failure">Biometric Sync Failure</option>
                      <option value="Approved Field Duty">Approved Field Duty</option>
                      <option value="Shift Swap Approved">Shift Swap Approved</option>
                    </select>
                    <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
                  </div>
                </div>

                <div class="field-group">
                  <label class="field-label">Reason / Remarks <span class="req-star">*</span></label>
                  <div class="textarea-box">
                    <textarea
                      class="form-textarea"
                      maxlength="250"
                      placeholder="Enter reason or remarks for the correction..."
                      [(ngModel)]="correctionForm.remarks"
                    ></textarea>
                    <span class="char-counter">{{ correctionForm.remarks.length }} / 250</span>
                  </div>
                </div>
              </div>
            </tohfa-section-card>

            <div class="wizard-footer-bar">
              <div class="wizard-footer-right">
                <button type="button" class="btn-outline" (click)="cancelCorrection(corrStaff)">
                  Cancel
                </button>
                <button type="button" class="btn-primary" (click)="openReviewCorrectionModal(corrStaff)">
                  Review Correction
                </button>
              </div>
            </div>
          </div>
        </div>
      </ng-container>
    </div>

    <!-- Staff Account Created Successfully Modal (SA-M12-S11) -->
    <div class="modal-backdrop" *ngIf="createdStaffSummary() as created" (click)="createdStaffSummary.set(null)">
      <div class="success-modal-card" (click)="$event.stopPropagation()">
        <button type="button" class="modal-close-btn success-close-abs" (click)="createdStaffSummary.set(null)">
          <span class="material-symbols-outlined" aria-hidden="true">close</span>
        </button>

        <span class="success-circle-badge">
          <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
        </span>

        <h3 class="success-title">Staff Account Created Successfully!</h3>
        <p class="success-sub">The staff account has been created and is now active.</p>

        <div class="success-summary-box">
          <span class="staff-avatar-chip" style="background: #e6f6ed; color: #16794c; width: 34px; height: 34px;">
            <span class="material-symbols-outlined" aria-hidden="true">person</span>
          </span>
          <div>
            <div class="review-kv-label">Name</div>
            <div class="review-kv-val">{{ created.staff.name }}</div>
          </div>
          <div>
            <div class="review-kv-label">Role</div>
            <div style="margin-top: 2px;">
              <span class="summary-role-badge">{{ created.displayRole }}</span>
            </div>
          </div>
          <div>
            <div class="review-kv-label">Employee ID</div>
            <div class="review-kv-val">{{ created.staff.employeeCode || created.staff.id }}</div>
          </div>
        </div>

        <div class="success-actions-row">
          <button
            type="button"
            class="btn-outline"
            style="justify-content: center;"
            (click)="openCreatedStaffDetails(created.staff)"
          >
            <span class="material-symbols-outlined" aria-hidden="true">visibility</span>
            View Staff Details
          </button>
          <button
            type="button"
            class="btn-primary"
            style="justify-content: center;"
            (click)="createdStaffSummary.set(null); openCreateWizard(1)"
          >
            <span class="material-symbols-outlined" aria-hidden="true">add</span>
            Create Another Account
          </button>
        </div>
      </div>
    </div>

    <!-- Update Attendance Modal (SA-M12-S12a) -->
    <div class="modal-backdrop" *ngIf="attendanceModalStaff() as attSt" (click)="attendanceModalStaff.set(null)">
      <div class="modal-card" style="max-width: 560px;" (click)="$event.stopPropagation()">
        <div class="modal-head">
          <div style="display: flex; align-items: center; gap: 10px;">
            <span class="wf-icon-badge" style="width: 32px; height: 32px;">
              <span class="material-symbols-outlined" style="font-size: 17px;" aria-hidden="true">event_note</span>
            </span>
            <h3 class="modal-title">{{ attSt.name }} - Update Attendance</h3>
          </div>
          <button type="button" class="modal-close-btn" (click)="attendanceModalStaff.set(null)">
            <span class="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>

        <div class="modal-body">
          <div class="form-grid-3" style="grid-template-columns: 1fr 1fr 1fr;">
            <div class="field-group">
              <label class="field-label">Status <span class="req-star">*</span></label>
              <div class="select-box">
                <select class="form-select" [(ngModel)]="attModalForm.status">
                  <option value="Present">● Present</option>
                  <option value="Absent">● Absent</option>
                  <option value="On Leave">● On Leave</option>
                  <option value="Not Marked">● Not Marked</option>
                </select>
                <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
              </div>
            </div>

            <div class="field-group">
              <label class="field-label">Check-in Time</label>
              <div class="input-icon-wrap">
                <input type="text" class="form-input" placeholder="--:--" [(ngModel)]="attModalForm.checkIn" />
                <span class="material-symbols-outlined input-right-icon" aria-hidden="true">schedule</span>
              </div>
            </div>

            <div class="field-group">
              <label class="field-label">Check-out Time</label>
              <div class="input-icon-wrap">
                <input type="text" class="form-input" placeholder="--:--" [(ngModel)]="attModalForm.checkOut" />
                <span class="material-symbols-outlined input-right-icon" aria-hidden="true">schedule</span>
              </div>
            </div>
          </div>

          <div class="field-group">
            <label class="field-label">Reason (Optional)</label>
            <div class="select-box">
              <select class="form-select" [(ngModel)]="attModalForm.reason">
                <option value="">Select reason</option>
                <option value="Sick Leave">Sick Leave</option>
                <option value="Personal Emergency">Personal Emergency</option>
                <option value="Field Duty">Field Duty</option>
                <option value="Late Arrival">Late Arrival</option>
                <option value="Uninformed Absence">Uninformed Absence</option>
              </select>
              <span class="material-symbols-outlined select-chevron-icon" aria-hidden="true">expand_more</span>
            </div>
          </div>
        </div>

        <div class="modal-foot" style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
          <button type="button" class="btn-outline" style="justify-content: center;" (click)="attendanceModalStaff.set(null)">
            Cancel
          </button>
          <button type="button" class="btn-primary" style="justify-content: center;" (click)="saveAttendanceModal(attSt)">
            Update Attendance
          </button>
        </div>
      </div>
    </div>

    <!-- Review Correction Modal -->
    <div class="modal-backdrop" *ngIf="reviewCorrectionModalStaff() as revSt" (click)="reviewCorrectionModalStaff.set(null)">
      <div class="success-modal-card" (click)="$event.stopPropagation()">
        <button type="button" class="modal-close-btn success-close-abs" (click)="reviewCorrectionModalStaff.set(null)">
          <span class="material-symbols-outlined" aria-hidden="true">close</span>
        </button>

        <span class="success-circle-badge">
          <span class="material-symbols-outlined" aria-hidden="true">event_available</span>
        </span>

        <h3 class="success-title">Review Correction</h3>
        <p class="success-sub">Please review the attendance correction details before confirming.</p>

        <div class="review-modal-list">
          <div class="review-modal-row">
            <span style="color: #5c6b63;">Staff name</span>
            <strong>{{ revSt.name }}</strong>
          </div>
          <div class="review-modal-row">
            <span style="color: #5c6b63;">Staff ID</span>
            <strong>{{ revSt.id }}</strong>
          </div>
          <div class="review-modal-row">
            <span style="color: #5c6b63;">Attendance Date</span>
            <strong>{{ correctionForm.originalDate }}</strong>
          </div>
          <div class="review-modal-row">
            <span style="color: #5c6b63;">Shift</span>
            <strong>{{ revSt.shift }}</strong>
          </div>
          <div class="review-modal-row">
            <span style="color: #5c6b63;">Current Status</span>
            <span
              class="status-pill"
              [class.status-active]="revSt.attendance === 'Present'"
              [class.status-inactive]="revSt.attendance === 'Absent'"
              [class.status-pending]="revSt.attendance === 'On Leave' || revSt.attendance === 'Not Marked'"
            >
              {{ revSt.attendance }}
            </span>
          </div>
          <div class="review-modal-row">
            <span style="color: #5c6b63;">Updated Status</span>
            <span
              class="status-pill"
              [class.status-active]="correctionForm.status === 'Present'"
              [class.status-inactive]="correctionForm.status === 'Absent'"
              [class.status-pending]="correctionForm.status === 'On Leave'"
            >
              {{ correctionForm.status }}
            </span>
          </div>
          <div class="review-modal-row">
            <span style="color: #5c6b63;">Reason Category</span>
            <strong>{{ correctionForm.category }}</strong>
          </div>
        </div>

        <div class="success-actions-row">
          <button type="button" class="btn-outline" style="justify-content: center;" (click)="reviewCorrectionModalStaff.set(null)">
            Edit Details
          </button>
          <button type="button" class="btn-primary" style="justify-content: center;" (click)="submitCorrection(revSt)">
            Confirm Correction
          </button>
        </div>
      </div>
    </div>

    <!-- Action Feedback Toast -->
    <div class="toast-banner" *ngIf="toastMessage()">
      <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
      <span>{{ toastMessage() }}</span>
    </div>
  `,
})
export class WorkforceStaffComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly Math = Math;
  readonly wizardSteps = WIZARD_STEPS;
  readonly pageSize = 10;
  readonly todayPageSize = 4;
  readonly historyPageSize = 6;

  readonly activeView = signal<WorkforceView>('dashboard');
  readonly wizardStep = signal<number>(1);
  readonly staffList = signal<StaffMember[]>(createSeedStaff());

  // Dashboard state
  readonly dashSearch = signal('');
  readonly dashFiltersOpen = signal(false);
  readonly dashRoleChip = signal<'all' | StaffRoleCategory>('all');

  // Staff list filter & pagination state
  readonly listSearch = signal('');
  readonly listRoleFilter = signal('all');
  readonly listLocationFilter = signal('all');
  readonly listStatusFilter = signal('all');
  readonly listAttendanceFilter = signal('all');
  readonly currentPage = signal(1);

  // Today's Attendance state
  readonly todaySearch = signal('');
  readonly todayStatusFilter = signal('all');
  readonly todayRoleFilter = signal('all');
  readonly todayZoneFilter = signal('all');
  readonly todayPage = signal(1);

  // Attendance History state
  historyFromDate = '01 Sep 2026';
  historyToDate = '25 Sep 2026';
  readonly historyPreset = signal<'Today' | '7 Days' | 'This Month' | 'Custom'>('This Month');
  readonly historyGroupMode = signal<'date' | 'staff'>('date');
  readonly historySearch = signal('');
  readonly historyAdvancedOpen = signal(true);
  readonly historyDateLabel = signal('01 Sep 2026 - 25 Sep 2026');
  readonly historyStaffName = signal('');
  readonly historyStaffId = signal('');
  readonly historyStatus = signal<'all' | 'Present' | 'Absent' | 'On Leave'>('all');
  readonly historyShift = signal('all');
  readonly historyPage = signal(1);

  // Overlay & detail UI state
  readonly fromDashboard = signal(false);
  readonly openMenuStaffId = signal<string | null>(null);
  readonly selectedStaff = signal<StaffMember | null>(null);
  readonly createdStaffSummary = signal<{ staff: StaffMember; displayRole: string } | null>(null);
  readonly attendanceModalStaff = signal<StaffMember | null>(null);
  readonly reviewCorrectionModalStaff = signal<StaffMember | null>(null);
  readonly correctionReturnView = signal<WorkforceView>('staff_detail');
  readonly toastMessage = signal<string | null>(null);

  attModalForm = {
    status: 'Absent' as AttendanceStatus,
    checkIn: '',
    checkOut: '',
    reason: '',
  };

  correctionForm = {
    originalDate: '04 Nov 2026',
    date: '20 Oct 2026',
    status: 'Present' as AttendanceStatus,
    checkIn: '09:15 AM',
    checkOut: '06:05 PM',
    category: 'Missed Punch / Incorrect Marking',
    remarks: '',
  };

  // Wizard Draft State
  draft = this.createEmptyDraft();

  readonly attendanceHistory: AttendanceHistoryRow[] = [
    { id: 'H-01', date: '25 Sep 2026', staffId: 'STF-0005', staffName: 'Arun Kumar', role: 'Driver', shift: '09:00 AM - 06:00 PM', checkIn: '09:02 AM', checkOut: '06:10 PM', status: 'Present', warehouse: 'Ooty Warehouse' },
    { id: 'H-02', date: '24 Sep 2026', staffId: 'STF-0005', staffName: 'Arun Kumar', role: 'Driver', shift: '09:00 AM - 06:00 PM', checkIn: '09:05 AM', checkOut: '06:04 PM', status: 'Present', warehouse: 'Ooty Warehouse' },
    { id: 'H-03', date: '23 Sep 2026', staffId: 'STF-0005', staffName: 'Arun Kumar', role: 'Driver', shift: '09:00 AM - 06:00 PM', checkIn: '—', checkOut: '—', status: 'On Leave', warehouse: 'Ooty Warehouse' },
    { id: 'H-04', date: '25 Sep 2026', staffId: 'ADM-0009', staffName: 'Priya Nair', role: 'Warehouse Admin', shift: '09:00 AM - 06:00 PM', checkIn: '08:52 AM', checkOut: '06:15 PM', status: 'Present', warehouse: 'Coonoor Warehouse' },
    { id: 'H-05', date: '24 Sep 2026', staffId: 'STF-0004', staffName: 'Mahesh T', role: 'Driver', shift: '06:00 AM - 02:00 PM', checkIn: '06:04 AM', checkOut: '02:08 PM', status: 'Present', warehouse: 'Ooty Warehouse' },
    { id: 'H-06', date: '24 Sep 2026', staffId: 'ADM-0010', staffName: 'Kavitha R', role: 'Sub Warehouse Admin', shift: '09:00 AM - 06:00 PM', checkIn: '—', checkOut: '—', status: 'Absent', warehouse: 'Kotagiri Warehouse' },
  ];

  // Live Computed KPI Metrics
  readonly adminCount = computed(() => this.staffList().filter((s) => s.roleCategory === 'admin').length);
  readonly warehouseCount = computed(() => this.staffList().filter((s) => s.roleCategory === 'warehouse').length);
  readonly warehouseActiveCount = computed(
    () => this.staffList().filter((s) => s.roleCategory === 'warehouse' && s.status === 'Active').length,
  );
  readonly driverCount = computed(() => this.staffList().filter((s) => s.roleCategory === 'driver').length);
  readonly driverActiveCount = computed(
    () => this.staffList().filter((s) => s.roleCategory === 'driver' && s.status === 'Active').length,
  );
  readonly presentCount = computed(() => this.staffList().filter((s) => s.attendance === 'Present').length);
  readonly absentCount = computed(() => this.staffList().filter((s) => s.attendance === 'Absent').length);
  readonly trackedAttendanceTotal = computed(() => this.presentCount() + this.absentCount());
  readonly pendingActivationCount = computed(() => this.staffList().filter((s) => s.status === 'Pending').length);
  readonly leaveAndUnmarkedCount = computed(
    () => this.staffList().filter((s) => s.attendance === 'On Leave' || s.attendance === 'Not Marked').length,
  );
  readonly maxRoleCount = computed(() => Math.max(this.warehouseCount(), this.driverCount(), this.adminCount(), 1));

  readonly currentStepMeta = computed(
    (): WizardStepMeta => WIZARD_STEPS.find((s) => s.step === this.wizardStep()) ?? WIZARD_STEPS[0]!,
  );

  readonly dashboardDirectoryRows = computed(() => {
    const q = this.dashSearch().trim().toLowerCase();
    const roleFilter = this.dashRoleChip();
    let rows = this.staffList();

    if (roleFilter !== 'all') {
      rows = rows.filter((s) => s.roleCategory === roleFilter);
    }
    if (q) {
      rows = rows.filter(
        (s) =>
          s.id.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.roleTitle.toLowerCase().includes(q) ||
          s.warehouse.toLowerCase().includes(q) ||
          s.mobile.toLowerCase().includes(q),
      );
      return rows.slice(0, 6);
    }
    const featured = rows.filter((s) => s.featuredDashboard);
    return featured.length > 0 ? featured : rows.slice(0, 2);
  });

  readonly filteredStaff = computed(() => {
    const q = this.listSearch().trim().toLowerCase();
    const role = this.listRoleFilter();
    const loc = this.listLocationFilter();
    const status = this.listStatusFilter();
    const att = this.listAttendanceFilter();

    return this.staffList().filter((s) => {
      if (q) {
        const hit =
          s.id.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.mobile.toLowerCase().includes(q) ||
          s.roleTitle.toLowerCase().includes(q);
        if (!hit) return false;
      }
      if (role !== 'all') {
        if (role === 'Admin') {
          if (s.roleCategory !== 'admin') return false;
        } else if (s.roleTitle !== role) {
          return false;
        }
      }
      if (loc !== 'all' && s.warehouse !== loc) return false;
      if (status !== 'all' && s.status !== status) return false;
      if (att !== 'all' && s.attendance !== att) return false;
      return true;
    });
  });

  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.filteredStaff().length / this.pageSize)));

  readonly pageNumbers = computed(() => {
    const total = this.totalPages();
    return Array.from({ length: total }, (_, idx) => idx + 1);
  });

  readonly paginatedStaff = computed(() => {
    const page = Math.min(this.currentPage(), this.totalPages());
    const start = (page - 1) * this.pageSize;
    return this.filteredStaff().slice(start, start + this.pageSize);
  });

  readonly nextGeneratedStaffId = computed(() => {
    const prefix = this.draft.roleTitle.includes('Admin') ? 'ADM' : 'STF';
    const nextNum = this.staffList().length + 1;
    return `${prefix}-${String(nextNum).padStart(4, '0')}`;
  });

  readonly activeDetailStaff = computed<StaffMember | null>(() => {
    return this.selectedStaff() ?? this.staffList()[0] ?? null;
  });

  readonly todayZoneStaff = computed(() => {
    const zone = this.todayZoneFilter();
    return zone === 'all' ? this.staffList() : this.staffList().filter((s) => s.warehouse === zone);
  });

  readonly todayPresentCount = computed(() => this.todayZoneStaff().filter((s) => s.attendance === 'Present').length);
  readonly todayAbsentCount = computed(() => this.todayZoneStaff().filter((s) => s.attendance === 'Absent').length);
  readonly todayLeaveCount = computed(() => this.todayZoneStaff().filter((s) => s.attendance === 'On Leave').length);

  readonly filteredTodayStaff = computed(() => {
    const q = this.todaySearch().trim().toLowerCase();
    const status = this.todayStatusFilter();
    const role = this.todayRoleFilter();

    return this.todayZoneStaff().filter((s) => {
      if (q && !s.name.toLowerCase().includes(q) && !s.id.toLowerCase().includes(q)) return false;
      if (status !== 'all' && s.attendance !== status) return false;
      if (role !== 'all' && s.roleTitle !== role) return false;
      return true;
    });
  });

  readonly todayTotalPages = computed(() =>
    Math.max(1, Math.ceil(this.filteredTodayStaff().length / this.todayPageSize)),
  );

  readonly todayPageNumbers = computed(() =>
    Array.from({ length: Math.min(5, this.todayTotalPages()) }, (_, idx) => idx + 1),
  );

  readonly paginatedTodayStaff = computed(() => {
    const page = Math.min(this.todayPage(), this.todayTotalPages());
    const start = (page - 1) * this.todayPageSize;
    return this.filteredTodayStaff().slice(start, start + this.todayPageSize);
  });

  readonly filteredAttendanceHistory = computed(() => {
    const q = this.historySearch().trim().toLowerCase();
    const sName = this.historyStaffName().trim().toLowerCase();
    const sId = this.historyStaffId().trim().toLowerCase();
    const status = this.historyStatus();
    const shift = this.historyShift();

    return this.attendanceHistory.filter((h) => {
      if (q && !h.staffName.toLowerCase().includes(q) && !h.staffId.toLowerCase().includes(q)) return false;
      if (sName && !h.staffName.toLowerCase().includes(sName)) return false;
      if (sId && !h.staffId.toLowerCase().includes(sId)) return false;
      if (status !== 'all' && h.status !== status) return false;
      if (shift !== 'all' && h.shift !== shift) return false;
      return true;
    });
  });

  readonly historyTotalPages = computed(() =>
    Math.max(1, Math.ceil(this.filteredAttendanceHistory().length / this.historyPageSize)),
  );

  readonly historyPageNumbers = computed(() =>
    Array.from({ length: this.historyTotalPages() }, (_, idx) => idx + 1),
  );

  readonly paginatedAttendanceHistory = computed(() => {
    const page = Math.min(this.historyPage(), this.historyTotalPages());
    const start = (page - 1) * this.historyPageSize;
    return this.filteredAttendanceHistory().slice(start, start + this.historyPageSize);
  });

  readonly groupedHistoryByStaff = computed(() => {
    const map = new Map<string, { staffId: string; staffName: string; role: string; present: number; absent: number; leave: number }>();
    for (const row of this.filteredAttendanceHistory()) {
      const existing = map.get(row.staffId) ?? {
        staffId: row.staffId,
        staffName: row.staffName,
        role: row.role,
        present: 0,
        absent: 0,
        leave: 0,
      };
      if (row.status === 'Present') existing.present++;
      else if (row.status === 'Absent') existing.absent++;
      else existing.leave++;
      map.set(row.staffId, existing);
    }
    return Array.from(map.values());
  });

  ngOnInit(): void {
    this.route.queryParamMap.subscribe((params) => {
      const view = params.get('view') as WorkforceView | null;
      const stepParam = Number(params.get('step'));
      const idParam = params.get('id');
      const roleParam = params.get('role');
      this.fromDashboard.set(params.get('from') === 'dashboard');

      if (idParam) {
        const match = this.staffList().find((s) => s.id === idParam);
        if (match) {
          this.selectedStaff.set(match);
        }
      }

      if (roleParam) {
        this.listRoleFilter.set(roleParam);
        this.listStatusFilter.set('all');
        this.listAttendanceFilter.set('all');
        this.currentPage.set(1);
      } else if (view === 'staff_list') {
        this.listRoleFilter.set('all');
      }

      if (
        view === 'dashboard' ||
        view === 'staff_list' ||
        view === 'create_staff' ||
        view === 'today_attendance' ||
        view === 'attendance_history' ||
        view === 'staff_detail' ||
        view === 'attendance_correction'
      ) {
        this.activeView.set(view);
      } else {
        this.activeView.set('dashboard');
      }

      if (view === 'create_staff' && stepParam >= 1 && stepParam <= 8) {
        this.wizardStep.set(stepParam);
      }
    });
  }

  backToDashboard(): void {
    void this.router.navigate(['/dashboard']);
  }

  navigateView(view: WorkforceView, step?: number, staffId?: string, roleFilter?: string): void {
    this.openMenuStaffId.set(null);
    const queryParams: Record<string, string | number> = {};
    if (view !== 'dashboard') {
      queryParams['view'] = view;
    }
    if (view === 'create_staff' && step) {
      queryParams['step'] = step;
    }
    if (staffId) {
      queryParams['id'] = staffId;
    }
    if (roleFilter && roleFilter !== 'all') {
      queryParams['role'] = roleFilter;
    }
    void this.router.navigate(['/workforce'], { queryParams });
  }

  openCreateWizard(step = 1): void {
    this.draft = this.createEmptyDraft();
    this.requiredDocuments = this.createDefaultRequiredDocuments();
    this.wizardStep.set(step);
    this.navigateView('create_staff', step);
  }

  openStaffWithRole(roleFilter: string): void {
    this.listRoleFilter.set(roleFilter);
    this.listStatusFilter.set('all');
    this.listAttendanceFilter.set('all');
    this.currentPage.set(1);
    this.navigateView('staff_list', undefined, undefined, roleFilter);
  }

  openStaffWithStatus(statusFilter: string): void {
    this.listRoleFilter.set('all');
    this.listStatusFilter.set(statusFilter);
    this.listAttendanceFilter.set('all');
    this.currentPage.set(1);
    this.navigateView('staff_list');
  }

  openStaffWithAttendance(attFilter: string): void {
    this.listRoleFilter.set('all');
    this.listStatusFilter.set('all');
    this.listAttendanceFilter.set(attFilter);
    this.currentPage.set(1);
    this.navigateView('staff_list');
  }

  onListFilterChange(kind: 'search' | 'role' | 'location' | 'status' | 'attendance', value: string): void {
    if (kind === 'search') this.listSearch.set(value);
    if (kind === 'role') this.listRoleFilter.set(value);
    if (kind === 'location') this.listLocationFilter.set(value);
    if (kind === 'status') this.listStatusFilter.set(value);
    if (kind === 'attendance') this.listAttendanceFilter.set(value);
    this.currentPage.set(1);
  }

  goToPage(page: number): void {
    const bounded = Math.max(1, Math.min(page, this.totalPages()));
    this.currentPage.set(bounded);
  }

  barPercent(value: number, max: number): number {
    if (max <= 0) return 0;
    return Math.round((value / max) * 100);
  }

  attendanceClass(status: AttendanceStatus): string {
    if (status === 'Present') return 'present';
    if (status === 'Absent') return 'absent';
    if (status === 'On Leave') return 'leave';
    return 'unmarked';
  }

  toggleRowMenu(id: string, event: Event): void {
    event.stopPropagation();
    this.openMenuStaffId.set(this.openMenuStaffId() === id ? null : id);
  }

  openStaffProfile(staff: StaffMember): void {
    this.openMenuStaffId.set(null);
    this.selectedStaff.set(staff);
    this.navigateView('staff_detail', undefined, staff.id);
  }

  openCreatedStaffDetails(staff: StaffMember): void {
    this.createdStaffSummary.set(null);
    this.openStaffProfile(staff);
  }

  editStaffInWizard(staff: StaffMember): void {
    this.draft = this.createEmptyDraft();
    this.draft.fullName = staff.name;
    this.draft.email = staff.email;
    this.draft.mobile = staff.mobile.replace('+91 ', '');
    this.draft.warehouse = staff.warehouse;
    this.draft.roleTitle = staff.roleTitle;
    this.wizardStep.set(1);
    this.navigateView('create_staff', 1);
  }

  staffResponsibilities(staff: StaffMember): string[] {
    if (staff.responsibilities && staff.responsibilities.length > 0) {
      return staff.responsibilities;
    }
    if (staff.roleCategory === 'driver') {
      return ['Farm Pickups', 'Hub Transfers', 'Customer Delivery POD'];
    }
    if (staff.roleCategory === 'admin') {
      return ['Goods Receiving', 'Inventory', 'Orders', 'Sales', 'Finance'];
    }
    return ['Goods Receiving', 'Inventory', 'Orders', 'Sales', 'Finance'];
  }

  endActiveSessions(staff: StaffMember): void {
    this.showToast(`Ended active mobile/web sessions for ${staff.name} (${staff.id}).`);
  }

  onTodayFilterChange(kind: 'search' | 'status' | 'role' | 'zone', value: string): void {
    if (kind === 'search') this.todaySearch.set(value);
    if (kind === 'status') this.todayStatusFilter.set(value);
    if (kind === 'role') this.todayRoleFilter.set(value);
    if (kind === 'zone') this.todayZoneFilter.set(value);
    this.todayPage.set(1);
  }

  resetTodayFilters(): void {
    this.todaySearch.set('');
    this.todayStatusFilter.set('all');
    this.todayRoleFilter.set('all');
    this.todayZoneFilter.set('all');
    this.todayPage.set(1);
  }

  refreshTodayAttendance(): void {
    this.showToast('Attendance roster refreshed.');
  }

  openUpdateAttendanceModal(staff: StaffMember): void {
    this.attModalForm = {
      status: staff.attendance,
      checkIn: staff.checkInTime || '',
      checkOut: staff.checkOutTime || '',
      reason: '',
    };
    this.attendanceModalStaff.set(staff);
  }

  saveAttendanceModal(staff: StaffMember): void {
    const nextStatus = this.attModalForm.status;
    const nextCheckIn = this.attModalForm.checkIn.trim() || (nextStatus === 'Present' ? '09:02 AM' : undefined);
    const nextCheckOut = this.attModalForm.checkOut.trim() || (nextStatus === 'Present' ? '06:05 PM' : undefined);

    this.staffList.update((items) =>
      items.map((item) =>
        item.id === staff.id
          ? {
              ...item,
              attendance: nextStatus,
              checkInTime: nextCheckIn,
              checkOutTime: nextCheckOut,
            }
          : item,
      ),
    );
    if (this.selectedStaff()?.id === staff.id) {
      this.selectedStaff.set({
        ...staff,
        attendance: nextStatus,
        checkInTime: nextCheckIn,
        checkOutTime: nextCheckOut,
      });
    }
    this.attendanceModalStaff.set(null);
    this.showToast(`${staff.name} attendance updated to ${nextStatus}.`);
  }

  openCorrectionView(
    staff: StaffMember | null,
    returnView: WorkforceView = 'staff_detail',
    recordDate = '25 Sep 2026',
  ): void {
    const target = staff ?? this.staffList()[0] ?? null;
    if (!target) return;
    this.selectedStaff.set(target);
    this.correctionReturnView.set(returnView);
    this.correctionForm = {
      originalDate: recordDate,
      date: recordDate,
      status: target.attendance === 'Not Marked' ? 'Present' : target.attendance,
      checkIn: target.checkInTime || '09:15 AM',
      checkOut: target.checkOutTime || '06:05 PM',
      category: 'Missed Punch / Incorrect Marking',
      remarks: '',
    };
    this.navigateView('attendance_correction', undefined, target.id);
  }

  cancelCorrection(staff: StaffMember): void {
    const targetView = this.correctionReturnView();
    if (targetView === 'today_attendance' || targetView === 'attendance_history') {
      this.navigateView(targetView);
      return;
    }
    this.openStaffProfile(staff);
  }

  openReviewCorrectionModal(staff: StaffMember): void {
    this.reviewCorrectionModalStaff.set(staff);
  }

  setHistoryPreset(preset: 'Today' | '7 Days' | 'This Month' | 'Custom'): void {
    this.historyPreset.set(preset);
    if (preset === 'Today') {
      this.historyFromDate = '25 Sep 2026';
      this.historyToDate = '25 Sep 2026';
    } else if (preset === '7 Days') {
      this.historyFromDate = '19 Sep 2026';
      this.historyToDate = '25 Sep 2026';
    } else {
      this.historyFromDate = '01 Sep 2026';
      this.historyToDate = '25 Sep 2026';
    }
    this.historyPage.set(1);
  }

  applyHistoryFilters(): void {
    this.historyPage.set(1);
    this.showToast(`Showing ${this.filteredAttendanceHistory().length} matching attendance record(s).`);
  }

  resetHistoryFilters(): void {
    this.historySearch.set('');
    this.historyStaffName.set('');
    this.historyStaffId.set('');
    this.historyStatus.set('all');
    this.historyShift.set('all');
    this.historyPage.set(1);
  }

  openHistoryStaffDetail(row: AttendanceHistoryRow): void {
    this.openHistoryStaffDetailById(row.staffId);
  }

  openHistoryStaffDetailById(staffId: string): void {
    const match = this.staffList().find((s) => s.id === staffId) ?? this.staffList()[0];
    if (match) {
      this.openStaffProfile(match);
    }
  }

  openHistoryCorrection(row: AttendanceHistoryRow): void {
    this.openMenuStaffId.set(null);
    const match = this.staffList().find((s) => s.id === row.staffId) ?? this.staffList()[0] ?? null;
    this.openCorrectionView(match, 'attendance_history', row.date);
  }

  submitCorrection(staff: StaffMember): void {
    const nextStatus = this.correctionForm.status;
    this.staffList.update((items) =>
      items.map((item) =>
        item.id === staff.id
          ? {
              ...item,
              attendance: nextStatus,
              checkInTime: this.correctionForm.checkIn || item.checkInTime,
              checkOutTime: this.correctionForm.checkOut || item.checkOutTime,
            }
          : item,
      ),
    );
    const updated = this.staffList().find((s) => s.id === staff.id) ?? staff;
    this.selectedStaff.set(updated);
    this.reviewCorrectionModalStaff.set(null);
    this.showToast(`Attendance correction confirmed for ${staff.name}.`);
    const targetView = this.correctionReturnView();
    if (targetView === 'today_attendance' || targetView === 'attendance_history') {
      this.navigateView(targetView);
    } else {
      this.navigateView('staff_detail', undefined, staff.id);
    }
  }

  updateAttendance(staff: StaffMember, next: AttendanceStatus): void {
    this.openMenuStaffId.set(null);
    this.staffList.update((items) =>
      items.map((item) =>
        item.id === staff.id
          ? {
              ...item,
              attendance: next,
              checkInTime: next === 'Present' ? item.checkInTime || '09:05 AM' : undefined,
            }
          : item,
      ),
    );
    if (this.selectedStaff()?.id === staff.id) {
      this.selectedStaff.set(this.staffList().find((s) => s.id === staff.id) ?? null);
    }
    this.showToast(`${staff.name} (${staff.id}) attendance marked ${next}.`);
  }

  activateStaff(staff: StaffMember): void {
    this.openMenuStaffId.set(null);
    this.staffList.update((items) =>
      items.map((item) => (item.id === staff.id ? { ...item, status: 'Active' } : item)),
    );
    if (this.selectedStaff()?.id === staff.id) {
      this.selectedStaff.set(this.staffList().find((s) => s.id === staff.id) ?? null);
    }
    this.showToast(`${staff.name} (${staff.id}) account activated.`);
  }

  deactivateStaff(staff: StaffMember): void {
    this.openMenuStaffId.set(null);
    this.staffList.update((items) =>
      items.map((item) => (item.id === staff.id ? { ...item, status: 'Inactive' } : item)),
    );
    if (this.selectedStaff()?.id === staff.id) {
      this.selectedStaff.set(this.staffList().find((s) => s.id === staff.id) ?? null);
    }
    this.showToast(`${staff.name} (${staff.id}) marked Inactive.`);
  }

  markAllNotMarkedPresent(): void {
    let count = 0;
    this.staffList.update((items) =>
      items.map((item) => {
        if (item.attendance === 'Not Marked') {
          count++;
          return { ...item, attendance: 'Present', checkInTime: '09:10 AM' };
        }
        return item;
      }),
    );
    this.showToast(count > 0 ? `Marked ${count} staff members as Present.` : 'All unmarked staff already updated.');
  }

  // Wizard Navigation
  prevStepBackLabel(): string {
    const prev = WIZARD_STEPS.find((s) => s.step === this.wizardStep() - 1);
    return prev ? prev.shortBackLabel : 'Previous';
  }

  prevWizardStep(): void {
    if (this.wizardStep() > 1) {
      this.wizardStep.update((s) => s - 1);
    }
  }

  nextWizardStep(): void {
    const step = this.wizardStep();
    if (step < 8) {
      this.wizardStep.set(step + 1);
      return;
    }
    this.submitNewStaffAccount();
  }

  saveWizardDraft(): void {
    this.showToast(`Draft saved at Step ${this.wizardStep()} of 8 (${this.currentStepMeta().label}).`);
  }

  onFileSelected(kind: 'profilePhoto' | 'idProof' | 'addressProof' | 'bankProof' | 'contract', event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const kb = Math.round(file.size / 1024);
    const sizeLabel = kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.max(12, kb)} KB`;

    if (kind === 'profilePhoto') this.draft.profilePhotoName = file.name;
    if (kind === 'idProof') {
      this.draft.idProofFile = file.name;
      this.draft.idProofSize = sizeLabel;
    }
    if (kind === 'addressProof') {
      this.draft.addressProofFile = file.name;
      this.draft.addressProofSize = sizeLabel;
    }
    if (kind === 'bankProof') {
      this.draft.bankProofFile = file.name;
      this.draft.bankProofSize = sizeLabel;
    }
    if (kind === 'contract') {
      this.draft.signedContractFile = file.name;
    }
  }

  removeUploadedFile(kind: 'idProof' | 'addressProof' | 'bankProof'): void {
    if (kind === 'idProof') {
      this.draft.idProofFile = '';
      this.draft.idProofSize = '';
    } else if (kind === 'addressProof') {
      this.draft.addressProofFile = '';
      this.draft.addressProofSize = '';
    } else {
      this.draft.bankProofFile = '';
      this.draft.bankProofSize = '';
    }
  }

  grossMonthlySalary(): number {
    return Number(this.draft.basicSalary || 0) + Number(this.draft.allowances || 0);
  }

  roleDescription(): string {
    return ROLE_DESCRIPTIONS[this.draft.roleTitle] ?? ROLE_DESCRIPTIONS['Sub Warehouse Admin (SWA)']!;
  }

  selectedModulesCount(): number {
    return this.modulePermissions.filter((m) => m.view || m.add || m.edit || m.delete || m.approve).length;
  }

  allModulesSelected(): boolean {
    return this.modulePermissions.every((m) =>
      m.viewOnly ? m.view : m.view && m.add && m.edit && m.delete && m.approve,
    );
  }

  toggleSelectAllPermissions(checked: boolean): void {
    this.modulePermissions.forEach((m) => {
      m.view = checked;
      if (!m.viewOnly) {
        m.add = checked;
        m.edit = checked;
        m.delete = checked;
        m.approve = checked;
      }
    });
  }

  resetPermissions(): void {
    this.toggleSelectAllPermissions(false);
    this.showToast('Module permissions cleared.');
  }

  applyRoleDefaultPermissions(): void {
    this.modulePermissions = this.createDefaultModulePermissions();
    this.showToast(`Applied default access template for ${this.draft.roleTitle}.`);
  }

  private submitNewStaffAccount(): void {
    const name = this.draft.fullName.trim() || this.draft.bankHolderName.trim() || 'New Staff Member';
    const cleanPhone = this.draft.mobile.trim() || '98765 0999';
    const lastFour = cleanPhone.replace(/\D/g, '').slice(-4) || '0999';
    const roleCategory: StaffRoleCategory = this.draft.roleTitle.includes('Admin')
      ? 'admin'
      : this.draft.roleTitle === 'Driver'
        ? 'driver'
        : 'warehouse';

    const created: StaffMember = {
      id: this.nextGeneratedStaffId(),
      name,
      roleTitle: this.draft.roleTitle.replace(' (SWA)', '').replace(' (WA)', ''),
      roleCategory,
      warehouse: this.draft.warehouse,
      mobile: `+91 ${cleanPhone}`,
      maskedMobile: `•••• ${lastFour}`,
      email: this.draft.email.trim() || `${name.toLowerCase().replace(/\s+/g, '.')}@tohfa.org`,
      status: this.draft.initialStatus,
      attendance: 'Not Marked',
      joinedDate: this.draft.joiningDate || '02 Dec 2026',
      aadhaarVerified: this.draft.idVerified,
      bankConfigured: Boolean(this.draft.accountNumber),
      shift: this.draft.shift,
      employeeCode: this.draft.employeeCode || 'TOHFA-EMP-2026-015',
    };

    this.staffList.update((prev) => [created, ...prev]);
    this.currentPage.set(1);
    this.createdStaffSummary.set({ staff: created, displayRole: this.draft.roleTitle });
  }

  private showToast(msg: string): void {
    this.toastMessage.set(msg);
    setTimeout(() => {
      if (this.toastMessage() === msg) {
        this.toastMessage.set(null);
      }
    }, 3200);
  }

  requiredDocuments = this.createDefaultRequiredDocuments();

  onStep8DocSelected(docKey: string, event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const kb = Math.round(file.size / 1024);
    const sizeLabel = kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.max(12, kb)} KB`;
    this.requiredDocuments = this.requiredDocuments.map((d) =>
      d.key === docKey ? { ...d, fileName: file.name, fileSize: sizeLabel } : d,
    );
  }

  onStep8BulkFilesSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    if (files.length === 0) return;
    let idx = 0;
    this.requiredDocuments = this.requiredDocuments.map((d) => {
      if (!d.fileName && idx < files.length) {
        const f = files[idx++]!;
        const kb = Math.round(f.size / 1024);
        const sizeLabel = kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.max(12, kb)} KB`;
        return { ...d, fileName: f.name, fileSize: sizeLabel };
      }
      return d;
    });
    this.showToast(`Attached ${files.length} document file(s).`);
  }

  removeStep8Doc(docKey: string): void {
    this.requiredDocuments = this.requiredDocuments.map((d) =>
      d.key === docKey ? { ...d, fileName: '', fileSize: '' } : d,
    );
  }

  private createDefaultRequiredDocuments() {
    return [
      { key: 'identity', title: 'Identity Proof', hint: 'Aadhaar Card / PAN Card / Voter ID', required: true, fileName: 'Aadhar_SureshKumar.pdf', fileSize: '1.2 MB' },
      { key: 'address', title: 'Address Proof', hint: 'Aadhaar / Utility Bill / Rent Agreement', required: true, fileName: 'Address_Proof.pdf', fileSize: '1.5 MB' },
      { key: 'employment', title: 'Employment Proof', hint: 'Offer Letter / Appointment Letter', required: true, fileName: 'Employment_Letter.pdf', fileSize: '980 KB' },
      { key: 'bank', title: 'Bank Proof', hint: 'Cancelled Cheque / Bank Statement', required: false, fileName: 'Bank_Proof.pdf', fileSize: '1.1 MB' },
      { key: 'other', title: 'Other Documents (Optional)', hint: 'Certificates / Training / Other relevant files', required: false, fileName: 'Training_Certificate.pdf', fileSize: '2.4 MB' },
    ];
  }

  modulePermissions: ModulePermissionRow[] = this.createDefaultModulePermissions();

  private createDefaultModulePermissions(): ModulePermissionRow[] {
    return [
      { key: 'dashboards', label: 'Role-based Dashboards', icon: 'dashboard', viewOnly: true, view: true, add: false, edit: false, delete: false, approve: false },
      { key: 'farmers', label: 'Farmers Management', icon: 'agriculture', view: true, add: false, edit: false, delete: false, approve: false },
      { key: 'inventory', label: 'Inventory & Stock', icon: 'inventory_2', view: true, add: true, edit: true, delete: false, approve: false },
      { key: 'warehouse', label: 'Warehouse Operations', icon: 'warehouse', view: true, add: true, edit: true, delete: false, approve: true },
      { key: 'orders', label: 'Customer Orders', icon: 'shopping_cart', view: true, add: false, edit: true, delete: false, approve: true },
      { key: 'sales', label: 'Direct / Market Sales', icon: 'sell', view: true, add: true, edit: true, delete: false, approve: true },
      { key: 'returns', label: 'Returns & Issues', icon: 'assignment_return', view: true, add: true, edit: true, delete: false, approve: true },
      { key: 'finance', label: 'Warehouse Finance', icon: 'payments', view: true, add: false, edit: false, delete: false, approve: false },
    ];
  }

  private createEmptyDraft() {
    return {
      profilePhotoName: '',
      fullName: '',
      gender: '',
      dob: '',
      countryCode: '+91',
      mobile: '',
      email: '',
      maritalStatus: '',
      nationality: '',
      preferredLanguage: '',
      bloodGroup: '',
      altCountryCode: '+91',
      altMobile: '',
      currentAddress: '',
      altEmail: '',
      state: '',
      district: '',
      city: '',
      pinCode: '',
      sameAsCurrent: true,
      permanentAddress: '',
      idProofType: 'Aadhaar Card',
      idProofNumber: '1234 5678 9012',
      idProofFile: 'Aadhaar_Card.pdf',
      idProofSize: '1.2 MB',
      addressProofType: 'Voter ID Card',
      addressProofFile: 'Voter_ID.pdf',
      addressProofSize: '980 KB',
      idVerified: true,
      bankHolderName: 'Suresh Kumar T',
      bankName: 'State Bank of India (SBI)',
      accountNumber: '1234 5678 9012',
      ifscCode: 'SBIN0001234',
      branchName: 'Coimbatore Main Branch',
      branchAddress: 'No. 23, Avinashi Road,\nCoimbatore - 641018, Tamil Nadu',
      accountType: 'Savings Account',
      bankProofFile: 'Passbook_Suresh.pdf',
      bankProofSize: '1.2 MB',
      employeeCode: 'TOHFA-EMP-2026-015',
      employmentType: 'Full-time',
      department: 'Operations',
      designation: 'Warehouse Executive',
      reportingManager: '',
      workLocation: 'Koonur Main Office',
      warehouse: 'Koonur Warehouse',
      shift: 'General Shift (9:00 AM - 6:00 PM)',
      weeklyOff: 'Sunday',
      probationPeriod: '3 Months',
      joiningDate: '27 Nov 2026',
      salaryType: 'Monthly',
      basicSalary: 18000,
      allowances: 2000,
      paymentFrequency: 'Monthly',
      roleTitle: 'Sub Warehouse Admin (SWA)',
      warehouseScope: 'Koonur Warehouse (Sub Warehouse)',
      accessTemplate: 'SWA - Default Access',
      initialStatus: 'Active' as StaffAccountStatus,
      emergencyName: 'Ramesh Kumar T',
      emergencyRelation: 'Brother',
      emergencyPhone: '98765 43210',
      emergencyAltPhone: '80123 45678',
      secondaryEmergencyName: 'Lakshmi T',
      secondaryEmergencyRelation: 'Spouse',
      secondaryEmergencyPhone: '90987 65432',
      secondaryEmergencyAltPhone: '',
      medicalNotes: '',
      signedContractFile: '',
    };
  }
}

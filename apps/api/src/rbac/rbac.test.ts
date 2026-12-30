/**
 * Table-driven RBAC assertions against docs/rbac.json.
 *
 * WHY: docs/rbac.json is edited by humans and by agents. These cases pin the
 * grants that carry real financial or governance weight, so an accidental
 * widening ("just give TOHFA_ADMIN the fair price") fails CI instead of
 * shipping.
 *
 * HOW TO GROW THIS FILE: add a row to `GRANT_CASES`. Do not add a new
 * `it(...)` block — the table is the test. One row per (permission, role) pair
 * that a requirement or the role matrix states explicitly.
 */
import { describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { loadRbac } from './loadRbac.js';
import { resolveScope, scopedWhere } from './requirePermission.js';
import { IDS, aFarmerAdmin, aSubWarehouseAdmin, anActor } from '../test/factories.js';

interface GrantCase {
  permission: string;
  role: RoleCode;
  expected: ScopeLevel;
  /** Why this grant matters — quoted from the requirement where possible. */
  because: string;
}

const GRANT_CASES: readonly GrantCase[] = [
  // --- Fair price: Super Admin only. The whole pricing model rests on this. ---
  {
    permission: 'pricing.fair_price.set',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'Only the Super Admin may set the fair price ceiling.',
  },
  {
    permission: 'pricing.fair_price.set',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'TOHFA Admin explicitly cannot set the fair price ceiling.',
  },
  {
    permission: 'pricing.fair_price.set',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Elected farmer admins have no pricing authority.',
  },
  {
    permission: 'pricing.fair_price.bulk_update',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'Super Admin can bulk update fair price ceilings.',
  },
  {
    permission: 'pricing.fair_price.bulk_update',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'TOHFA Admin explicitly cannot bulk update fair price ceilings.',
  },
  {
    permission: 'pricing.retail_price.set',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'Super Admin can set retail prices.',
  },
  {
    permission: 'pricing.retail_price.set',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-09: owner decision 2026-11-10 - only Super Admin sets prices, so TOHFA Admin no longer sets retail prices.',
  },
  {
    permission: 'pricing.retail_price.view',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-09: the 2026-11-10 decision removes only the write; TOHFA Admin still reads retail prices.',
  },
  {
    permission: 'pricing.fair_price.view',
    role: RoleCode.FARMER,
    expected: ScopeLevel.VIEW,
    because: 'Farmers must see the ceiling to price a listing, but cannot change it.',
  },

  // --- Listing approval: conditional for Farmer Admin (never their own). ---
  {
    permission: 'listing.approve',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.CONDITIONAL,
    because: 'Farmer Admins approve peer listings but never their own (NOT_OWN_LISTING).',
  },
  {
    permission: 'listing.approve',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Warehouse staff have no listing-approval authority.',
  },
  {
    permission: 'listing.approve',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: 'A farmer cannot approve any listing, including their own.',
  },

  // --- Warehouse scope: Sub Warehouse Admin is confined to its own warehouse. ---
  {
    permission: 'inventory.stock_ledger.view_own',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.OWN,
    because: 'Sub Warehouse Admin sees only its assigned warehouse ledger.',
  },
  {
    permission: 'inventory.stock_ledger.view_all',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Cross-warehouse ledger access is Main Warehouse Admin and above.',
  },
  {
    permission: 'inventory.stock_adjustment.approve',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'A Sub Warehouse Admin cannot approve its own stock adjustments.',
  },
  {
    permission: 'transfer.inter_warehouse.initiate',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Inter-warehouse transfers are initiated by Main Warehouse Admin / Super Admin only.',
  },
  {
    permission: 'warehouse.all.view',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'Main Warehouse Admin oversees all four warehouses.',
  },
  {
    permission: 'warehouse.own.view',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'Super Admin views any warehouse (BR-66).',
  },
  {
    permission: 'warehouse.own.view',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'Tohfa Admin views any warehouse (BR-66).',
  },
  {
    permission: 'warehouse.own.view',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Farmer Admin has no warehouse authority.',
  },
  {
    permission: 'warehouse.own.view',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'Main Warehouse Admin views any warehouse (BR-66).',
  },
  {
    permission: 'warehouse.own.view',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.OWN,
    because: 'Sub Warehouse Admin reads only its own warehouse (BR-66, BR-30).',
  },
  {
    permission: 'warehouse.own.view',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: 'A farmer has no access to warehouse records.',
  },
  {
    permission: 'warehouse.own.view',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'A customer has no access to warehouse records.',
  },
  {
    permission: 'warehouse.capacity.set',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'A Sub Warehouse Admin cannot change capacity limits (BR-66).',
  },
  {
    permission: 'warehouse.capacity.set',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'Chapter 6 default: Main Warehouse Admin sets capacity (matrix says SA only; open owner question, BR-66).',
  },
  {
    permission: 'warehouse.capacity.set',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'A customer cannot change warehouse capacity.',
  },
  {
    permission: 'warehouse.capacity.set',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: 'A farmer cannot change warehouse capacity.',
  },
  {
    permission: 'upload.signed_url.create',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.ALL,
    because: 'Every authenticated role (including customer) can request signed upload targets.',
  },
  {
    permission: 'farmer.profile.view_own',
    role: RoleCode.FARMER,
    expected: ScopeLevel.OWN,
    because: 'Farmers may view their own farmer profile, farms, and zone assignment (BR-36).',
  },
  {
    permission: 'certification.manage_own',
    role: RoleCode.FARMER,
    expected: ScopeLevel.OWN,
    because: 'Farmers may create and manage their own PGS/NPOP certification records (BR-02).',
  },
  {
    permission: 'certification.mark_verified',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'Super Admin and TOHFA Admin may verify/unverify certifications manually (BR-02b).',
  },
  {
    permission: 'certification.mark_verified',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: 'Farmers cannot verify their own certificates under any circumstance (BR-02).',
  },
  {
    permission: 'certification.view',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'Super Admin and TOHFA Admin may list and view any certification ahead of a verify decision (matrix §9).',
  },
  {
    permission: 'certification.view',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Farmer Admin has no certification admin role; only Super Admin/TOHFA Admin manage certifications.',
  },
  {
    permission: 'certification.view',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: 'Farmers read their own certifications through certification.manage_own, not the admin-wide read.',
  },
  // --- BR-51: admin edit/remove of any farmer's certificate. A spec gap with a
  // conservative default (rbac.json conflicts); every widening must fail here. ---
  {
    permission: 'certification.manage_any',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: "Super Admin may correct or remove any farmer's certificate record (BR-51; same grants as certification.view).",
  },
  {
    permission: 'certification.manage_any',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: "TOHFA Admin may correct or remove any farmer's certificate record (BR-51; same grants as certification.view).",
  },
  {
    permission: 'certification.manage_any',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Farmer Admin has no certification admin role; own-zone editing is an open client question, not a grant.',
  },
  {
    permission: 'certification.manage_any',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Warehouse admins have no authority over farmer certification records.',
  },
  {
    permission: 'certification.manage_any',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Warehouse admins have no authority over farmer certification records.',
  },
  {
    permission: 'certification.manage_any',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: "Farmers edit only their own certificates (certification.manage_own, BR-49/BR-50), never another farmer's.",
  },
  {
    permission: 'certification.manage_any',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'Customers never see or touch certification records (BR-16).',
  },
  {
    permission: 'farmer.bank_account.manage_own',
    role: RoleCode.FARMER,
    expected: ScopeLevel.OWN,
    because: 'Farmers manage their own payout bank accounts and UPI destinations (BR-53).',
  },
  {
    permission: 'farmer.bank_account.manage_own',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'Customers do not hold farmer bank accounts.',
  },
  {
    permission: 'farmer.bank_account.manage_own',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Payout destinations are own-data (BR-53); admins read them through farmer.bank_account.view, not manage_own.',
  },
  {
    permission: 'farmer.bank_account.manage_own',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Payout destinations are own-data (BR-53); admins read them through farmer.bank_account.view, not manage_own.',
  },
  {
    permission: 'farmer.bank_account.view',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'Super Admin can view farmer bank accounts for verification and payout review.',
  },
  {
    permission: 'farmer.bank_account.view',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'TOHFA Admin can view farmer bank accounts for verification and payout review.',
  },
  {
    permission: 'farmer.bank_account.view',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Farmer Admin has no access to payout bank details.',
  },
  {
    permission: 'farmer.bank_account.view',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Warehouse admins have no access to farmer payout bank details.',
  },
  {
    permission: 'farmer.bank_account.view',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Warehouse admins have no access to farmer payout bank details.',
  },
  {
    permission: 'farmer.bank_account.view',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: 'Farmers access bank accounts through farmer.bank_account.manage_own, not admin-wide view.',
  },
  {
    permission: 'farmer.bank_account.view',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'Customers never see farmer bank details (BR-16).',
  },
  {
    permission: 'farmer.documents.view_own',
    role: RoleCode.FARMER,
    expected: ScopeLevel.OWN,
    because: 'Farmers view their own profile documents (BR-54).',
  },
  {
    permission: 'farmer.documents.view_own',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'GET /farmers/me/documents is own-data (BR-54); admins have no grant on it.',
  },
  {
    permission: 'farmer.documents.view_own',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'GET /farmers/me/documents is own-data (BR-54); admins have no grant on it.',
  },
  {
    permission: 'farmer.documents.view_own',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'Customers do not hold farmer profile documents (BR-16).',
  },
  {
    permission: 'farmer.tree_planting.manage_own',
    role: RoleCode.FARMER,
    expected: ScopeLevel.OWN,
    because: 'Farmers manage their own tree plantings (BR-55).',
  },
  {
    permission: 'farmer.tree_planting.manage_own',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'Customers do not plant trees (BR-16).',
  },
  {
    permission: 'farmer.tree_planting.manage_own',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Tree plantings are own-data (BR-55); admins have no grant on the farmer routes.',
  },
  {
    permission: 'farmer.tree_planting.manage_own',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Tree plantings are own-data (BR-55); admins have no grant on the farmer routes.',
  },
  {
    permission: 'farmer.crop_input.manage_own',
    role: RoleCode.FARMER,
    expected: ScopeLevel.OWN,
    because: 'Farmers manage their own crop inputs (BR-56).',
  },
  {
    permission: 'farmer.crop_input.manage_own',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'Customers do not log crop inputs (BR-16).',
  },
  {
    permission: 'farmer.crop_input.manage_own',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Crop inputs are own-data (BR-56); admins have no grant on the farmer routes.',
  },
  {
    permission: 'farmer.crop_input.manage_own',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Crop inputs are own-data (BR-56); admins have no grant on the farmer routes.',
  },
  {
    permission: 'farmer.crop_milestone.manage_own',
    role: RoleCode.FARMER,
    expected: ScopeLevel.OWN,
    because: 'Farmers manage milestone progress on own crops (BR-57).',
  },
  {
    permission: 'farmer.crop_milestone.manage_own',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'Customers do not track crop milestones (BR-16).',
  },
  {
    permission: 'farmer.crop_milestone.manage_own',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Crop milestones are own-data (BR-57); admins have no grant on the farmer routes.',
  },
  {
    permission: 'farmer.crop_milestone.manage_own',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Crop milestones are own-data (BR-57); admins have no grant on the farmer routes.',
  },
  {
    permission: 'farmer.calendar.view_own',
    role: RoleCode.FARMER,
    expected: ScopeLevel.OWN,
    because: 'Farmers view their own consolidated calendar (BR-58).',
  },
  {
    permission: 'farmer.calendar.view_own',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'Customers do not view farmer operational calendars (BR-16).',
  },
  {
    permission: 'farmer.calendar.view_own',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'The farmer calendar is own-data (BR-58); admins manage platform events through platform.event.manage.',
  },
  {
    permission: 'farmer.calendar.view_own',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'The farmer calendar is own-data (BR-58); admins manage platform events through platform.event.manage.',
  },
  // --- Announcements (BR-213). The target picks the code, so BOTH columns matter: widening
  // `announcement.system_wide.create` would let a warehouse admin address the whole platform;
  // widening SUB_WH_ADMIN's `own` on the warehouse code would let it address another warehouse.
  {
    permission: 'announcement.system_wide.create',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-213: Super Admin publishes system-wide announcements (reqs 6.4).',
  },
  {
    permission: 'announcement.system_wide.create',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-213: TOHFA Admin publishes system-wide announcements (reqs 6.4).',
  },
  {
    permission: 'announcement.system_wide.create',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-213: a warehouse admin must never address the whole platform.',
  },
  {
    permission: 'announcement.system_wide.create',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-213: a warehouse admin must never address the whole platform.',
  },
  {
    permission: 'announcement.system_wide.create',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-213: an elected farmer admin publishes no announcements.',
  },
  {
    permission: 'announcement.system_wide.create',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: 'BR-213: farmers and customers are readers only (BR-65).',
  },
  {
    permission: 'announcement.system_wide.create',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'BR-213: farmers and customers are readers only (BR-65).',
  },
  {
    permission: 'announcement.warehouse.create',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-213: the Main Warehouse Admin oversees all four warehouses (reqs 6.4).',
  },
  {
    permission: 'announcement.warehouse.create',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.OWN,
    because: 'BR-213: a Sub Warehouse Admin publishes to its OWN warehouse only; `all` here is a cross-warehouse escalation.',
  },
  {
    permission: 'announcement.warehouse.create',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-213: an elected farmer admin publishes no announcements.',
  },
  {
    permission: 'announcement.warehouse.create',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: 'BR-213: farmers and customers are readers only (BR-65).',
  },
  {
    permission: 'announcement.warehouse.create',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'BR-213: farmers and customers are readers only (BR-65).',
  },
  {
    permission: 'platform.event.manage',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'Super Admin manages platform calendar events and announcements (BR-58).',
  },
  {
    permission: 'platform.event.manage',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'TOHFA Admin manages platform calendar events and announcements (BR-58).',
  },
  {
    permission: 'platform.event.manage',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Farmer Admin cannot create platform-wide calendar events (BR-58).',
  },
  {
    permission: 'platform.event.manage',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Warehouse admins cannot create platform-wide calendar events (BR-58).',
  },
  {
    permission: 'platform.event.manage',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Warehouse admins cannot create platform-wide calendar events (BR-58).',
  },
  {
    permission: 'platform.event.manage',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: 'Farmers cannot create platform-wide calendar events (BR-58).',
  },
  {
    permission: 'platform.event.manage',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'Customers cannot create platform-wide calendar events (BR-58).',
  },
  {
    permission: 'notification.own.view',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.ALL,
    because: 'All authenticated users can view their own in-app notifications (BR-36).',
  },
  {
    permission: 'notification.own.mark_read',
    role: RoleCode.FARMER,
    expected: ScopeLevel.ALL,
    because: 'Users can mark their own notifications as read (BR-36).',
  },
  // --- Cash Top-up: Super, TOHFA, Main and Sub WH Admins may process; Farmer Admin cannot ---
  {
    permission: 'wallet.cash_topup.process',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'Super Admin can process cash top-ups.',
  },
  {
    permission: 'wallet.cash_topup.process',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'TOHFA Admin can process cash top-ups.',
  },
  {
    permission: 'wallet.cash_topup.process',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'Main Warehouse Admin can process cash top-ups.',
  },
  {
    permission: 'wallet.cash_topup.process',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'Sub Warehouse Admin can process cash top-ups.',
  },
  {
    permission: 'wallet.cash_topup.process',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Farmer Admin has no cash top-up authority.',
  },
  {
    permission: 'wallet.cash_topup.fiscal_tag',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'Main Warehouse Admin can record fiscal cash tags.',
  },
  {
    permission: 'wallet.cash_topup.fiscal_tag',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Farmer Admin has no fiscal tag authority.',
  },

  // --- Own payouts (BR-356): farmer only. ---
  {
    permission: 'payout.view_own',
    role: RoleCode.FARMER,
    expected: ScopeLevel.OWN,
    because: 'A farmer may see their own payouts and why one failed (BR-356).',
  },
  {
    permission: 'payout.view_own',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'A customer never sees farmer payouts (BR-16, BR-36).',
  },
  {
    permission: 'payout.view_own',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Own-data only; admins read payouts through payout.view.',
  },

  // --- Farmer earnings summary (BR-354): own PAID payouts, farmer only. ---
  {
    permission: 'farmer.earnings.view_own',
    role: RoleCode.FARMER,
    expected: ScopeLevel.OWN,
    because: 'A farmer may see the sum of their own paid payouts (BR-354).',
  },
  {
    permission: 'farmer.earnings.view_own',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'A customer never sees farmer earnings (BR-16, BR-36).',
  },
  {
    permission: 'farmer.earnings.view_own',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'The farmer dashboard summary is own-data only; admins read payouts through payout.view.',
  },
  {
    permission: 'farmer.earnings.view_own',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'The farmer dashboard summary is own-data only; admins read payouts through payout.view.',
  },

  // --- Farm rating (BR-06): read-only. farmer.rating.edit was REMOVED on ---
  // --- 2026-10-01 (ratings come from completed INTERNAL audits only), so  ---
  // --- its three rows went with it; farm-ratings.test.ts asserts that no  ---
  // --- farm-rating write permission exists in docs/rbac.json.             ---
  {
    permission: 'farmer.rating.view',
    role: RoleCode.FARMER,
    expected: ScopeLevel.OWN,
    because: 'A farmer may see their own farm rating.',
  },
  {
    permission: 'farmer.rating.view',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'The customer view is farm-anonymous (BR-16); customers never see a farm rating.',
  },
  {
    permission: 'farmer.rating.configure_tiers',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'Only the Super Admin may edit rating_tier_config bands (BR-04).',
  },
  {
    permission: 'farmer.rating.configure_tiers',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'TOHFA Admin cannot configure rating tier thresholds.',
  },

  // --- Owner decision 2026-10-09: Sub Warehouse Admin sees the Finance hub. ---
  // (The 2026-10-09 warehouse.staff.list_view roster code and the Main Warehouse
  // Admin `own` -> `all` widening were superseded by the owner decision of
  // 2026-10-11 and are not asserted here; see docs/rbac.json conflicts.)
  {
    permission: 'finance.dashboard.view',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.VIEW,
    because: 'Main Warehouse Admin keeps read-only access to the financial dashboard (matrix §11).',
  },
  {
    permission: 'finance.dashboard.view',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.OWN,
    because: 'Owner decision: Sub Warehouse Admin sees the Finance hub for its own warehouse only.',
  },
  {
    permission: 'admin.staff.list_view',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.OWN,
    because: 'BR-84 (owner instruction 2026-12-11, overturns the 2026-10-11 decision; owner-approved, confirmed in review Dec 2026): a Sub Warehouse Admin lists the floor staff of its OWN warehouse only, so it can take their attendance.',
  },
  {
    permission: 'customer.list.view',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.OWN,
    because: 'Sub Warehouse Admin sees customers of its own warehouse only.',
  },
  {
    permission: 'finance.sales_income.view',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.OWN,
    because: 'Sub Warehouse Admin sees sales income of its own warehouse only.',
  },
  {
    permission: 'sales.channel.manage',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.OWN,
    because: 'Sub Warehouse Admin manages sales channels of its own warehouse only.',
  },
  {
    permission: 'auditlog.view',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.OWN,
    because: 'Audit-log scope is its own open Ch.6-vs-matrix conflict.',
  },

  // --- Audit Management (BR-03, BR-05, BR-36). audit.view and
  //     audit.red_flag.manage were added by the audit-module contract. ---
  {
    permission: 'audit.view',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'Super Admin sees every audit.',
  },
  {
    permission: 'audit.view',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'TOHFA Admin runs the audit programme and sees every audit.',
  },
  {
    permission: 'audit.view',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.CONDITIONAL,
    because: 'A Farmer Admin sees audits only for farmers in their own zone (OWN_ZONE_ONLY).',
  },
  {
    permission: 'audit.view',
    role: RoleCode.FARMER,
    expected: ScopeLevel.OWN,
    because: 'BR-36: a farmer sees only their own audit history.',
  },
  {
    permission: 'audit.view',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Warehouse admins have no audit visibility.',
  },
  {
    permission: 'audit.view',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'BR-16: audits identify farms; customers never see them.',
  },
  {
    permission: 'audit.schedule',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Reqs 6.1: only Super Admin / TOHFA Admin schedule audits.',
  },
  {
    permission: 'audit.score.categories',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Matrix §9: a Farmer Admin may not score audit categories (SUPPORT_ONLY).',
  },
  {
    permission: 'audit.red_flag.manage',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-05b: red flags are raised/cleared by an explicit admin action.',
  },
  {
    permission: 'audit.red_flag.manage',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'A Farmer Admin cannot red-flag a farm.',
  },
  {
    permission: 'audit.red_flag.manage',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: 'A farmer can never touch their own red flag.',
  },
  {
    permission: 'audit.report.generate',
    role: RoleCode.FARMER,
    expected: ScopeLevel.VIEW,
    because: 'A farmer may download (GET only) the report PDF of their own audit.',
  },
  {
    permission: 'farmer.learning.view',
    role: RoleCode.FARMER,
    expected: ScopeLevel.ALL,
    because: 'BR-59: Farmers can view all published learning articles, videos, and trainings.',
  },
  {
    permission: 'farmer.learning.view',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'BR-59: Customers do not access the farmer learning hub.',
  },
  {
    permission: 'farmer.learning.view',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-59: Super Admin may read the published learning content (shared read of published content, not own-data).',
  },
  {
    permission: 'farmer.learning.view',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-59: TOHFA Admin may read the published learning content (shared read of published content, not own-data).',
  },
  {
    permission: 'farmer.learning.view',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-59: Farmer Admin, an elected farmer, reads the same published learning content as farmers.',
  },
  {
    permission: 'farmer.learning.view',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-59: Warehouse admins do not use the farmer learning hub.',
  },
  {
    permission: 'farmer.learning.view',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-59: Warehouse admins do not use the farmer learning hub.',
  },
  {
    permission: 'farmer.learning.participate_own',
    role: RoleCode.FARMER,
    expected: ScopeLevel.OWN,
    because: 'BR-59: Farmers manage own enrollments and group memberships.',
  },
  {
    permission: 'farmer.learning.participate_own',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-59: Enrolment and membership are own-data; admins manage content through learning.admin.manage.',
  },
  {
    permission: 'farmer.learning.participate_own',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-59: Enrolment and membership are own-data; admins manage content through learning.admin.manage.',
  },
  {
    permission: 'farmer.learning.participate_own',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'BR-59: Customers cannot enrol in farmer trainings or join farmer groups.',
  },
  {
    permission: 'learning.admin.manage',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-59: Super Admin manages learning hub content.',
  },
  {
    permission: 'learning.admin.manage',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-59: TOHFA Admin manages learning hub content.',
  },
  {
    permission: 'learning.admin.manage',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-59: Farmer Admin cannot manage learning hub content.',
  },
  {
    permission: 'learning.admin.manage',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-59: Warehouse admins cannot manage learning hub content.',
  },
  {
    permission: 'learning.admin.manage',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-59: Warehouse admins cannot manage learning hub content.',
  },
  {
    permission: 'learning.admin.manage',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: 'BR-59: Farmers cannot manage learning hub content.',
  },
  {
    permission: 'learning.admin.manage',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'BR-59: Customers cannot manage learning hub content.',
  },
  {
    permission: 'daily_tips.manage',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-355: Super Admin manages Tip of the Day cards.',
  },
  {
    permission: 'daily_tips.manage',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-355: TOHFA Admin manages Tip of the Day cards.',
  },
  {
    permission: 'daily_tips.manage',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-355: Farmer Admin cannot manage Tip of the Day cards.',
  },
  {
    permission: 'daily_tips.manage',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-355: Warehouse admins cannot manage Tip of the Day cards.',
  },
  {
    permission: 'daily_tips.manage',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-355: Warehouse admins cannot manage Tip of the Day cards.',
  },
  {
    permission: 'daily_tips.manage',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: 'BR-355: Farmers read tips, they cannot write them.',
  },
  {
    permission: 'daily_tips.manage',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'BR-355: Customers cannot manage Tip of the Day cards.',
  },
  {
    permission: 'learning.content.review',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-59t: Super Admin reviews and approves/rejects learning content submitted for review.',
  },
  {
    permission: 'learning.content.review',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-59t: TOHFA Admin submits content to Super Admin for review, cannot review.',
  },
  {
    permission: 'learning.content.review',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-59t: Farmer Admin cannot review learning hub content.',
  },
  {
    permission: 'learning.content.review',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-59t: Warehouse admins cannot review learning hub content.',
  },
  {
    permission: 'learning.content.review',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-59t: Warehouse admins cannot review learning hub content.',
  },
  {
    permission: 'learning.content.review',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: 'BR-59t: Farmers cannot review learning hub content.',
  },
  {
    permission: 'learning.content.review',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'BR-59t: Customers cannot review learning hub content.',
  },
  {
    permission: 'farmer.learning.qa_participate',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-59u: Super Admin participates and answers questions across all learning Q&A threads.',
  },
  {
    permission: 'farmer.learning.qa_participate',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-59u: TOHFA Admin participates and answers questions across all learning Q&A threads.',
  },
  {
    permission: 'farmer.learning.qa_participate',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.OWN,
    because: 'BR-59u: Farmer Admin can ask, answer, and manage own Q&A posts.',
  },
  {
    permission: 'farmer.learning.qa_participate',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-59u: Warehouse admins do not participate in farmer learning Q&A.',
  },
  {
    permission: 'farmer.learning.qa_participate',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-59u: Warehouse admins do not participate in farmer learning Q&A.',
  },
  {
    permission: 'farmer.learning.qa_participate',
    role: RoleCode.FARMER,
    expected: ScopeLevel.OWN,
    because: 'BR-59u: Farmers can ask questions, answer questions, and manage own Q&A posts.',
  },
  {
    permission: 'farmer.learning.qa_participate',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'BR-59u: Customers cannot access farmer learning Q&A threads.',
  },
  {
    permission: 'community.group.moderate',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-59s: Super Admin moderates regional farmer community groups and communities.',
  },
  {
    permission: 'community.group.moderate',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-59s: TOHFA Admin moderates regional farmer community groups and communities.',
  },
  {
    permission: 'community.group.moderate',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-59s: Farmer Admin moderates regional farmer community groups and communities.',
  },
  {
    permission: 'community.group.moderate',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-59s: Main warehouse admin cannot moderate community groups.',
  },
  {
    permission: 'community.group.moderate',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-59s: Sub warehouse admin cannot moderate community groups.',
  },
  {
    permission: 'community.group.moderate',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: 'BR-59s: Ordinary farmers cannot moderate community groups.',
  },
  {
    permission: 'community.group.moderate',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'BR-59s: Customers cannot moderate community groups.',
  },
  {
    permission: 'farmer.support_ticket.manage_own',
    role: RoleCode.FARMER,
    expected: ScopeLevel.OWN,
    because: 'BR-60: Farmers manage own support tickets.',
  },
  {
    permission: 'farmer.support_ticket.manage_own',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-60: Super Admin manages support tickets via support.ticket.manage_any, not own-scoped.',
  },
  {
    permission: 'farmer.support_ticket.manage_own',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-60: TOHFA Admin manages support tickets via support.ticket.manage_any, not own-scoped.',
  },
  {
    permission: 'farmer.support_ticket.manage_own',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'BR-60: Customers do not raise farmer help-desk tickets.',
  },
  {
    permission: 'support.ticket.manage_any',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-60: Super Admin manages all support tickets.',
  },
  {
    permission: 'support.ticket.manage_any',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-60: TOHFA Admin manages all support tickets.',
  },
  {
    permission: 'support.ticket.manage_any',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-60: Farmer Admin cannot triage tickets across the platform.',
  },
  {
    permission: 'support.ticket.manage_any',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-60: Warehouse admins cannot triage farmer tickets.',
  },
  {
    permission: 'support.ticket.manage_any',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-60: Warehouse admins cannot triage farmer tickets.',
  },
  {
    permission: 'support.ticket.manage_any',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: 'BR-60: Farmers cannot triage tickets across the platform.',
  },
  {
    permission: 'support.ticket.manage_any',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'BR-60: Customers cannot triage farmer tickets.',
  },

  // --- BR-262: Switch account between the two BR-135 roles that each have a mobile app. ---
  { permission: 'auth.session.switch_role_own', role: RoleCode.FARMER, expected: ScopeLevel.ALL, because: 'BR-262: a farmer who is also a customer switches to the customer app.' },
  { permission: 'auth.session.switch_role_own', role: RoleCode.CUSTOMER, expected: ScopeLevel.ALL, because: 'BR-262: a customer who is also a farmer switches to the farmer app.' },
  { permission: 'auth.session.switch_role_own', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-262: the admin shell has no switch; only FARMER and CUSTOMER sessions switch.' },
  { permission: 'auth.session.switch_role_own', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-135: a staff admin holds no other role to switch to.' },
  { permission: 'auth.session.switch_role_own', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-135: a staff admin holds no other role to switch to.' },

  // --- BR-82: Settings & Profile remainder (admin own-profile, admin notification categories, Help & Support). ---
  { permission: 'auth.profile.edit_own', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-82: an admin edits their own name and language.' },
  { permission: 'auth.profile.edit_own', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-82: an admin edits their own name and language.' },
  { permission: 'auth.profile.edit_own', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-82: an admin edits their own name and language.' },
  { permission: 'auth.profile.edit_own', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.ALL, because: 'BR-82: an admin edits their own name and language.' },
  { permission: 'auth.profile.edit_own', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.ALL, because: 'BR-82: an admin edits their own name and language.' },
  { permission: 'auth.profile.edit_own', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-82: farmers already edit through PATCH /farmers/me (BR-33).' },
  { permission: 'auth.profile.edit_own', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-82: no customer profile route exists, so no grant.' },
  { permission: 'notification.own.admin_preferences', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-82: admin notification categories belong to admin roles.' },
  { permission: 'notification.own.admin_preferences', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-82: admin notification categories belong to admin roles.' },
  { permission: 'notification.own.admin_preferences', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-82: admin notification categories belong to admin roles.' },
  { permission: 'notification.own.admin_preferences', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.ALL, because: 'BR-82: admin notification categories belong to admin roles.' },
  { permission: 'notification.own.admin_preferences', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.ALL, because: 'BR-82: admin notification categories belong to admin roles.' },
  { permission: 'notification.own.admin_preferences', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-82: farmers must not see or set admin categories.' },
  { permission: 'notification.own.admin_preferences', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-82: customers must not see or set admin categories.' },
  { permission: 'help.article.view', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-82: every admin role reads Help & Support.' },
  { permission: 'help.article.view', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-82: every admin role reads Help & Support.' },
  { permission: 'help.article.view', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-82: every admin role reads Help & Support.' },
  { permission: 'help.article.view', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.ALL, because: 'BR-82: every admin role reads Help & Support.' },
  { permission: 'help.article.view', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.ALL, because: 'BR-82: every admin role reads Help & Support.' },
  { permission: 'help.article.view', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-82: the admin help centre is not a farmer feature.' },
  { permission: 'help.article.view', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-82: the admin help centre is not a customer feature.' },
  { permission: 'help.article.manage', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-82: Super Admin authors Help & Support content.' },
  { permission: 'help.article.manage', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-82: TOHFA Admin authors Help & Support content.' },
  { permission: 'help.article.manage', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-82: only SA and TA author Help & Support content.' },
  { permission: 'help.article.manage', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-82: only SA and TA author Help & Support content.' },
  { permission: 'help.article.manage', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-82: only SA and TA author Help & Support content.' },
  { permission: 'help.article.manage', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-82: farmers cannot write admin help content.' },
  { permission: 'help.article.manage', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-82: customers cannot write admin help content.' },
  { permission: 'finance.cash_close.manage', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-74: SA closes and reconciles any warehouse day.' },
  { permission: 'finance.cash_close.manage', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-74: TA closes and reconciles any warehouse day.' },
  { permission: 'finance.cash_close.manage', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-74: warehouse cash is not a Farmer Admin duty.' },
  { permission: 'finance.cash_close.manage', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.ALL, because: 'BR-74: the MWA Daily Cash Summary covers all warehouses.' },
  { permission: 'finance.cash_close.manage', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-74: a Sub admin closes only their own warehouse.' },
  { permission: 'finance.cash_close.manage', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-74: farmers have no admin finance access.' },
  { permission: 'finance.cash_close.manage', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-74: customers have no admin finance access.' },
  { permission: 'warehouse.storage_location.manage', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-79: SA manages the storage locations of any warehouse.' },
  { permission: 'warehouse.storage_location.manage', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-79: TA manages the storage locations of any warehouse.' },
  { permission: 'warehouse.storage_location.manage', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-79: warehouse set-up is not a Farmer Admin duty.' },
  { permission: 'warehouse.storage_location.manage', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.ALL, because: 'BR-79: the Main Warehouse Admin manages the storage locations of any warehouse.' },
  { permission: 'warehouse.storage_location.manage', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-79: the storage screens are read-only for a Sub admin (owner decision pending).' },
  { permission: 'warehouse.storage_location.manage', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-79: farmers have no warehouse access.' },
  { permission: 'warehouse.storage_location.manage', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-79: customers have no warehouse access.' },
  { permission: 'warehouse.profile.edit', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-80: SA edits the contact and hours of any warehouse.' },
  { permission: 'warehouse.profile.edit', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-80: TA edits the contact and hours of any warehouse.' },
  { permission: 'warehouse.profile.edit', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-80: warehouse set-up is not a Farmer Admin duty.' },
  { permission: 'warehouse.profile.edit', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.ALL, because: 'BR-80: the Main Warehouse Admin edits the contact and hours of any warehouse.' },
  { permission: 'warehouse.profile.edit', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-80: Warehouse Contact and Operating Information are read-only for a Sub admin (owner decision pending).' },
  { permission: 'warehouse.profile.edit', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-80: farmers have no warehouse access.' },
  { permission: 'warehouse.profile.edit', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-80: customers have no warehouse access.' },
  { permission: 'transfer.inter_warehouse.view', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-102: SA reads every transfer.' },
  { permission: 'transfer.inter_warehouse.view', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-102: TA reads every transfer (it may not initiate one, BR-26).' },
  { permission: 'transfer.inter_warehouse.view', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-102: transfers are not a Farmer Admin duty.' },
  { permission: 'transfer.inter_warehouse.view', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.ALL, because: 'BR-102: Main reads every transfer it oversees.' },
  { permission: 'transfer.inter_warehouse.view', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-102: a Sub admin reads only transfers its own warehouse sends or receives.' },
  { permission: 'transfer.inter_warehouse.view', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-102: farmers have no warehouse access.' },
  { permission: 'transfer.inter_warehouse.view', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-102: customers have no warehouse access.' },
  { permission: 'warehouse.issue.view', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-103: SA reads the issues of any warehouse.' },
  { permission: 'warehouse.issue.view', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-103: TA reads the issues of any warehouse.' },
  { permission: 'warehouse.issue.view', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-103: warehouse operations are not a Farmer Admin duty.' },
  { permission: 'warehouse.issue.view', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.ALL, because: 'BR-103: Main reads the issues of all four warehouses.' },
  { permission: 'warehouse.issue.view', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-103: a Sub admin reads only its own warehouse issues.' },
  { permission: 'warehouse.issue.view', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-103: farmers have no warehouse access.' },
  { permission: 'warehouse.issue.view', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-103: customers have no warehouse access.' },
  { permission: 'warehouse.issue.manage', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-103: SA works the issues of any warehouse.' },
  { permission: 'warehouse.issue.manage', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-103: TA works the issues of any warehouse.' },
  { permission: 'warehouse.issue.manage', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-103: warehouse operations are not a Farmer Admin duty.' },
  { permission: 'warehouse.issue.manage', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.ALL, because: 'BR-103: Main works the issues of all four warehouses.' },
  { permission: 'warehouse.issue.manage', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-103: a Sub admin reports and works only its own warehouse issues (owner decision pending).' },
  { permission: 'warehouse.issue.manage', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-103: farmers have no warehouse access.' },
  { permission: 'warehouse.issue.manage', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-103: customers have no warehouse access.' },
  { permission: 'warehouse.activity.view', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-104: SA reads the activity of any warehouse.' },
  { permission: 'warehouse.activity.view', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-104: TA reads the activity of any warehouse.' },
  { permission: 'warehouse.activity.view', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-104: warehouse activity is not a Farmer Admin duty.' },
  { permission: 'warehouse.activity.view', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.ALL, because: 'BR-104: Main reads the activity of all four warehouses.' },
  { permission: 'warehouse.activity.view', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-104: a Sub admin reads only its own warehouse activity.' },
  { permission: 'warehouse.activity.view', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-104: farmers have no warehouse access.' },
  { permission: 'warehouse.activity.view', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-104: customers have no warehouse access.' },
  { permission: 'warehouse.document.view', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-105: SA reads the documents of any warehouse.' },
  { permission: 'warehouse.document.view', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-105: TA reads the documents of any warehouse.' },
  { permission: 'warehouse.document.view', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-105: warehouse documents are not a Farmer Admin duty.' },
  { permission: 'warehouse.document.view', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.ALL, because: 'BR-105: Main reads the documents of all four warehouses.' },
  { permission: 'warehouse.document.view', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-105: a Sub admin reads only its own warehouse documents.' },
  { permission: 'warehouse.document.view', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-105: farmers have no warehouse access.' },
  { permission: 'warehouse.document.view', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-105: customers have no warehouse access.' },
  { permission: 'warehouse.document.manage', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-105: SA manages the documents of any warehouse.' },
  { permission: 'warehouse.document.manage', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-105: TA manages the documents of any warehouse.' },
  { permission: 'warehouse.document.manage', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-105: warehouse documents are not a Farmer Admin duty.' },
  { permission: 'warehouse.document.manage', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.ALL, because: 'BR-105: Main manages the documents of all four warehouses.' },
  { permission: 'warehouse.document.manage', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-105: documents are warehouse master data, read-only for a Sub admin (owner decision pending).' },
  { permission: 'warehouse.document.manage', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-105: farmers have no warehouse access.' },
  { permission: 'warehouse.document.manage', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-105: customers have no warehouse access.' },
  { permission: 'admin.staff.manage', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-83: SA manages warehouse staff records.' },
  { permission: 'admin.staff.manage', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-83: TA manages warehouse staff records (same as admin.staff.list_view).' },
  { permission: 'admin.staff.manage', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-83: warehouse staff is not a Farmer Admin duty.' },
  { permission: 'admin.staff.manage', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-83: Main manages staff of all four warehouses (own = all four, confirmed by the owner 2026-10-11; same as admin.staff.list_view).' },
  { permission: 'admin.staff.manage', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-83, BR-84: Sub reads its own warehouse roster and takes attendance (owner instruction 2026-12-11) but creating, editing and deactivating staff stays Main/Super/Tohfa.' },
  { permission: 'admin.staff.manage', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-83: farmers have no admin access.' },
  { permission: 'admin.staff.manage', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-83: customers have no admin access.' },
  { permission: 'admin.staff.attendance.view', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-84: SA reads any warehouse attendance.' },
  { permission: 'admin.staff.attendance.view', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-84: TA reads any warehouse attendance.' },
  { permission: 'admin.staff.attendance.view', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-84: warehouse attendance is not a Farmer Admin duty.' },
  { permission: 'admin.staff.attendance.view', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-84: Main reads all four warehouses (own = all four, confirmed by the owner 2026-10-11).' },
  { permission: 'admin.staff.attendance.view', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-84: a Sub Warehouse Admin reads the attendance of its own warehouse only (owner instruction 2026-12-11; sign-off pending).' },
  { permission: 'admin.staff.attendance.view', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-84: farmers have no admin access.' },
  { permission: 'admin.staff.attendance.view', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-84: customers have no admin access.' },
  { permission: 'admin.staff.attendance.mark', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-84: SA may mark any warehouse.' },
  { permission: 'admin.staff.attendance.mark', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.NONE, because: 'BR-84: floor attendance is a warehouse operation, not a platform-staff one (spec gap default).' },
  { permission: 'admin.staff.attendance.mark', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-84: warehouse attendance is not a Farmer Admin duty.' },
  { permission: 'admin.staff.attendance.mark', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-84: Main marks any of the four warehouses (own = all four, confirmed by the owner 2026-10-11).' },
  { permission: 'admin.staff.attendance.mark', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-84: a Sub Warehouse Admin marks its own warehouse, TODAY only (past days need admin.staff.attendance.correct; owner instruction 2026-12-11; sign-off pending).' },
  { permission: 'admin.staff.attendance.mark', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-84: farmers have no admin access.' },
  { permission: 'admin.staff.attendance.mark', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-84: customers have no admin access.' },
  { permission: 'admin.staff.attendance.correct', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-84q: SA marks or corrects any past day.' },
  { permission: 'admin.staff.attendance.correct', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.NONE, because: 'BR-84q: TA cannot mark at all (admin.staff.attendance.mark none), so it cannot correct either.' },
  { permission: 'admin.staff.attendance.correct', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-84q: warehouse attendance is not a Farmer Admin duty.' },
  { permission: 'admin.staff.attendance.correct', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-84q: Main keeps marking and correcting past days of the four warehouses, as before.' },
  { permission: 'admin.staff.attendance.correct', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-84q: a Sub Warehouse Admin marks today only; a past day is 403 ATTENDANCE_PAST_DAY_LOCKED (owner instruction 2026-12-11).' },
  { permission: 'admin.staff.attendance.correct', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-84q: farmers have no admin access.' },
  { permission: 'admin.staff.attendance.correct', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-84q: customers have no admin access.' },
  { permission: 'task.own.view', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-77: SA reads the task worklist of every warehouse.' },
  { permission: 'task.own.view', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-77: TA reads the task worklist of every warehouse.' },
  { permission: 'task.own.view', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-77: warehouse tasks are not a Farmer Admin duty.' },
  { permission: 'task.own.view', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.ALL, because: 'BR-77: Main oversees all four warehouses.' },
  { permission: 'task.own.view', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-77: a Sub admin sees only its own warehouse tasks.' },
  { permission: 'task.own.view', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-77: farmers have no admin worklist.' },
  { permission: 'task.own.view', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-77: customers have no admin worklist.' },
  { permission: 'alert.own.view', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-77: SA reads the alerts of every warehouse.' },
  { permission: 'alert.own.view', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-77: TA reads the alerts of every warehouse.' },
  { permission: 'alert.own.view', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-77: warehouse alerts are not a Farmer Admin duty.' },
  { permission: 'alert.own.view', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.ALL, because: 'BR-77: Main oversees all four warehouses.' },
  { permission: 'alert.own.view', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-77: a Sub admin sees only its own warehouse alerts.' },
  { permission: 'alert.own.view', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-77: farmers have no admin alerts.' },
  { permission: 'alert.own.view', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-77: customers have no admin alerts.' },
  // --- SWA Module 6 (sales) / Module 7 (customers): spec gap, approved by the owner 2026-10-11. ---
  { permission: 'customer.detail.view', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-91, BR-92: SA sees and acts on every warehouse.' },
  { permission: 'customer.detail.view', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-91, BR-92: TA is the operational head across sales and customers.' },
  { permission: 'customer.detail.view', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-91, BR-92: sales and customer records are not a Farmer Admin duty.' },
  { permission: 'customer.detail.view', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-91, BR-92: view-only code follows customer.list.view, which is own for Main.' },
  { permission: 'customer.detail.view', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-91, BR-92: a Sub admin acts only within its own warehouse; masking and scope follow from own (D8, D9).' },
  { permission: 'customer.detail.view', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-91, BR-92: farmers have no admin access.' },
  { permission: 'customer.detail.view', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-91, BR-92: customers have no admin access.' },
  { permission: 'customer.purchase_history.view', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-91: SA sees and acts on every warehouse.' },
  { permission: 'customer.purchase_history.view', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-91: TA is the operational head across sales and customers.' },
  { permission: 'customer.purchase_history.view', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-91: sales and customer records are not a Farmer Admin duty.' },
  { permission: 'customer.purchase_history.view', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-91: view-only code follows customer.list.view, which is own for Main.' },
  { permission: 'customer.purchase_history.view', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-91: a Sub admin acts only within its own warehouse; masking and scope follow from own (D8, D9).' },
  { permission: 'customer.purchase_history.view', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-91: farmers have no admin access.' },
  { permission: 'customer.purchase_history.view', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-91: customers have no admin access.' },
  { permission: 'customer.wallet.view', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-91, BR-93: SA sees and acts on every warehouse.' },
  { permission: 'customer.wallet.view', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-91, BR-93: TA is the operational head across sales and customers.' },
  { permission: 'customer.wallet.view', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-91, BR-93: sales and customer records are not a Farmer Admin duty.' },
  { permission: 'customer.wallet.view', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-91, BR-93: view-only code follows customer.list.view, which is own for Main.' },
  { permission: 'customer.wallet.view', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-91, BR-93: a Sub admin acts only within its own warehouse; masking and scope follow from own (D8, D9).' },
  { permission: 'customer.wallet.view', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-91, BR-93: farmers have no admin access.' },
  { permission: 'customer.wallet.view', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-91, BR-93: customers have no admin access.' },
  { permission: 'customer.issues.view', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-91: SA sees and acts on every warehouse.' },
  { permission: 'customer.issues.view', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-91: TA is the operational head across sales and customers.' },
  { permission: 'customer.issues.view', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-91: sales and customer records are not a Farmer Admin duty.' },
  { permission: 'customer.issues.view', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-91: view-only code follows customer.list.view, which is own for Main.' },
  { permission: 'customer.issues.view', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-91: a Sub admin acts only within its own warehouse; masking and scope follow from own (D8, D9).' },
  { permission: 'customer.issues.view', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-91: farmers have no admin access.' },
  { permission: 'customer.issues.view', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-91: customers have no admin access.' },
  { permission: 'customer.support_history.view', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-91, BR-97: SA sees and acts on every warehouse.' },
  { permission: 'customer.support_history.view', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-91, BR-97: TA is the operational head across sales and customers.' },
  { permission: 'customer.support_history.view', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-91, BR-97: sales and customer records are not a Farmer Admin duty.' },
  { permission: 'customer.support_history.view', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-91, BR-97: view-only code follows customer.list.view, which is own for Main.' },
  { permission: 'customer.support_history.view', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-91, BR-97: a Sub admin acts only within its own warehouse; masking and scope follow from own (D8, D9).' },
  { permission: 'customer.support_history.view', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-91, BR-97: farmers have no admin access.' },
  { permission: 'customer.support_history.view', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-91, BR-97: customers have no admin access.' },
  { permission: 'sales.sale.create', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-85: SA sees and acts on every warehouse.' },
  { permission: 'sales.sale.create', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-85: TA is the operational head across sales and customers.' },
  { permission: 'sales.sale.create', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-85: sales and customer records are not a Farmer Admin duty.' },
  { permission: 'sales.sale.create', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-85: Direct/Market selling and taking payment is a Sub Warehouse counter operation (owner decision D1).' },
  { permission: 'sales.sale.create', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-85: a Sub admin acts only within its own warehouse; masking and scope follow from own (D8, D9).' },
  { permission: 'sales.sale.create', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-85: farmers have no admin access.' },
  { permission: 'sales.sale.create', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-85: customers have no admin access.' },
  // BR-94m: cancelling an unpaid pending UPI sale (BR-94i) is its own code, granted as sales.sale.create
  // (the counter that made the sale may abandon it; Main does not sell at the counter, D1).
  { permission: 'sales.sale.cancel', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-94m: SA sees and acts on every warehouse.' },
  { permission: 'sales.sale.cancel', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-94m: TA is the operational head across sales and customers.' },
  { permission: 'sales.sale.cancel', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-94m: sales and customer records are not a Farmer Admin duty.' },
  { permission: 'sales.sale.cancel', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-94m: Direct/Market selling is a Sub Warehouse counter operation (owner decision D1); same grant as sales.sale.create.' },
  { permission: 'sales.sale.cancel', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-94m: a Sub admin cancels only its own warehouse\'s pending sales.' },
  { permission: 'sales.sale.cancel', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-94m: farmers have no admin access.' },
  { permission: 'sales.sale.cancel', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-94m: customers have no admin access.' },
  { permission: 'sales.history.view', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-85, BR-90: SA sees and acts on every warehouse.' },
  { permission: 'sales.history.view', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-85, BR-90: TA is the operational head across sales and customers.' },
  { permission: 'sales.history.view', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-85, BR-90: sales and customer records are not a Farmer Admin duty.' },
  { permission: 'sales.history.view', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-85, BR-90: view-only code follows customer.list.view, which is own for Main.' },
  { permission: 'sales.history.view', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-85, BR-90: a Sub admin acts only within its own warehouse; masking and scope follow from own (D8, D9).' },
  { permission: 'sales.history.view', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-85, BR-90: farmers have no admin access.' },
  { permission: 'sales.history.view', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-85, BR-90: customers have no admin access.' },
  { permission: 'sales.dashboard.view', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-96: SA sees and acts on every warehouse.' },
  { permission: 'sales.dashboard.view', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-96: TA is the operational head across sales and customers.' },
  { permission: 'sales.dashboard.view', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-96: sales and customer records are not a Farmer Admin duty.' },
  { permission: 'sales.dashboard.view', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-96: view-only code follows customer.list.view, which is own for Main.' },
  { permission: 'sales.dashboard.view', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-96: a Sub admin acts only within its own warehouse; masking and scope follow from own (D8, D9).' },
  { permission: 'sales.dashboard.view', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-96: farmers have no admin access.' },
  { permission: 'sales.dashboard.view', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-96: customers have no admin access.' },
  { permission: 'sales.market_day.view', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-95: SA sees and acts on every warehouse.' },
  { permission: 'sales.market_day.view', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-95: TA is the operational head across sales and customers.' },
  { permission: 'sales.market_day.view', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-95: sales and customer records are not a Farmer Admin duty.' },
  { permission: 'sales.market_day.view', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-95: view-only code follows customer.list.view, which is own for Main.' },
  { permission: 'sales.market_day.view', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-95: a Sub admin acts only within its own warehouse; masking and scope follow from own (D8, D9).' },
  { permission: 'sales.market_day.view', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-95: farmers have no admin access.' },
  { permission: 'sales.market_day.view', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-95: customers have no admin access.' },
  { permission: 'sales.horeca.view', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-85: SA sees and acts on every warehouse.' },
  { permission: 'sales.horeca.view', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-85: TA is the operational head across sales and customers.' },
  { permission: 'sales.horeca.view', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-85: sales and customer records are not a Farmer Admin duty.' },
  { permission: 'sales.horeca.view', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-85: view-only code follows customer.list.view, which is own for Main.' },
  { permission: 'sales.horeca.view', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-85: a Sub admin acts only within its own warehouse; masking and scope follow from own (D8, D9).' },
  { permission: 'sales.horeca.view', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-85: farmers have no admin access.' },
  { permission: 'sales.horeca.view', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-85: customers have no admin access.' },
  { permission: 'sales.b2b.view', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-85: SA sees and acts on every warehouse.' },
  { permission: 'sales.b2b.view', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-85: TA is the operational head across sales and customers.' },
  { permission: 'sales.b2b.view', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-85: sales and customer records are not a Farmer Admin duty.' },
  { permission: 'sales.b2b.view', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-85: view-only code follows customer.list.view, which is own for Main.' },
  { permission: 'sales.b2b.view', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-85: a Sub admin acts only within its own warehouse; masking and scope follow from own (D8, D9).' },
  { permission: 'sales.b2b.view', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-85: farmers have no admin access.' },
  { permission: 'sales.b2b.view', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-85: customers have no admin access.' },
  { permission: 'payment.record', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-88, BR-94: SA sees and acts on every warehouse.' },
  { permission: 'payment.record', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-88, BR-94: TA is the operational head across sales and customers.' },
  { permission: 'payment.record', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-88, BR-94: sales and customer records are not a Farmer Admin duty.' },
  { permission: 'payment.record', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-88, BR-94: Direct/Market selling and taking payment is a Sub Warehouse counter operation (owner decision D1).' },
  { permission: 'payment.record', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-88, BR-94: a Sub admin acts only within its own warehouse; masking and scope follow from own (D8, D9).' },
  { permission: 'payment.record', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-88, BR-94: farmers have no admin access.' },
  { permission: 'payment.record', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-88, BR-94: customers have no admin access.' },
  // --- BR-97d double gate (owner decision 2026-10-11: keep both). The M7 reply route checks
  // customer.support_history.view (own for Sub/Main, pinned above) first and then
  // support.ticket.respond, which stays `all` for the warehouse admins: the reply is confined to
  // visible customers by the FIRST code, never by this one. ---
  { permission: 'support.ticket.respond', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-97d: SA replies to any ticket.' },
  { permission: 'support.ticket.respond', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-97d: TA replies to any ticket.' },
  { permission: 'support.ticket.respond', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.ALL, because: 'BR-97d: matrix §13 grant; visibility on the M7 reply route comes from customer.support_history.view (own).' },
  { permission: 'support.ticket.respond', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.ALL, because: 'BR-97d: matrix §13 grant; visibility on the M7 reply route comes from customer.support_history.view (own).' },
  { permission: 'support.ticket.respond', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-97d: not a Farmer Admin duty.' },
  { permission: 'support.ticket.respond', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-97d: farmers have no admin access.' },
  { permission: 'support.ticket.respond', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-97d: customers have no admin access.' },
  // --- BR-108 tightening (owner decision 2026-10-23): these two codes gate only the ADMIN farmer
  // routes (/admin/farmers*); a farmer edits and reads itself through /farmers/me*, never here. ---
  { permission: 'farmer.profile.edit', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-108: a farmer does not reach its own row through PATCH /admin/farmers/{id} (owner decision 2026-10-23).' },
  { permission: 'farmer.subscription.view_tier_limits', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-108: a farmer does not reach its own row through GET /admin/farmers/{id}/subscription (owner decision 2026-10-23).' },
  { permission: 'farmer.profile.edit', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-108: the tightening leaves the admin grants unchanged.' },
  // --- BR-113: Farmer Admin zones (spec gap, owner decision 2026-10-23: Super Admin and TOHFA Admin only). ---
  { permission: 'admin.farmer_admin.assign_zones', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-113: SA adds zones to a Farmer Admin.' },
  { permission: 'admin.farmer_admin.assign_zones', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-113: TA adds zones to a Farmer Admin.' },
  { permission: 'admin.farmer_admin.assign_zones', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-113: a Farmer Admin never widens its own (or a peer\'s) zone scope.' },
  { permission: 'admin.farmer_admin.assign_zones', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-113: owner decision names SA and TA only.' },
  { permission: 'admin.farmer_admin.assign_zones', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-113: owner decision names SA and TA only.' },
  { permission: 'admin.farmer_admin.assign_zones', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-113: farmers have no admin access.' },
  { permission: 'admin.farmer_admin.assign_zones', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-113: customers have no admin access.' },
  // --- BR-117: promotion request create/list/reject (spec gap, owner request 2026-10-23: promotion create path). ---
  { permission: 'admin.promotion.request', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-117: SA and TA may request a promotion (owner request 2026-10-23).' },
  { permission: 'admin.promotion.request', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-117: SA and TA may request a promotion (owner request 2026-10-23).' },
  { permission: 'admin.promotion.request', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-117: only SA and TA request promotions.' },
  { permission: 'admin.promotion.request', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-117: only SA and TA request promotions.' },
  { permission: 'admin.promotion.request', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-117: only SA and TA request promotions.' },
  { permission: 'admin.promotion.request', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-117: only SA and TA request promotions.' },
  { permission: 'admin.promotion.request', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-117: only SA and TA request promotions.' },
  { permission: 'admin.promotion.view', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-117: SA and TA read promotion requests (owner request 2026-10-23).' },
  { permission: 'admin.promotion.view', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-117: SA and TA read promotion requests (owner request 2026-10-23).' },
  { permission: 'admin.promotion.view', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-117: only SA and TA read promotion requests.' },
  { permission: 'admin.promotion.view', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-117: only SA and TA read promotion requests.' },
  { permission: 'admin.promotion.view', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-117: only SA and TA read promotion requests.' },
  { permission: 'admin.promotion.view', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-117: only SA and TA read promotion requests.' },
  { permission: 'admin.promotion.view', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-117: only SA and TA read promotion requests.' },
  { permission: 'admin.promotion.reject', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-117: rejecting mirrors admin.promotion.approve, SA only.' },
  { permission: 'admin.promotion.reject', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.NONE, because: 'BR-117: rejecting mirrors admin.promotion.approve, SA only.' },
  { permission: 'admin.promotion.reject', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-117: rejecting mirrors admin.promotion.approve, SA only.' },
  { permission: 'admin.promotion.reject', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-117: rejecting mirrors admin.promotion.approve, SA only.' },
  { permission: 'admin.promotion.reject', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-117: rejecting mirrors admin.promotion.approve, SA only.' },
  { permission: 'admin.promotion.reject', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-117: rejecting mirrors admin.promotion.approve, SA only.' },
  { permission: 'admin.promotion.reject', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-117: rejecting mirrors admin.promotion.approve, SA only.' },
  // --- delivery.partner.manage: Batch 8 P0-71 ---
  { permission: 'delivery.partner.manage', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-157: SA manages delivery partners.' },
  { permission: 'delivery.partner.manage', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-157: TA manages delivery partners.' },
  { permission: 'delivery.partner.manage', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-157: Farmer Admin has no delivery partner management authority.' },
  { permission: 'delivery.partner.manage', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.ALL, because: 'BR-157: Main WH Admin manages shared delivery partner pool.' },
  { permission: 'delivery.partner.manage', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.ALL, because: 'BR-157: Sub WH Admin manages shared delivery partner pool (no warehouse_id column).' },
  { permission: 'delivery.partner.manage', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-157: Farmer has no admin access.' },
  { permission: 'delivery.partner.manage', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-157: Customer has no admin access.' },
  // --- order.cancel: Batch 7 P0-60 / BR-151 ---
  { permission: 'order.cancel', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-151: SA can cancel orders.' },
  { permission: 'order.cancel', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-151: TA can cancel orders.' },
  { permission: 'order.cancel', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-151: Farmer Admin cannot cancel orders.' },
  { permission: 'order.cancel', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.ALL, because: 'BR-151: Main WH Admin can cancel orders at all warehouses.' },
  { permission: 'order.cancel', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-151: Sub WH Admin can cancel orders at own warehouse.' },
  { permission: 'order.cancel', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-151: Farmer cannot cancel sales orders.' },
  { permission: 'order.cancel', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-151: Customer uses customer cancellation endpoint, not admin.' },

  // --- Customer-initiated returns (BR-155, spec gap 2026-11-16). Staff keep rma.request.process. ---
  { permission: 'rma.request.create_own', role: RoleCode.CUSTOMER, expected: ScopeLevel.OWN, because: 'BR-155: a customer files a return against their own delivered order only.' },
  { permission: 'rma.request.create_own', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-155: staff file returns via rma.request.process, not the customer code.' },
  { permission: 'rma.request.create_own', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.NONE, because: 'BR-155: staff file returns via rma.request.process, not the customer code.' },
  { permission: 'rma.request.create_own', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-155: farmer admins have no RMA authority.' },
  { permission: 'rma.request.create_own', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-155: staff file returns via rma.request.process, not the customer code.' },
  { permission: 'rma.request.create_own', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-155: staff file returns via rma.request.process, not the customer code.' },
  { permission: 'rma.request.create_own', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-155: farmers never file customer returns.' },
  { permission: 'rma.request.view_own', role: RoleCode.CUSTOMER, expected: ScopeLevel.OWN, because: 'BR-155: a customer reads only their own returns.' },
  { permission: 'rma.request.view_own', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-155: staff read returns via /admin/returns on rma.request.process.' },
  { permission: 'rma.request.view_own', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.NONE, because: 'BR-155: staff read returns via /admin/returns on rma.request.process.' },
  { permission: 'rma.request.view_own', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-155: farmer admins have no RMA authority.' },
  { permission: 'rma.request.view_own', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-155: staff read returns via /admin/returns on rma.request.process.' },
  { permission: 'rma.request.view_own', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-155: staff read returns via /admin/returns on rma.request.process.' },
  { permission: 'rma.request.view_own', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-155: farmers never see customer returns.' },
  { permission: 'rma.request.process', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-155: customers never process returns; they file via rma.request.create_own.' },

  // --- BR-151: recent catalog searches are the customer's own (spec gap 2026-11-16). ---
  { permission: 'catalog.search_history.manage', role: RoleCode.CUSTOMER, expected: ScopeLevel.OWN, because: 'BR-151: a customer manages only their own recent searches.' },
  { permission: 'catalog.search_history.manage', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-151: search history is private to the customer; no staff read path.' },
  { permission: 'catalog.search_history.manage', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-151: farmers have no customer search history.' },
  // --- BR-152: home banners / curated sections are SA/TA marketing content (spec gap 2026-11-16). ---
  { permission: 'catalog.home_content.manage', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-152: SA manages customer home content.' },
  { permission: 'catalog.home_content.manage', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-152: TA is the operational head across sales.' },
  { permission: 'catalog.home_content.manage', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-152: marketing content is not a warehouse duty.' },
  { permission: 'catalog.home_content.manage', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-152: customers only read the home surface.' },
  { permission: 'service_area.request.view', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-171: SA/TA only.' },
  { permission: 'service_area.request.view', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-171: SA/TA only.' },
  { permission: 'service_area.request.view', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-171: SA/TA only.' },
  { permission: 'service_area.request.view', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-171: SA/TA only.' },
  { permission: 'service_area.request.view_own', role: RoleCode.CUSTOMER, expected: ScopeLevel.OWN, because: 'BR-198: a customer lists only their own area requests.' },
  { permission: 'service_area.request.view_own', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-198: admins use service_area.request.view.' },
  { permission: 'service_area.request.view_own', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-198: customer-only.' },
  { permission: 'legal.content.manage', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-172: SA/TA only.' },
  { permission: 'legal.content.manage', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-172: SA/TA only.' },
  { permission: 'legal.content.manage', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-172: SA/TA only.' },
  { permission: 'legal.content.manage', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-172: SA/TA only.' },
  // --- BR-150: P2P wallet transfer is a customer's own action only; no admin moves money this way. ---
  { permission: 'wallet.transfer.send', role: RoleCode.CUSTOMER, expected: ScopeLevel.OWN, because: 'BR-150: a customer sends only from their own wallet.' },
  { permission: 'wallet.transfer.send', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-150: staff never send customer money; manual adjustments use wallet.manual_credit_debit.' },
  { permission: 'wallet.transfer.send', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-150: no warehouse role may transfer between customers.' },
  { permission: 'wallet.transfer.send', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-150: customer-to-customer only; farmer wallets are payout wallets.' },
  // --- BR-150l: admin oversight of P2P transfers is SA/TA read-only. ---
  { permission: 'wallet.transfer.view', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-150l: SA reviews every transfer.' },
  { permission: 'wallet.transfer.view', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-150l: TA reviews every transfer.' },
  { permission: 'wallet.transfer.view', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-150l: customer money is not a farmer-admin concern.' },
  { permission: 'wallet.transfer.view', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-150l: warehouse roles never see P2P transfers.' },
  { permission: 'wallet.transfer.view', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-150l: warehouse roles never see P2P transfers.' },
  { permission: 'wallet.transfer.view', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-150l: admin read only.' },
  { permission: 'wallet.transfer.view', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-150l: customers use their own masked history, never the unmasked admin list.' },

  // --- BR-160: customer addresses and account deletion are the customer's own (spec gap 2026-11-16). ---
  { permission: 'customer.address.manage_own', role: RoleCode.CUSTOMER, expected: ScopeLevel.OWN, because: 'BR-160: a customer manages only their own delivery addresses.' },
  { permission: 'customer.address.manage_own', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-160: no staff path edits a customer address book.' },
  { permission: 'customer.address.manage_own', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-160: no staff path edits a customer address book.' },
  { permission: 'customer.account.delete_own', role: RoleCode.CUSTOMER, expected: ScopeLevel.OWN, because: 'BR-160: a customer may delete only their own account.' },
  { permission: 'customer.account.delete_own', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.NONE, because: 'BR-160: self-service deletion is the customer\'s alone.' },
  { permission: 'order.reorder_own', role: RoleCode.CUSTOMER, expected: ScopeLevel.OWN, because: 'BR-162: reorder rebuilds a cart from the customer\'s own past order.' },
  { permission: 'order.reorder_own', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-162: staff never rebuild a customer cart.' },
  { permission: 'pickup_point.manage', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-185: Super Admin manages every pickup point.' },
  { permission: 'pickup_point.manage', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-185: TOHFA Admin manages every pickup point.' },
  { permission: 'pickup_point.manage', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-185: Main Warehouse Admin only their own warehouse.' },
  { permission: 'pickup_point.manage', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-185: Sub Warehouse Admin only their own warehouse.' },
  { permission: 'pickup_point.manage', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-185: Farmer Admin has no pickup-point access.' },
  { permission: 'pickup_point.manage', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-185: a farmer cannot edit pickup points.' },
  { permission: 'pickup_point.manage', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-185: a customer cannot edit pickup points.' },
  // --- Farmer application review (owner decisions 2026-11-25, BR-214..BR-218): SA/TA act;
  //     a Farmer Admin only reads (farmer.application.view); nobody else touches it. ---
  {
    permission: 'farmer.application.verify_document',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'SUPER_ADMIN may verify or reject an application document (BR-215).',
  },
  {
    permission: 'farmer.application.verify_document',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'TOHFA_ADMIN may verify or reject an application document (BR-215).',
  },
  {
    permission: 'farmer.application.verify_document',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'A Farmer Admin reads applications but may not verify or reject an application document (BR-215).',
  },
  {
    permission: 'farmer.application.verify_document',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Warehouse admins have no farmer-application authority, so may not verify or reject an application document (BR-215).',
  },
  {
    permission: 'farmer.application.verify_document',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Warehouse admins have no farmer-application authority, so may not verify or reject an application document (BR-215).',
  },
  {
    permission: 'farmer.application.verify_document',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: 'An applicant or customer may never verify or reject an application document (BR-215).',
  },
  {
    permission: 'farmer.application.verify_document',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'An applicant or customer may never verify or reject an application document (BR-215).',
  },
  {
    permission: 'farmer.application.verify_fmb',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'SUPER_ADMIN may verify or reject a land location FMB boundary (BR-216).',
  },
  {
    permission: 'farmer.application.verify_fmb',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'TOHFA_ADMIN may verify or reject a land location FMB boundary (BR-216).',
  },
  {
    permission: 'farmer.application.verify_fmb',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'A Farmer Admin reads applications but may not verify or reject a land location FMB boundary (BR-216).',
  },
  {
    permission: 'farmer.application.verify_fmb',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Warehouse admins have no farmer-application authority, so may not verify or reject a land location FMB boundary (BR-216).',
  },
  {
    permission: 'farmer.application.verify_fmb',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Warehouse admins have no farmer-application authority, so may not verify or reject a land location FMB boundary (BR-216).',
  },
  {
    permission: 'farmer.application.verify_fmb',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: 'An applicant or customer may never verify or reject a land location FMB boundary (BR-216).',
  },
  {
    permission: 'farmer.application.verify_fmb',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'An applicant or customer may never verify or reject a land location FMB boundary (BR-216).',
  },
  {
    permission: 'farmer.application.advance',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'SUPER_ADMIN may advance an application to FARM_VERIFICATION (BR-214).',
  },
  {
    permission: 'farmer.application.advance',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'TOHFA_ADMIN may advance an application to FARM_VERIFICATION (BR-214).',
  },
  {
    permission: 'farmer.application.advance',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'A Farmer Admin reads applications but may not advance an application to FARM_VERIFICATION (BR-214).',
  },
  {
    permission: 'farmer.application.advance',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Warehouse admins have no farmer-application authority, so may not advance an application to FARM_VERIFICATION (BR-214).',
  },
  {
    permission: 'farmer.application.advance',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Warehouse admins have no farmer-application authority, so may not advance an application to FARM_VERIFICATION (BR-214).',
  },
  {
    permission: 'farmer.application.advance',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: 'An applicant or customer may never advance an application to FARM_VERIFICATION (BR-214).',
  },
  {
    permission: 'farmer.application.advance',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'An applicant or customer may never advance an application to FARM_VERIFICATION (BR-214).',
  },
  {
    permission: 'farmer.application.add_note',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'SUPER_ADMIN may add a review note to an application (BR-218).',
  },
  {
    permission: 'farmer.application.add_note',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'TOHFA_ADMIN may add a review note to an application (BR-218).',
  },
  {
    permission: 'farmer.application.add_note',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'A Farmer Admin reads applications but may not add a review note to an application (BR-218).',
  },
  {
    permission: 'farmer.application.add_note',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Warehouse admins have no farmer-application authority, so may not add a review note to an application (BR-218).',
  },
  {
    permission: 'farmer.application.add_note',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Warehouse admins have no farmer-application authority, so may not add a review note to an application (BR-218).',
  },
  {
    permission: 'farmer.application.add_note',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: 'An applicant or customer may never add a review note to an application (BR-218).',
  },
  {
    permission: 'farmer.application.add_note',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'An applicant or customer may never add a review note to an application (BR-218).',
  },
  {
    permission: 'farmer.pest.review',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'SUPER_ADMIN may view and triage pest incidents across all zones (BR-229).',
  },
  {
    permission: 'farmer.pest.review',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'TOHFA_ADMIN may view and triage pest incidents across all zones (BR-229).',
  },
  {
    permission: 'farmer.pest.review',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.OWN,
    because: 'FARMER_ADMIN may view and triage pest incidents for farmers in their assigned zones (BR-229).',
  },
  {
    permission: 'farmer.pest.review',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Warehouse admins have no agronomy/pest triage authority (BR-229).',
  },
  {
    permission: 'farmer.pest.review',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Warehouse admins have no agronomy/pest triage authority (BR-229).',
  },
  {
    permission: 'farmer.pest.review',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: 'Farmers manage their own plot detections via farmer.pest.manage_own, not admin review (BR-229).',
  },
  {
    permission: 'farmer.pest.review',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'Customers never access farm pest incident administration (BR-229).',
  },
  // --- Brief 10 D1: Listing queue zone-scoped for Farmer Admin ---
  {
    permission: 'listing.queue.view_pending',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.OWN,
    because: 'D1 (owner 2026-11-25): Farmer Admin reads only farmers/listings in their own zone.',
  },
  // --- Brief 10 D2: Payout reject ---
  {
    permission: 'payout.reject',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'D2: Super Admin may reject pending farmer payouts.',
  },
  {
    permission: 'payout.reject',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'D2 implementer default: matches payout.approve_above_10k (SA only).',
  },
  // --- BR-250: mark an APPROVED payout PAID (bank reference) ---
  {
    permission: 'payout.mark_paid',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-250: Super Admin records the bank transfer of an approved payout.',
  },
  {
    permission: 'payout.mark_paid',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-250 implementer default (BR-31: TOHFA Admin may release payouts; dual approval already passed).',
  },
  {
    permission: 'payout.mark_paid',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-250: no payout authority outside Super Admin and TOHFA Admin.',
  },
  {
    permission: 'payout.mark_paid',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'Main Warehouse Admin has no payout authority (role summary).',
  },
  {
    permission: 'payout.mark_paid',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-250: no payout authority outside Super Admin and TOHFA Admin.',
  },
  {
    permission: 'payout.mark_paid',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: 'A farmer cannot assert their own payout was paid.',
  },
  {
    permission: 'payout.mark_paid',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'Customers never touch farmer payouts.',
  },
  // --- Brief 10 D5/D6: Admin farmer farm records on behalf ---
  {
    permission: 'farmer.farm_records.manage',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'D5/D6: Super Admin can manage farmer farm records on behalf.',
  },
  {
    permission: 'farmer.farm_records.manage',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'D5/D6: TOHFA Admin can manage farmer farm records on behalf.',
  },
  {
    permission: 'farmer.farm_records.manage',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.OWN,
    because: 'D5/D6: Farmer Admin can manage farmer farm records in their own zone only.',
  },
  {
    permission: 'farmer.farm_records.manage',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: 'Farmers use their own /farmers/me/* permissions, not admin behalf.',
  },
  // --- BR-248: admin read-only soil view (owner-approved 2026-12-04) ---
  {
    permission: 'farmer.soil.view',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-248: Super Admin may read any farmer\'s soil tests.',
  },
  {
    permission: 'farmer.soil.view',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'BR-248: TOHFA Admin may read any farmer\'s soil tests.',
  },
  {
    permission: 'farmer.soil.view',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.OWN,
    because: 'BR-248: Farmer Admin reads soil tests only for farmers in their own zone.',
  },
  {
    permission: 'farmer.soil.view',
    role: RoleCode.MAIN_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-248: warehouse admins have no agronomy authority over farm soil records.',
  },
  {
    permission: 'farmer.soil.view',
    role: RoleCode.SUB_WH_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'BR-248: warehouse admins have no agronomy authority over farm soil records.',
  },
  {
    permission: 'farmer.soil.view',
    role: RoleCode.FARMER,
    expected: ScopeLevel.NONE,
    because: 'BR-248: a farmer reads its own soil via farmer.soil.manage_own, never the admin view.',
  },
  {
    permission: 'farmer.soil.view',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'BR-248 / BR-16: customers never see farm soil data.',
  },
  // --- Brief 10 D9: Subscription extend/waive widened to TOHFA Admin ---
  {
    permission: 'farmer.subscription.extend_waive',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'D9: Super Admin can extend or waive a farmer subscription.',
  },
  {
    permission: 'farmer.subscription.extend_waive',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'D9 (owner 2026-11-25): TOHFA Admin can extend or waive a farmer subscription.',
  },
  {
    permission: 'farmer.subscription.extend_waive',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'D9: Farmer Admin cannot extend or waive subscriptions.',
  },
  // --- Brief 10 D10: Zone management ---
  {
    permission: 'zone.manage',
    role: RoleCode.SUPER_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'D10: Super Admin can create, update, deactivate zones and transfer farmers.',
  },
  {
    permission: 'zone.manage',
    role: RoleCode.TOHFA_ADMIN,
    expected: ScopeLevel.ALL,
    because: 'D10: TOHFA Admin can manage zones aligned with zone assignment.',
  },
  {
    permission: 'zone.manage',
    role: RoleCode.FARMER_ADMIN,
    expected: ScopeLevel.NONE,
    because: 'D10: Farmer Admin cannot create/deactivate zones or bulk-transfer farmers.',
  },
  // --- Brief 10 D11: Approved inputs catalogue view ---
  {
    permission: 'inputs.catalog.view',
    role: RoleCode.FARMER,
    expected: ScopeLevel.VIEW,
    because: 'D11: Farmers may read approved inputs catalogue entries.',
  },
  {
    permission: 'inputs.catalog.view',
    role: RoleCode.CUSTOMER,
    expected: ScopeLevel.NONE,
    because: 'D11: Customers have no access to agricultural inputs catalogue.',
  },
  // --- BR-305: a farmer may REQUEST a missing input; only Super Admin / Tohfa Admin approve. ---
  { permission: 'inputs.catalog.suggest', role: RoleCode.FARMER, expected: ScopeLevel.OWN, because: 'BR-305: a farmer requests a missing input (creates a PENDING row only).' },
  { permission: 'inputs.catalog.suggest', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-305: the suggestion endpoint is the farmer app path; Farmer Admin only views PENDING rows.' },
  { permission: 'inputs.catalog.suggest', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-305: admins create inputs directly via inputs.catalog.manage.' },
  { permission: 'inputs.catalog.suggest', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-305: customers have no access to agricultural inputs.' },
  { permission: 'inputs.catalog.manage', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-305: Super Admin approves farmer input requests.' },
  { permission: 'inputs.catalog.manage', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-305: Tohfa Admin approves farmer input requests.' },
  { permission: 'inputs.catalog.manage', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-305: Farmer Admin only views PENDING requests, never approves (403).' },
  { permission: 'inputs.catalog.manage', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-305: a farmer cannot approve their own (or any) input request (403).' },
  // --- BR-256: GET /v1/admin/diary/categories shares the BR-45 write permission. ---
  { permission: 'admin.diary_taxonomy.manage', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-256: Super Admin lists and manages the whole diary taxonomy.' },
  { permission: 'admin.diary_taxonomy.manage', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-256: TOHFA Admin lists and manages the whole diary taxonomy.' },
  { permission: 'admin.diary_taxonomy.manage', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-256: Farmer Admin cannot read the admin taxonomy list.' },
  { permission: 'admin.diary_taxonomy.manage', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-256: Main Warehouse Admin cannot read the admin taxonomy list.' },
  { permission: 'admin.diary_taxonomy.manage', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-256: Sub Warehouse Admin cannot read the admin taxonomy list.' },
  { permission: 'admin.diary_taxonomy.manage', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-256: A farmer reads only the active taxonomy through GET /farmers/me/diary/taxonomy, never the admin list (403).' },
  { permission: 'admin.diary_taxonomy.manage', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-256: A customer has no diary access at all (403).' },
  // --- BR-258: POST /v1/admin/diary/activities (category + crop-linked activities in one call) reuses the same permission. ---
  { permission: 'admin.diary_taxonomy.manage', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-258: Super Admin creates diary activities with crop links.' },
  { permission: 'admin.diary_taxonomy.manage', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-258: TOHFA Admin creates diary activities with crop links.' },
  { permission: 'admin.diary_taxonomy.manage', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-258: Farmer Admin cannot create diary activities (403).' },
  { permission: 'admin.diary_taxonomy.manage', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-258: Main Warehouse Admin cannot create diary activities (403).' },
  { permission: 'admin.diary_taxonomy.manage', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-258: Sub Warehouse Admin cannot create diary activities (403).' },
  { permission: 'admin.diary_taxonomy.manage', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-258: A farmer only reads the links through GET /farmers/me/diary/taxonomy, never writes them (403).' },
  { permission: 'admin.diary_taxonomy.manage', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-258: A customer has no diary access at all (403).' },
  // --- BR-296 (amended 2026-12-08): the farmer dashboard market card reads its own market's state. ---
  { permission: 'farmer.market_status.view_own', role: RoleCode.FARMER, expected: ScopeLevel.OWN, because: "BR-296: a farmer sees whether its own zone warehouse's market is open." },
  { permission: 'farmer.market_status.view_own', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-296: customers use GET /market/status (catalog.browse), not the farmer read.' },
  { permission: 'farmer.market_status.view_own', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-296: admins read GET /admin/warehouses/{id}/market-status (market.schedule.manage).' },
  { permission: 'farmer.market_status.view_own', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-296: not a warehouse-admin read.' },
  // --- BR-272 (V10): Warehouse admins must never see or hear farmer diary voice notes. ---
  { permission: 'farmer.diary.voice_note.listen', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-272 (V10): Super Admin may listen to farmer diary voice notes.' },
  { permission: 'farmer.diary.voice_note.listen', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-272 (V10): TOHFA Admin may listen to farmer diary voice notes.' },
  { permission: 'farmer.diary.voice_note.listen', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.VIEW, because: 'BR-272 (V10): Farmer Admin may listen to diary voice notes within their assigned zone.' },
  { permission: 'farmer.diary.voice_note.listen', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-272 (V10): Main Warehouse Admin must never see or hear diary voice notes.' },
  { permission: 'farmer.diary.voice_note.listen', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-272 (V10): Sub Warehouse Admin must never see or hear diary voice notes.' },
  { permission: 'farmer.diary.voice_note.listen', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-272 (V10): Farmers access only their own notes via farmer.diary.view_own.' },
  { permission: 'farmer.diary.voice_note.listen', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-272 (V10) / BR-41: Customers have no diary access at all.' },
  // --- BR-274: the master lists behind the farmer app dropdowns. Only SA / TOHFA Admin edit them. ---
  { permission: 'admin.catalog_options.manage', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-274: Super Admin manages the master lists.' },
  { permission: 'admin.catalog_options.manage', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-274: TOHFA Admin manages the master lists.' },
  { permission: 'admin.catalog_options.manage', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-274: an elected Farmer Admin does not edit the shared lists (403).' },
  { permission: 'admin.catalog_options.manage', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-274: warehouse admins do not edit the farmer lists (403).' },
  { permission: 'admin.catalog_options.manage', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-274: warehouse admins do not edit the farmer lists (403).' },
  { permission: 'admin.catalog_options.manage', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-274: a farmer only reads the lists (403 on the admin routes).' },
  { permission: 'admin.catalog_options.manage', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-274: customers never see farm lists (403).' },
  { permission: 'farmer.catalog_options.view', role: RoleCode.FARMER, expected: ScopeLevel.OWN, because: 'BR-274: a farmer reads the active lists to fill the app dropdowns.' },
  { permission: 'farmer.catalog_options.view', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.VIEW, because: 'BR-274: mirrors farmer.crops.view_own (the crop-master picker).' },
  { permission: 'farmer.catalog_options.view', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-274: mirrors farmer.crops.view_own (the crop-master picker).' },
  { permission: 'farmer.catalog_options.view', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-274: mirrors farmer.crops.view_own (the crop-master picker).' },
  { permission: 'farmer.catalog_options.view', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-274: warehouse admins have no farm lists (403).' },
  { permission: 'farmer.catalog_options.view', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-274: warehouse admins have no farm lists (403).' },
  { permission: 'farmer.catalog_options.view', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-274 / BR-16: customers never see farm lists (403).' },
  { permission: 'purchase.order.close_short', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-321: a platform admin may close a partially received order short.' },
  { permission: 'purchase.order.close_short', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-321: mirrors purchase.order.view.' },
  { permission: 'purchase.order.close_short', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.ALL, because: 'BR-321: the Main warehouse admin who receives the goods closes the order short (confined to assigned warehouses by the service).' },
  { permission: 'purchase.order.close_short', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.OWN, because: 'BR-321: a Sub warehouse admin closes only the orders of its own warehouse (BR-30).' },
  { permission: 'purchase.order.close_short', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-321: elected farmer admins have no purchasing authority.' },
  { permission: 'purchase.order.close_short', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-321: a farmer never closes its own purchase order.' },
  { permission: 'purchase.order.close_short', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-321: customers never see purchase orders (BR-16).' },
  // --- BR-331: farmer dispute mediation (owner 2026-12-23). ---
  { permission: 'dispute.farmer.mediate', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-331a: mediates disputes in every zone.' },
  { permission: 'dispute.farmer.mediate', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-331a: mediates disputes in every zone.' },
  { permission: 'dispute.farmer.mediate', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.OWN, because: 'BR-331a (owner 2026-12-23): mediates only disputes of farmers in their own zone.' },
  { permission: 'dispute.farmer.mediate', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-331: warehouse admins do not mediate farmer disputes.' },
  { permission: 'dispute.farmer.mediate', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-331: warehouse admins do not mediate farmer disputes.' },
  { permission: 'dispute.farmer.mediate', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-331: a farmer uses dispute.farmer.manage_own.' },
  { permission: 'dispute.farmer.mediate', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-331 / BR-16: customers never see farmer disputes.' },
  { permission: 'dispute.farmer.settle', role: RoleCode.SUPER_ADMIN, expected: ScopeLevel.ALL, because: 'BR-331d/e: settles with money and decides escalated disputes.' },
  { permission: 'dispute.farmer.settle', role: RoleCode.TOHFA_ADMIN, expected: ScopeLevel.ALL, because: 'BR-331d/e: settles with money and decides escalated disputes.' },
  { permission: 'dispute.farmer.settle', role: RoleCode.FARMER_ADMIN, expected: ScopeLevel.NONE, because: 'BR-331d/e (owner 2026-12-23): mediates and escalates, never pays.' },
  { permission: 'dispute.farmer.settle', role: RoleCode.MAIN_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-331: no dispute authority.' },
  { permission: 'dispute.farmer.settle', role: RoleCode.SUB_WH_ADMIN, expected: ScopeLevel.NONE, because: 'BR-331: no dispute authority.' },
  { permission: 'dispute.farmer.settle', role: RoleCode.FARMER, expected: ScopeLevel.NONE, because: 'BR-331: a farmer never settles a dispute.' },
  { permission: 'dispute.farmer.settle', role: RoleCode.CUSTOMER, expected: ScopeLevel.NONE, because: 'BR-331: no dispute authority.' },
];

describe('docs/rbac.json grants', () => {
  const rbac = loadRbac();

  it.each(GRANT_CASES)(
    '$permission for $role is "$expected" — $because',
    ({ permission, role, expected }) => {
      expect(rbac.grantFor(permission, role)).toBe(expected);
    },
  );

  it('declares every role code the platform knows about', () => {
    const declared = new Set(rbac.document.roles.map((r) => r.code));
    for (const code of Object.values(RoleCode)) {
      expect(declared.has(code)).toBe(true);
    }
  });

  it('references only predicates that are defined', () => {
    for (const permission of rbac.document.permissions) {
      if (permission.predicate === undefined) continue;
      expect(
        rbac.predicate(permission.predicate),
        `permission ${permission.code} references undefined predicate ${permission.predicate}`,
      ).toBeDefined();
    }
  });

  it('grants Super Admin something for every permission it is listed on', () => {
    for (const permission of rbac.document.permissions) {
      expect(
        permission.grants[RoleCode.SUPER_ADMIN],
        `permission ${permission.code} has no SUPER_ADMIN grant`,
      ).toBeDefined();
    }
  });

  it('exhaustively checks all 5 admin roles on every permission in docs/rbac.json (S-39 matrix conformance)', () => {
    const adminRoles = [
      RoleCode.SUPER_ADMIN,
      RoleCode.TOHFA_ADMIN,
      RoleCode.FARMER_ADMIN,
      RoleCode.MAIN_WH_ADMIN,
      RoleCode.SUB_WH_ADMIN,
    ];

    for (const perm of rbac.document.permissions) {
      for (const role of adminRoles) {
        const grant = rbac.grantFor(perm.code, role);
        expect(
          [ScopeLevel.ALL, ScopeLevel.OWN, ScopeLevel.CONDITIONAL, ScopeLevel.VIEW, ScopeLevel.NONE],
          `Permission ${perm.code} for role ${role} returned invalid scope ${grant}`,
        ).toContain(grant);
      }
    }
  });
});

describe('resolveScope', () => {
  it('returns null when no role grants the permission', () => {
    const farmerOnly = anActor({ roles: [{ code: RoleCode.FARMER }], farmerId: IDS.farmer });
    expect(resolveScope(farmerOnly, 'pricing.fair_price.set')).toBeNull();
  });

  it('picks the highest scope across multiple roles', () => {
    const dualRole = anActor({
      roles: [{ code: RoleCode.FARMER }, { code: RoleCode.SUPER_ADMIN }],
      farmerId: IDS.farmer,
    });
    expect(resolveScope(dualRole, 'pricing.fair_price.set')?.level).toBe(ScopeLevel.ALL);
  });

  it('carries the predicate through for a conditional grant', () => {
    const scope = resolveScope(aFarmerAdmin(), 'listing.approve');
    expect(scope?.level).toBe(ScopeLevel.CONDITIONAL);
    expect(scope?.predicate).toBe('NOT_OWN_LISTING');
  });

  it('carries the actor warehouse assignment into the scope', () => {
    const scope = resolveScope(aSubWarehouseAdmin(), 'inventory.stock_ledger.view_own');
    expect(scope?.level).toBe(ScopeLevel.OWN);
    expect(scope?.warehouseIds).toEqual([IDS.warehouseOoty]);
  });
});

describe('scopedWhere', () => {
  it('is unrestricted for "all"', () => {
    const scope = resolveScope(anActor(), 'warehouse.all.view');
    expect(scope).not.toBeNull();
    const filter = scopedWhere(scope!, { warehouseColumn: 'w.id' });
    expect(filter.sql).toBe('TRUE');
  });

  it('filters by warehouse for an "own" Sub Warehouse Admin scope', () => {
    const scope = resolveScope(aSubWarehouseAdmin(), 'inventory.stock_ledger.view_own');
    const filter = scopedWhere(scope!, { warehouseColumn: 'b.warehouse_id', startIndex: 3 });
    expect(filter.sql).toBe('(b.warehouse_id = ANY($3::uuid[]))');
    expect(filter.params).toEqual([[IDS.warehouseOoty]]);
    expect(filter.nextIndex).toBe(4);
  });

  it('still confines a conditional Farmer Admin to its own zones', () => {
    const scope = resolveScope(aFarmerAdmin(), 'listing.approve');
    const filter = scopedWhere(scope!, { zoneColumn: 'f.zone_id' });
    expect(filter.sql).toContain('f.zone_id = ANY($1::uuid[])');
    expect(filter.params).toEqual([[IDS.zoneNorth]]);
  });
});

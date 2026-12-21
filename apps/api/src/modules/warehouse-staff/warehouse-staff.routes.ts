/**
 * Module 14 (Warehouse Staff and Attendance). Wiring only: requireAuth -> requirePermission ->
 * validate -> handler.
 *
 * Two routers, mounted by app.ts:
 *  - `adminWarehouseStaffRouter`   at /v1/admin/warehouse-staff
 *  - `adminStaffAttendanceRouter`  at /v1/admin/staff-attendance
 *
 * Permission codes must exist in docs/rbac.json; requirePermission throws at import time on a typo.
 * Reads of the roster use the existing admin.staff.list_view; the write and the attendance codes
 * are documented spec gaps (admin.staff.manage, admin.staff.attendance.*). Since the owner
 * instruction of 2026-12-11 (owner-approved, confirmed in review Dec 2026) a Sub Warehouse Admin holds list_view,
 * attendance.view and attendance.mark at `own` (its one warehouse, BR-84r) but not
 * admin.staff.attendance.correct, so it marks today only (BR-84q) and cannot correct a recorded
 * mark (BR-84t), and not admin.staff.manage.
 * The bank, document and emergency-contact READS are gated on admin.staff.manage (the same holders
 * as list_view for every other role) so the Sub roster grant reaches no full bank account number
 * and no family member's mobile. The grants in docs/rbac.json are the single source of truth: no
 * role check lives in the service.
 * BR-84r (owner decision 2026-12-16): every roster and attendance READ, and every mark response,
 * also resolves admin.staff.manage for the same actor and hands it to the service, which answers a
 * caller without it (a Sub Warehouse Admin) with name, designation and attendance only.
 */
import { Router } from 'express';
import { requireActor, requireAuth } from '../../auth/requireAuth.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { getValidated, validate } from '../../http/validate.js';
import { requirePermission, requireScope, resolveScope, type ResolvedScope } from '../../rbac/requirePermission.js';
import {
  attendanceDateParams,
  attendanceSummaryQuery,
  bulkAttendanceBody,
  createStaffBody,
  listAttendanceQuery,
  listStaffQuery,
  markAttendanceBody,
  rollCallQuery,
  staffBankAccountBody,
  staffDayParams,
  staffDocumentBody,
  staffEmergencyContactBody,
  staffIdParams,
  updateStaffBody,
} from './warehouse-staff.schema.js';
import { CORRECT_PERMISSION, MANAGE_PERMISSION, warehouseStaffService } from './warehouse-staff.service.js';

export const adminWarehouseStaffRouter: Router = Router();
export const adminStaffAttendanceRouter: Router = Router();

/** BR-84r: the actor's admin.staff.manage scope (null when not held) decides full or limited responses. */
function manageScopeOf(req: { actor?: Parameters<typeof requireActor>[0] }): ResolvedScope | null {
  return resolveScope(requireActor(req.actor), MANAGE_PERMISSION);
}

// POST /v1/admin/warehouse-staff
adminWarehouseStaffRouter.post(
  '/',
  requireAuth,
  requirePermission('admin.staff.manage'),
  validate({ body: createStaffBody }),
  asyncHandler(async (req, res) => {
    const body = getValidated(req, 'body', createStaffBody);
    res.status(201).json(await warehouseStaffService.createStaff(requireScope(req.scope), body));
  }),
);

// GET /v1/admin/warehouse-staff
adminWarehouseStaffRouter.get(
  '/',
  requireAuth,
  requirePermission('admin.staff.list_view'),
  validate({ query: listStaffQuery }),
  asyncHandler(async (req, res) => {
    const query = getValidated(req, 'query', listStaffQuery);
    res.json(await warehouseStaffService.listStaff(requireScope(req.scope), query, manageScopeOf(req)));
  }),
);

// GET /v1/admin/warehouse-staff/:id
adminWarehouseStaffRouter.get(
  '/:id',
  requireAuth,
  requirePermission('admin.staff.list_view'),
  validate({ params: staffIdParams }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', staffIdParams);
    res.json(await warehouseStaffService.getStaff(requireScope(req.scope), id, manageScopeOf(req)));
  }),
);

// PATCH /v1/admin/warehouse-staff/:id
adminWarehouseStaffRouter.patch(
  '/:id',
  requireAuth,
  requirePermission('admin.staff.manage'),
  validate({ params: staffIdParams, body: updateStaffBody }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', staffIdParams);
    const body = getValidated(req, 'body', updateStaffBody);
    res.json(await warehouseStaffService.updateStaff(requireScope(req.scope), id, body));
  }),
);

// POST /v1/admin/warehouse-staff/:id/deactivate
adminWarehouseStaffRouter.post(
  '/:id/deactivate',
  requireAuth,
  requirePermission('admin.staff.manage'),
  validate({ params: staffIdParams }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', staffIdParams);
    res.json(await warehouseStaffService.deactivateStaff(requireScope(req.scope), id));
  }),
);

// GET /v1/admin/warehouse-staff/:id/bank-account  (admin.staff.manage: see the header)
adminWarehouseStaffRouter.get(
  '/:id/bank-account',
  requireAuth,
  requirePermission('admin.staff.manage'),
  validate({ params: staffIdParams }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', staffIdParams);
    res.json(await warehouseStaffService.getBankAccount(requireScope(req.scope), id));
  }),
);

// POST /v1/admin/warehouse-staff/:id/bank-account
adminWarehouseStaffRouter.post(
  '/:id/bank-account',
  requireAuth,
  requirePermission('admin.staff.manage'),
  validate({ params: staffIdParams, body: staffBankAccountBody }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', staffIdParams);
    const body = getValidated(req, 'body', staffBankAccountBody);
    res.status(201).json(await warehouseStaffService.upsertBankAccount(requireScope(req.scope), id, body));
  }),
);

// PUT /v1/admin/warehouse-staff/:id/bank-account
adminWarehouseStaffRouter.put(
  '/:id/bank-account',
  requireAuth,
  requirePermission('admin.staff.manage'),
  validate({ params: staffIdParams, body: staffBankAccountBody }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', staffIdParams);
    const body = getValidated(req, 'body', staffBankAccountBody);
    res.status(200).json(await warehouseStaffService.upsertBankAccount(requireScope(req.scope), id, body));
  }),
);

// GET /v1/admin/warehouse-staff/:id/documents  (admin.staff.manage: see the header)
adminWarehouseStaffRouter.get(
  '/:id/documents',
  requireAuth,
  requirePermission('admin.staff.manage'),
  validate({ params: staffIdParams }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', staffIdParams);
    res.json(await warehouseStaffService.listDocuments(requireScope(req.scope), id));
  }),
);

// POST /v1/admin/warehouse-staff/:id/documents
adminWarehouseStaffRouter.post(
  '/:id/documents',
  requireAuth,
  requirePermission('admin.staff.manage'),
  validate({ params: staffIdParams, body: staffDocumentBody }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', staffIdParams);
    const body = getValidated(req, 'body', staffDocumentBody);
    res.status(201).json(await warehouseStaffService.createDocument(requireScope(req.scope), id, body));
  }),
);

// GET /v1/admin/warehouse-staff/:id/emergency-contact  (admin.staff.manage: see the header)
adminWarehouseStaffRouter.get(
  '/:id/emergency-contact',
  requireAuth,
  requirePermission('admin.staff.manage'),
  validate({ params: staffIdParams }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', staffIdParams);
    res.json(await warehouseStaffService.getEmergencyContact(requireScope(req.scope), id));
  }),
);

// PUT /v1/admin/warehouse-staff/:id/emergency-contact
adminWarehouseStaffRouter.put(
  '/:id/emergency-contact',
  requireAuth,
  requirePermission('admin.staff.manage'),
  validate({ params: staffIdParams, body: staffEmergencyContactBody }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', staffIdParams);
    const body = getValidated(req, 'body', staffEmergencyContactBody);
    res.status(200).json(await warehouseStaffService.upsertEmergencyContact(requireScope(req.scope), id, body));
  }),
);

// GET /v1/admin/staff-attendance/roll-call
adminStaffAttendanceRouter.get(
  '/roll-call',
  requireAuth,
  requirePermission('admin.staff.attendance.view'),
  validate({ query: rollCallQuery }),
  asyncHandler(async (req, res) => {
    const query = getValidated(req, 'query', rollCallQuery);
    res.json(await warehouseStaffService.rollCall(requireScope(req.scope), query, manageScopeOf(req)));
  }),
);

// GET /v1/admin/staff-attendance/summary
adminStaffAttendanceRouter.get(
  '/summary',
  requireAuth,
  requirePermission('admin.staff.attendance.view'),
  validate({ query: attendanceSummaryQuery }),
  asyncHandler(async (req, res) => {
    const query = getValidated(req, 'query', attendanceSummaryQuery);
    res.json(await warehouseStaffService.attendanceSummary(requireScope(req.scope), query, manageScopeOf(req)));
  }),
);

// GET /v1/admin/staff-attendance
adminStaffAttendanceRouter.get(
  '/',
  requireAuth,
  requirePermission('admin.staff.attendance.view'),
  validate({ query: listAttendanceQuery }),
  asyncHandler(async (req, res) => {
    const query = getValidated(req, 'query', listAttendanceQuery);
    res.json(await warehouseStaffService.listAttendance(requireScope(req.scope), query, manageScopeOf(req)));
  }),
);

// PUT /v1/admin/staff-attendance/dates/:date  (bulk mark for one day)
adminStaffAttendanceRouter.put(
  '/dates/:date',
  requireAuth,
  requirePermission('admin.staff.attendance.mark'),
  validate({ params: attendanceDateParams, body: bulkAttendanceBody }),
  asyncHandler(async (req, res) => {
    const { date } = getValidated(req, 'params', attendanceDateParams);
    const body = getValidated(req, 'body', bulkAttendanceBody);
    // BR-84q / BR-84t: the service refuses a past day, or a change to an already-recorded mark,
    // unless the actor also holds the correction code.
    const correctScope = resolveScope(requireActor(req.actor), CORRECT_PERMISSION);
    res.json(await warehouseStaffService.markAttendanceBulk(requireScope(req.scope), date, body, correctScope, manageScopeOf(req)));
  }),
);

// PUT /v1/admin/staff-attendance/staff/:staffId/:date  (mark one staff member for one day)
adminStaffAttendanceRouter.put(
  '/staff/:staffId/:date',
  requireAuth,
  requirePermission('admin.staff.attendance.mark'),
  validate({ params: staffDayParams, body: markAttendanceBody }),
  asyncHandler(async (req, res) => {
    const { staffId, date } = getValidated(req, 'params', staffDayParams);
    const body = getValidated(req, 'body', markAttendanceBody);
    // BR-84q / BR-84t: the service refuses a past day, or a change to an already-recorded mark,
    // unless the actor also holds the correction code.
    const correctScope = resolveScope(requireActor(req.actor), CORRECT_PERMISSION);
    const { attendance, created } = await warehouseStaffService.markAttendance(requireScope(req.scope), staffId, date, body, correctScope, manageScopeOf(req));
    res.status(created ? 201 : 200).json(attendance);
  }),
);

// GET /v1/admin/staff-attendance/staff/:staffId/:date/history
adminStaffAttendanceRouter.get(
  '/staff/:staffId/:date/history',
  requireAuth,
  requirePermission('admin.staff.attendance.view'),
  validate({ params: staffDayParams }),
  asyncHandler(async (req, res) => {
    const { staffId, date } = getValidated(req, 'params', staffDayParams);
    res.json(await warehouseStaffService.attendanceHistory(requireScope(req.scope), staffId, date, manageScopeOf(req)));
  }),
);

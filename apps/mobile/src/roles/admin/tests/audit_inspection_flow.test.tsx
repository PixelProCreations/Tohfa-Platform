/**
 * BR-336 in the app, walked as an admin walks it: the real AuditManagementFlow
 * and every real screen, over a small in-memory stand-in for the audits API
 * (statuses, step versions, the ten scores). Nothing between the taps and the
 * API client is stubbed except the farmer directory hooks.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type * as AuditsModule from '../api/audits';
import type { AuditDetailDto, RatingCategoryCode } from '../api/audits';
import type * as InspectionModule from '../api/auditInspection';
import type { AuditInspectionDto, InspectionStepDto, InspectionStepSaveBody } from '../api/auditInspection';

const back = vi.hoisted(() => ({ listeners: [] as (() => boolean)[] }));
vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: vi.fn() },
  BackHandler: {
    addEventListener: (_: string, fn: () => boolean) => {
      back.listeners.push(fn);
      return { remove: () => void back.listeners.splice(back.listeners.indexOf(fn), 1) };
    },
  },
  Dimensions: { get: () => ({ width: 390, height: 844 }) },
  FlatList: 'FlatList',
  Image: 'Image',
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  Linking: { openURL: vi.fn() },
  Modal: 'Modal',
  NativeModules: {},
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
  Pressable: 'Pressable',
  RefreshControl: 'RefreshControl',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {}, hairlineWidth: 1 },
  Switch: 'Switch',
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  TouchableWithoutFeedback: 'TouchableWithoutFeedback',
  View: 'View',
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));
vi.mock('react-native-svg', () => {
  const names = ['Circle', 'Defs', 'Ellipse', 'G', 'Line', 'LinearGradient', 'Path', 'Polygon', 'Polyline', 'Rect', 'Stop', 'Text'];
  return { default: 'Svg', ...Object.fromEntries(names.map((n) => [n, n])) };
});

const api = vi.hoisted(() => ({
  listAudits: vi.fn(),
  getAudit: vi.fn(),
  getAuditCompliance: vi.fn(),
  createAudit: vi.fn(),
  startAudit: vi.fn(),
  cancelAudit: vi.fn(),
  setAuditScores: vi.fn(),
  completeAudit: vi.fn(),
  createAuditFinding: vi.fn(),
  updateAuditFinding: vi.fn(),
  getAuditInspection: vi.fn(),
  saveInspectionStep: vi.fn(),
  listAdminAccounts: vi.fn(),
  pick: vi.fn(),
  uploadSignedFile: vi.fn(),
}));
vi.mock('../api/audits', async (importOriginal) => ({
  ...(await importOriginal<typeof AuditsModule>()),
  listAudits: api.listAudits,
  getAudit: api.getAudit,
  getAuditCompliance: api.getAuditCompliance,
  createAudit: api.createAudit,
  startAudit: api.startAudit,
  cancelAudit: api.cancelAudit,
  setAuditScores: api.setAuditScores,
  completeAudit: api.completeAudit,
  createAuditFinding: api.createAuditFinding,
  updateAuditFinding: api.updateAuditFinding,
}));
vi.mock('../api/auditInspection', async (importOriginal) => ({
  ...(await importOriginal<typeof InspectionModule>()),
  getAuditInspection: api.getAuditInspection,
  saveInspectionStep: api.saveInspectionStep,
}));
vi.mock('../api/adminAccounts', () => ({ listAdminAccounts: api.listAdminAccounts }));
vi.mock('../native/auditReportPicker', () => ({ pickAuditReport: api.pick, readReportBytes: async () => new Uint8Array(3) }));
vi.mock('../../../shell/uploads/signedUpload', () => ({ uploadSignedFile: api.uploadSignedFile }));
const FARMER_ID = '00000000-0000-4000-8000-0000000000f1';
vi.mock('../api/farmerHooks', () => ({
  useFarmerList: () => ({
    items: [{ id: '00000000-0000-4000-8000-0000000000f1', name: 'Test Farmer', farmerCode: 'F-1' }],
    hasMore: false, isLoading: false, error: null, loadMore: vi.fn(), refresh: vi.fn(),
  }),
  useFarmer: () => ({
    dto: { id: 'f', zone: { name: 'Zone X' }, landLocations: [{ id: 'farm-1', name: 'Farm One', village: 'V', taluk: null, district: null }] },
    isLoading: false, error: null, refresh: vi.fn(),
  }),
  useFarmerDocuments: () => ({ items: [], isLoading: false, error: null, hasMore: false, loadMore: vi.fn(), refresh: vi.fn() }),
}));

import { ApiError } from '../../../shell/api/client';
import { setLocale, t } from '../i18n';
import { makeCan } from '../permissions/can';
import { AuditManagementFlow, type AuditSubScreen } from '../screens/audits/AuditManagementFlow';
import { ts } from '../screens/audits/auditScheduleFormat';
import { tr } from '../screens/dashboard/auditInspectionOverviewFormat';

const AUDIT_ID = '00000000-0000-4000-8000-0000000000a1';
const CATEGORIES: RatingCategoryCode[] = [
  'CERTIFICATION', 'SOIL_LAND', 'FARMING_PRACTICES', 'ENVIRONMENTAL', 'PRODUCE_QUALITY',
  'TRACEABILITY', 'SOCIAL_LABOR', 'FINANCIAL', 'MARKET_RELATIONS', 'INNOVATION',
];
const TOHFA_CODES = [
  'audit.view', 'audit.schedule', 'audit.conduct', 'audit.findings.log', 'audit.score.categories',
  'audit.report.generate', 'farmer.profile.view_all', 'admin.staff.list_view', 'certification.view',
];
/** docs/rbac.json FARMER_ADMIN: conduct is granted SUPPORT_ONLY, scoring and findings are not. */
const FARMER_ADMIN_CODES = ['audit.view', 'audit.conduct', 'audit.report.generate', 'farmer.profile.view_all'];

function apiError(status: number, code: string, meta?: Record<string, unknown>) {
  return new ApiError({ type: 'about:blank', title: code, status, code, ...(meta ? { meta } : {}) } as ConstructorParameters<typeof ApiError>[0]);
}

// ─── The stand-in server ─────────────────────────────────────────────────────

let audit: AuditDetailDto;
let steps: InspectionStepDto[];
const REQUIRED: Record<number, string[]> = {
  1: ['verificationStatus'], 2: ['fmbAvailability'], 3: ['detailsVerification'], 4: ['documentVerification'],
  5: ['reportAvailability'], 6: ['verification'], 7: ['result'], 8: ['evidence'], 9: ['overallAssessment'],
  10: ['auditDate'], 11: ['auditDate'],
};

function freshAudit(over: Partial<AuditDetailDto> = {}): AuditDetailDto {
  return {
    id: AUDIT_ID, farmerId: FARMER_ID, tohfaFarmerId: 'F-1', farmerName: 'Test Farmer', farmId: 'farm-1', farmName: 'Farm One',
    zoneId: 'z', zoneName: 'Zone X', fiscalYear: '2026-27', quarter: 3, auditType: 'INTERNAL', status: 'IN_PROGRESS',
    scheduledFor: '2026-12-22T04:30:00.000Z', startedAt: null, completedAt: null, auditorUserId: 'u-1', auditorName: 'Auditor One',
    externalAgencyName: null, totalScore: null, maxScore: 100, tier: null, majorViolationsCount: 0,
    findingCounts: { major: 0, minor: 0, observation: 0, openMajor: 0 }, redFlagged: false, summary: null, reportUpload: null,
    redFlagReason: null, redFlaggedAt: null, redFlaggedByName: null, cancelledReason: null, cancelledAt: null,
    createdByName: 'C', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: null,
    categoryScores: CATEGORIES.map((categoryCode) => ({ categoryCode, score: null, maxScore: 10 })),
    findings: [], ...over,
  };
}

function inspection(): AuditInspectionDto {
  const missing = audit.categoryScores.filter((s) => s.score === null).map((s) => s.categoryCode);
  const rating: InspectionStepDto = {
    step: 12, version: 0, data: null, savedAt: null, savedByName: null, missingFields: missing,
    state: missing.length === 0 ? 'DONE' : missing.length === 10 ? 'NOT_STARTED' : 'IN_PROGRESS',
  };
  const all = [...steps, rating];
  return {
    auditId: AUDIT_ID, status: audit.status, steps: all,
    unfinishedSteps: all.filter((s) => s.state !== 'DONE').map((s) => s.step),
    provisionalTier: missing.length === 0 ? 'GOOD' : null,
    context: {
      zoneName: 'Zone X', farmCount: 1, totalAreaAcres: 4,
      contact: { phone: '+910000000001', address: 'Address On Record', farmingType: 'ORGANIC' },
      farms: [{ id: 'farm-1', name: 'Farm One', surveyNumber: 'SV-1', location: 'V', latitude: 11.4, longitude: 76.7, areaAcres: 4, waterSources: ['Recorded well'] }],
      plots: [{ id: 'plot-1', farmId: 'farm-1', name: 'Plot One', areaAcres: 2, irrigationType: null }],
      crops: [{ id: 'crop-1', name: 'Recorded crop', nameTa: null }],
      certifications: [{ id: 'cert-1', certType: 'PGS', customTypeName: null, certNumber: 'CN-1', issuingBody: 'Body', issuedOn: '2026-01-01', expiresOn: '2027-01-01', verificationStatus: 'APPROVED' }],
      soilTests: [{ id: 'soil-1', plotId: 'plot-1', plotName: 'Plot One', testDate: '2026-06-01', nextDueDate: '2027-06-01', ph: 6.4, organicCarbonPct: 0.9, ecDsPerM: 0.3, tdsPpm: null, nitrogenKgPerHa: null, phosphorusKgPerHa: null, potassiumKgPerHa: null, hasReport: false }],
      documents: [{ id: 'doc-1', docType: 'FARM_DOC', sizeBytes: 1000, uploadedAt: '2026-05-01T00:00:00.000Z' }],
      upcomingAudits: [{ id: 'next-1', scheduledFor: '2027-02-01T04:30:00.000Z', auditType: 'INTERNAL' }],
    },
  };
}

function savedStep(n: number, data: Record<string, unknown>, by: string) {
  const old = steps[n - 1]!;
  const missingFields = (REQUIRED[n] ?? []).filter((f) => !JSON.stringify(data).includes(`"${f}":"`));
  steps[n - 1] = { step: n, version: old.version + 1, data, savedAt: '2026-12-23T05:00:00.000Z', savedByName: by, missingFields, state: missingFields.length === 0 ? 'DONE' : 'IN_PROGRESS' };
  return steps[n - 1]!;
}

beforeEach(() => {
  audit = freshAudit();
  steps = Array.from({ length: 11 }, (_, i) => ({ step: i + 1, state: 'NOT_STARTED' as const, version: 0, data: null, missingFields: REQUIRED[i + 1]!, savedAt: null, savedByName: null }));
  api.listAudits.mockImplementation(async () => ({ items: [audit], page: { nextCursor: null, hasMore: false } }));
  api.getAudit.mockImplementation(async () => audit);
  api.getAuditCompliance.mockResolvedValue({ fiscalYear: '2026-27', counts: { scheduledAudits: 7, inProgressAudits: 2, completedAudits: 9, openMajorFindings: 1, redFlaggedAudits: 0 }, farmers: [], page: { nextCursor: null, hasMore: false } });
  api.createAudit.mockImplementation(async () => audit);
  api.startAudit.mockImplementation(async () => (audit = { ...audit, status: 'IN_PROGRESS' }));
  api.getAuditInspection.mockImplementation(async () => inspection());
  api.saveInspectionStep.mockImplementation(async (_id: string, n: number, body: InspectionStepSaveBody) => {
    if (body.expectedVersion !== steps[n - 1]!.version) {
      throw apiError(409, 'CONFLICT', { step: n, currentVersion: steps[n - 1]!.version, savedByName: 'Other Admin' });
    }
    return { auditId: AUDIT_ID, status: audit.status, step: savedStep(n, body.data, 'Me'), unfinishedSteps: inspection().unfinishedSteps };
  });
  api.setAuditScores.mockImplementation(async (_id: string, body: { scores: { categoryCode: string; score: number }[] }) => {
    const next = new Map(body.scores.map((s) => [s.categoryCode, s.score]));
    audit = { ...audit, categoryScores: audit.categoryScores.map((s) => ({ ...s, score: next.get(s.categoryCode) ?? s.score })) };
    return audit;
  });
  api.completeAudit.mockImplementation(async () => {
    const missing = audit.categoryScores.filter((s) => s.score === null).map((s) => s.categoryCode);
    if (missing.length > 0) throw apiError(422, 'AUDIT_INCOMPLETE', { missingCategoryCodes: missing });
    const totalScore = audit.categoryScores.reduce((sum, s) => sum + (s.score ?? 0), 0);
    return (audit = { ...audit, status: 'COMPLETED', totalScore, tier: 'GOOD' });
  });
  api.createAuditFinding.mockImplementation(async (_id: string, body: Record<string, unknown>) => {
    const finding = { id: `finding-${audit.findings.length + 1}`, auditId: AUDIT_ID, categoryCode: null, correctiveAction: null, dueDate: null, resolvedAt: null, createdAt: '2026-12-23T05:00:00.000Z', ...body };
    audit = { ...audit, findings: [...audit.findings, finding as AuditDetailDto['findings'][number]] };
    return finding;
  });
  api.updateAuditFinding.mockImplementation(async (_id: string, findingId: string, body: Record<string, unknown>) => {
    audit = { ...audit, findings: audit.findings.map((f) => (f.id === findingId ? { ...f, ...body, resolvedAt: body['resolved'] === true ? 'now' : f.resolvedAt } : f)) };
    return audit.findings[0];
  });
  api.listAdminAccounts.mockResolvedValue({ items: [{ id: 'u-9', fullName: 'Second Auditor', roleCode: 'TOHFA_ADMIN', status: 'ACTIVE' }], page: { nextCursor: null, hasMore: false } });
});
afterEach(() => {
  vi.clearAllMocks();
  back.listeners.length = 0;
  setLocale('en');
});

// ─── Driving the app ─────────────────────────────────────────────────────────

async function flush() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}
async function mount(props: { codes?: string[]; initialScreen?: AuditSubScreen; initialAuditId?: string; onBack?: () => void } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <QueryClientProvider client={client}>
        <AuditManagementFlow
          can={makeCan(props.codes ?? TOHFA_CODES)}
          initialScreen={props.initialScreen}
          initialAuditId={props.initialAuditId}
          onBack={props.onBack ?? vi.fn()}
        />
      </QueryClientProvider>,
    );
  });
  await flush();
  return tree;
}
type Tree = renderer.ReactTestRenderer;
const openOverview = (codes?: string[]) => mount({ ...(codes ? { codes } : {}), initialScreen: 'inspectionOverview', initialAuditId: AUDIT_ID });

function textOf(node: ReactTestInstance | string): string {
  return typeof node === 'string' ? node : node.children.map(textOf).join('');
}
const allText = (tree: Tree) => tree.root.findAll((n) => String(n.type) === 'Text').map((n) => textOf(n)).join('\n');
const find = (tree: Tree, id: string) => tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
const one = (tree: Tree, id: string) => {
  const hits = find(tree, id);
  expect(hits.length, id).toBe(1);
  return hits[0]!;
};
async function tap(tree: Tree, id: string) {
  const node = one(tree, id);
  expect(node.props.disabled ?? false, `${id} disabled`).toBe(false);
  await act(async () => node.props.onPress());
  await flush();
}
async function tapText(tree: Tree, label: string) {
  const hits = tree.root.findAll((n) => String(n.type) === 'TouchableOpacity' && textOf(n) === label);
  expect(hits.length, label).toBeGreaterThan(0);
  await act(async () => hits[hits.length - 1]!.props.onPress());
  await flush();
}
async function type(tree: Tree, id: string, value: string) {
  await act(async () => one(tree, id).props.onChangeText(value));
  await flush();
}
async function choose(tree: Tree, field: string, key: string) {
  await tap(tree, `field.${field}`);
  await tap(tree, `field.${field}.${key}`);
}
async function hardwareBack() {
  let handled = false;
  await act(async () => {
    for (const fn of [...back.listeners].reverse()) if ((handled = fn())) break;
  });
  await flush();
  return handled;
}

// ─── B1 ──────────────────────────────────────────────────────────────────────

describe('BR-336: scheduling a new audit from the hub', () => {
  async function openForm() {
    const tree = await mount();
    await tapText(tree, t('auditFlow.hub.newAudit'));
    return tree;
  }
  const inputs = (tree: Tree) => tree.root.findAll((n) => String(n.type) === 'TextInput');

  it('BR-336: farmer, farm, auditor from real lists are created as one INTERNAL audit', async () => {
    const tree = await openForm();
    await tap(tree, 'scheduleForm.farmer');
    await tapText(tree, 'Test Farmer (F-1)');
    await tap(tree, 'scheduleForm.farm');
    await tapText(tree, 'Farm One · V, Zone X');
    await tap(tree, 'scheduleForm.auditor');
    await tap(tree, 'auditors.option.u-9');
    expect(allText(tree)).toContain('Second Auditor');
    await act(async () => inputs(tree)[0]!.props.onChangeText('20/01/2027'));
    await act(async () => inputs(tree)[1]!.props.onChangeText('10:00 AM'));
    await tapText(tree, ts('admin.audits.form.submit'));
    expect(api.createAudit.mock.calls[0]![0]).toEqual({
      farmerId: FARMER_ID, farmId: 'farm-1', auditType: 'INTERNAL', auditorUserId: 'u-9', scheduledFor: '2027-01-20T10:00:00+05:30',
    });
    expect(allText(tree)).toContain(t('auditFlow.hub.newAudit'));
  });

  it('BR-336: an EXTERNAL audit asks for the agency and sends no auditor', async () => {
    const tree = await openForm();
    await tap(tree, 'scheduleForm.type.EXTERNAL');
    await tap(tree, 'scheduleForm.farmer');
    await tapText(tree, 'Test Farmer (F-1)');
    await act(async () => inputs(tree)[0]!.props.onChangeText('20/01/2027'));
    await act(async () => inputs(tree)[1]!.props.onChangeText('10:00 AM'));
    await type(tree, 'scheduleForm.agency', 'Agency X');
    await tapText(tree, ts('admin.audits.form.submit'));
    expect(api.createAudit.mock.calls[0]![0]).toEqual({
      farmerId: FARMER_ID, auditType: 'EXTERNAL', externalAgencyName: 'Agency X', scheduledFor: '2027-01-20T10:00:00+05:30',
    });
  });

  it('BR-03a: a taken quarter is explained and the form stays open', async () => {
    api.createAudit.mockRejectedValue(apiError(409, 'AUDIT_QUARTER_TAKEN'));
    const tree = await openForm();
    await tap(tree, 'scheduleForm.farmer');
    await tapText(tree, 'Test Farmer (F-1)');
    await act(async () => inputs(tree)[0]!.props.onChangeText('20/01/2027'));
    await act(async () => inputs(tree)[1]!.props.onChangeText('10:00 AM'));
    await tapText(tree, ts('admin.audits.form.submit'));
    expect(allText(tree)).toContain(t('admin.error.AUDIT_QUARTER_TAKEN'));
  });

  it('BR-336: without audit.schedule (Farmer Admin) the hub offers no new audit', async () => {
    const tree = await mount({ codes: FARMER_ADMIN_CODES });
    expect(allText(tree)).not.toContain(t('auditFlow.hub.newAudit'));
  });
});

// ─── B2 ──────────────────────────────────────────────────────────────────────

describe('BR-336: starting, filling and saving sections', () => {
  it('BR-336: a scheduled audit without an auditor asks for one, then starts', async () => {
    audit = freshAudit({ status: 'SCHEDULED', auditorUserId: null, auditorName: null });
    const tree = await openOverview();
    expect(allText(tree)).toContain(t('auditFlow.readOnly.SCHEDULED'));
    await tap(tree, 'auditOverview.saveDraft');
    expect(api.startAudit).not.toHaveBeenCalled();
    await tap(tree, 'auditors.option.u-9');
    expect(api.startAudit.mock.calls[0]!.slice(0, 2)).toEqual([AUDIT_ID, { auditorUserId: 'u-9' }]);
    expect(one(tree, 'auditOverview.submit').props.disabled).toBe(false);
  });

  it('BR-336: a scheduled audit with an auditor starts straight away and stays on the sections', async () => {
    audit = freshAudit({ status: 'SCHEDULED' });
    const tree = await openOverview();
    await tap(tree, 'auditOverview.saveDraft');
    expect(api.startAudit).toHaveBeenCalledTimes(1);
    one(tree, 'auditOverview.section.1');
  });

  it('BR-336: step 1 opens on the contact on record, saves, shows progress and continues later from the saved version', async () => {
    const tree = await openOverview();
    await tap(tree, 'auditOverview.section.1');
    expect(one(tree, 'field.phone').props.value).toBe('+910000000001');
    await choose(tree, 'verificationStatus', 'VERIFIED');
    await type(tree, 'field.notes', '  Met at the farm  ');
    await tap(tree, 'inspection.save');
    expect(api.saveInspectionStep.mock.calls[0]).toEqual([
      AUDIT_ID, 1,
      { expectedVersion: 0, data: { phone: '+910000000001', address: 'Address On Record', preferredContactMethod: null, verificationStatus: 'VERIFIED', notes: 'Met at the farm' } },
    ]);
    expect(allText(tree)).toContain(t('auditFlow.saved.body', { step: 1 }));
    await tapText(tree, t('auditFlow.ok'));
    expect(allText(tree)).toContain(tr('admin.audits.inspectionOverview.progress.heading', { done: 1, total: 12 }));

    await tap(tree, 'auditOverview.section.1');
    expect(one(tree, 'field.notes').props.value).toBe('Met at the farm');
    await type(tree, 'field.notes', 'Changed');
    await tap(tree, 'inspection.save');
    expect(api.saveInspectionStep.mock.calls[1]![2].expectedVersion).toBe(1);
  });

  it('BR-336: a draft with required fields empty is saved and says how many are left', async () => {
    const tree = await openOverview();
    await tap(tree, 'auditOverview.section.2');
    expect(one(tree, 'field.surveyReference').props.value).toBe('SV-1');
    await tap(tree, 'inspection.save');
    expect(allText(tree)).toContain(t('auditFlow.saved.bodyMissing', { step: 2, count: 1 }));
    await tapText(tree, t('auditFlow.ok'));
    expect(allText(tree)).toContain(t('auditFlow.badge.inProgress'));
    expect(allText(tree)).toContain(t('auditFlow.sub.requiredLeft', { count: 1 }));
  });

  it('BR-336: unsaved changes ask before leaving, by the arrow and by Android back', async () => {
    const tree = await openOverview();
    await tap(tree, 'auditOverview.section.1');
    await type(tree, 'field.notes', 'Not saved');
    await tap(tree, 'inspection.back');
    expect(allText(tree)).toContain(t('auditFlow.leave.title'));
    await tapText(tree, t('auditFlow.leave.stay'));
    expect(one(tree, 'field.notes').props.value).toBe('Not saved');
    expect(await hardwareBack()).toBe(true);
    expect(allText(tree)).toContain(t('auditFlow.leave.title'));
    await tapText(tree, t('auditFlow.leave.confirm'));
    one(tree, 'auditOverview.section.1');
    expect(api.saveInspectionStep).not.toHaveBeenCalled();
  });

  it('BR-336: nothing changed leaves without asking', async () => {
    const tree = await openOverview();
    await tap(tree, 'auditOverview.section.3');
    expect(await hardwareBack()).toBe(true);
    one(tree, 'auditOverview.section.3');
  });

  it('BR-336: a version conflict names who saved, overwrites nothing, and loads the saved version on request', async () => {
    const tree = await openOverview();
    await tap(tree, 'auditOverview.section.1');
    savedStep(1, { phone: null, address: null, preferredContactMethod: null, verificationStatus: 'MISMATCH', notes: 'Theirs' }, 'Other Admin');
    await type(tree, 'field.notes', 'Mine');
    await tap(tree, 'inspection.save');
    expect(allText(tree)).toContain(t('auditFlow.conflict.body', { name: 'Other Admin' }));
    expect(steps[0]!.data).toMatchObject({ notes: 'Theirs' });
    await tapText(tree, t('auditFlow.conflict.keep'));
    expect(one(tree, 'field.notes').props.value).toBe('Mine');
    await tap(tree, 'inspection.save');
    await tapText(tree, t('auditFlow.conflict.reload'));
    expect(one(tree, 'field.notes').props.value).toBe('Theirs');
    await type(tree, 'field.notes', 'After reading theirs');
    await tap(tree, 'inspection.save');
    expect(steps[0]!.data).toMatchObject({ notes: 'After reading theirs' });
  });

  it('BR-336: a failed save keeps the entries and shows why', async () => {
    api.saveInspectionStep.mockRejectedValueOnce(apiError(422, 'VALIDATION_FAILED'));
    const tree = await openOverview();
    await tap(tree, 'auditOverview.section.9');
    await type(tree, 'field.strengths', 'Kept');
    await tap(tree, 'inspection.save');
    expect(allText(tree)).toContain(t('auditFlow.invalid'));
    expect(one(tree, 'field.strengths').props.value).toBe('Kept');
  });

  it('BR-336: choices that are the farm\'s own data are its records, saved by id', async () => {
    const tree = await openOverview();
    await tap(tree, 'auditOverview.section.3');
    await tap(tree, 'field.cropIds');
    await tap(tree, 'field.cropIds.crop-1');
    await tap(tree, 'field.cropIds.close');
    await choose(tree, 'plotId', 'plot-1');
    await choose(tree, 'waterSource', 'Recorded well');
    await tap(tree, 'inspection.save');
    expect(api.saveInspectionStep.mock.calls[0]![2].data).toMatchObject({ cropIds: ['crop-1'], plotId: 'plot-1', waterSource: 'Recorded well', detailsVerification: null });
  });

  it('BR-336: step 4 has one entry per certificate on record and says it changes none', async () => {
    const tree = await openOverview();
    await tap(tree, 'auditOverview.section.4');
    expect(allText(tree)).toContain(t('auditFlow.step4.notice'));
    await tap(tree, 'step4.toggle.cert-1');
    await choose(tree, 'cert-1.documentVerification', 'VERIFIED_VALID');
    await tap(tree, 'inspection.save');
    expect(api.saveInspectionStep.mock.calls[0]![2].data).toEqual({
      certifications: [{ certificationId: 'cert-1', status: null, certifiedDate: '2026-01-01', expiryDate: '2027-01-01', documentVerification: 'VERIFIED_VALID', notes: null }],
    });
  });

  it('BR-336: step 5 asks for details only when a report is available, and never sends hidden ones', async () => {
    const tree = await openOverview();
    await tap(tree, 'auditOverview.section.5');
    expect(find(tree, 'field.soilTestId')).toHaveLength(0);
    await choose(tree, 'reportAvailability', 'AVAILABLE');
    await choose(tree, 'soilTestId', 'soil-1');
    expect(allText(tree)).toContain('6.4');
    await choose(tree, 'reportAvailability', 'SAMPLE_SENT');
    await tap(tree, 'inspection.save');
    expect(api.saveInspectionStep.mock.calls[0]![2].data).toEqual({
      reportAvailability: 'SAMPLE_SENT', soilTestId: null, testDate: null, laboratoryName: null, plotId: null, verificationStatus: null, notes: null,
    });
  });

  it('BR-336: step 6 adds and removes water sources', async () => {
    const tree = await openOverview();
    await tap(tree, 'auditOverview.section.6');
    await choose(tree, '0.verification', 'VERIFIED_FUNCTIONAL');
    await tap(tree, 'step6.add');
    await choose(tree, '1.verification', 'CONTAMINATED');
    await tap(tree, 'step6.remove.0');
    await tap(tree, 'inspection.save');
    const { sources } = api.saveInspectionStep.mock.calls[0]![2].data;
    expect(sources).toHaveLength(1);
    expect(sources[0]).toMatchObject({ verification: 'CONTAMINATED', waterSource: null });
  });

  it('BR-336: step 7 saves four practice results with evidence already on file', async () => {
    const tree = await openOverview();
    await tap(tree, 'auditOverview.section.7');
    await choose(tree, 'farmDocumentation.result', 'COMPLIANT');
    await choose(tree, 'farmDocumentation.evidence', 'FARMER_DOCUMENT:doc-1');
    await choose(tree, 'inputUsage.result', 'NON_COMPLIANT');
    await tap(tree, 'inspection.save');
    expect(api.saveInspectionStep.mock.calls[0]![2].data).toEqual({
      farmDocumentation: { result: 'COMPLIANT', notes: null, evidence: { source: 'FARMER_DOCUMENT', id: 'doc-1' } },
      organicPractices: { result: null, notes: null, evidence: null },
      cropManagement: { result: null, notes: null, evidence: null },
      inputUsage: { result: 'NON_COMPLIANT', notes: null, evidence: null },
    });
  });

  it('BR-336: step 8 records evidence against a section', async () => {
    const tree = await openOverview();
    await tap(tree, 'auditOverview.section.8');
    await tap(tree, 'step8.add');
    await choose(tree, '0.category', 'LAND_DOCUMENTS');
    await choose(tree, '0.relatedStep', '2');
    await type(tree, 'field.0.observation', 'Seen');
    await tap(tree, 'inspection.save');
    expect(api.saveInspectionStep.mock.calls[0]![2].data.evidence[0]).toMatchObject({ category: 'LAND_DOCUMENTS', relatedStep: 2, observation: 'Seen', document: null });
  });

  it('BR-03: step 10 schedules the next audit through the normal create and links it', async () => {
    api.createAudit.mockResolvedValue({ ...freshAudit(), id: 'new-audit', status: 'SCHEDULED', scheduledFor: '2027-04-10T04:30:00.000Z' });
    const tree = await openOverview();
    await tap(tree, 'auditOverview.section.10');
    await tap(tree, 'step10.schedule');
    await type(tree, 'field.next.date', '10/04/2027');
    await type(tree, 'field.next.time', '10:00 AM');
    await tap(tree, 'step10.create');
    expect(api.createAudit.mock.calls[0]![0]).toEqual({ farmerId: FARMER_ID, farmId: 'farm-1', auditType: 'INTERNAL', scheduledFor: '2027-04-10T10:00:00+05:30' });
    await type(tree, 'field.issuingOrganization', 'Org');
    await tap(tree, 'inspection.save');
    expect(api.saveInspectionStep.mock.calls[0]![2].data).toMatchObject({ upcomingAuditId: 'new-audit', issuingOrganization: 'Org' });
  });

  it('BR-336: step 11 uploads the external report and sends its key with the save', async () => {
    api.pick.mockResolvedValue({ kind: 'picked', file: { uri: 'file://r.pdf', type: 'application/pdf', name: 'r.pdf', size: 3 } });
    api.uploadSignedFile.mockResolvedValue({ id: 'up-1', storageKey: 'key-1' });
    const tree = await openOverview();
    await tap(tree, 'auditOverview.section.11');
    await tap(tree, 'step11.pickReport');
    expect(api.uploadSignedFile.mock.calls[0]![0]).toMatchObject({ purpose: 'AUDIT_REPORT', contentType: 'application/pdf' });
    await type(tree, 'field.issuingOrganization', 'Org');
    await tap(tree, 'inspection.save');
    expect(api.saveInspectionStep.mock.calls[0]![2]).toMatchObject({ reportStorageKey: 'key-1', data: { issuingOrganization: 'Org' } });
  });

  it('BR-336: Tamil shows the sections and the fields in Tamil', async () => {
    setLocale('ta');
    const tree = await openOverview();
    expect(allText(tree)).toContain('விவசாயி தொடர்பு சரிபார்ப்பு');
    await tap(tree, 'auditOverview.section.1');
    expect(allText(tree)).toContain('தொடர்பு சரிபார்ப்பு நிலை');
  });
});

// ─── B3 ──────────────────────────────────────────────────────────────────────

describe('BR-336: step 12, the farmer rating', () => {
  it('BR-06: ten categories out of 10 give a live total out of 100, the tier comes from the server after saving', async () => {
    const tree = await openOverview();
    await tap(tree, 'auditOverview.section.12');
    for (const [i, code] of CATEGORIES.entries()) {
      await tap(tree, `rating.toggle.${code}`);
      await tap(tree, `rating.${code}.${i === 0 ? 10 : 7}`);
    }
    expect(allText(tree)).toContain(t('auditFlow.rating.total', { total: 73, max: 100 }));
    expect(allText(tree)).toContain(t('auditFlow.rating.tierAfterSave'));
    await tap(tree, 'inspection.save');
    expect(api.setAuditScores.mock.calls[0]![1].scores).toHaveLength(10);
    await tapText(tree, t('auditFlow.ok'));
    await tap(tree, 'auditOverview.section.12');
    expect(allText(tree)).toContain(t('auditFlow.rating.tier', { tier: t('auditFlow.tier.GOOD') }));
  });

  it('BR-06: a partial rating saves only what changed and stays in progress', async () => {
    const tree = await openOverview();
    await tap(tree, 'auditOverview.section.12');
    await tap(tree, 'rating.toggle.FINANCIAL');
    await tap(tree, 'rating.FINANCIAL.0');
    expect(allText(tree)).toContain(t('auditFlow.rating.inProgress', { total: 0, max: 100 }));
    await tap(tree, 'inspection.save');
    expect(api.setAuditScores.mock.calls[0]![1]).toEqual({ scores: [{ categoryCode: 'FINANCIAL', score: 0 }] });
  });

  it('BR-336: unsaved scores ask before leaving', async () => {
    const tree = await openOverview();
    await tap(tree, 'auditOverview.section.12');
    await tap(tree, 'rating.toggle.FINANCIAL');
    await tap(tree, 'rating.FINANCIAL.4');
    await hardwareBack();
    expect(allText(tree)).toContain(t('auditFlow.leave.title'));
  });
});

// ─── B4 ──────────────────────────────────────────────────────────────────────

describe('BR-05: findings', () => {
  it('BR-05: a finding is added, shown, changed and resolved', async () => {
    const tree = await openOverview();
    await tap(tree, 'auditOverview.section.8');
    expect(allText(tree)).toContain(t('auditFlow.findings.none'));
    await tap(tree, 'findings.add');
    await tap(tree, 'findings.save');
    expect(allText(tree)).toContain(t('auditFlow.findings.descriptionInvalid'));
    await choose(tree, 'finding.severity', 'MAJOR');
    await choose(tree, 'finding.categoryCode', 'SOIL_LAND');
    await type(tree, 'field.finding.description', 'Open drum');
    await tap(tree, 'findings.save');
    expect(api.createAuditFinding.mock.calls[0]!.slice(0, 2)).toEqual([AUDIT_ID, { severity: 'MAJOR', categoryCode: 'SOIL_LAND', description: 'Open drum' }]);
    expect(allText(tree)).toContain('Open drum');
    await tap(tree, 'findings.edit.finding-1');
    await type(tree, 'field.finding.correctiveAction', 'Close it');
    await tap(tree, 'findings.save');
    expect(api.updateAuditFinding.mock.calls[0]!.slice(0, 3)).toEqual([AUDIT_ID, 'finding-1', { correctiveAction: 'Close it' }]);
    await tap(tree, 'findings.resolve.finding-1');
    expect(api.updateAuditFinding.mock.calls[1]![2]).toEqual({ resolved: true });
    expect(allText(tree)).toContain(t('auditFlow.findings.resolved'));
  });
});

// ─── B5, B6 ──────────────────────────────────────────────────────────────────

describe('BR-336: review, submit and who may', () => {
  const scoreAll = (except: string[] = []) => {
    audit = { ...audit, categoryScores: audit.categoryScores.map((s) => ({ ...s, score: except.includes(s.categoryCode) ? null : 7 })) };
  };

  it('BR-06: review names the categories without a score and does not submit', async () => {
    scoreAll(['FINANCIAL', 'INNOVATION']);
    const tree = await openOverview();
    await tap(tree, 'auditOverview.submit');
    const text = allText(tree);
    expect(text).toContain(t('auditFlow.review.missingCategories'));
    expect(text).toContain(t('auditFlow.category.FINANCIAL'));
    expect(text).toContain(t('auditFlow.category.INNOVATION'));
    expect(text).not.toContain(t('auditFlow.category.SOIL_LAND'));
    expect(one(tree, 'review.submit').props.disabled).toBe(true);
    expect(api.completeAudit).not.toHaveBeenCalled();
  });

  it('BR-06: when the server refuses because a score went missing, its categories are shown', async () => {
    scoreAll();
    const tree = await openOverview();
    await tap(tree, 'auditOverview.submit');
    api.completeAudit.mockRejectedValueOnce(apiError(422, 'AUDIT_INCOMPLETE', { missingCategoryCodes: ['TRACEABILITY'] }));
    await tap(tree, 'review.submit');
    await tapText(tree, t('auditFlow.review.submit'));
    expect(allText(tree)).toContain(t('auditFlow.category.TRACEABILITY'));
  });

  it('BR-336: unfinished sections only warn; submitting completes, shows score and tier, and the audit is then read-only', async () => {
    scoreAll();
    const tree = await openOverview();
    await tap(tree, 'auditOverview.submit');
    expect(allText(tree)).toContain(t('auditFlow.review.unfinished'));
    await type(tree, 'review.summary', 'All good');
    await tap(tree, 'review.submit');
    expect(api.completeAudit).not.toHaveBeenCalled();
    await tapText(tree, t('auditFlow.review.submit'));
    expect(api.completeAudit.mock.calls[0]!.slice(0, 2)).toEqual([AUDIT_ID, { summary: 'All good' }]);
    expect(allText(tree)).toContain(t('auditFlow.rating.total', { total: 70, max: 100 }));
    expect(allText(tree)).toContain(t('auditFlow.tier.GOOD'));
    await tapText(tree, t('auditFlow.result.done'));
    expect(one(tree, 'auditOverview.submit').props.disabled).toBe(true);
    await tap(tree, 'auditOverview.section.1');
    expect(allText(tree)).toContain(t('auditFlow.readOnly.COMPLETED'));
    expect(find(tree, 'inspection.save')).toHaveLength(0);
  });

  it('BR-336: Save Draft on the sections confirms what is kept', async () => {
    const { Alert } = await import('react-native');
    savedStep(1, { verificationStatus: 'VERIFIED' }, 'Me');
    const tree = await openOverview();
    await tap(tree, 'auditOverview.saveDraft');
    expect(vi.mocked(Alert.alert)).toHaveBeenCalledWith(t('auditFlow.draftKeptTitle'), t('auditFlow.draftKept', { done: 1, total: 12 }));
  });

  it('BR-336: a Farmer Admin reads every section and is offered no Start, Save, Submit or finding', async () => {
    const tree = await openOverview(FARMER_ADMIN_CODES);
    expect(allText(tree)).toContain(t('auditFlow.readOnly.permission'));
    expect(one(tree, 'auditOverview.submit').props.disabled).toBe(true);
    expect(one(tree, 'auditOverview.saveDraft').props.disabled).toBe(true);
    for (const n of [1, 8, 12]) {
      await tap(tree, `auditOverview.section.${n}`);
      expect(find(tree, 'inspection.save'), String(n)).toHaveLength(0);
      expect(find(tree, 'findings.add')).toHaveLength(0);
      await tap(tree, 'inspection.back');
    }
  });
});

// ─── B7 ──────────────────────────────────────────────────────────────────────

describe('BR-336: the hub, history and records around the inspection', () => {
  const lastListCall = () => api.listAudits.mock.calls[api.listAudits.mock.calls.length - 1]![0];
  const input = async (tree: Tree, id: string, value: string) => type(tree, id, value);

  it('BR-336n: the hub tiles show the year\'s counts by status and open that list', async () => {
    const tree = await mount();
    const text = allText(tree);
    for (const value of ['7', '2', '9']) expect(text.split('\n')).toContain(value);
    for (const [title, status] of [['upcoming', 'SCHEDULED'], ['inProgress', 'IN_PROGRESS'], ['completed', 'COMPLETED']] as const) {
      const key = `admin.audits.management.kpi.${title}` as const;
      const tile = tree.root.findAll((n) => String(n.type) === 'TouchableOpacity' && textOf(n).toLowerCase().includes(t(key).toLowerCase()));
      await act(async () => tile[tile.length - 1]!.props.onPress());
      await flush();
      expect(lastListCall()).toMatchObject({ status: [status], fiscalYear: '2026-27' });
      await hardwareBack();
    }
  });

  it('BR-336: the schedule list sends the score range to the server', async () => {
    const tree = await mount({ initialScreen: 'scheduleAssignment' });
    await act(async () => tree.root.find((n) => String(n.type) === 'TouchableOpacity' && n.props.accessibilityLabel === ts('admin.audits.schedule.openFilters')).props.onPress());
    const numeric = () => tree.root.findAll((n) => String(n.type) === 'TextInput' && n.props.keyboardType === 'numeric');
    await act(async () => numeric()[0]!.props.onChangeText('60'));
    await act(async () => numeric()[1]!.props.onChangeText('80'));
    await tapText(tree, ts('admin.audits.schedule.filters.apply'));
    expect(lastListCall()).toMatchObject({ minScore: 60, maxScore: 80 });
  });

  it('BR-336: history filters by date, score, type and text on the server', async () => {
    const tree = await mount({ initialScreen: 'historyCompliance' });
    await tap(tree, 'history.openFilters');
    await input(tree, 'history.dateFrom', '01-10-2026');
    await input(tree, 'history.dateTo', '31-10-2026');
    await input(tree, 'history.minScore', '60');
    await input(tree, 'history.maxScore', '80');
    await tap(tree, 'history.type');
    await tap(tree, 'history.type.EXTERNAL');
    await tap(tree, 'history.apply');
    await input(tree, 'history.search', 'Test');
    expect(lastListCall()).toMatchObject({
      status: ['COMPLETED'], type: 'EXTERNAL', minScore: 60, maxScore: 80, q: 'Test',
      scheduledFrom: '2026-10-01T00:00:00+05:30', scheduledTo: '2026-10-31T23:59:59+05:30',
    });
  });

  it('BR-336: a history filter that is not a date or a score is refused with a reason, not ignored', async () => {
    const tree = await mount({ initialScreen: 'historyCompliance' });
    await tap(tree, 'history.openFilters');
    await input(tree, 'history.dateFrom', '31-02-2026');
    await tap(tree, 'history.apply');
    expect(allText(tree)).toContain(t('auditFlow.filters.invalidDate'));
    await input(tree, 'history.dateFrom', '');
    await input(tree, 'history.minScore', '90');
    await input(tree, 'history.maxScore', '10');
    await tap(tree, 'history.apply');
    expect(allText(tree)).toContain(t('auditFlow.filters.invalidScore'));
  });

  it('BR-336: report history lists nothing invented', async () => {
    const tree = await mount({ initialScreen: 'reportHistory' });
    expect(allText(tree)).toContain(t('auditFlow.reportHistory.empty'));
    expect(allText(tree)).not.toContain('Audit Summary Report');
  });

  it('BR-03a: Cancel on the farmer records page cancels the audit, with a reason', async () => {
    audit = freshAudit({ status: 'SCHEDULED' });
    api.cancelAudit.mockResolvedValue({ ...audit, status: 'CANCELLED' });
    const tree = await mount({ initialScreen: 'detailsFarmerRecords', initialAuditId: AUDIT_ID });
    await tap(tree, 'auditRecords.action.cancel');
    expect(api.cancelAudit).not.toHaveBeenCalled();
    await tap(tree, 'auditRecords.cancel.confirm');
    expect(allText(tree)).toContain(t('auditFlow.cancel.invalid'));
    await input(tree, 'auditRecords.cancel.reason', 'Farmer away');
    await tap(tree, 'auditRecords.cancel.confirm');
    expect(api.cancelAudit.mock.calls[0]!.slice(0, 2)).toEqual([AUDIT_ID, { reason: 'Farmer away' }]);
  });

  it('BR-336: a completed audit offers no edit, reschedule or cancel on the records page', async () => {
    audit = freshAudit({ status: 'COMPLETED' });
    const tree = await mount({ initialScreen: 'detailsFarmerRecords', initialAuditId: AUDIT_ID });
    for (const id of ['editSchedule', 'reschedule', 'cancel']) expect(one(tree, `auditRecords.action.${id}`).props.disabled).toBe(true);
  });
});

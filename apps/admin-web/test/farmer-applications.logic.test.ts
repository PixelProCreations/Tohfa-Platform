/**
 * Farmer Applications list + Application Review mapping. Run with `npm run test:unit`.
 *
 * Pins the web screens to the final Super Admin mobile flow (Dev:
 * screens/registration/applications/applicationLogic.ts, detail/documentReview.ts,
 * AdminApplicationRequestInfoScreen.tsx): API statuses and their labels/tones, no audit filter,
 * reviewable stages, BR-214 gate wording from the server's own blockers, request-info body.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FarmerApplicationReviewDetail } from '../src/app/features/farmer-applications/farmer-application-review.service';
import {
  LIST_STATUS_FILTERS,
  appendApplications,
  applicationAccess,
  applicationErrorMessage,
  applicationsCsv,
  approveBlockedReason,
  advanceBlockedReason,
  farmingTypeLabel,
  fmbOverallState,
  formatBlockers,
  isReviewable,
  listQuery,
  polygonPoints,
  requestInfoBody,
  requiredDocState,
  reviewLayout,
  safeFileUrl,
  statusBadge,
  toApplicationReview,
  toApplicationRow,
  toDocRows,
  toHistory,
  toLocations,
  validateReason,
  validateRequestInfo,
  visibleApplications,
  type ApplicationListDto,
} from '../src/app/features/farmer-applications/farmer-applications.logic';

const ZONES = new Map([['z1', 'Ooty']]);

function listDto(over: Partial<ApplicationListDto> = {}): ApplicationListDto {
  return {
    id: 'a1',
    mobile: '+919876543210',
    fullName: 'Sathish Kumar',
    preferredLocale: 'en',
    status: 'DOCS_REVIEW',
    currentStep: 4,
    completedSteps: [1, 2, 3, 4],
    submittedAt: '2026-10-12T04:00:00Z',
    createdAt: '2026-10-10T04:00:00Z',
    zoneId: 'z1',
    documentsComplete: true,
    applicationCode: 'APP-2026-0101',
    step2FarmDetails: { typeOfFarming: 'Bio-Dynamic' },
    ...over,
  };
}

function detailDto(over: Partial<FarmerApplicationReviewDetail> = {}): FarmerApplicationReviewDetail {
  return {
    id: 'a1',
    mobile: '+919876543210',
    fullName: 'Sathish Kumar',
    preferredLocale: 'en',
    status: 'DOCS_REVIEW',
    currentStep: 4,
    completedSteps: [1, 2, 3, 4],
    submittedAt: '2026-10-12T04:00:00Z',
    createdAt: '2026-10-10T04:00:00Z',
    applicationCode: 'APP-2026-0101',
    zoneId: 'z1',
    step1Personal: { addressLine1: '12 Thottam St', village: 'Lovedale', district: 'Nilgiris' },
    step2FarmDetails: { typeOfFarming: 'organic', totalAreaAcres: 2, primaryCrops: ['Carrot', 'Cabbage'] },
    step3Location: {},
    step4Documents: {},
    documents: [
      {
        documentKey: 'd1',
        docType: 'ID_PROOF',
        docSubType: 'Aadhaar Card',
        fileName: 'aadhaar.jpg',
        fileUrl: '/v1/files/d1',
        required: true,
        review: { status: 'VERIFIED', reason: null, reviewedBy: null, reviewedAt: null },
      },
    ],
    locations: [
      {
        locationId: 'l1',
        label: 'Main plot',
        areaAcres: 2,
        calculatedAreaAcres: 1.8,
        hasBoundary: true,
        fmbPolygon: { type: 'Polygon', coordinates: [[[76, 11], [76.001, 11], [76.001, 11.001], [76, 11]]] },
        fmbReview: { status: 'PENDING', reason: null, reviewedBy: null, reviewedAt: null },
      },
    ],
    reviewGates: {
      farmVerification: { met: false, blockers: [{ kind: 'MISSING_DOCUMENT_TYPE', docType: 'FARM_DOC' }] },
      approval: {
        met: false,
        blockers: [
          { kind: 'MISSING_DOCUMENT_TYPE', docType: 'FARM_DOC' },
          { kind: 'FMB_PENDING', locationId: 'l1' },
        ],
      },
    },
    ...over,
  };
}

describe('status', () => {
  it('labels and tones every API status as mobile does', () => {
    assert.deepEqual(statusBadge('DOCS_REVIEW'), { label: 'Docs review', tone: 'warning', icon: 'description' });
    assert.equal(statusBadge('APPROVED').tone, 'success');
    assert.equal(statusBadge('REJECTED').tone, 'danger');
    assert.equal(statusBadge('INFO_REQUESTED').label, 'Info requested');
    assert.equal(statusBadge('FARM_VERIFICATION').label, 'Farm verification');
  });

  it('never offers AUDIT or DRAFT as a filter (audit is a separate flow)', () => {
    assert.ok(!LIST_STATUS_FILTERS.includes('AUDIT'));
    assert.ok(!LIST_STATUS_FILTERS.includes('DRAFT'));
  });

  it('only DOCS_REVIEW and FARM_VERIFICATION are reviewable', () => {
    assert.equal(isReviewable('DOCS_REVIEW'), true);
    assert.equal(isReviewable('FARM_VERIFICATION'), true);
    for (const s of ['SUBMITTED', 'INFO_REQUESTED', 'AUDIT', 'APPROVED', 'REJECTED']) assert.equal(isReviewable(s), false, s);
  });

  it('chooses the layout from status and the approval gate', () => {
    assert.equal(reviewLayout('DOCS_REVIEW', true), 'pending');
    assert.equal(reviewLayout('FARM_VERIFICATION', false), 'pending');
    assert.equal(reviewLayout('FARM_VERIFICATION', true), 'ready');
    assert.equal(reviewLayout('APPROVED', true), 'decided');
    assert.equal(reviewLayout('REJECTED', false), 'decided');
  });
});

describe('access', () => {
  it('needs approve AND reject above view to decide', () => {
    const grants = new Set(['farmer.application.approve']);
    const a = applicationAccess(() => true, (c) => grants.has(c));
    assert.equal(a.canDecide, false);
    assert.equal(a.canView, true);
    const both = applicationAccess(() => true, () => true);
    assert.equal(both.canDecide, true);
  });
});

describe('list', () => {
  it('builds the query with only the filters set', () => {
    assert.deepEqual(listQuery({ status: '', zoneId: '', search: '  ' }), { limit: 20 });
    assert.deepEqual(listQuery({ status: 'DOCS_REVIEW', zoneId: 'z1', search: ' sat ' }, 'c2'), {
      limit: 20,
      status: 'DOCS_REVIEW',
      zoneId: 'z1',
      q: 'sat',
      cursor: 'c2',
    });
  });

  it('maps a row, resolving the zone name and farming type', () => {
    const row = toApplicationRow(listDto(), ZONES);
    assert.equal(row.applicationCode, 'APP-2026-0101');
    assert.equal(row.zone, 'Ooty');
    assert.equal(row.farmingMethod, 'Bio-dynamic');
    assert.equal(row.documentStatus, 'COMPLETE');
  });

  it('shows the dash for what the server did not send', () => {
    const row = toApplicationRow(
      listDto({ zoneId: null, applicationCode: undefined, step2FarmDetails: null, documentsComplete: undefined }),
      ZONES,
    );
    assert.equal(row.zone, '—');
    assert.equal(row.applicationCode, '—');
    assert.equal(row.farmingMethod, '—');
    assert.equal(row.documentStatus, null);
  });

  it('shows an unmatched farming type as stored', () => {
    assert.equal(farmingTypeLabel('Permaculture'), 'Permaculture');
    assert.equal(farmingTypeLabel('ORGANIC'), 'Organic');
  });

  it('drops drafts and applies the document filter to loaded rows', () => {
    const rows = [listDto({ id: 'a' }), listDto({ id: 'b', isDraft: true }), listDto({ id: 'c', documentsComplete: false })];
    assert.deepEqual(visibleApplications(rows, '').map((r) => r.id), ['a', 'c']);
    assert.deepEqual(visibleApplications(rows, 'INCOMPLETE').map((r) => r.id), ['c']);
  });

  it('appends a page without duplicating ids', () => {
    assert.deepEqual(appendApplications([{ id: 'a' }], [{ id: 'a' }, { id: 'b' }]).map((r) => r.id), ['a', 'b']);
  });

  it('exports CSV with escaped cells and status labels', () => {
    const csv = applicationsCsv([toApplicationRow(listDto({ fullName: 'A "B"' }), ZONES)]);
    const line = csv.split('\n')[1] ?? '';
    assert.ok(line.includes('"A ""B"""'));
    assert.ok(line.includes('"Docs review"'));
  });
});

describe('documents and FMB', () => {
  it('adds a MISSING row per required type and the NOT_COLLECTED bank row', () => {
    const rows = toDocRows(detailDto().documents);
    assert.deepEqual(
      rows.map((r) => [r.rowKey, r.state]),
      [
        ['d1', 'VERIFIED'],
        ['missing:FARM_DOC', 'MISSING'],
        ['bank', 'NOT_COLLECTED'],
      ],
    );
    assert.equal(rows[0]?.title, 'Identity proof · Aadhaar Card');
    assert.equal(requiredDocState(rows, 'ID_PROOF'), 'VERIFIED');
    assert.equal(requiredDocState(rows, 'FARM_DOC'), 'MISSING');
  });

  it('only links http(s) or same-origin file urls', () => {
    assert.equal(safeFileUrl('/v1/files/x'), '/v1/files/x');
    assert.equal(safeFileUrl('https://cdn/x.pdf'), 'https://cdn/x.pdf');
    assert.equal(safeFileUrl('javascript:alert(1)'), null);
    assert.equal(safeFileUrl('//evil/x'), null);
  });

  it('a location without a boundary is MISSING; overall state follows the worst', () => {
    const locs = toLocations([
      ...detailDto().locations,
      { locationId: 'l2', label: null, hasBoundary: false, fmbPolygon: null, fmbReview: { status: 'PENDING', reason: null, reviewedBy: null, reviewedAt: null } },
    ]);
    assert.equal(locs[1]?.state, 'MISSING');
    assert.equal(locs[1]?.label, 'Location 2');
    assert.equal(fmbOverallState(locs), 'MISSING');
    assert.equal(fmbOverallState([]), 'MISSING');
    assert.equal(fmbOverallState(locs.slice(0, 1)), 'PENDING');
  });

  it('scales a polygon into the view box, or null without three points', () => {
    const pts = polygonPoints({ coordinates: [[[0, 0], [10, 0], [10, 10]]] }, 100, 100, 0);
    assert.equal(pts, '0,100 100,100 100,0');
    assert.equal(polygonPoints({ coordinates: [[[0, 0], [1, 1]]] }), null);
    assert.equal(polygonPoints(null), null);
  });
});

describe('BR-214 gates', () => {
  it('counts blockers the way mobile words them', () => {
    assert.equal(
      formatBlockers([{ kind: 'MISSING_DOCUMENT_TYPE' }, { kind: 'DOCUMENT_PENDING' }, { kind: 'DOCUMENT_PENDING' }, { kind: 'FMB_PENDING' }]),
      '1 required document missing · 2 required documents not verified · 1 location FMB boundary not verified',
    );
    assert.equal(formatBlockers([]), null);
  });

  it('approval outside FARM_VERIFICATION names the stage, ignoring FMB blockers in DOCS_REVIEW', () => {
    const gate = detailDto().reviewGates.approval;
    assert.equal(approveBlockedReason('DOCS_REVIEW', gate), '1 required document missing');
    assert.equal(approveBlockedReason('DOCS_REVIEW', { met: true, blockers: [] }), 'Move application to Farm Verification before approving.');
    assert.equal(approveBlockedReason('SUBMITTED', gate), 'Cannot approve in Submitted status.');
    assert.equal(approveBlockedReason('FARM_VERIFICATION', { met: true, blockers: [] }), null);
    assert.equal(approveBlockedReason('APPROVED', gate), null);
  });

  it('advance is blocked only in DOCS_REVIEW with an unmet documents gate', () => {
    assert.equal(advanceBlockedReason('DOCS_REVIEW', { met: false, blockers: [{ kind: 'DOCUMENT_REJECTED' }] }), '1 document rejected');
    assert.equal(advanceBlockedReason('DOCS_REVIEW', { met: true, blockers: [] }), null);
    assert.equal(advanceBlockedReason('FARM_VERIFICATION', { met: false, blockers: [{ kind: 'DOCUMENT_REJECTED' }] }), null);
  });
});

describe('BR-217 request info', () => {
  it('requires an item and a 5-character message', () => {
    assert.equal(validateRequestInfo([], 'Please upload'), 'items');
    assert.equal(validateRequestInfo(['AADHAAR'], ' ab '), 'message');
    assert.equal(validateRequestInfo(['AADHAAR'], 'Please upload'), null);
  });

  it('sends items in option order with de-duplicated required steps', () => {
    assert.deepEqual(requestInfoBody(['OTHER', 'BANK_DETAILS', 'FMB_SKETCH', 'AADHAAR'], ' msg here '), {
      items: ['FMB_SKETCH', 'AADHAAR', 'BANK_DETAILS', 'OTHER'],
      message: 'msg here',
      requiredSteps: [1, 3, 4],
    });
  });
});

describe('reasons, history, errors', () => {
  it('validates a reject reason 5..500', () => {
    assert.equal(validateReason('abcd'), 'Enter at least 5 characters.');
    assert.equal(validateReason('x'.repeat(501)), 'Use at most 500 characters.');
    assert.equal(validateReason('valid reason'), null);
  });

  it('BR-218: history newest first, transitions and notes labelled', () => {
    const h = toHistory([
      { toStatus: 'DOCS_REVIEW', fromStatus: null, createdAt: '2026-10-12T04:00:00Z', eventType: 'TRANSITION' },
      { toStatus: 'DOCS_REVIEW', createdAt: '2026-10-13T04:00:00Z', eventType: 'NOTE', note: 'Called farmer' },
      { toStatus: 'REJECTED', fromStatus: 'DOCS_REVIEW', createdAt: '2026-10-14T04:00:00Z', eventType: 'TRANSITION', note: null },
    ]);
    assert.deepEqual(
      h.map((x) => [x.label, x.tone, x.note]),
      [
        ['Docs review → Rejected', 'bad', null],
        ['Note', 'neutral', 'Called farmer'],
        ['Entered Docs review', 'neutral', null],
      ],
    );
  });

  it('words the BR-69 / BR-135 refusals and falls back to the shared wording', () => {
    assert.match(applicationErrorMessage({ problem: { code: 'VALIDATION_FAILED', meta: { missingSteps: [3] } } }), /no farm location/);
    assert.match(applicationErrorMessage({ problem: { code: 'CONFLICT', meta: { rule: 'BR-135' } } }), /admin role/);
    assert.equal(applicationErrorMessage({ problem: { code: 'FORBIDDEN' } }), 'You do not have permission to do this.');
  });
});

describe('whole review record', () => {
  it('maps the detail allow-list with dashes and the open info request', () => {
    const vm = toApplicationReview(
      detailDto({
        infoRequestDetail: { items: ['AADHAAR'], message: 'Re-upload', requestedAt: '2026-10-13T00:00:00Z', requestedBy: null, open: true },
      }),
      ZONES,
    );
    assert.equal(vm.zone, 'Ooty');
    assert.equal(vm.address, '12 Thottam St, Lovedale, Nilgiris');
    assert.equal(vm.farmingMethod, 'Organic');
    assert.equal(vm.landArea, '2 acres');
    assert.equal(vm.markedArea, '1.8 acres');
    assert.equal(vm.fmbState, 'PENDING');
    assert.equal(vm.approveBlocked, '1 required document missing');
    assert.equal(vm.advanceBlocked, '1 required document missing');
    assert.equal(vm.infoRequest?.items, 'Clear photo of Aadhaar Card front & back');
    assert.equal(vm.waterSource, '—');
  });

  it('falls back to the id when the API sends no application code', () => {
    assert.equal(toApplicationReview(detailDto({ applicationCode: undefined }), ZONES).applicationCode, 'a1');
  });

  it('shows the reject reason code label with the free-text reason', () => {
    const vm = toApplicationReview(detailDto({ status: 'REJECTED', rejectionReasonCode: 'LAND_NOT_VERIFIED', rejectionReason: 'No patta' }), ZONES);
    assert.equal(vm.rejectionText, 'Land records incomplete or not verified · No patta');
  });
});

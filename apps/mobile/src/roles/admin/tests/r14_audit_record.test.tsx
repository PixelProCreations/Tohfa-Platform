/** Review 23 Dec 2026, C1: the audit record shows the audit the server holds, or a dash. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';

vi.mock('react-native', async () => (await import('./r14_mocks')).rnMock());
vi.mock('react-native-svg', async () => (await import('./r14_mocks')).svgMock());
vi.mock('@tohfa/mobile-ui', async () => (await import('./r14_mocks')).uiMock());
vi.mock('../utils/useAdminDocumentPreview', () => ({ useAdminDocumentPreview: () => ({ open: () => undefined, openingKey: null, viewer: null }) }));
const http = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../../../shell/api/client', async (orig) => ({ ...(await orig<object>()), request: http.request }));

import { t } from '../i18n';
import { makeCan } from '../permissions/can';
import { AuditDetailRecordScreen } from '../screens/audits/AuditDetailRecordScreen';
import { allText, mount } from './w1_harness';

const record = { id: 'aud-1', date: '10 Jun 2026', type: 'External', auditor: 'AgriCert', title: 'Q1 2026-27', violations: '0' };
const audit = {
  id: 'aud-1', farmerId: 'f1', tohfaFarmerId: 'TOHFA-F-2026-0042', farmerName: 'Selvi R', farmId: 'x', farmName: 'x', zoneId: 'z', zoneName: 'Coonoor',
  fiscalYear: '2026-27', quarter: 1, auditType: 'EXTERNAL', status: 'COMPLETED', scheduledFor: '2026-06-10T04:00:00Z', startedAt: null,
  completedAt: '2026-06-10T08:00:00Z', auditorUserId: null, auditorName: null, externalAgencyName: 'AgriCert', totalScore: 61, maxScore: 100, tier: null,
  majorViolationsCount: 0, findingCounts: { major: 0, minor: 0, observation: 0, openMajor: 0 }, redFlagged: false, findings: [],
  categoryScores: [
    { categoryCode: 'SOIL_LAND', score: 6, maxScore: 10, remarks: 'Compost seen' },
    { categoryCode: 'ENVIRONMENTAL', score: null, maxScore: 10, remarks: null },
  ],
};
const INVENTED = ['Optimal humus', 'Zone A', 'Verified', 'Plot A', 'Drip Line', '754', 'AgriCert Co.', 'Jun 10, 2026'];

beforeEach(() => {
  http.request.mockReset();
  http.request.mockResolvedValue(audit);
});

describe('C1: AuditDetailRecordScreen', () => {
  it('shows the real scores, remarks, zone and status of this audit', async () => {
    const tree = await mount(<AuditDetailRecordScreen farmerName="Selvi R" farmId="TOHFA-F-2026-0042" record={record} can={makeCan(['audit.view'])} onBack={() => undefined} />);
    expect(http.request.mock.calls.some((c) => c[0] === '/admin/audits/aud-1')).toBe(true);
    const text = allText(tree);
    for (const s of ['Coonoor', 'Completed', 'Compost seen', '61', t('moduleWiring.audit.noPhotos')]) expect(text).toContain(s);
    for (const s of INVENTED) expect(text, s).not.toContain(s);
  });
  it('invents nothing when the audit cannot be read or no record is given', async () => {
    http.request.mockRejectedValue(new Error('offline'));
    const failed = await mount(<AuditDetailRecordScreen farmerName="Selvi R" record={record} can={makeCan(['audit.view'])} onBack={() => undefined} />);
    const none = await mount(<AuditDetailRecordScreen can={makeCan(['audit.view'])} onBack={() => undefined} />);
    for (const s of INVENTED) {
      expect(allText(failed), s).not.toContain(s);
      expect(allText(none), s).not.toContain(s);
    }
    expect(allText(none)).toContain(t('moduleWiring.audit.noScores'));
  });
});

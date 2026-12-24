/**
 * Pure rules of the admin Disputes module (screens/disputes/disputesLogic.ts
 * and api/disputes.ts): which mediation actions each status offers, the
 * resolution-summary and settlement-amount checks (mirroring
 * apps/api/src/modules/disputes/disputes.schema.ts), the DTO -> view mapping,
 * the permission gate, the Idempotency-Key fingerprint, and en/ta parity of the
 * new catalogue.
 */
import { describe, expect, it } from 'vitest';
import type { Money } from '@tohfa/shared-types';
import {
  DISPUTE_STATUSES,
  disputeKeys,
  disputeWriteFingerprint,
  MEDIATION_SUMMARY_MAX,
  MEDIATION_SUMMARY_MIN,
  type DisputeDto,
} from '../api/disputes';
import en from '../i18n/disputes.en.json';
import ta from '../i18n/disputes.ta.json';
import { t } from '../i18n';
import { makeCan } from '../permissions/can';
import {
  allowedActions,
  DISPUTE_FILTERS,
  DISPUTES_PERMISSION,
  disputesAllowed,
  filterToStatus,
  statusTone,
  toDisputeDetailView,
  toDisputeRow,
  validateAmount,
  validateMediationDraft,
  validateNote,
  validateSummary,
} from '../screens/disputes/disputesLogic';

function dto(over: Partial<DisputeDto> = {}): DisputeDto {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    disputeNumber: 'DSP-2026-0007',
    farmerId: '22222222-2222-4222-8222-222222222222',
    farmerName: 'Lakshmi Devi',
    purchaseOrderId: null,
    orderId: null,
    subject: 'Short payment on PO',
    description: 'Paid for 40 kg, delivered 50 kg.',
    status: 'OPEN',
    claimAmount: '1250.50',
    resolutionAmount: null,
    resolutionSummary: null,
    payoutAdjustmentTxnId: null,
    evidenceUrls: [],
    mediatedBy: null,
    mediatedAt: null,
    createdAt: '2026-12-01T05:30:00.000Z',
    updatedAt: null,
    ...over,
  };
}

describe('permission gate', () => {
  it('is the dispute.farmer.mediate rbac code and nothing else', () => {
    expect(DISPUTES_PERMISSION).toBe('dispute.farmer.mediate');
    expect(disputesAllowed(makeCan(['dispute.farmer.mediate']))).toBe(true);
    expect(disputesAllowed(makeCan(['dispute.farmer.manage_own', 'listing.approve']))).toBe(false);
    expect(disputesAllowed(makeCan([]))).toBe(false);
  });
});

describe('allowed actions per status', () => {
  it('OPEN offers start mediation, resolve, escalate and dismiss', () => {
    expect(allowedActions('OPEN')).toEqual(['start_mediation', 'resolve', 'escalate', 'dismiss']);
  });

  it('UNDER_MEDIATION offers resolve, escalate and dismiss (mediation already started)', () => {
    expect(allowedActions('UNDER_MEDIATION')).toEqual(['resolve', 'escalate', 'dismiss']);
  });

  it.each(['RESOLVED', 'ESCALATED', 'DISMISSED', 'SOMETHING_NEW', ''])('%s offers nothing', (status) => {
    expect(allowedActions(status)).toEqual([]);
  });
});

describe('filters', () => {
  it('are All plus the five API statuses, in order', () => {
    expect(DISPUTE_FILTERS).toEqual(['ALL', ...DISPUTE_STATUSES]);
    expect(DISPUTE_STATUSES).toEqual(['OPEN', 'UNDER_MEDIATION', 'RESOLVED', 'ESCALATED', 'DISMISSED']);
  });

  it('All sends no status; a status chip sends itself', () => {
    expect(filterToStatus('ALL')).toBeUndefined();
    expect(filterToStatus('ESCALATED')).toBe('ESCALATED');
  });

  it('the status is part of the list query key, so filters never share cached rows', () => {
    expect(disputeKeys.list(undefined)).not.toEqual(disputeKeys.list('OPEN'));
    expect(disputeKeys.list('OPEN').slice(0, 2)).toEqual(disputeKeys.module);
    expect(disputeKeys.detail('x').slice(0, 2)).toEqual(disputeKeys.module);
  });
});

describe('resolution summary validation (server: trimmed, 3..2000)', () => {
  it('uses the API schema limits', () => {
    expect(MEDIATION_SUMMARY_MIN).toBe(3);
    expect(MEDIATION_SUMMARY_MAX).toBe(2000);
  });

  it('rejects an empty or whitespace-only summary', () => {
    expect(validateSummary('')).toEqual({ ok: false, error: 'disputes.validation.summaryRequired' });
    expect(validateSummary('    ')).toEqual({ ok: false, error: 'disputes.validation.summaryRequired' });
  });

  it('rejects a summary shorter than the minimum once trimmed', () => {
    expect(validateSummary('  ok ')).toEqual({ ok: false, error: 'disputes.validation.summaryTooShort' });
  });

  it('rejects a summary over the maximum', () => {
    expect(validateSummary('a'.repeat(2001))).toEqual({ ok: false, error: 'disputes.validation.summaryTooLong' });
  });

  it('accepts and trims a valid summary, including exactly the maximum', () => {
    expect(validateSummary('  Paid the balance.  ')).toEqual({ ok: true, value: 'Paid the balance.' });
    expect(validateSummary('a'.repeat(2000))).toEqual({ ok: true, value: 'a'.repeat(2000) });
  });
});

describe('settlement amount validation (Money string, never a float)', () => {
  it('blank means no amount', () => {
    expect(validateAmount('')).toEqual({ ok: true, value: undefined });
    expect(validateAmount('   ')).toEqual({ ok: true, value: undefined });
  });

  it('accepts whole and 1-2 dp amounts and normalises to a 2-dp Money string', () => {
    expect(validateAmount('1250')).toEqual({ ok: true, value: '1250.00' });
    expect(validateAmount(' 1250.5 ')).toEqual({ ok: true, value: '1250.50' });
    expect(validateAmount('0.10')).toEqual({ ok: true, value: '0.10' });
  });

  it('keeps paise exact where a float would drift', () => {
    const r = validateAmount('9999999999.99');
    expect(r).toEqual({ ok: true, value: '9999999999.99' });
  });

  it.each(['-5', '12.345', 'abc', '1,250', '₹100', '.5', '5.', '1e3', '12345678901'])('rejects %s', (raw) => {
    expect(validateAmount(raw)).toEqual({ ok: false, error: 'disputes.validation.amountInvalid' });
  });
});

describe('mediation draft -> request body', () => {
  it('resolve carries a summary and an optional amount', () => {
    expect(validateMediationDraft('resolve', ' Settled ', '300')).toEqual({
      ok: true,
      body: { action: 'resolve', resolutionSummary: 'Settled', resolutionAmount: '300.00' as Money },
    });
    expect(validateMediationDraft('resolve', 'Settled', '')).toEqual({
      ok: true,
      body: { action: 'resolve', resolutionSummary: 'Settled' },
    });
  });

  it('only resolve ever sends an amount', () => {
    const r = validateMediationDraft('dismiss', 'No evidence given', '300');
    expect(r).toEqual({ ok: true, body: { action: 'dismiss', resolutionSummary: 'No evidence given' } });
  });

  it('reports both field errors at once', () => {
    expect(validateMediationDraft('resolve', '', 'x')).toEqual({
      ok: false,
      summaryError: 'disputes.validation.summaryRequired',
      amountError: 'disputes.validation.amountInvalid',
    });
  });

  it('a bad amount on a non-resolve action is ignored, not an error', () => {
    expect(validateMediationDraft('escalate', 'Needs finance review', 'x').ok).toBe(true);
  });
});

describe('note validation', () => {
  it('requires a non-blank note within 2000 characters', () => {
    expect(validateNote('  ')).toEqual({ ok: false, error: 'disputes.validation.noteRequired' });
    expect(validateNote('a'.repeat(2001))).toEqual({ ok: false, error: 'disputes.validation.noteTooLong' });
    expect(validateNote(' Called farmer ')).toEqual({ ok: true, value: 'Called farmer' });
  });
});

describe('idempotency fingerprint', () => {
  it('differs per dispute for the same body, and ignores key order', () => {
    const body = { action: 'resolve', resolutionSummary: 'x' };
    expect(disputeWriteFingerprint('a', body)).not.toBe(disputeWriteFingerprint('b', body));
    expect(disputeWriteFingerprint('a', { resolutionSummary: 'x', action: 'resolve' })).toBe(disputeWriteFingerprint('a', body));
  });
});

describe('DTO -> view', () => {
  it('maps a list row with reference, subject, farmer, status, raised day and claim', () => {
    const row = toDisputeRow(dto());
    expect(row).toMatchObject({
      id: dto().id,
      reference: 'DSP-2026-0007',
      subject: 'Short payment on PO',
      farmerName: 'Lakshmi Devi',
      status: 'OPEN',
      statusLabel: t('disputes.status.OPEN'),
    });
    expect(row.claim).toBe('₹1,250.50');
    expect(row.raisedOn).toMatch(/2026/);
  });

  it('a missing farmer name or claim is null (the screen shows the dash), never "0"', () => {
    const row = toDisputeRow(dto({ farmerName: null, claimAmount: null }));
    expect(row.farmerName).toBeNull();
    expect(row.claim).toBeNull();
    expect(toDisputeRow(dto({ claimAmount: 'garbage' })).claim).toBeNull();
  });

  it('an unknown status keeps its raw text rather than crashing', () => {
    const row = toDisputeRow(dto({ status: 'REOPENED' as DisputeDto['status'] }));
    expect(row.statusLabel).toBe('REOPENED');
  });

  it('maps the detail lines and the timeline notes, oldest first', () => {
    const view = toDisputeDetailView({
      ...dto({ status: 'RESOLVED', resolutionAmount: '300.00', resolutionSummary: 'Paid balance', evidenceUrls: ['a', 'b'] }),
      notes: [
        {
          id: 'n2',
          disputeId: dto().id,
          authorId: 'u',
          authorName: null,
          authorRole: 'TOHFA_ADMIN',
          isInternal: false,
          note: 'Second',
          createdAt: '2026-12-03T05:30:00.000Z',
        },
        {
          id: 'n1',
          disputeId: dto().id,
          authorId: 'u',
          authorName: 'Ravi',
          authorRole: 'SUPER_ADMIN',
          isInternal: true,
          note: 'First',
          createdAt: '2026-12-02T05:30:00.000Z',
        },
      ],
    });
    const byId = Object.fromEntries(view.lines.map((l) => [l.id, l.value]));
    expect(byId['resolutionAmount']).toBe('₹300');
    expect(byId['resolutionSummary']).toBe('Paid balance');
    expect(byId['evidence']).toBe(t('disputes.detail.evidenceCount', { count: 2 }));
    expect(view.notes.map((n) => n.id)).toEqual(['n1', 'n2']);
    expect(view.notes[0]).toMatchObject({ author: 'Ravi', isInternal: true, text: 'First' });
    // No author name: the role code, never an invented name.
    expect(view.notes[1]?.author).toBe('TOHFA_ADMIN');
    expect(view.actions).toEqual([]);
  });

  it('tones: resolved success, open/under mediation warning, escalated info, dismissed neutral', () => {
    expect(statusTone('RESOLVED')).toBe('success');
    expect(statusTone('OPEN')).toBe('warning');
    expect(statusTone('UNDER_MEDIATION')).toBe('warning');
    expect(statusTone('ESCALATED')).toBe('info');
    expect(statusTone('DISMISSED')).toBeUndefined();
  });
});

describe('catalogue', () => {
  it('disputes.en.json and disputes.ta.json have the same keys', () => {
    expect(Object.keys(ta).sort()).toEqual(Object.keys(en).sort());
  });

  it('every Tamil string is translated (not a copy of the English) except pure placeholders', () => {
    const same = Object.keys(en).filter((k) => {
      const e = (en as Record<string, string>)[k];
      const tv = (ta as Record<string, string>)[k];
      return e === tv && /[A-Za-z]{2,}/.test(e!.replace(/\{\{\w+\}\}/g, ''));
    });
    expect(same).toEqual([]);
  });

  it('is registered in the admin t()', () => {
    expect(t('disputes.title')).toBe('Disputes');
  });
});

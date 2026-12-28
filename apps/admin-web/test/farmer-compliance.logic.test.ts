/**
 * Verification & Compliance mapping. Run with `npm run test:unit`.
 * Pins the web rows to Dev mobile screens/farmers/complianceMappers.ts: REJECTED, then expired, then
 * VERIFIED, else pending; dash for anything the API does not send.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CERT_NO_VALUE,
  appendCertifications,
  certificationStatus,
  complianceKpis,
  csvCell,
  parseCertificationPage,
  toCertificationRow,
  type CertificationDto,
} from '../src/app/features/farmer-compliance/farmer-compliance.logic';

const NOW = new Date('2026-06-01T00:00:00Z');

function cert(over: Partial<CertificationDto> = {}): CertificationDto {
  return {
    id: 'c1',
    farmerId: 'f1',
    certType: 'PGS',
    customTypeName: null,
    certNumber: 'PGS-1',
    expiresOn: '2027-01-01',
    verificationStatus: 'VERIFIED',
    blocksListings: false,
    createdAt: '2026-01-01T00:00:00Z',
    ...over,
  };
}

describe('certificationStatus', () => {
  it('REJECTED wins over expiry', () => {
    assert.equal(certificationStatus(cert({ verificationStatus: 'REJECTED', daysToExpiry: -3 }), NOW), 'REJECTED');
  });
  it('uses daysToExpiry when sent, else the date against IST today', () => {
    assert.equal(certificationStatus(cert({ daysToExpiry: -1 }), NOW), 'EXPIRED');
    assert.equal(certificationStatus(cert({ expiresOn: '2026-05-31' }), NOW), 'EXPIRED');
    assert.equal(certificationStatus(cert({ expiresOn: '2026-06-01' }), NOW), 'VERIFIED');
  });
  it('UNVERIFIED is pending', () => {
    assert.equal(certificationStatus(cert({ verificationStatus: 'UNVERIFIED' }), NOW), 'PENDING');
  });
});

describe('toCertificationRow', () => {
  it('shows what the API sends and the dash for what it does not', () => {
    const row = toCertificationRow(cert(), NOW);
    assert.equal(row.farmerName, CERT_NO_VALUE);
    assert.equal(row.authority, CERT_NO_VALUE);
    assert.equal(row.issuedDate, CERT_NO_VALUE);
    assert.equal(row.expiryDate, '1 Jan 2027');
    assert.equal(row.hasDocument, false);
  });
  it('an OTHER certificate shows its scheme name', () => {
    const row = toCertificationRow(
      cert({ certType: 'OTHER', customTypeName: 'Jaivik Bharat', farmerName: 'Lakshmi', issuingBody: 'INDOCERT', issuedOn: '2025-03-14', documentUrl: 'https://x' }),
      NOW,
    );
    assert.equal(row.certType, 'Jaivik Bharat');
    assert.equal(row.farmerName, 'Lakshmi');
    assert.equal(row.issuedDate, '14 Mar 2025');
    assert.equal(row.hasDocument, true);
  });
});

describe('list helpers', () => {
  it('counts KPIs from the loaded rows', () => {
    const rows = [
      toCertificationRow(cert({ id: 'a' }), NOW),
      toCertificationRow(cert({ id: 'b', verificationStatus: 'UNVERIFIED' }), NOW),
      toCertificationRow(cert({ id: 'c', daysToExpiry: -5 }), NOW),
    ];
    assert.deepEqual(complianceKpis(rows), { total: 3, verified: 1, pending: 1, expired: 1 });
  });
  it('appendCertifications skips rows already held', () => {
    const out = appendCertifications([cert({ id: 'a' })], [cert({ id: 'a' }), cert({ id: 'b' })]);
    assert.deepEqual(out.map((c) => c.id), ['a', 'b']);
  });
  it('parseCertificationPage rejects a malformed body and drops a dangling hasMore', () => {
    assert.equal(parseCertificationPage({ nope: 1 }), undefined);
    assert.deepEqual(parseCertificationPage({ items: [], page: { nextCursor: null, hasMore: true } })?.page, { nextCursor: null, hasMore: false });
  });
  it('csvCell quotes and escapes', () => {
    assert.equal(csvCell('a"b'), '"a""b"');
  });
});

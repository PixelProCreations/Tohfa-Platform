import { describe, expect, it } from 'vitest';
import { hasPreviewableDocument } from '@tohfa/mobile-ui';
import type { FarmerDocumentItem } from '../api/farmerDocuments';
import {
  freshDocumentReadUrl,
  readUrlForDocument,
  toProfileDocumentRows,
} from '../screens/profile/profileSections/profileDocuments';

/* Profile -> Documents (GET /farmers/me/documents, farmer.documents.view_own).
 * Pure mapping from the server response to the modal's rows, and the
 * "fresh signed URL on every Preview tap" lookup. */

function item(overrides: Partial<FarmerDocumentItem> & Pick<FarmerDocumentItem, 'docType'>): FarmerDocumentItem {
  return {
    displayName: 'Server label',
    uploadStatus: 'PENDING',
    readUrl: null,
    fileName: null,
    docSubType: null,
    documentNumberLast4: null,
    uploadedAt: null,
    verifiedAt: null,
    ...overrides,
  };
}

const response: FarmerDocumentItem[] = [
  item({ docType: 'ID_PROOF', displayName: 'Aadhaar Card', uploadStatus: 'VERIFIED', readUrl: 'https://s.test/id?sig=1', documentNumberLast4: '4821' }),
  item({ docType: 'LAND_PATTA', displayName: 'Land Patta / FMB Map', uploadStatus: 'UPLOADED', readUrl: 'https://s.test/patta?sig=1' }),
  item({ docType: 'CERTIFICATE', displayName: 'PGS Scope Certificate', uploadStatus: 'PENDING' }),
  item({ docType: 'SOIL_CARD', displayName: 'Annual Soil & Water Health Card', uploadStatus: 'ACTION_NEEDED' }),
  item({ docType: 'OTHER', displayName: 'Bank passbook', uploadStatus: 'UPLOADED', readUrl: 'https://s.test/o1?sig=1' }),
  item({ docType: 'OTHER', displayName: 'Electricity bill', uploadStatus: 'UPLOADED', readUrl: 'https://s.test/o2?sig=1' }),
];

describe('toProfileDocumentRows', () => {
  it('BR-54a: maps every listed document to one row, in server order', () => {
    const rows = toProfileDocumentRows(response);
    expect(rows.map((r) => r.docType)).toEqual(['ID_PROOF', 'LAND_PATTA', 'CERTIFICATE', 'SOIL_CARD', 'OTHER', 'OTHER']);
  });

  it('labels the four standard slots from the farmer i18n catalogue and any other upload by its server title', () => {
    const rows = toProfileDocumentRows(response);
    expect(rows.map((r) => r.labelKey)).toEqual([
      'farmer.profile.documents.aadhaar',
      'farmer.profile.documents.patta',
      'farmer.profile.documents.pgsCert',
      'farmer.profile.documents.soilCard',
      null,
      null,
    ]);
    expect(rows[4]?.fallbackTitle).toBe('Bank passbook');
    expect(rows[5]?.fallbackTitle).toBe('Electricity bill');
  });

  it('BR-54f: shows the status the server reports, with its own catalogue key', () => {
    const rows = toProfileDocumentRows(response);
    expect(rows.map((r) => r.statusKey)).toEqual([
      'farmer.profile.documents.status.VERIFIED',
      'farmer.profile.documents.status.UPLOADED',
      'farmer.profile.documents.status.PENDING',
      'farmer.profile.documents.status.ACTION_NEEDED',
      'farmer.profile.documents.status.UPLOADED',
      'farmer.profile.documents.status.UPLOADED',
    ]);
    expect(rows.map((r) => r.alert)).toEqual([false, false, false, true, false, false]);
  });

  it('an unknown uploadStatus never reads as verified', () => {
    const [row] = toProfileDocumentRows([item({ docType: 'ID_PROOF', uploadStatus: 'SOMETHING_NEW' as never, readUrl: 'https://s.test/x' })]);
    expect(row?.status).toBe('UPLOADED');
    const [noFile] = toProfileDocumentRows([item({ docType: 'ID_PROOF', uploadStatus: 'SOMETHING_NEW' as never })]);
    expect(noFile?.status).toBe('PENDING');
  });

  it('rows with no file get no Preview; rows with a signed URL do', () => {
    const rows = toProfileDocumentRows(response);
    expect(rows.map((r) => r.hasFile)).toEqual([true, true, false, false, true, true]);
    const blank = toProfileDocumentRows([item({ docType: 'LAND_PATTA', uploadStatus: 'UPLOADED', readUrl: '   ' })]);
    expect(blank[0]?.hasFile).toBe(false);
    // Agrees with the shared Preview model's own rule.
    for (const [i, r] of rows.entries()) {
      expect(r.hasFile).toBe(hasPreviewableDocument({ url: response[i]?.readUrl }));
    }
  });

  it('BR-54c: a row never carries the signed URL itself (it is re-read on every tap)', () => {
    for (const row of toProfileDocumentRows(response)) {
      expect(JSON.stringify(row)).not.toContain('https://');
    }
  });

  it('BR-54b: carries only the masked last four Aadhaar digits, and only a 4-digit value', () => {
    const rows = toProfileDocumentRows(response);
    expect(rows[0]?.documentNumberLast4).toBe('4821');
    expect(rows[1]?.documentNumberLast4).toBeNull();
    const bad = toProfileDocumentRows([item({ docType: 'ID_PROOF', documentNumberLast4: '123456789012' })]);
    expect(bad[0]?.documentNumberLast4).toBeNull();
  });

  it('gives every row a unique, stable key even when docTypes repeat', () => {
    const keys = toProfileDocumentRows(response).map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(toProfileDocumentRows(response).map((r) => r.key)).toEqual(keys);
  });
});

describe('readUrlForDocument (lookup in a fresh list)', () => {
  const keys = toProfileDocumentRows(response).map((r) => r.key);

  it('finds the readUrl of the row with that key', () => {
    expect(readUrlForDocument(response, keys[0]!)).toBe('https://s.test/id?sig=1');
    expect(readUrlForDocument(response, keys[5]!)).toBe('https://s.test/o2?sig=1');
  });

  it('uses the fresh list, not the one the rows were built from', () => {
    const fresh = response.map((d) => (d.readUrl === null ? d : { ...d, readUrl: `${d.readUrl}&fresh=1` }));
    expect(readUrlForDocument(fresh, keys[1]!)).toBe('https://s.test/patta?sig=1&fresh=1');
  });

  it('is null when the row has no file or is gone from the fresh list', () => {
    expect(readUrlForDocument(response, keys[2]!)).toBeNull();
    expect(readUrlForDocument(response.slice(0, 4), keys[5]!)).toBeNull();
    expect(readUrlForDocument([], keys[0]!)).toBeNull();
  });
});

describe('freshDocumentReadUrl', () => {
  it('re-fetches the list on every call and returns that row’s current URL', async () => {
    const key = toProfileDocumentRows(response)[1]!.key;
    let calls = 0;
    const fetchList = async (signal?: AbortSignal): Promise<FarmerDocumentItem[]> => {
      calls += 1;
      expect(signal).toBeInstanceOf(AbortSignal);
      return response.map((d) => (d.readUrl === null ? d : { ...d, readUrl: `${d.readUrl}&n=${calls}` }));
    };
    const getUrl = freshDocumentReadUrl(key, fetchList);
    const controller = new AbortController();
    expect(await getUrl(controller.signal)).toBe('https://s.test/patta?sig=1&n=1');
    expect(await getUrl(controller.signal)).toBe('https://s.test/patta?sig=1&n=2');
    expect(calls).toBe(2);
  });

  it('propagates a fetch failure (the Preview hook turns it into its failure dialog)', async () => {
    const boom = new Error('offline');
    const getUrl = freshDocumentReadUrl('ID_PROOF#0', async () => {
      throw boom;
    });
    await expect(getUrl()).rejects.toBe(boom);
  });
});

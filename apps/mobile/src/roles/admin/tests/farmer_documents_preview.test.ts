/**
 * Preview on the farmer's documents (GET /admin/farmers/{id}/documents): the
 * KYC tab, the Edit Farmer documents section, the audit's "Farmer record" rows
 * and certificate, and the bank proof's Download. The list mints a signed
 * readUrl that lives 15 minutes (BR-54c), so every tap re-reads the list and
 * takes the URL from the fresh response; a row with no file gets no button.
 *
 * React-free helpers only (plain-Node vitest, no render), from
 * utils/documentPreview.ts and the audit screen's format module.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  certificateDocument,
  firstDocumentOfType,
  freshDocumentReadUrl,
  hasDocumentFile,
  readUrlOfDocType,
  readUrlOfDocumentId,
} from '../utils/documentPreview';
import { documentCards, documentRowDocType } from '../screens/audits/auditDetailsRecordsFormat';

type Doc = { id: string; docType: string; readUrl: string | null };

const loaded: Doc[] = [
  { id: 'd1', docType: 'ID_PROOF', readUrl: 'https://x/aadhaar.jpg?sig=old1' },
  { id: 'd2', docType: 'FARM_DOC', readUrl: null },
  { id: 'd3', docType: 'CERTIFICATE', readUrl: null },
  { id: 'd4', docType: 'CERTIFICATE', readUrl: 'https://x/cert.pdf?sig=old4' },
  { id: 'd5', docType: 'BANK_PROOF', readUrl: 'https://x/bank.pdf?sig=old5' },
];

const fresh: Doc[] = [
  { id: 'd1', docType: 'ID_PROOF', readUrl: 'https://x/aadhaar.jpg?sig=new1' },
  { id: 'd2', docType: 'FARM_DOC', readUrl: null },
  { id: 'd3', docType: 'CERTIFICATE', readUrl: null },
  { id: 'd4', docType: 'CERTIFICATE', readUrl: 'https://x/cert.pdf?sig=new4' },
  { id: 'd5', docType: 'BANK_PROOF', readUrl: 'https://x/bank.pdf?sig=new5' },
];

describe('hasDocumentFile: which rows get a Preview button', () => {
  it('a document with a read URL gets one', () => {
    expect(hasDocumentFile(loaded[0])).toBe(true);
  });

  it('a row with no file (null or empty readUrl), or no document at all, gets none', () => {
    expect(hasDocumentFile(loaded[1])).toBe(false);
    expect(hasDocumentFile({ readUrl: '' })).toBe(false);
    expect(hasDocumentFile(undefined)).toBe(false);
    expect(hasDocumentFile(null)).toBe(false);
  });
});

describe('readUrlOfDocumentId: the fresh URL of the tapped row', () => {
  it('answers the re-read URL of that document, never the one loaded with the screen', () => {
    expect(readUrlOfDocumentId(fresh, 'd1')).toBe('https://x/aadhaar.jpg?sig=new1');
  });

  it('null when the document is gone or has no file now (the viewer says "no document")', () => {
    expect(readUrlOfDocumentId(fresh, 'missing')).toBeNull();
    expect(readUrlOfDocumentId(fresh, 'd2')).toBeNull();
    expect(readUrlOfDocumentId([{ id: 'e', readUrl: '' }], 'e')).toBeNull();
  });
});

describe('firstDocumentOfType: the document a per-type audit row stands for', () => {
  it('the first document of that type, file or not (the row says "on file" for it)', () => {
    expect(firstDocumentOfType(loaded, 'ID_PROOF')?.id).toBe('d1');
    expect(firstDocumentOfType(loaded, 'FARM_DOC')?.id).toBe('d2');
  });

  it('undefined for no list, or no document of that type', () => {
    expect(firstDocumentOfType(undefined, 'ID_PROOF')).toBeUndefined();
    expect(firstDocumentOfType(loaded, 'PHOTO')).toBeUndefined();
  });
});

describe('certificateDocument: the CERTIFICATE row standing in for the certificate file', () => {
  it('the first CERTIFICATE document that has a file', () => {
    expect(certificateDocument(loaded)?.id).toBe('d4');
  });

  it('undefined when no CERTIFICATE document has a file (the screen shows "not on file")', () => {
    expect(certificateDocument(loaded.filter((d) => d.id !== 'd4'))).toBeUndefined();
    expect(certificateDocument(undefined)).toBeUndefined();
  });
});

describe('freshDocumentReadUrl: one re-read per tap, shared by Preview and Download', () => {
  it('BR-54c: re-reads the list and picks the URL from the fresh response, never the stale one', async () => {
    const reread = vi.fn((_signal?: AbortSignal) => Promise.resolve({ items: fresh }));
    const url = await freshDocumentReadUrl(reread, (items) => readUrlOfDocType(items, 'BANK_PROOF'));
    expect(url).toBe('https://x/bank.pdf?sig=new5');
    expect(reread).toHaveBeenCalledTimes(1);
  });

  it('passes the abort signal to the re-read', async () => {
    const reread = vi.fn((_signal?: AbortSignal) => Promise.resolve({ items: fresh }));
    const controller = new AbortController();
    await freshDocumentReadUrl(reread, (items) => readUrlOfDocumentId(items, 'd1'), controller.signal);
    expect(reread).toHaveBeenCalledWith(controller.signal);
  });

  it('null when the fresh list has no such file', async () => {
    const reread = vi.fn((_signal?: AbortSignal) => Promise.resolve({ items: [] as Doc[] }));
    await expect(freshDocumentReadUrl(reread, (items) => readUrlOfDocType(items, 'BANK_PROOF'))).resolves.toBeNull();
  });

  it('a failed re-read rejects (the caller reports it), it does not fall back to the stale URL', async () => {
    const reread = vi.fn((_signal?: AbortSignal): Promise<{ items: Doc[] }> => Promise.reject(new Error('offline')));
    await expect(freshDocumentReadUrl(reread, (items) => readUrlOfDocType(items, 'BANK_PROOF'))).rejects.toThrow('offline');
  });
});

describe('audit "Farmer record" rows and certificate card', () => {
  it('each backed row names its document type; the soil-report gap row names none', () => {
    expect(documentRowDocType('documents.identity')).toBe('ID_PROOF');
    expect(documentRowDocType('documents.land')).toBe('FARM_DOC');
    expect(documentRowDocType('documents.soil')).toBeNull();
    expect(documentRowDocType('unknown')).toBeNull();
  });

  it('the certificate card is "on file" exactly when a CERTIFICATE document file can be previewed', () => {
    const withFile = documentCards(undefined, true).find((c) => c.id === 'doc.cert');
    const withoutFile = documentCards(undefined, false).find((c) => c.id === 'doc.cert');
    expect(withFile?.onFile).toBe(true);
    expect(withoutFile?.onFile).toBe(false);
    expect(withFile?.subtitle).not.toBe(withoutFile?.subtitle);
  });
});

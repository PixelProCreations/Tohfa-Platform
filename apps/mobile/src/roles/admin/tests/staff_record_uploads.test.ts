/**
 * BR-299 on the client: the staff record's photo and document uploads on the
 * Create account form (screens/warehouse/staff-attendance/staffUploads.ts).
 *
 * Each row picks a file, signs it (POST /uploads/sign, purpose STAFF_PHOTO or
 * STAFF_DOCUMENT) and uploads it at once; the form keeps only the resulting
 * upload id. POST /admin/warehouse-staff then gets `photoUploadId` and
 * `documents: [{ docType, uploadId }]` (each type once, each upload once).
 * Nothing that did not finish uploading is ever sent or shown as uploaded.
 */
import { describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import enCreate from '../i18n/staffAccountCreate.en.json';
import taCreate from '../i18n/staffAccountCreate.ta.json';
import { STAFF_DOCUMENT_TYPES } from '../api/staff';
import { buildAccountRequest, emptyAccountForm, type AccountForm } from '../screens/warehouse/staff-attendance/accessMappers';
import { emptyLoginDetails } from '../screens/warehouse/staff-attendance/loginAccountDetails';
import {
  buildStaffUploadsPayload,
  emptyStaffUploads,
  freshStaffDocumentUrl,
  isAnyUploading,
  normaliseStaffUploadType,
  pickAndUploadStaffFile,
  STAFF_DOCUMENT_ROWS,
  STAFF_UPLOAD_MAX_BYTES,
  staffUploadErrorKey,
  staffUploadPurpose,
  staffUploadServerErrors,
  staffUploadSlotOfApiPath,
  staffDocumentRows,
  staffFileUri,
  uploadFailed,
  uploadRemoved,
  uploadStarted,
  uploadSucceeded,
  withServerUploadErrors,
  type StaffUploadDeps,
  type StaffUploads,
} from '../screens/warehouse/staff-attendance/staffUploads';

const TODAY = '2026-12-09';
const WH = '11111111-1111-4111-8111-111111111111';
const U1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const U2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const U3 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';

function uploaded(uploads: StaffUploads, slot: Parameters<typeof uploadStarted>[1], id: string, token = 1): StaffUploads {
  return uploadSucceeded(uploadStarted(uploads, slot, token, `${slot}.jpg`), slot, token, id);
}

const recordForm = (patch: Partial<AccountForm> = {}): AccountForm => ({
  ...emptyAccountForm(TODAY),
  access: 'no_login',
  role: 'WAREHOUSE_STAFF',
  firstName: 'Asha',
  lastName: 'Devi',
  mobile: '9876543210',
  designation: 'Picker',
  login: emptyLoginDetails(),
  ...patch,
});

describe('BR-299: slots, purposes and content types', () => {
  it('BR-299: the photo signs as STAFF_PHOTO and every document as STAFF_DOCUMENT', () => {
    expect(staffUploadPurpose('photo')).toBe('STAFF_PHOTO');
    for (const docType of STAFF_DOCUMENT_TYPES) expect(staffUploadPurpose(docType)).toBe('STAFF_DOCUMENT');
  });

  it('BR-299: the photo takes JPEG / PNG / WebP only; documents also take PDF', () => {
    expect(normaliseStaffUploadType('photo', 'image/JPG', null)).toBe('image/jpeg');
    expect(normaliseStaffUploadType('photo', null, 'me.webp')).toBe('image/webp');
    expect(normaliseStaffUploadType('photo', 'application/pdf', 'x.pdf')).toBeNull();
    expect(normaliseStaffUploadType('photo', 'image/heic', 'x.heic')).toBeNull();
    expect(normaliseStaffUploadType('ID_PROOF', 'application/pdf', null)).toBe('application/pdf');
    expect(normaliseStaffUploadType('OTHER', null, 'scan.PDF')).toBe('application/pdf');
    expect(normaliseStaffUploadType('OTHER', 'image/png', null)).toBe('image/png');
    expect(normaliseStaffUploadType('OTHER', 'application/zip', 'a.zip')).toBeNull();
  });

  it('BR-299: a generic MIME type (application/octet-stream) falls back to the file extension', () => {
    expect(normaliseStaffUploadType('ID_PROOF', 'application/octet-stream', 'aadhaar.pdf')).toBe('application/pdf');
    expect(normaliseStaffUploadType('photo', 'application/octet-stream', 'me.JPG')).toBe('image/jpeg');
    expect(normaliseStaffUploadType('photo', 'binary/octet-stream', 'scan.pdf')).toBeNull();
    expect(normaliseStaffUploadType('OTHER', 'application/octet-stream', 'a.zip')).toBeNull();
    expect(normaliseStaffUploadType('OTHER', 'application/octet-stream', null)).toBeNull();
    // A specific type the server refuses is still refused, whatever the extension says.
    expect(normaliseStaffUploadType('photo', 'image/heic', 'x.jpg')).toBeNull();
  });

  it('BR-299: the Documents card maps each design row onto one server document type, once', () => {
    expect(STAFF_DOCUMENT_ROWS.map((r) => r.docType)).toEqual([
      'ID_PROOF',
      'ADDRESS_PROOF',
      'BANK_PROOF',
      'APPOINTMENT_LETTER',
      'EMPLOYMENT_AGREEMENT',
      'EDUCATION',
      'EXPERIENCE',
      'OTHER',
    ]);
    expect([...STAFF_DOCUMENT_TYPES].sort()).toEqual(STAFF_DOCUMENT_ROWS.map((r) => r.docType).sort());
  });
});

describe('BR-299: slot state transitions', () => {
  it('BR-299: a slot goes empty -> uploading -> uploaded, and Remove empties it', () => {
    let u = emptyStaffUploads();
    expect(u.photo).toEqual({ status: 'empty' });
    u = uploadStarted(u, 'photo', 7, 'me.jpg');
    expect(u.photo).toEqual({ status: 'uploading', token: 7, fileName: 'me.jpg' });
    expect(isAnyUploading(u)).toBe(true);
    u = uploadSucceeded(u, 'photo', 7, U1);
    expect(u.photo).toEqual({ status: 'uploaded', uploadId: U1, fileName: 'me.jpg' });
    expect(isAnyUploading(u)).toBe(false);
    u = uploadRemoved(u, 'photo');
    expect(u.photo).toEqual({ status: 'empty' });
  });

  it('BR-299: a failure keeps no upload id and carries the message to show', () => {
    let u = uploadStarted(emptyStaffUploads(), 'BANK_PROOF', 1, 'cheque.pdf');
    u = uploadFailed(u, 'BANK_PROOF', 1, 'staffAccountCreate.upload.error.failed');
    expect(u.BANK_PROOF).toEqual({ status: 'failed', fileName: 'cheque.pdf', errorKey: 'staffAccountCreate.upload.error.failed' });
    expect(buildStaffUploadsPayload(u)).toEqual({});
  });

  it('BR-299: a late result of a removed or replaced upload is ignored', () => {
    let u = uploadStarted(emptyStaffUploads(), 'photo', 1, 'a.jpg');
    u = uploadRemoved(u, 'photo');
    expect(uploadSucceeded(u, 'photo', 1, U1).photo).toEqual({ status: 'empty' });
    u = uploadStarted(u, 'photo', 2, 'b.jpg');
    expect(uploadSucceeded(u, 'photo', 1, U1).photo).toEqual({ status: 'uploading', token: 2, fileName: 'b.jpg' });
    expect(uploadFailed(u, 'photo', 1, 'staffAccountCreate.upload.error.failed').photo.status).toBe('uploading');
  });
});

describe('BR-299: the create body', () => {
  it('BR-299: nothing uploaded sends neither photoUploadId nor documents', () => {
    expect(buildStaffUploadsPayload(emptyStaffUploads())).toEqual({});
  });

  it('BR-299: only finished uploads are sent, one entry per document type', () => {
    let u = uploaded(emptyStaffUploads(), 'photo', U1);
    u = uploaded(u, 'BANK_PROOF', U2);
    u = uploaded(u, 'ID_PROOF', U3);
    u = uploadStarted(u, 'OTHER', 9, 'pending.pdf');
    expect(buildStaffUploadsPayload(u)).toEqual({
      photoUploadId: U1,
      documents: [
        { docType: 'ID_PROOF', uploadId: U3 },
        { docType: 'BANK_PROOF', uploadId: U2 },
      ],
    });
  });

  it('BR-299: POST /admin/warehouse-staff carries the ids; a login never does', () => {
    let u = uploaded(emptyStaffUploads(), 'photo', U1);
    u = uploaded(u, 'EDUCATION', U2);
    const record = buildAccountRequest(recordForm({ uploads: u }), WH, TODAY);
    if (!record.ok || record.body.kind !== 'staff') throw new Error('expected a staff request');
    expect(record.body.body.photoUploadId).toBe(U1);
    expect(record.body.body.documents).toEqual([{ docType: 'EDUCATION', uploadId: U2 }]);

    const login = buildAccountRequest(
      recordForm({ access: 'login', role: 'TOHFA_ADMIN', uploads: u, login: { ...emptyLoginDetails(), email: 'a@tohfa.in' } }),
      undefined,
      TODAY,
    );
    if (!login.ok) throw new Error('expected a login request');
    expect(Object.keys(login.body.body)).not.toContain('photoUploadId');
    expect(Object.keys(login.body.body)).not.toContain('documents');
  });

  it('BR-299: the form cannot be sent while an upload is still in progress', () => {
    const u = uploadStarted(emptyStaffUploads(), 'photo', 1, 'a.jpg');
    expect(buildAccountRequest(recordForm({ uploads: u }), WH, TODAY)).toEqual({
      ok: false,
      errorKey: 'staffAccountCreate.upload.error.pending',
    });
  });
});

describe('BR-299: server errors land on the row they name', () => {
  const sent = [
    { docType: 'ID_PROOF' as const, uploadId: U3 },
    { docType: 'BANK_PROOF' as const, uploadId: U2 },
  ];

  it('BR-299: body paths map to slots through the documents that were sent', () => {
    expect(staffUploadSlotOfApiPath('body.photoUploadId', sent)).toBe('photo');
    expect(staffUploadSlotOfApiPath('body.documents.1.uploadId', sent)).toBe('BANK_PROOF');
    expect(staffUploadSlotOfApiPath('body.documents.0.docType', sent)).toBe('ID_PROOF');
    expect(staffUploadSlotOfApiPath('body.documents.5.uploadId', sent)).toBeNull();
    expect(staffUploadSlotOfApiPath('body.email', sent)).toBeNull();
  });

  it('BR-299: 422 marks the row invalid, 409 marks it as attached elsewhere, other codes mark nothing', () => {
    expect(staffUploadServerErrors('VALIDATION_FAILED', { 'body.photoUploadId': ['x'], 'body.documents.1.uploadId': ['x'] }, sent)).toEqual({
      photo: 'staffAccountCreate.upload.error.invalid',
      BANK_PROOF: 'staffAccountCreate.upload.error.invalid',
    });
    expect(staffUploadServerErrors('CONFLICT', { 'body.documents.0.uploadId': ['x'] }, sent)).toEqual({
      ID_PROOF: 'staffAccountCreate.upload.error.inUse',
    });
    expect(staffUploadServerErrors('CONFLICT', { 'body.mobile': ['x'] }, sent)).toEqual({});
    expect(staffUploadServerErrors('FORBIDDEN', undefined, sent)).toEqual({});
  });

  it('BR-299: a refused upload is dropped from the form so it is not sent again', () => {
    let u = uploaded(emptyStaffUploads(), 'photo', U1);
    u = uploaded(u, 'OTHER', U2);
    u = withServerUploadErrors(u, { photo: 'staffAccountCreate.upload.error.inUse' });
    expect(u.photo).toEqual({ status: 'failed', fileName: 'photo.jpg', errorKey: 'staffAccountCreate.upload.error.inUse' });
    expect(u.OTHER.status).toBe('uploaded');
    expect(buildStaffUploadsPayload(u)).toEqual({ documents: [{ docType: 'OTHER', uploadId: U2 }] });
  });
});

describe('BR-299: pick and upload', () => {
  const bytes = new Uint8Array([1, 2, 3]);
  const deps = (patch: Partial<StaffUploadDeps> = {}): StaffUploadDeps => ({
    pick: vi.fn(async () => ({ kind: 'picked' as const, file: { uri: 'file:///a.jpg', type: 'image/jpeg', name: 'a.jpg', size: 3 } })),
    readBytes: vi.fn(async () => bytes),
    upload: vi.fn(async () => U1),
    ...patch,
  });

  it('BR-299: a picked photo is signed as STAFF_PHOTO with its real size and type, and resolves with the upload id', async () => {
    const d = deps();
    await expect(pickAndUploadStaffFile('photo', d)).resolves.toEqual({ kind: 'uploaded', uploadId: U1, fileName: 'a.jpg' });
    expect(d.pick).toHaveBeenCalledWith('photo');
    expect(d.upload).toHaveBeenCalledWith({ purpose: 'STAFF_PHOTO', contentType: 'image/jpeg', sizeBytes: 3, fileName: 'a.jpg', data: bytes });
  });

  it('BR-299: a document uses the document picker and STAFF_DOCUMENT', async () => {
    const d = deps({
      pick: vi.fn(async () => ({ kind: 'picked' as const, file: { uri: 'file:///c.pdf', type: 'application/pdf', name: null, size: null } })),
    });
    const outcome = await pickAndUploadStaffFile('BANK_PROOF', d);
    expect(d.pick).toHaveBeenCalledWith('document');
    expect(outcome.kind).toBe('uploaded');
    expect(d.upload).toHaveBeenCalledWith(expect.objectContaining({ purpose: 'STAFF_DOCUMENT', contentType: 'application/pdf' }));
  });

  it('BR-299: cancel, a refused type, an empty or oversized file and a failed upload never report success', async () => {
    await expect(pickAndUploadStaffFile('photo', deps({ pick: vi.fn(async () => ({ kind: 'cancelled' as const })) }))).resolves.toEqual({ kind: 'cancelled' });
    const pdfAsPhoto = deps({
      pick: vi.fn(async () => ({ kind: 'picked' as const, file: { uri: 'u', type: 'application/pdf', name: 'a.pdf', size: 3 } })),
    });
    await expect(pickAndUploadStaffFile('photo', pdfAsPhoto)).resolves.toEqual({ kind: 'unsupportedType' });
    expect(pdfAsPhoto.upload).not.toHaveBeenCalled();
    const big = deps({
      pick: vi.fn(async () => ({ kind: 'picked' as const, file: { uri: 'u', type: 'image/png', name: 'a.png', size: STAFF_UPLOAD_MAX_BYTES + 1 } })),
    });
    await expect(pickAndUploadStaffFile('photo', big)).resolves.toEqual({ kind: 'tooLarge' });
    await expect(pickAndUploadStaffFile('photo', deps({ readBytes: vi.fn(async () => new Uint8Array()) }))).resolves.toEqual({ kind: 'empty' });
    const failed = await pickAndUploadStaffFile('photo', deps({ upload: vi.fn(async () => Promise.reject(new Error('network'))) }));
    expect(failed.kind).toBe('failed');
    expect(staffUploadErrorKey(failed)).toBe('staffAccountCreate.upload.error.failed');
    expect(staffUploadErrorKey({ kind: 'cancelled' })).toBeNull();
    expect(staffUploadErrorKey({ kind: 'unsupportedType' })).toBe('staffAccountCreate.upload.error.type');
    expect(staffUploadErrorKey({ kind: 'uploaded', uploadId: U1, fileName: 'a' })).toBeNull();
  });
});

describe('BR-299: the screen and its strings', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '..', 'screens', 'warehouse', 'staff-attendance', 'CreateStaffAccountScreen.tsx'),
    'utf8',
  );
  const pure = fs.readFileSync(path.join(__dirname, '..', 'screens', 'warehouse', 'staff-attendance', 'staffUploads.ts'), 'utf8');

  it('BR-299: the "uploads unavailable" notes are gone and the pure module imports no native code', () => {
    expect(source).not.toContain('uploadsUnavailable');
    expect(Object.keys(enCreate)).not.toContain('staffAccountCreate.uploadsUnavailable');
    expect(Object.keys(taCreate)).not.toContain('staffAccountCreate.uploadsUnavailable');
    expect(pure).not.toMatch(/from 'react-native/);
    expect(pure).not.toMatch(/@react-native-documents/);
  });

  it('BR-299: submit is disabled while an upload is in progress', () => {
    expect(source).toMatch(/disabled=\{create\.isPending \|\| uploading\}/);
  });

  it('BR-299: every upload string exists in English and in a different Tamil string', () => {
    const en = enCreate as Record<string, string>;
    const ta = taCreate as Record<string, string>;
    const keys = Object.keys(en).filter((k) => k.startsWith('staffAccountCreate.upload.'));
    expect(keys.length).toBeGreaterThan(5);
    for (const key of keys) {
      expect(ta[key], key).toBeTypeOf('string');
      expect(ta[key], key).not.toBe(en[key]);
    }
  });
});

describe('BR-299: Staff Detail photo and documents', () => {
  it('BR-299: only a real signed URL is loaded or opened', () => {
    expect(staffFileUri('https://cdn.example/x?sig=1')).toBe('https://cdn.example/x?sig=1');
    expect(staffFileUri('staff/abc.jpg')).toBeNull();
    expect(staffFileUri(null)).toBeNull();
    expect(staffFileUri('')).toBeNull();
  });

  it('BR-299: each stored document is listed with its type label, in the server order', () => {
    expect(
      staffDocumentRows([
        { id: 'd1', docType: 'BANK_PROOF', fileUrl: 'https://x/1' },
        { id: 'd2', docType: 'OTHER', fileUrl: 'not-a-url' },
      ]),
    ).toEqual([
      { id: 'd1', titleKey: 'staffAccess.create.doc.bankProof', fileUrl: 'https://x/1' },
      { id: 'd2', titleKey: 'staffAccess.create.doc.other', fileUrl: null },
    ]);
    expect(staffDocumentRows(undefined)).toEqual([]);
  });

  it('BR-299: a document opens with a FRESH signed URL from a new detail read, never the one loaded with the screen', async () => {
    const reread = vi.fn(async (_signal?: AbortSignal) => ({
      documents: [
        { id: 'd1', fileUrl: 'http://localhost:3000/storage/staff_document/a.pdf?expires=new&sig=2', mimeType: 'application/pdf' },
        { id: 'd2', fileUrl: 'https://x/2.jpg?sig=3', mimeType: 'image/jpeg' },
      ],
    }));
    const controller = new AbortController();
    await expect(freshStaffDocumentUrl(reread, 'd1', controller.signal)).resolves.toEqual({
      url: 'http://localhost:3000/storage/staff_document/a.pdf?expires=new&sig=2',
      contentType: 'application/pdf',
    });
    expect(reread).toHaveBeenCalledWith(controller.signal);
    await expect(freshStaffDocumentUrl(reread, 'd2')).resolves.toEqual({ url: 'https://x/2.jpg?sig=3', contentType: 'image/jpeg' });
    expect(reread).toHaveBeenCalledTimes(2);
  });

  it('BR-299: a document that is gone or has no loadable URL resolves to null (the screen says so), a failed read rejects', async () => {
    const reread = async () => ({ documents: [{ id: 'd1', fileUrl: 'staff_document/a.pdf', mimeType: 'application/pdf' }] });
    await expect(freshStaffDocumentUrl(reread, 'd1')).resolves.toBeNull();
    await expect(freshStaffDocumentUrl(reread, 'missing')).resolves.toBeNull();
    await expect(freshStaffDocumentUrl(async () => Promise.reject(new Error('offline')), 'd1')).rejects.toThrow('offline');
  });

  it('BR-299: Staff Detail opens documents in the in-app viewer, not by handing the URL to another app', () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, '../screens/warehouse/staff-attendance/StaffDetailScreen.tsx'),
      'utf8',
    );
    expect(src).not.toMatch(/Linking\.openURL/);
    expect(src).toMatch(/useAdminDocumentPreview\(/);
    expect(src).toMatch(/freshStaffDocumentUrl\(/);
    expect(src).toMatch(/preview\.viewer/);
  });

  it('BR-299: onUploadStart runs only once a usable file was picked', async () => {
    const onStart = vi.fn();
    const ok: StaffUploadDeps = {
      pick: vi.fn(async () => ({ kind: 'picked' as const, file: { uri: 'u', type: 'image/png', name: 'p.png', size: 3 } })),
      readBytes: vi.fn(async () => new Uint8Array([1])),
      upload: vi.fn(async () => U1),
    };
    await pickAndUploadStaffFile('photo', ok, onStart);
    expect(onStart).toHaveBeenCalledWith('p.png');
    const refused = vi.fn();
    await pickAndUploadStaffFile('photo', { ...ok, pick: vi.fn(async () => ({ kind: 'cancelled' as const })) }, refused);
    expect(refused).not.toHaveBeenCalled();
  });
});

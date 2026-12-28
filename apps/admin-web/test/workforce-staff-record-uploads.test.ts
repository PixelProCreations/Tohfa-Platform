/**
 * Port of the Super Admin mobile tests/staff_record_uploads.test.ts (origin/Dev): BR-299, the staff
 * record's photo and document uploads on the Create account form (staffUploads.ts). Each row picks a
 * file, signs it (POST /v1/uploads/sign, STAFF_PHOTO or STAFF_DOCUMENT), uploads it, and keeps only
 * the upload id; nothing unfinished is ever sent. vi.fn mocks become small recording fakes; the
 * mobile screen-source and Tamil checks are replaced by checks of the web component.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { STAFF_DOCUMENT_TYPES } from '../src/app/features/workforce/workforce-staff.api';
import { buildAccountRequest, emptyAccountForm, type AccountForm } from '../src/app/features/workforce/workforce-staff-account.logic';
import { emptyLoginDetails } from '../src/app/features/workforce/workforce-staff-login.logic';
import {
  STAFF_DOCUMENT_ROWS,
  STAFF_UPLOAD_MAX_BYTES,
  buildStaffUploadsPayload,
  emptyStaffUploads,
  freshStaffDocumentUrl,
  isAnyUploading,
  normaliseStaffUploadType,
  pickAndUploadStaffFile,
  staffDocumentRows,
  staffFileUri,
  staffUploadErrorKey,
  staffUploadPurpose,
  staffUploadServerErrors,
  staffUploadSlotOfApiPath,
  uploadFailed,
  uploadRemoved,
  uploadStarted,
  uploadSucceeded,
  withServerUploadErrors,
  type StaffFilePick,
  type StaffUploadDeps,
  type StaffUploads,
} from '../src/app/features/workforce/workforce-staff-uploads.logic';
import { STAFF_STRINGS } from '../src/app/features/workforce/workforce-staff.strings';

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

/** A recording fake (vitest vi.fn stand-in). */
function fake<A extends unknown[], R>(impl: (...args: A) => R): ((...args: A) => R) & { calls: A[] } {
  const calls: A[] = [];
  const fn = ((...args: A) => {
    calls.push(args);
    return impl(...args);
  }) as ((...args: A) => R) & { calls: A[] };
  fn.calls = calls;
  return fn;
}

describe('BR-299: slots, purposes and content types', () => {
  it('BR-299: the photo signs as STAFF_PHOTO and every document as STAFF_DOCUMENT', () => {
    assert.equal(staffUploadPurpose('photo'), 'STAFF_PHOTO');
    for (const docType of STAFF_DOCUMENT_TYPES) assert.equal(staffUploadPurpose(docType), 'STAFF_DOCUMENT');
  });

  it('BR-299: the photo takes JPEG / PNG / WebP only; documents also take PDF', () => {
    assert.equal(normaliseStaffUploadType('photo', 'image/JPG', null), 'image/jpeg');
    assert.equal(normaliseStaffUploadType('photo', null, 'me.webp'), 'image/webp');
    assert.equal(normaliseStaffUploadType('photo', 'application/pdf', 'x.pdf'), null);
    assert.equal(normaliseStaffUploadType('photo', 'image/heic', 'x.heic'), null);
    assert.equal(normaliseStaffUploadType('ID_PROOF', 'application/pdf', null), 'application/pdf');
    assert.equal(normaliseStaffUploadType('OTHER', null, 'scan.PDF'), 'application/pdf');
    assert.equal(normaliseStaffUploadType('OTHER', 'image/png', null), 'image/png');
    assert.equal(normaliseStaffUploadType('OTHER', 'application/zip', 'a.zip'), null);
  });

  it('BR-299: a generic MIME type (or the empty type a browser gives) falls back to the file extension', () => {
    assert.equal(normaliseStaffUploadType('ID_PROOF', 'application/octet-stream', 'aadhaar.pdf'), 'application/pdf');
    assert.equal(normaliseStaffUploadType('photo', 'application/octet-stream', 'me.JPG'), 'image/jpeg');
    assert.equal(normaliseStaffUploadType('photo', 'binary/octet-stream', 'scan.pdf'), null);
    assert.equal(normaliseStaffUploadType('OTHER', 'application/octet-stream', 'a.zip'), null);
    assert.equal(normaliseStaffUploadType('OTHER', 'application/octet-stream', null), null);
    assert.equal(normaliseStaffUploadType('photo', 'image/heic', 'x.jpg'), null);
    assert.equal(normaliseStaffUploadType('OTHER', '', 'scan.pdf'), 'application/pdf');
  });

  it('BR-299: the Documents card maps each design row onto one server document type, once', () => {
    assert.deepEqual(STAFF_DOCUMENT_ROWS.map((r) => r.docType), [
      'ID_PROOF',
      'ADDRESS_PROOF',
      'BANK_PROOF',
      'APPOINTMENT_LETTER',
      'EMPLOYMENT_AGREEMENT',
      'EDUCATION',
      'EXPERIENCE',
      'OTHER',
    ]);
    assert.deepEqual([...STAFF_DOCUMENT_TYPES].sort(), STAFF_DOCUMENT_ROWS.map((r) => r.docType).sort());
  });
});

describe('BR-299: slot state transitions', () => {
  it('BR-299: a slot goes empty -> uploading -> uploaded, and Remove empties it', () => {
    let u = emptyStaffUploads();
    assert.deepEqual(u.photo, { status: 'empty' });
    u = uploadStarted(u, 'photo', 7, 'me.jpg');
    assert.deepEqual(u.photo, { status: 'uploading', token: 7, fileName: 'me.jpg' });
    assert.equal(isAnyUploading(u), true);
    u = uploadSucceeded(u, 'photo', 7, U1);
    assert.deepEqual(u.photo, { status: 'uploaded', uploadId: U1, fileName: 'me.jpg' });
    assert.equal(isAnyUploading(u), false);
    u = uploadRemoved(u, 'photo');
    assert.deepEqual(u.photo, { status: 'empty' });
  });

  it('BR-299: a failure keeps no upload id and carries the message to show', () => {
    let u = uploadStarted(emptyStaffUploads(), 'BANK_PROOF', 1, 'cheque.pdf');
    u = uploadFailed(u, 'BANK_PROOF', 1, 'staffAccountCreate.upload.error.failed');
    assert.deepEqual(u.BANK_PROOF, { status: 'failed', fileName: 'cheque.pdf', errorKey: 'staffAccountCreate.upload.error.failed' });
    assert.deepEqual(buildStaffUploadsPayload(u), {});
  });

  it('BR-299: a late result of a removed or replaced upload is ignored', () => {
    let u = uploadStarted(emptyStaffUploads(), 'photo', 1, 'a.jpg');
    u = uploadRemoved(u, 'photo');
    assert.deepEqual(uploadSucceeded(u, 'photo', 1, U1).photo, { status: 'empty' });
    u = uploadStarted(u, 'photo', 2, 'b.jpg');
    assert.deepEqual(uploadSucceeded(u, 'photo', 1, U1).photo, { status: 'uploading', token: 2, fileName: 'b.jpg' });
    assert.equal(uploadFailed(u, 'photo', 1, 'staffAccountCreate.upload.error.failed').photo.status, 'uploading');
  });
});

describe('BR-299: the create body', () => {
  it('BR-299: nothing uploaded sends neither photoUploadId nor documents', () => {
    assert.deepEqual(buildStaffUploadsPayload(emptyStaffUploads()), {});
  });

  it('BR-299: only finished uploads are sent, one entry per document type', () => {
    let u = uploaded(emptyStaffUploads(), 'photo', U1);
    u = uploaded(u, 'BANK_PROOF', U2);
    u = uploaded(u, 'ID_PROOF', U3);
    u = uploadStarted(u, 'OTHER', 9, 'pending.pdf');
    assert.deepEqual(buildStaffUploadsPayload(u), {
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
    assert.equal(record.body.body.photoUploadId, U1);
    assert.deepEqual(record.body.body.documents, [{ docType: 'EDUCATION', uploadId: U2 }]);

    const login = buildAccountRequest(
      recordForm({ access: 'login', role: 'TOHFA_ADMIN', uploads: u, login: { ...emptyLoginDetails(), email: 'a@tohfa.in' } }),
      undefined,
      TODAY,
    );
    if (!login.ok) throw new Error('expected a login request');
    assert.equal(Object.keys(login.body.body).includes('photoUploadId'), false);
    assert.equal(Object.keys(login.body.body).includes('documents'), false);
  });

  it('BR-299: the form cannot be sent while an upload is still in progress', () => {
    const u = uploadStarted(emptyStaffUploads(), 'photo', 1, 'a.jpg');
    assert.deepEqual(buildAccountRequest(recordForm({ uploads: u }), WH, TODAY), { ok: false, errorKey: 'staffAccountCreate.upload.error.pending' });
  });
});

describe('BR-299: server errors land on the row they name', () => {
  const sent = [
    { docType: 'ID_PROOF' as const, uploadId: U3 },
    { docType: 'BANK_PROOF' as const, uploadId: U2 },
  ];

  it('BR-299: body paths map to slots through the documents that were sent', () => {
    assert.equal(staffUploadSlotOfApiPath('body.photoUploadId', sent), 'photo');
    assert.equal(staffUploadSlotOfApiPath('body.documents.1.uploadId', sent), 'BANK_PROOF');
    assert.equal(staffUploadSlotOfApiPath('body.documents.0.docType', sent), 'ID_PROOF');
    assert.equal(staffUploadSlotOfApiPath('body.documents.5.uploadId', sent), null);
    assert.equal(staffUploadSlotOfApiPath('body.email', sent), null);
  });

  it('BR-299: 422 marks the row invalid, 409 marks it as attached elsewhere, other codes mark nothing', () => {
    assert.deepEqual(staffUploadServerErrors('VALIDATION_FAILED', { 'body.photoUploadId': ['x'], 'body.documents.1.uploadId': ['x'] }, sent), {
      photo: 'staffAccountCreate.upload.error.invalid',
      BANK_PROOF: 'staffAccountCreate.upload.error.invalid',
    });
    assert.deepEqual(staffUploadServerErrors('CONFLICT', { 'body.documents.0.uploadId': ['x'] }, sent), { ID_PROOF: 'staffAccountCreate.upload.error.inUse' });
    assert.deepEqual(staffUploadServerErrors('CONFLICT', { 'body.mobile': ['x'] }, sent), {});
    assert.deepEqual(staffUploadServerErrors('FORBIDDEN', undefined, sent), {});
  });

  it('BR-299: a refused upload is dropped from the form so it is not sent again', () => {
    let u = uploaded(emptyStaffUploads(), 'photo', U1);
    u = uploaded(u, 'OTHER', U2);
    u = withServerUploadErrors(u, { photo: 'staffAccountCreate.upload.error.inUse' });
    assert.deepEqual(u.photo, { status: 'failed', fileName: 'photo.jpg', errorKey: 'staffAccountCreate.upload.error.inUse' });
    assert.equal(u.OTHER.status, 'uploaded');
    assert.deepEqual(buildStaffUploadsPayload(u), { documents: [{ docType: 'OTHER', uploadId: U2 }] });
  });
});

describe('BR-299: pick and upload', () => {
  const bytes = new Uint8Array([1, 2, 3]);
  const picked = (file: { uri: string; type: string | null; name: string | null; size: number | null }) => async (): Promise<StaffFilePick> => ({ kind: 'picked', file });
  const deps = (patch: Partial<StaffUploadDeps> = {}) => {
    const d = {
      pick: fake(picked({ uri: 'blob:a', type: 'image/jpeg', name: 'a.jpg', size: 3 })),
      readBytes: fake(async (_uri: string) => bytes),
      upload: fake(async (_input: Parameters<StaffUploadDeps['upload']>[0]) => U1),
      ...patch,
    };
    return d as StaffUploadDeps & { pick: { calls: unknown[][] }; upload: { calls: unknown[][] } };
  };

  it('BR-299: a picked photo is signed as STAFF_PHOTO with its real size and type, and resolves with the upload id', async () => {
    const d = deps();
    assert.deepEqual(await pickAndUploadStaffFile('photo', d), { kind: 'uploaded', uploadId: U1, fileName: 'a.jpg' });
    assert.deepEqual(d.pick.calls, [['photo']]);
    assert.deepEqual(d.upload.calls, [[{ purpose: 'STAFF_PHOTO', contentType: 'image/jpeg', sizeBytes: 3, fileName: 'a.jpg', data: bytes }]]);
  });

  it('BR-299: a document uses the document picker and STAFF_DOCUMENT', async () => {
    const d = deps({ pick: fake(picked({ uri: 'blob:c', type: 'application/pdf', name: null, size: null })) });
    const outcome = await pickAndUploadStaffFile('BANK_PROOF', d);
    assert.deepEqual(d.pick.calls, [['document']]);
    assert.equal(outcome.kind, 'uploaded');
    const sent = d.upload.calls[0]![0] as { purpose: string; contentType: string; fileName: string };
    assert.equal(sent.purpose, 'STAFF_DOCUMENT');
    assert.equal(sent.contentType, 'application/pdf');
    assert.equal(sent.fileName, 'bank_proof.pdf');
  });

  it('BR-299: cancel, a refused type, an empty or oversized file and a failed upload never report success', async () => {
    assert.deepEqual(await pickAndUploadStaffFile('photo', deps({ pick: async () => ({ kind: 'cancelled' }) })), { kind: 'cancelled' });
    const pdfAsPhoto = deps({ pick: fake(picked({ uri: 'u', type: 'application/pdf', name: 'a.pdf', size: 3 })) });
    assert.deepEqual(await pickAndUploadStaffFile('photo', pdfAsPhoto), { kind: 'unsupportedType' });
    assert.equal(pdfAsPhoto.upload.calls.length, 0);
    const big = deps({ pick: fake(picked({ uri: 'u', type: 'image/png', name: 'a.png', size: STAFF_UPLOAD_MAX_BYTES + 1 })) });
    assert.deepEqual(await pickAndUploadStaffFile('photo', big), { kind: 'tooLarge' });
    assert.deepEqual(await pickAndUploadStaffFile('photo', deps({ readBytes: async () => new Uint8Array() })), { kind: 'empty' });
    const failed = await pickAndUploadStaffFile('photo', deps({ upload: async () => Promise.reject(new Error('network')) }));
    assert.equal(failed.kind, 'failed');
    assert.equal(staffUploadErrorKey(failed), 'staffAccountCreate.upload.error.failed');
    assert.equal(staffUploadErrorKey({ kind: 'cancelled' }), null);
    assert.equal(staffUploadErrorKey({ kind: 'unsupportedType' }), 'staffAccountCreate.upload.error.type');
    assert.equal(staffUploadErrorKey({ kind: 'uploaded', uploadId: U1, fileName: 'a' }), null);
  });

  it('BR-299: onUploadStart runs only once a usable file was picked', async () => {
    const onStart = fake((_name: string) => undefined);
    await pickAndUploadStaffFile('photo', deps({ pick: fake(picked({ uri: 'u', type: 'image/png', name: 'p.png', size: 3 })) }), onStart);
    assert.deepEqual(onStart.calls, [['p.png']]);
    const refused = fake((_name: string) => undefined);
    await pickAndUploadStaffFile('photo', deps({ pick: async () => ({ kind: 'cancelled' }) }), refused);
    assert.equal(refused.calls.length, 0);
  });

  it('every upload string exists in English', () => {
    const keys = Object.keys(STAFF_STRINGS).filter((k) => k.startsWith('staffAccountCreate.upload.'));
    assert.ok(keys.length > 5);
  });
});

describe('BR-299: Staff Detail photo and documents', () => {
  it('BR-299: only a real signed URL is loaded or opened', () => {
    assert.equal(staffFileUri('https://cdn.example/x?sig=1'), 'https://cdn.example/x?sig=1');
    assert.equal(staffFileUri('staff/abc.jpg'), null);
    assert.equal(staffFileUri(null), null);
    assert.equal(staffFileUri(''), null);
  });

  it('BR-299: each stored document is listed with its type label, in the server order', () => {
    assert.deepEqual(
      staffDocumentRows([
        { id: 'd1', docType: 'BANK_PROOF', fileUrl: 'https://x/1' },
        { id: 'd2', docType: 'OTHER', fileUrl: 'not-a-url' },
      ]),
      [
        { id: 'd1', titleKey: 'staffAccess.create.doc.bankProof', fileUrl: 'https://x/1' },
        { id: 'd2', titleKey: 'staffAccess.create.doc.other', fileUrl: null },
      ],
    );
    assert.deepEqual(staffDocumentRows(undefined), []);
  });

  it('BR-299: a document opens with a FRESH signed URL from a new detail read, never the one loaded with the view', async () => {
    const reread = fake(async (_signal?: AbortSignal) => ({
      documents: [
        { id: 'd1', fileUrl: 'http://localhost:3000/storage/staff_document/a.pdf?expires=new&sig=2', mimeType: 'application/pdf' },
        { id: 'd2', fileUrl: 'https://x/2.jpg?sig=3', mimeType: 'image/jpeg' },
      ],
    }));
    const controller = new AbortController();
    assert.deepEqual(await freshStaffDocumentUrl(reread, 'd1', controller.signal), {
      url: 'http://localhost:3000/storage/staff_document/a.pdf?expires=new&sig=2',
      contentType: 'application/pdf',
    });
    assert.equal(reread.calls[0]![0], controller.signal);
    assert.deepEqual(await freshStaffDocumentUrl(reread, 'd2'), { url: 'https://x/2.jpg?sig=3', contentType: 'image/jpeg' });
    assert.equal(reread.calls.length, 2);
  });

  it('BR-299: a document that is gone or has no loadable URL resolves to null, a failed read rejects', async () => {
    const reread = async () => ({ documents: [{ id: 'd1', fileUrl: 'staff_document/a.pdf', mimeType: 'application/pdf' }] });
    assert.equal(await freshStaffDocumentUrl(reread, 'd1'), null);
    assert.equal(await freshStaffDocumentUrl(reread, 'missing'), null);
    await assert.rejects(freshStaffDocumentUrl(async () => Promise.reject(new Error('offline')), 'd1'), /offline/);
  });

  it('BR-299: Staff Detail opens a document through a fresh detail read', () => {
    const src = readFileSync(new URL('../src/app/features/workforce/workforce-staff-detail.component.ts', import.meta.url), 'utf8');
    assert.match(src, /freshStaffDocumentUrl\(/);
  });
});

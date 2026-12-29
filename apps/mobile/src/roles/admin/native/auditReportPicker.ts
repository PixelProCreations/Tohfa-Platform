/**
 * The document picker behind "Add External Audit" (inspection step 11): the
 * admin role's own file picker, for one PDF or image.
 */
import type { StaffFilePick } from '../screens/warehouse/staff-attendance/staffUploads';
import { staffUploadDeps } from './staffFilePicker';

export type AuditReportPick = StaffFilePick;

export function pickAuditReport(): Promise<AuditReportPick> {
  return staffUploadDeps.pick('document');
}

export function readReportBytes(uri: string): Promise<Uint8Array> {
  return staffUploadDeps.readBytes(uri);
}

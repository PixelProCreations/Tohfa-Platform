/**
 * Pure decisions for the Tips of the Day screens. No React, so the app's
 * plain-Node vitest covers it (tests/dailyTipsLogic.test.ts).
 *
 * The picture is a single image, so the form reuses the crop image's
 * single-image state (useCropImage) with its own uploader; its save value
 * already has the PATCH semantics the contract gives `imageUploadId`
 * (omitted = unchanged, null = remove, id = set).
 */
import { ApiError } from '../../../../shell/api/client';
import type { CreateDailyTipBody, DailyTipAdminDto, UpdateDailyTipBody } from '../../api/dailyTips';
import { uploadPickedImageAs, type PickedCropImage, type UploadCropImageOutcome } from '../produce/cropImageUpload';

/** The permission behind every /admin/daily-tips call (docs/rbac.json). */
export const DAILY_TIPS_MANAGE = 'daily_tips.manage';

/** Fails closed: no `can` means nothing is fetched and the screens say so. */
export function canManageDailyTips(can: ((code: string) => boolean) | undefined): boolean {
  return can === undefined ? false : can(DAILY_TIPS_MANAGE);
}

/** Signs and PUTs one picked picture as DAILY_TIP_IMAGE. Never throws: a failure comes back classified. */
export function uploadDailyTipImage(file: PickedCropImage, onProgress?: (pct: number) => void): Promise<UploadCropImageOutcome> {
  return uploadPickedImageAs('DAILY_TIP_IMAGE', file, onProgress);
}

/** True when the server refused the picture's upload id (422 on `body.imageUploadId`), so the screen can say "upload it again". */
export function isDailyTipImageUploadIdRejected(err: unknown): boolean {
  return err instanceof ApiError && err.is('VALIDATION_FAILED') && 'imageUploadId' in err.fieldErrors;
}

export interface DailyTipFormValues {
  title: string;
  body: string;
  titleTa: string;
  bodyTa: string;
  isActive: boolean;
}

export type DailyTipFormErrors = Partial<Record<'title' | 'body', 'required'>>;

export function emptyDailyTipForm(): DailyTipFormValues {
  return { title: '', body: '', titleTa: '', bodyTa: '', isActive: true };
}

export function formValuesOf(tip: DailyTipAdminDto): DailyTipFormValues {
  return { title: tip.title, body: tip.body, titleTa: tip.titleTa ?? '', bodyTa: tip.bodyTa ?? '', isActive: tip.isActive };
}

/** English title and body are required; the Tamil pair is optional. */
export function validateDailyTipForm(values: DailyTipFormValues): DailyTipFormErrors {
  const errors: DailyTipFormErrors = {};
  if (values.title.trim() === '') errors.title = 'required';
  if (values.body.trim() === '') errors.body = 'required';
  return errors;
}

/** `imageUploadId` is the picture control's saveField(): undefined / uuid on create. */
export function buildCreateDailyTipBody(values: DailyTipFormValues, imageUploadId: string | null | undefined): CreateDailyTipBody {
  const body: CreateDailyTipBody = { title: values.title.trim(), body: values.body.trim(), isActive: values.isActive };
  if (values.titleTa.trim() !== '') body.titleTa = values.titleTa.trim();
  if (values.bodyTa.trim() !== '') body.bodyTa = values.bodyTa.trim();
  if (typeof imageUploadId === 'string') body.imageUploadId = imageUploadId;
  return body;
}

/**
 * Only what changed. A Tamil field emptied by the admin is sent as null (clears
 * it); `imageUploadId` is the picture control's saveField(): omitted = keep,
 * null = remove, uuid = replace.
 */
export function buildUpdateDailyTipBody(
  values: DailyTipFormValues,
  initial: DailyTipFormValues,
  imageUploadId: string | null | undefined,
): UpdateDailyTipBody {
  const body: UpdateDailyTipBody = {};
  if (values.title.trim() !== initial.title.trim()) body.title = values.title.trim();
  if (values.body.trim() !== initial.body.trim()) body.body = values.body.trim();
  if (values.titleTa.trim() !== initial.titleTa.trim()) body.titleTa = values.titleTa.trim() === '' ? null : values.titleTa.trim();
  if (values.bodyTa.trim() !== initial.bodyTa.trim()) body.bodyTa = values.bodyTa.trim() === '' ? null : values.bodyTa.trim();
  if (values.isActive !== initial.isActive) body.isActive = values.isActive;
  if (imageUploadId !== undefined) body.imageUploadId = imageUploadId;
  return body;
}

export function isEmptyUpdate(body: UpdateDailyTipBody): boolean {
  return Object.keys(body).length === 0;
}

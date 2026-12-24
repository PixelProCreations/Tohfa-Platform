import { describe, expect, it } from 'vitest';
import {
  buildCreateDailyTipBody,
  buildUpdateDailyTipBody,
  canManageDailyTips,
  emptyDailyTipForm,
  formValuesOf,
  isEmptyUpdate,
  validateDailyTipForm,
} from '../screens/community/dailyTipsLogic';
import type { DailyTipAdminDto } from '../api/dailyTips';
import { SUPER_ADMIN_PERMISSIONS } from '../permissions/superAdminGrants';

const tip: DailyTipAdminDto = {
  id: 't1',
  title: 'Mulch',
  body: 'Mulch keeps soil cool',
  titleTa: null,
  bodyTa: null,
  imageUrl: 'https://x/y.jpg',
  imageUploadId: 'u1',
  isActive: true,
  sortOrder: 0,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

describe('daily tips logic', () => {
  it('fails closed without can and gates on daily_tips.manage', () => {
    expect(canManageDailyTips(undefined)).toBe(false);
    expect(canManageDailyTips((c) => c === 'daily_tips.manage')).toBe(true);
    expect(canManageDailyTips(() => false)).toBe(false);
    expect(SUPER_ADMIN_PERMISSIONS).toContain('daily_tips.manage');
  });

  it('requires English title and body', () => {
    expect(validateDailyTipForm(emptyDailyTipForm())).toEqual({ title: 'required', body: 'required' });
    expect(validateDailyTipForm({ ...emptyDailyTipForm(), title: ' a ', body: 'b' })).toEqual({});
  });

  it('create omits empty Tamil and image', () => {
    const body = buildCreateDailyTipBody({ ...emptyDailyTipForm(), title: ' T ', body: 'B' }, undefined);
    expect(body).toEqual({ title: 'T', body: 'B', isActive: true });
    expect(buildCreateDailyTipBody({ ...emptyDailyTipForm(), title: 'T', body: 'B', titleTa: 'த' }, 'u9')).toEqual({
      title: 'T', body: 'B', isActive: true, titleTa: 'த', imageUploadId: 'u9',
    });
  });

  it('update sends only changes; null removes picture; cleared Tamil is null', () => {
    const initial = formValuesOf({ ...tip, titleTa: 'த' });
    expect(isEmptyUpdate(buildUpdateDailyTipBody(initial, initial, undefined))).toBe(true);
    expect(buildUpdateDailyTipBody({ ...initial, titleTa: '', isActive: false }, initial, null)).toEqual({
      titleTa: null, isActive: false, imageUploadId: null,
    });
    expect(buildUpdateDailyTipBody(initial, initial, 'u2')).toEqual({ imageUploadId: 'u2' });
  });
});

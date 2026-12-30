/**
 * Live data for the Tips of the Day screens. Thin wrappers over ./hooks.ts;
 * requests and types live in ./dailyTips.ts, keys in ./queryKeys.ts. No
 * decisions here (hooks cannot be rendered in this app's plain-Node vitest).
 */
import { adminKeys } from './queryKeys';
import { useAdminMutation, useAdminQuery, type AdminQueryOptions } from './hooks';
import {
  DAILY_TIPS_MODULE,
  createDailyTip,
  dailyTipKeys,
  deleteDailyTip,
  listDailyTips,
  updateDailyTip,
  type CreateDailyTipBody,
  type UpdateDailyTipBody,
} from './dailyTips';

const INVALIDATES = [adminKeys.module(DAILY_TIPS_MODULE)] as const;

export function useDailyTips(options: AdminQueryOptions = {}) {
  return useAdminQuery(dailyTipKeys.list(), (signal) => listDailyTips(signal), options);
}

export function useCreateDailyTip() {
  return useAdminMutation({ mutationFn: (body: CreateDailyTipBody) => createDailyTip(body), invalidates: INVALIDATES });
}

export function useUpdateDailyTip() {
  return useAdminMutation({
    mutationFn: (vars: { id: string; body: UpdateDailyTipBody }) => updateDailyTip(vars.id, vars.body),
    invalidates: INVALIDATES,
  });
}

export function useDeleteDailyTip() {
  return useAdminMutation({ mutationFn: (id: string) => deleteDailyTip(id), invalidates: INVALIDATES });
}

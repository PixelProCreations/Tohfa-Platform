/**
 * Live data of the 12-step inspection (BR-336). Its key sits under the audits
 * prefix, which every audit write invalidates, so a saved step, a score or a
 * newly scheduled audit refreshes the overview.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  getAuditInspection,
  saveInspectionStep,
  type AuditInspectionDto,
  type InspectionStepSaveBody,
} from '../../../api/auditInspection';
import { useAdminQuery } from '../../../api/hooks';
import { adminKeys } from '../../../api/queryKeys';
import { AUDITS_MODULE } from '../useAuditsData';

function inspectionKey(auditId: string) {
  return adminKeys.scoped(AUDITS_MODULE, undefined, { resource: 'inspection', auditId });
}

export function useAuditInspection(auditId: string, options: { enabled?: boolean } = {}) {
  return useAdminQuery(inspectionKey(auditId), (signal) => getAuditInspection(auditId, signal), options);
}

/**
 * The stored step replaces its cached copy at once, so reopening the section
 * before the refetch lands does not start from the old version and meet a
 * conflict with the caller's own save.
 */
export function useSaveInspectionStep(auditId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ step, body }: { step: number; body: InspectionStepSaveBody }) => saveInspectionStep(auditId, step, body),
    onSuccess: (saved) => {
      queryClient.setQueryData<AuditInspectionDto>(inspectionKey(auditId), (old) =>
        old === undefined
          ? old
          : {
              ...old,
              steps: old.steps.map((s) => (s.step === saved.step.step ? saved.step : s)),
              unfinishedSteps: saved.unfinishedSteps,
            },
      );
      void queryClient.invalidateQueries({ queryKey: adminKeys.module(AUDITS_MODULE) });
    },
  });
}

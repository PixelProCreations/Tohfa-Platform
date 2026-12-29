/**
 * One of the 12 inspection sections (BR-336). Loads the audit and its steps,
 * then hands over to the form; the form keeps what it opened with, so a
 * refetch never overwrites what is being typed.
 */
import React, { useState } from 'react';
import { EXTERNAL_AUDIT_STEP, RATING_STEP, type AuditInspectionDto } from '../../../api/auditInspection';
import type { AuditDetailDto } from '../../../api/audits';
import { adminErrorKey } from '../../../api/errors';
import { ApiError } from '../../../../../shell/api/client';
import { AdminConfirmDialog } from '../../../components/AdminConfirmDialog';
import { t } from '../../../i18n';
import type { Can } from '../../../permissions/can';
import { formatAdminDay, formatAdminTime } from '../../../utils/datetime';
import { useFlowBack } from '../../warehouse/useFlowBack';
import { AdminErrorState, AdminLoadingState } from '../../warehouse/shared/AsyncStates';
import { useAuditDetail } from '../useAuditsData';
import { ExternalReportUpload, type UploadedReport } from './ExternalReportUpload';
import { FarmerRatingScreen } from './FarmerRatingScreen';
import { FindingsSection } from './FindingsSection';
import { canConductAudit, initialStepData, sameData, stepSaveData, type Row } from './inspectionForm';
import { useLeaveGuard } from './LeaveGuard';
import { ScheduleNextAudit } from './ScheduleNextAudit';
import { readOnlyReason, SectionShell } from './SectionShell';
import { StepBody } from './StepBody';
import { useAuditInspection, useSaveInspectionStep } from './useInspection';

const UPCOMING_AUDIT_STEP = 10;
const FINDINGS_STEP = 8;

export interface InspectionSectionScreenProps {
  auditId: string;
  step: number;
  can?: Can | undefined;
  onBack: () => void;
}

export function InspectionSectionScreen({ auditId, step, can, onBack }: InspectionSectionScreenProps) {
  const detail = useAuditDetail(auditId);
  const inspection = useAuditInspection(auditId);
  const [reloads, setReloads] = useState(0);
  const audit = detail.data;
  const data = inspection.data;
  if (audit === undefined || data === undefined) {
    const error = detail.error ?? inspection.error;
    return (
      <Waiting step={step} audit={audit} onBack={onBack}>
        {error !== null ? (
          <AdminErrorState
            error={error}
            onRetry={() => {
              void detail.refetch();
              void inspection.refetch();
            }}
          />
        ) : (
          <AdminLoadingState />
        )}
      </Waiting>
    );
  }
  const readOnly = readOnlyReason(audit.status, canConductAudit(can));
  if (step === RATING_STEP) {
    return <FarmerRatingScreen audit={audit} provisionalTier={data.provisionalTier} readOnly={readOnly} onBack={onBack} />;
  }
  return (
    <StepForm
      key={reloads}
      step={step}
      audit={audit}
      inspection={data}
      can={can}
      readOnly={readOnly}
      onBack={onBack}
      onReload={async () => {
        const fresh = await inspection.refetch();
        if (fresh.data !== undefined && fresh.error === null) setReloads((n) => n + 1);
      }}
    />
  );
}

function Waiting({ step, audit, onBack, children }: { step: number; audit: AuditDetailDto | undefined; onBack: () => void; children: React.ReactNode }) {
  useFlowBack(() => {
    onBack();
    return true;
  });
  return (
    <SectionShell step={step} audit={audit} onBack={onBack}>
      {children}
    </SectionShell>
  );
}

function StepForm({ step, audit, inspection, can, readOnly, onBack, onReload }: {
  step: number;
  audit: AuditDetailDto;
  inspection: AuditInspectionDto;
  can: Can | undefined;
  readOnly: string | null;
  onBack: () => void;
  onReload: () => Promise<void>;
}) {
  const stored = inspection.steps[step - 1]!;
  const [base] = useState(() => ({ version: stored.version, data: initialStepData(stored, inspection.context) }));
  const [data, setData] = useState<Row>(base.data);
  const [report, setReport] = useState<UploadedReport | null>(null);
  const [nextAudit, setNextAudit] = useState<AuditDetailDto | null>(null);
  const [findingOpen, setFindingOpen] = useState(false);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [conflictBy, setConflictBy] = useState<string | null>(null);
  const save = useSaveInspectionStep(audit.id);

  const dirty = !sameData(base.data, data) || report !== null || findingOpen;
  const guard = useLeaveGuard(readOnly === null && dirty && savedMessage === null, onBack);
  const editable = readOnly === null;

  const onSave = () => {
    setError(null);
    save.mutate(
      {
        step,
        body: {
          expectedVersion: base.version,
          data: stepSaveData(step, data),
          ...(report !== null ? { reportStorageKey: report.storageKey } : {}),
        },
      },
      {
        onSuccess: (result) => {
          const count = result.step.missingFields.length;
          setSavedMessage(count === 0 ? t('auditFlow.saved.body', { step }) : t('auditFlow.saved.bodyMissing', { step, count }));
        },
        onError: (err: unknown) => {
          if (err instanceof ApiError && err.problem.code === 'CONFLICT') {
            const by = err.problem.meta?.['savedByName'];
            setConflictBy(typeof by === 'string' ? by : t('auditFlow.conflict.someone'));
          } else if (err instanceof ApiError && err.problem.code === 'VALIDATION_FAILED') {
            setError(t('auditFlow.invalid'));
          } else {
            setError(t(adminErrorKey(err)));
          }
        },
      },
    );
  };

  const upcoming = inspection.context.upcomingAudits;
  // The audit just scheduled here is offered before the refetch brings it back.
  const shown: AuditInspectionDto =
    nextAudit === null || upcoming.some((a) => a.id === nextAudit.id)
      ? inspection
      : {
          ...inspection,
          context: {
            ...inspection.context,
            upcomingAudits: [...upcoming, { id: nextAudit.id, scheduledFor: nextAudit.scheduledFor, auditType: nextAudit.auditType }],
          },
        };

  const extra =
    step === FINDINGS_STEP ? (
      <FindingsSection audit={audit} canLog={can?.('audit.findings.log') === true} onEditingChange={setFindingOpen} />
    ) : step === UPCOMING_AUDIT_STEP && editable && can?.('audit.schedule') === true ? (
      <ScheduleNextAudit
        audit={audit}
        onCreated={(created) => {
          setNextAudit(created);
          setData((d) => ({ ...d, upcomingAuditId: created.id }));
        }}
      />
    ) : step === EXTERNAL_AUDIT_STEP ? (
      <ExternalReportUpload attached={audit.reportUpload !== null} uploaded={report} onUploaded={editable ? setReport : undefined} />
    ) : null;

  return (
    <SectionShell
      step={step}
      audit={audit}
      onBack={guard.requestLeave}
      readOnly={readOnly}
      footnote={
        stored.savedAt !== null && stored.savedByName !== null
          ? t('auditFlow.lastSaved', { name: stored.savedByName, when: `${formatAdminDay(stored.savedAt)}, ${formatAdminTime(stored.savedAt)}` })
          : null
      }
      error={error}
      save={
        editable
          ? { label: t(save.isPending ? 'auditFlow.saving' : 'auditFlow.save'), onPress: onSave, disabled: save.isPending || findingOpen }
          : undefined
      }
      savedMessage={savedMessage}
      onSavedClose={onBack}
      dialog={
        conflictBy !== null ? (
          <AdminConfirmDialog
            visible
            variant="info"
            title={t('auditFlow.conflict.title')}
            message={t('auditFlow.conflict.body', { name: conflictBy })}
            confirmLabel={t('auditFlow.conflict.reload')}
            cancelLabel={t('auditFlow.conflict.keep')}
            onConfirm={() => void onReload()}
            onCancel={() => setConflictBy(null)}
          />
        ) : (
          guard.dialog
        )
      }
    >
      <StepBody step={step} audit={audit} inspection={shown} can={can} data={data} onChange={editable ? setData : undefined} extra={extra} />
    </SectionShell>
  );
}

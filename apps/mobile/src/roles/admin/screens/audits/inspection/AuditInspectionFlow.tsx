/**
 * The inspection of one audit: the 12 sections, one section, or Review &
 * Submit. Holds only where the admin is; each screen reads its own data.
 */
import React, { useState } from 'react';
import type { Can } from '../../../permissions/can';
import { AuditInspectionOverviewScreen } from '../../dashboard/AuditInspectionOverviewScreen';
import { useFlowBack } from '../../warehouse/useFlowBack';
import { conductingCan } from './inspectionForm';
import { InspectionSectionScreen } from './InspectionSectionScreen';
import { ReviewSubmitScreen } from './ReviewSubmitScreen';

type View = { kind: 'overview' } | { kind: 'section'; step: number } | { kind: 'review' };

export function AuditInspectionFlow({ auditId, can, onBack }: { auditId: string; can?: Can | undefined; onBack: () => void }) {
  const [view, setView] = useState<View>({ kind: 'overview' });
  const toOverview = () => setView({ kind: 'overview' });
  useFlowBack(() => {
    // A section asks about unsaved changes first, so it answers back itself.
    if (view.kind !== 'overview') return false;
    onBack();
    return true;
  });

  switch (view.kind) {
    case 'section':
      return <InspectionSectionScreen key={view.step} auditId={auditId} step={view.step} can={can} onBack={toOverview} />;
    case 'review':
      return <ReviewSubmitScreen auditId={auditId} can={can} onBack={toOverview} />;
    case 'overview':
      return (
        <AuditInspectionOverviewScreen
          record={{ id: auditId }}
          completedSections={{}}
          can={conductingCan(can)}
          onSelectSection={(step) => setView({ kind: 'section', step })}
          onBack={onBack}
          onOpenReview={() => setView({ kind: 'review' })}
          onReviewSubmit={toOverview}
          onSaveDraft={onBack}
        />
      );
  }
}

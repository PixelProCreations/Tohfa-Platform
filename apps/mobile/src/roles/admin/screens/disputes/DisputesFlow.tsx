/**
 * Phase 4: the admin's farmer-disputes flow (BR-331), mounted by any admin
 * host whose user holds dispute.farmer.mediate (Farmer Admin Home and More,
 * the TOHFA Admin More menu). Same shape as ListingsFlow: the host passes
 * `can` and `onBack`; the flow owns its own small stack.
 *
 *   list -> filter
 *        -> detail -> timeline
 *                  -> decision (resolve / escalate / dismiss)
 *
 * Opened with `disputeId` (Home's dispute card) the stack starts on that
 * dispute, so back from it leaves the flow to wherever it was opened.
 *
 * Back, header arrow and Android alike: an open sheet or dialog closes first
 * (the screen claims it through `backRef`), then one screen pops, then the
 * flow calls `onBack`. The listener always answers true so the host's own
 * handler never also runs for the same press.
 *
 * The flow hosts the one TohfaToast so a toast survives the screen it came
 * from closing.
 */
import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { TohfaToast, type ToastData } from '../../components/TohfaToast';
import type { Can } from '../../permissions/can';
import { useFlowBack } from '../warehouse/useFlowBack';
import { FarmerDisputeDetailScreen } from './FarmerDisputeDetailScreen';
import { FarmerDisputeResolutionScreen } from './FarmerDisputeResolutionScreen';
import { FarmerDisputesFilterScreen } from './FarmerDisputesFilterScreen';
import { FarmerDisputesMediationScreen } from './FarmerDisputesMediationScreen';
import { FarmerDisputeTimelineScreen } from './FarmerDisputeTimelineScreen';
import type { DecisionAction } from './disputesLabels';
import { disputeAccess, EMPTY_FILTERS, type DisputeFilters } from './disputesLogic';
import { styles } from './disputesStyles';

export interface DisputesFlowProps {
  can: Can;
  /** Leaves the flow (back from its first screen). */
  onBack: () => void;
  /** Open straight on this dispute (Home's dispute card). */
  disputeId?: string | undefined;
  /** The list header's bell. */
  onOpenNotifications?: (() => void) | undefined;
}

type Entry =
  | { kind: 'list' }
  | { kind: 'filter' }
  | { kind: 'detail'; id: string }
  | { kind: 'timeline'; id: string }
  | { kind: 'decision'; id: string; action: DecisionAction };

function firstEntry(disputeId: string | undefined): Entry {
  return disputeId !== undefined && disputeId !== '' ? { kind: 'detail', id: disputeId } : { kind: 'list' };
}

export function DisputesFlow({ can, onBack, disputeId, onOpenNotifications }: DisputesFlowProps) {
  const access = disputeAccess(can);
  const [stack, setStack] = useState<Entry[]>(() => [firstEntry(disputeId)]);
  const [filters, setFilters] = useState<DisputeFilters>(EMPTY_FILTERS);
  const [toast, setToast] = useState<ToastData | null>(null);
  const backRef = useRef<(() => boolean) | null>(null);

  const push = (entry: Entry) => {
    backRef.current = null;
    setStack((s) => [...s, entry]);
  };
  const pop = () => {
    backRef.current = null;
    if (stack.length <= 1) {
      onBack();
      return;
    }
    setStack((s) => s.slice(0, -1));
  };

  useFlowBack(() => {
    if (backRef.current?.() === true) return true;
    pop();
    return true;
  });

  const top = stack[stack.length - 1] ?? firstEntry(disputeId);
  const openedOnDispute = stack[0]?.kind === 'detail';

  let screen: React.ReactNode;
  switch (top.kind) {
    case 'list':
      screen = (
        <FarmerDisputesMediationScreen
          access={access}
          filters={filters}
          onFiltersChange={setFilters}
          onOpenFilters={() => push({ kind: 'filter' })}
          onOpenNotifications={onOpenNotifications}
          onOpenDispute={(id) => push({ kind: 'detail', id })}
          onBack={pop}
        />
      );
      break;
    case 'filter':
      screen = (
        <FarmerDisputesFilterScreen
          initial={filters}
          onApply={(next) => {
            setFilters(next);
            pop();
          }}
          onBack={pop}
        />
      );
      break;
    case 'detail':
      screen = (
        <FarmerDisputeDetailScreen
          key={top.id}
          disputeId={top.id}
          access={access}
          backRef={backRef}
          showToast={setToast}
          onViewTimeline={() => push({ kind: 'timeline', id: top.id })}
          onDecide={(action) => push({ kind: 'decision', id: top.id, action })}
          onBack={pop}
        />
      );
      break;
    case 'timeline':
      screen = <FarmerDisputeTimelineScreen disputeId={top.id} access={access} onBack={pop} />;
      break;
    case 'decision':
      screen = (
        <FarmerDisputeResolutionScreen
          key={`${top.id}:${top.action}`}
          disputeId={top.id}
          action={top.action}
          access={access}
          backRef={backRef}
          doneTarget={openedOnDispute ? 'dispute' : 'list'}
          onDone={() => {
            backRef.current = null;
            setStack((s) => (openedOnDispute ? s.slice(0, 1) : [{ kind: 'list' }]));
          }}
          onBack={pop}
        />
      );
      break;
  }

  return (
    <View style={styles.root}>
      {screen}
      <TohfaToast toast={toast} onDismiss={() => setToast(null)} />
    </View>
  );
}

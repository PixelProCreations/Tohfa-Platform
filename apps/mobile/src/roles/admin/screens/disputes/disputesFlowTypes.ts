/**
 * The contract between DisputesFlow and the screens it stacks. The flow owns
 * the stack, the filters and the one toast host; each screen reads its own
 * data through api/disputesHooks.ts.
 *
 * Back: the flow registers the only hardware-back listener. A screen with a
 * sheet, dialog or a second stage open claims back through `backRef` (it sets
 * `backRef.current` to a function that closes what is open and returns true,
 * or returns false to let the flow pop the screen). The header arrow calls
 * `onBack`, which always pops one screen.
 */
import type { MutableRefObject } from 'react';
import type { ToastData } from '../../components/TohfaToast';
import type { DecisionAction } from './disputesLabels';
import type { DisputeAccess, DisputeFilters } from './disputesLogic';

export type BackClaim = MutableRefObject<(() => boolean) | null>;

export interface DisputesListScreenProps {
  access: DisputeAccess;
  filters: DisputeFilters;
  onFiltersChange: (filters: DisputeFilters) => void;
  onOpenFilters: () => void;
  onOpenDispute: (disputeId: string) => void;
  /** The header bell. */
  onOpenNotifications?: (() => void) | undefined;
  onBack: () => void;
}

export interface DisputesFilterScreenProps {
  initial: DisputeFilters;
  onApply: (filters: DisputeFilters) => void;
  onBack: () => void;
}

export interface DisputeDetailScreenProps {
  disputeId: string;
  access: DisputeAccess;
  backRef: BackClaim;
  showToast: (toast: ToastData) => void;
  onViewTimeline: () => void;
  onDecide: (action: DecisionAction) => void;
  onBack: () => void;
}

export interface DisputeTimelineScreenProps {
  disputeId: string;
  access: DisputeAccess;
  onBack: () => void;
}

export interface DisputeResolutionScreenProps {
  disputeId: string;
  action: DecisionAction;
  access: DisputeAccess;
  backRef: BackClaim;
  /** Where the success view's button leads: the list, or the dispute the flow was opened on. */
  doneTarget: 'list' | 'dispute';
  /** Leaves the success view (the flow goes to `doneTarget`). */
  onDone: () => void;
  onBack: () => void;
}

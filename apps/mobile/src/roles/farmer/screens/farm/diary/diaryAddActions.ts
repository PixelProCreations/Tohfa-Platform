/**
 * Which "add diary entry" control FarmDiaryScreen shows.
 *
 * On an empty day the screen used to show two add buttons at once: the
 * empty state's "+ Add entry for this day" in the middle, and the floating
 * "+ New entry" FAB in the corner. Now an empty day gets exactly one, pinned
 * full-width at the bottom where the thumb already is, and the FAB is hidden.
 *
 * Only a *ready* empty list counts as empty: while loading or after an error
 * no empty state is rendered, so the FAB stays as it always was. Kept pure
 * (no React) so it can be tested in plain Node.
 */
export interface DiaryAddActionsInput {
  listState: 'loading' | 'error' | 'ready';
  /** Entries left after the field/crop filters are applied. */
  visibleEntryCount: number;
  /** Whether the screen was given a new-entry navigation handler. */
  canAddEntry: boolean;
}

export interface DiaryAddActions {
  showFab: boolean;
  showBottomAddButton: boolean;
}

export function diaryAddActions({
  listState,
  visibleEntryCount,
  canAddEntry,
}: DiaryAddActionsInput): DiaryAddActions {
  const isEmptyDay = listState === 'ready' && visibleEntryCount === 0;
  if (isEmptyDay) {
    return { showFab: false, showBottomAddButton: canAddEntry };
  }
  return { showFab: true, showBottomAddButton: false };
}

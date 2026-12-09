/**
 * Farm Diary "add entry" affordances: which add-entry control the list screen
 * (screens/farm/diary/FarmDiaryScreen.tsx) shows for a given list state.
 *
 * When the selected day has no visible entries, the floating "+ New entry"
 * FAB is hidden and a single full-width "+ Add entry for this day" button is
 * pinned at the bottom of the screen instead, so the empty state never shows
 * two competing add buttons. When entries exist (or the list is still loading
 * / errored) the FAB behaves exactly as before.
 *
 * Plain Node, no React -- the decision is a pure helper so it can be tested
 * without a renderer (see this app's CLAUDE.md "Testing"). No BR-xx rule is
 * involved; this is presentation only.
 */
import { describe, expect, it } from 'vitest';
import { diaryAddActions } from '../screens/farm/diary/diaryAddActions';

describe('diaryAddActions', () => {
  it('hides the FAB and pins the bottom add button when the day has no entries', () => {
    expect(diaryAddActions({ listState: 'ready', visibleEntryCount: 0, canAddEntry: true })).toEqual({
      showFab: false,
      showBottomAddButton: true,
    });
  });

  it('keeps the FAB and no bottom button when entries exist', () => {
    expect(diaryAddActions({ listState: 'ready', visibleEntryCount: 3, canAddEntry: true })).toEqual({
      showFab: true,
      showBottomAddButton: false,
    });
  });

  it('keeps the FAB while the list is loading (no empty state is shown yet)', () => {
    expect(diaryAddActions({ listState: 'loading', visibleEntryCount: 0, canAddEntry: true })).toEqual({
      showFab: true,
      showBottomAddButton: false,
    });
  });

  it('keeps the FAB when the list failed to load (the error box is not an empty state)', () => {
    expect(diaryAddActions({ listState: 'error', visibleEntryCount: 0, canAddEntry: true })).toEqual({
      showFab: true,
      showBottomAddButton: false,
    });
  });

  it('shows no add control at all on an empty day when there is no add handler', () => {
    // The empty-state action was already omitted without a handler; hiding the
    // FAB too avoids a button that does nothing.
    expect(diaryAddActions({ listState: 'ready', visibleEntryCount: 0, canAddEntry: false })).toEqual({
      showFab: false,
      showBottomAddButton: false,
    });
  });
});

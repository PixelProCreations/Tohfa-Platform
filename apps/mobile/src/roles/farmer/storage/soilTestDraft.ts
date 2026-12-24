/**
 * The Upload New Soil Test form's draft, held while the farmer is on the Field
 * Context screen editing the farm's water sources.
 *
 * Why this exists: the farmer app's router (App.tsx's `useState<ScreenName>`
 * switcher) renders one screen at a time, so opening Field Context unmounts the
 * form and Back remounts a blank one. Before this, every reading, date, lime
 * status, the attached lab report and the chosen farm/zone were lost on that
 * round trip.
 *
 * Deliberately in memory only (module state, like the session flags in
 * registrationDraft.ts), not persisted: it only has to survive one hop to Field
 * Context and back, and `attachedDoc.uri` points at a cache copy that a cold
 * start may not keep. The form takes the draft on mount and clears it, so a
 * draft is used at most once and a later "new soil test" always opens blank.
 *
 * Water sources are NOT part of the draft: they belong to the farm and are
 * re-read from GET /farms on return, so what the farmer just saved shows.
 */
import type { AttachedDoc } from '../screens/farm/soil/uploadSoilTest/useSoilTestForm';

export interface SoilTestDraft {
  /** The route farm the form was opened with; a draft only restores into the same entry. */
  routeFarmId: string;
  testDate: string;
  nextDue: string;
  organicCarbon: string;
  ph: string;
  ec: string;
  tds: string;
  nitrogen: string;
  phosphorus: string;
  potassium: string;
  limeStatus: string;
  attachedDoc: AttachedDoc | null;
  selectedFarmId: string;
  plotId: string;
}

let draft: SoilTestDraft | null = null;

export function saveSoilTestDraft(next: SoilTestDraft): void {
  draft = { ...next, attachedDoc: next.attachedDoc ? { ...next.attachedDoc } : null };
}

/** The draft saved for this route farm, if any. Does not clear it (see clearSoilTestDraft). */
export function peekSoilTestDraft(routeFarmId: string): SoilTestDraft | null {
  return draft && draft.routeFarmId === routeFarmId ? draft : null;
}

export function clearSoilTestDraft(): void {
  draft = null;
}

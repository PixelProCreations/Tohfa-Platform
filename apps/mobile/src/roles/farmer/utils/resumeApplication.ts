/**
 * Where to send someone who already has a farmer application: back into the registration form
 * when it is still a draft, or to the status timeline once it has been submitted (BR-214g).
 *
 * Why this exists: a draft's STORED status is SUBMITTED (BR-214 §1), so neither `status` on
 * `GET /farmers/applications/{id}` nor (before BR-214g) the `/status` endpoint could tell a
 * half-filled form apart from a submitted one. OtpScreen used to route every no-account verify
 * that carried an `applicationId` to ApplicationStatus, which told a farmer mid-registration
 * "Application Submitted!" and left them no way back into the draft (BUG-10). `isDraft` on the
 * full draft is the signal; this is the one place that reads it for routing.
 */
import { getFarmerApplicationDraft, type FullDraftResponse } from '../api/registration';
import { useRegistrationDraftStore } from '../storage/registrationDraft';

const FIRST_STEP = 1;
const LAST_STEP = 5;

/**
 * The step to reopen: the first step the server has no saved data for. The server's
 * `currentStep` is the highest step SAVED (it does not advance past it), so resuming there would
 * put the farmer back on a step they already finished.
 */
export function resumeStepFor(draft: Pick<FullDraftResponse, 'currentStep' | 'completedSteps'>): number {
  const done = new Set(draft.completedSteps ?? []);
  for (let step = FIRST_STEP; step <= LAST_STEP; step += 1) {
    if (!done.has(step)) return step;
  }
  return LAST_STEP;
}

export type ExistingApplicationRoute =
  | { name: 'Register' }
  | { name: 'ApplicationStatus'; params: { applicationId: string } };

/**
 * Loads the application and decides the route. For a draft it also restores the server's saved
 * steps into the local draft store, so the Register screen opens on the right step with the data
 * the farmer already entered. Throws whatever `getFarmerApplicationDraft` throws; callers decide
 * how to show that.
 */
export async function routeForExistingApplication(applicationId: string): Promise<ExistingApplicationRoute> {
  const server = await getFarmerApplicationDraft(applicationId);
  if (!server.isDraft) {
    return { name: 'ApplicationStatus', params: { applicationId: server.id } };
  }
  useRegistrationDraftStore.getState().restoreFullDraft({
    applicationId: server.id,
    currentStep: resumeStepFor(server),
    step1Personal: server.step1Personal,
    step2FarmDetails: server.step2FarmDetails,
    step3Location: server.step3Location,
    step4Documents: server.step4Documents,
  });
  return { name: 'Register' };
}

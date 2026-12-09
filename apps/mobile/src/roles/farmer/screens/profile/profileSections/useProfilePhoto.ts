import { useCallback, useRef, useState } from 'react';
import { appAlert } from '@tohfa/mobile-ui';
import { t, type TranslationKey } from '../../../../../i18n/farmer';
import { formatErrorMessage } from '../../../../../shell/api/client';
import type { FarmerProfile } from '../../../api/farmer';
import {
  changeProfilePhoto,
  profilePhotoActions,
  profilePhotoErrorKey,
  profilePhotoServerError,
  removeProfilePhoto,
  type ProfilePhotoAction,
  type ProfilePhotoDeps,
  type ProfilePhotoOutcome,
} from './profilePhoto';
import { profilePhotoDeps } from './profilePhotoNative';

const ACTION_LABEL: Readonly<Record<ProfilePhotoAction, TranslationKey>> = {
  camera: 'farmer.profile.photo.takePhoto',
  gallery: 'farmer.profile.photo.chooseGallery',
  remove: 'farmer.profile.photo.remove',
};

interface UseProfilePhotoOptions {
  hasPhoto: boolean;
  /** Receives the profile exactly as the server returned it after the change (BR-259). */
  onUpdated: (profile: FarmerProfile) => void;
  deps?: ProfilePhotoDeps;
}

/**
 * BR-259: "Take photo / Choose from gallery / Remove photo" for the farmer's own
 * avatar. Shows the choice, runs the pure flow in profilePhoto.ts, reports the
 * result, and hands the server's updated profile back to the screen.
 */
export function useProfilePhoto({ hasPhoto, onUpdated, deps = profilePhotoDeps }: UseProfilePhotoOptions) {
  const [busy, setBusy] = useState(false);
  // A second tap while an upload runs must not start a second one.
  const running = useRef(false);

  const report = useCallback(
    (outcome: ProfilePhotoOutcome, successKey: TranslationKey) => {
      if (outcome.kind === 'updated') {
        onUpdated(outcome.profile);
        appAlert(t(successKey), undefined, undefined, { tone: 'success' });
        return;
      }
      const key = profilePhotoErrorKey(outcome);
      if (key === null) return;
      const fallback = t(key as TranslationKey);
      // A 4xx problem from the API (422 detail, 403) says exactly what to fix, so it is worded by
      // the shared formatter. Anything else -- a 5xx, a network drop, a provider's error page --
      // gets the translated stage message, never raw response text.
      const serverError = profilePhotoServerError(outcome);
      const message = serverError === null ? fallback : formatErrorMessage(serverError, fallback);
      appAlert(t('farmer.profile.photo.errorTitle'), message, undefined, { tone: 'error' });
    },
    [onUpdated],
  );

  const run = useCallback(
    async (action: ProfilePhotoAction) => {
      if (running.current) return;
      running.current = true;
      setBusy(true);
      try {
        if (action === 'remove') {
          report(await removeProfilePhoto(deps), 'farmer.profile.photo.removed');
        } else {
          report(await changeProfilePhoto(action, deps), 'farmer.profile.photo.updated');
        }
      } finally {
        running.current = false;
        setBusy(false);
      }
    },
    [deps, report],
  );

  const openPhotoMenu = useCallback(() => {
    if (running.current) return;
    appAlert(t('farmer.profile.photo.menuTitle'), t('farmer.profile.photo.menuMessage'), [
      ...profilePhotoActions(hasPhoto).map((action) => ({
        text: t(ACTION_LABEL[action]),
        style: action === 'remove' ? ('destructive' as const) : ('default' as const),
        onPress: () => void run(action),
      })),
      { text: t('farmer.common.cancel'), style: 'cancel' as const },
    ]);
  }, [hasPhoto, run]);

  return { busy, openPhotoMenu };
}

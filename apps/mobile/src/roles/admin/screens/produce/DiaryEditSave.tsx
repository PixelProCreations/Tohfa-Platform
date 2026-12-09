/**
 * BR-45: the Save of the Diary activity form in EDIT mode (Farm Data > Diary > Edit). A render-prop component
 * rather than a hook inside AdminAddFarmRecordScreen, so the add form (and every test that mounts it) never needs
 * the three edit hooks; they are only called when a category is being edited.
 *
 * Save turns the form into the calls planDiaryEdit lists and sends them one after another, stopping at the first
 * failure. The error is returned for the screen to show inline and the form stays open and filled. Because the
 * server has already applied the steps before the failure, each applied step is remembered and skipped on the next
 * Save (a repeated POST would otherwise answer 409 for an activity it just created); a step the admin has since
 * changed is a different step and is sent again.
 */
import React, { useRef, useState } from 'react';
import { ApiError } from '../../../../shell/api/client';
import { adminErrorKey } from '../../api/errors';
import type { DiaryCategoryWithSubsDto } from '../../api/produce';
import { useCreateDiarySubActivity, useUpdateDiaryCategory, useUpdateDiarySubActivity } from '../../api/produceHooks';
import { t, type TranslationKey } from '../../i18n';
import { planDiaryEdit, type DiaryEditForm, type DiaryEditStep } from './diaryEditLogic';

export interface DiaryEditSaveState {
  /** Runs the plan; resolves true when every call succeeded, false after an error (already in `error`). */
  save: () => Promise<boolean>;
  isPending: boolean;
  /** The failure of the last Save, already worded for the admin; null before one or after a clean retry. */
  error: string | null;
}

export interface DiaryEditSaveProps {
  category: DiaryCategoryWithSubsDto;
  form: DiaryEditForm;
  /** Called once after every call succeeded (also when nothing had changed). */
  onSaved: () => void;
  children: (state: DiaryEditSaveState) => React.ReactNode;
}

/** 409 on these endpoints means a duplicate name; 422 is a rejected body. adminErrorKey words everything else. */
export function diaryEditErrorKey(err: unknown): TranslationKey {
  if (err instanceof ApiError) {
    if (err.status === 409 || err.code === 'CONFLICT') return 'produce.diaryForm.duplicateActivityServer';
    if (err.status === 422) return 'admin.error.VALIDATION_FAILED';
  }
  return adminErrorKey(err);
}

export function DiaryEditSave({ category, form, onSaved, children }: DiaryEditSaveProps): React.JSX.Element {
  const updateCategory = useUpdateDiaryCategory();
  const updateSub = useUpdateDiarySubActivity();
  const createSub = useCreateDiarySubActivity();
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const applied = useRef(new Set<string>());

  const run = (step: DiaryEditStep): Promise<unknown> => {
    switch (step.kind) {
      case 'category':
        return updateCategory.mutateAsync({ key: step.key, body: step.body });
      case 'updateSub':
      case 'reactivateSub':
      case 'retireSub':
        return updateSub.mutateAsync({ key: step.key, body: step.body });
      case 'createSub':
        return createSub.mutateAsync({ categoryKey: step.categoryKey, body: step.body });
    }
  };

  const save = async (): Promise<boolean> => {
    setIsPending(true);
    setError(null);
    try {
      for (const step of planDiaryEdit(category, form)) {
        const signature = JSON.stringify(step);
        if (applied.current.has(signature)) continue;
        await run(step);
        applied.current.add(signature);
      }
    } catch (err) {
      setError(t(diaryEditErrorKey(err)));
      setIsPending(false);
      return false;
    }
    setIsPending(false);
    onSaved();
    return true;
  };

  return <>{children({ save, isPending, error })}</>;
}

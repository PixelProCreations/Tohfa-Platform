import React from 'react';
import { FarmDiaryScreen } from '../screens/farm/diary/FarmDiaryScreen';
import { DiaryCalendarScreen } from '../screens/farm/diary/DiaryCalendarScreen';
import { NewFarmDiaryEntryScreen } from '../screens/farm/diary/NewFarmDiaryEntryScreen';
import { NewFarmDiaryEntryStep2Screen } from '../screens/farm/diary/NewFarmDiaryEntryStep2Screen';
import { NewFarmDiaryEntryStep3Screen } from '../screens/farm/diary/NewFarmDiaryEntryStep3Screen';
import { NewFarmDiaryEntrySavedScreen } from '../screens/farm/diary/NewFarmDiaryEntrySavedScreen';
import type { FarmerRouteRenderer } from './types';
import type { DiaryAppliesTo } from '../api/farmDiary';
import { DIARY_ENTRY_FLOW, popPastFlow } from '../utils/navigationSession';

/** The entry kind carried through the flow; anything else (an older stack) is a CROP entry. */
function readAppliesTo(value: unknown): DiaryAppliesTo {
  return value === 'FARM' ? 'FARM' : 'CROP';
}

/** The farm diary, its calendar and the three-step new entry flow. */
export const renderDiaryRoute: FarmerRouteRenderer = ({ screen, params, navigate, goBack, exitFlow, history, selections }) => {
  const { selectedCrop } = selections;
  switch (screen) {
    case 'FarmDiary':
      return (
        <FarmDiaryScreen
          onBack={goBack}
          onNavigateToNewEntry={() => navigate('NewFarmDiaryEntry')}
          onNavigateToCalendar={() => navigate('DiaryCalendar')}
        />
      );
    case 'DiaryCalendar':
      return (
        <DiaryCalendarScreen
          onBack={goBack}
        />
      );
    case 'NewFarmDiaryEntry':
      return (
        <NewFarmDiaryEntryScreen
          crop={selectedCrop}
          onBack={goBack}
          onCancel={() => navigate('FarmDiary')}
          onNext={(data) => {
            // `navigate` replaces `params` with its second argument, so the
            // accumulated entry state must be passed forward explicitly.
            // A FARM entry has no crop (and maybe no field): its nulls are
            // carried as undefined so they also clear a stale pick.
            navigate('NewFarmDiaryEntryStep2', {
              ...params,
              appliesTo: data.appliesTo,
              plotId: data.plotId ?? undefined,
              plotName: data.plotName ?? undefined,
              farmCropId: data.farmCropId ?? undefined, // undefined clears a stale pick
              activeFarmCropId: data.activeFarmCropId ?? undefined,
              cropName: data.cropName ?? undefined,
              activityOn: data.activityOn,
              activityTime: data.activityTime,
              date: data.date,
            });
          }}
        />
      );
    case 'NewFarmDiaryEntryStep2':
      return (
        <NewFarmDiaryEntryStep2Screen
          crop={selectedCrop}
          appliesTo={readAppliesTo(params['appliesTo'])}
          farmCropId={typeof params['activeFarmCropId'] === 'string' ? params['activeFarmCropId'] : undefined}
          categoryKey={typeof params['categoryKey'] === 'string' ? params['categoryKey'] : undefined}
          onChangeCategory={goBack}
          onBack={goBack}
          onCancel={() => navigate('FarmDiary')}
          onNext={(entryData) => {
            navigate('NewFarmDiaryEntryStep3', {
              ...params,
              categoryKey: entryData.categoryKey,
              categoryName: entryData.categoryName,
              categoryIconKey: entryData.categoryIconKey,
              subActivityKey: entryData.subActivityKey,
              subActivityName: entryData.subActivityName,
            });
          }}
        />
      );
    case 'NewFarmDiaryEntryStep3':
      // Ids are passed through without fallbacks: a missing plotId/categoryKey/
      // subActivityKey is a navigation bug that Step 3 surfaces, not something to mock.
      return (
        <NewFarmDiaryEntryStep3Screen
          crop={selectedCrop}
          appliesTo={readAppliesTo(params['appliesTo'])}
          plotId={typeof params['plotId'] === 'string' ? params['plotId'] : undefined}
          farmCropId={typeof params['farmCropId'] === 'string' ? params['farmCropId'] : undefined}
          categoryKey={typeof params['categoryKey'] === 'string' ? params['categoryKey'] : undefined}
          categoryIconKey={
            typeof params['categoryIconKey'] === 'string' ? params['categoryIconKey'] : null
          }
          subActivityKey={typeof params['subActivityKey'] === 'string' ? params['subActivityKey'] : undefined}
          entryCategory={typeof params['categoryName'] === 'string' ? params['categoryName'] : undefined}
          entrySubActivity={typeof params['subActivityName'] === 'string' ? params['subActivityName'] : undefined}
          fieldZone={typeof params['plotName'] === 'string' ? params['plotName'] : undefined}
          cropName={typeof params['cropName'] === 'string' ? params['cropName'] : undefined}
          activityOn={typeof params['activityOn'] === 'string' ? params['activityOn'] : undefined}
          activityTime={typeof params['activityTime'] === 'string' ? params['activityTime'] : undefined}
          onBack={goBack}
          onCancel={() => navigate('FarmDiary')}
          onDone={(result) => {
            navigate('NewFarmDiaryEntrySaved', {
              appliesTo: params['appliesTo'],
              failedAttachCount: result?.failedAttachCount ?? 0,
              voiceAttachFailed: result?.voiceAttachFailed ?? false,
            });
          }}
          onSave={(result) => {
            navigate('NewFarmDiaryEntrySaved', {
              appliesTo: params['appliesTo'],
              failedAttachCount: result?.failedAttachCount ?? 0,
              voiceAttachFailed: result?.voiceAttachFailed ?? false,
            });
          }}
        />
      );
    case 'NewFarmDiaryEntrySaved':
      return (
        <NewFarmDiaryEntrySavedScreen
          failedAttachCount={
            typeof params['failedAttachCount'] === 'number' ? params['failedAttachCount'] : 0
          }
          voiceAttachFailed={params['voiceAttachFailed'] === true}
          onBackToEntries={() => {
            // The crop's own diary never lists farm entries, so a FARM entry
            // goes back to the farm diary even when the flow began on a crop.
            const farmEntryFromCrop = selectedCrop && readAppliesTo(params['appliesTo']) === 'FARM';
            // Where the flow started. If that was a diary list, leave the flow back to it (so Back from the list
            // does not return to this "Saved" screen); otherwise fall back to opening the right list.
            const origin = popPastFlow(history, DIARY_ENTRY_FLOW).target?.screen;
            if (!farmEntryFromCrop && (origin === 'FarmDiary' || origin === 'CropDiaryEntries')) {
              exitFlow(DIARY_ENTRY_FLOW);
            } else if (selectedCrop && !farmEntryFromCrop) {
              navigate('CropDiaryEntries');
            } else {
              navigate('FarmDiary');
            }
          }}
        />
      );
    default:
      return undefined;
  }
};

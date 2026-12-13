import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { launchCamera } from 'react-native-image-picker';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import DocumentPicker, { type DocumentPickerResponse } from '../../../native/documentPicker';
import { t, type TranslationKey } from '../../../../../i18n/farmer';
import { errorMessage } from '../../../utils/validation';
import {
  DIARY_NOTES_MAX_LENGTH,
  DIARY_WORKER_NAME_MAX_LENGTH,
  workerFieldError,
  type DiaryWorkerField,
} from './diaryRules';
import { extractFieldErrors, formatErrorMessage } from '../../../../../shell/api/client';
import { authPalette as P, MIN_TOUCH_TARGET, radius, spacing, typography } from '../../../theme';
import { ActivityFieldsForm } from './ActivityFieldsForm';
import { iconForCategory } from './diaryLookups';
import {
  buildDiaryActivityFieldsPayload,
  createInitialActivityFieldValues,
  parseMinutesValue,
  stripActivityBracket,
  validateActivityFieldsForm,
  type ActivityFieldValidationError,
  type ActivityFormValues,
} from './activityFieldsLogic';
import {
  fromPaise,
  toPaise,
  multiply,
  sum,
  parseMoney,
  format as formatMoney,
  type Money,
} from '@tohfa/shared-types';
import {
  createDiaryEntry,
  updateDiaryEntry,
  attachDiaryPhoto,
  type CreateDiaryEntryInput,
  type DiaryAppliesTo,
  type DiaryWorkerInput,
  type AttachDiaryPhotoInput,
} from '../../../api/farmDiary';
import { VoiceNoteBlock } from './VoiceNoteBlock';
import { useVoiceNote } from './useVoiceNote';
import { signUpload } from '../../../api/registration';
import { uploadWithResume } from '../../../api/uploader';
import { getFarms } from '../../../api/farms';
import { listMyWorkers, type Worker } from '../../../api/workforce';
import type { CropItem } from '../crops/ProduceCalendarScreen';
import { isRegisteredWorkerAlreadyAdded, registeredWorkerPrefill } from './diaryWorkerPicker';

// ─────────────────────────────────────────────
// Inline Vector Icons
// ─────────────────────────────────────────────

function ArrowBackIcon({ size = 18, color = P.twGreen700 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M15 18L9 12L15 6"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function UsersGroupIcon({ size = 16, color = P.twGreen800 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx="9" cy="7" r="4" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Path
        d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function CloseRedIcon({ size = 14, color = P.twRed500 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M18 6L6 18M6 6l12 12"
        stroke={color}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function CloseWhiteIcon({ size = 10, color = P.white }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M18 6L6 18M6 6l12 12"
        stroke={color}
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function ChevronDownIcon({ size = 18, color = P.slate500 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6 9l6 6 6-6"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function PlusCircleIcon({ size = 18, color = P.twGreen800 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="9" stroke={color} strokeWidth="2" />
      <Line x1="12" y1="8" x2="12" y2="16" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="8" y1="12" x2="16" y2="12" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function CameraIcon({ size = 16, color = P.slate600 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx="12" cy="13" r="4" stroke={color} strokeWidth="2" />
    </Svg>
  );
}

function CameraPlusIcon({ size = 22, color = P.twGreen800 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Line x1="12" y1="11" x2="12" y2="16" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="9.5" y1="13.5" x2="14.5" y2="13.5" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function MicrophoneIcon({ size = 16, color = P.slate600 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v4M8 23h8"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function NotesIcon({ size = 16, color = P.slate600 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Line x1="4" y1="6" x2="20" y2="6" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="4" y1="12" x2="20" y2="12" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="4" y1="18" x2="14" y2="18" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function CheckmarkIcon({ size = 16, color = P.white }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M20 6L9 17l-5-5"
        stroke={color}
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

// ─────────────────────────────────────────────
// Types & Initial Data
// ─────────────────────────────────────────────

interface WorkerEntry {
  id: string;
  initials: string;
  name: string;
  role: string;
  hoursWorked: string;
  /** Integer paise (root CLAUDE.md §2.2) — never a rupee float. */
  wageRatePaise: number;
  /**
   * Raw rupee text the farmer is typing (e.g. "80." mid-edit). `wageRatePaise`
   * only updates once this parses cleanly via `parseMoney` — see
   * `handleWageInputChange` — so a half-typed value never corrupts the paise
   * total used for `totalCost` below (root CLAUDE.md §2.2).
   */
  wageRateInput: string;
  /**
   * Set only on a row picked from the farmer's registered workers. Sent as
   * `workerId` by `toWorkerInputs` so the server can count this row's hours x
   * wage in that worker's payroll (BR-273); a typed row has none and never
   * reaches payroll. Also used to show that worker as already added in the
   * picker, even after the farmer edits the row's name.
   */
  registeredWorkerId?: string | undefined;
}

/** Where the registered-worker picker's roster fetch is. */
type WorkerPickerStatus = 'loading' | 'ready' | 'error';

/** Initials for the avatar circle, derived live from the editable name rather
 * than stored — a stored value would go stale the moment the farmer edits
 * the name. */
function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

// No fake seed data: the workforce section starts empty and only ever holds
// what the farmer actually adds via "Add Worker" (see handleAddWorker below).
const INITIAL_WORKERS: WorkerEntry[] = [];

/** Owner pending design default (D11): offer camera capture alongside gallery. */
export const DIARY_STEP3_DEFAULTS = {
  diaryPhotoCamera: true,
} as const;

/** The only mime types `AttachDiaryPhotoInput.mimeType` (farmDiary.ts) accepts.
 * A narrower set than the backend's `ALLOWED_MIME_TYPES` (which also allows
 * `application/pdf` for documents, not relevant to diary photos). */
const ALLOWED_PHOTO_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
type AllowedPhotoMimeType = (typeof ALLOWED_PHOTO_MIME_TYPES)[number];
function isAllowedPhotoMimeType(value: string): value is AllowedPhotoMimeType {
  return (ALLOWED_PHOTO_MIME_TYPES as readonly string[]).includes(value);
}

/** A photo the farmer picked, in flight through pick → upload → attach. */
interface DiaryPhotoDraft {
  id: string;
  /** The picked file's own uri — shown immediately, before/regardless of upload. */
  localUri: string;
  uploading: boolean;
  progress: number;
  error: string | null;
  /** Populated once the upload finishes; only a photo with all three set is
   * eligible for `attachDiaryPhoto` in handleSave. */
  storageKey: string | null;
  mimeType: AllowedPhotoMimeType | null;
  sizeBytes: number | null;
  attached?: boolean;
}

export interface NewFarmDiaryEntryStep3SaveResult {
  failedAttachCount?: number;
  voiceAttachFailed?: boolean;
}

export interface NewFarmDiaryEntryStep3ScreenProps {
  crop?: CropItem | null;
  /**
   * Kind of entry picked in Step 1 (default CROP). A FARM entry never sends
   * `farmCropId`, and sends `plotId` only when a field was picked.
   */
  appliesTo?: DiaryAppliesTo;
  /**
   * CROP: required for the create call; missing means the Step 1 → 3
   * navigation lost it. FARM: optional — absent means the whole farm.
   */
  plotId?: string | undefined;
  /** Only present when Step 1 had several active crops and the farmer picked one (T5 always sets it). */
  farmCropId?: string | undefined;
  categoryKey?: string | undefined;
  categoryIconKey?: string | null | undefined;
  subActivityKey?: string | undefined;
  /** Display-only labels for the summary banner, carried forward from Steps 1 and 2. */
  entryCategory?: string | undefined;
  entrySubActivity?: string | undefined;
  fieldZone?: string | undefined;
  cropName?: string | undefined;
  activityOn?: string | undefined;
  activityTime?: string | undefined;
  onBack?: () => void;
  onCancel?: () => void;
  onDone?: (result?: NewFarmDiaryEntryStep3SaveResult) => void;
  onSave?: (result?: NewFarmDiaryEntryStep3SaveResult) => void;
}

/** Mirrors the server's zod bound on `minutes` (farm-diary.schema.ts). */
const MAX_MINUTES = 1440;

/** Inline message for one worker-row field (null when valid or blank). */
function workerFieldMessage(field: DiaryWorkerField, value: string): string | null {
  return errorMessage(workerFieldError(field, value), t) ?? null;
}

function toWorkerInputs(
  workers: WorkerEntry[],
  paymentStatus: 'Pending' | 'Paid',
): DiaryWorkerInput[] {
  return workers.map((w) => ({
    // BR-273: link a roster-picked row to its registered worker. A typed row
    // gets no `workerId` key at all (not `undefined`), so the body stays exact.
    ...(w.registeredWorkerId ? { workerId: w.registeredWorkerId } : {}),
    name: w.name,
    // The server requires a role (min 1 character); a registered worker with no role title, or a typed row, gets "Worker".
    role: w.role.trim() !== '' ? w.role.trim() : t('farmer.farmDiary.newEntry.step3.defaultWorkerRole'),
    hoursWorked: parseFloat(w.hoursWorked) || 0,
    // The UI already holds integer paise (root CLAUDE.md §2.2); pass through as-is.
    wageRatePaise: w.wageRatePaise,
    paymentStatus: paymentStatus === 'Paid' ? 'PAID' : 'PENDING',
  }));
}

export function NewFarmDiaryEntryStep3Screen({
  crop,
  appliesTo = 'CROP',
  plotId,
  farmCropId,
  categoryKey,
  categoryIconKey,
  subActivityKey,
  entryCategory = '',
  entrySubActivity = '',
  fieldZone = '',
  cropName: cropNameProp,
  activityOn,
  activityTime,
  onBack,
  onCancel,
  onDone,
  onSave,
}: NewFarmDiaryEntryStep3ScreenProps): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const isFarm = appliesTo === 'FARM';
  // A farm entry has no crop, even when the flow was opened from a crop's screen.
  const cropName = isFarm ? '' : (cropNameProp ?? crop?.name ?? '');
  // A farm entry without a field is for the whole farm, so a field is only required for crop work.
  const isPlotMissing = !isFarm && !plotId;

  // A missing id here is a navigation bug, not something to mock around: surface
  // it and refuse to save rather than posting a half-formed entry.
  const missingIds = [
    isPlotMissing ? t('farmer.farmDiary.newEntry.step3.missingField') : null,
    !categoryKey ? t('farmer.farmDiary.newEntry.step3.missingCategory') : null,
    !subActivityKey ? t('farmer.farmDiary.newEntry.step3.missingSubActivity') : null,
  ].filter((x): x is string => x !== null);
  const missingIdsLabel = missingIds.join(', ');
  // Dev-facing identifiers, kept separate from the translated `missingIdsLabel` above so this
  // diagnostic log stays in English regardless of the active locale.
  const missingIdsDevLabel = [
    isPlotMissing ? 'field' : null,
    !categoryKey ? 'category' : null,
    !subActivityKey ? 'sub-activity' : null,
  ]
    .filter((x): x is string => x !== null)
    .join(', ');
  useEffect(() => {
    if (missingIdsDevLabel) {
      console.warn(
        `NewFarmDiaryEntryStep3Screen mounted without: ${missingIdsDevLabel}. ` +
          'The Step 1/2 navigation params were lost.',
      );
    }
  }, [missingIdsDevLabel]);

  // Details State (per-activity fields + minutes initialized per D1/D4)
  const [fieldValues, setFieldValues] = useState<ActivityFormValues>(() =>
    createInitialActivityFieldValues(subActivityKey ?? ''),
  );
  useEffect(() => {
    setFieldValues(createInitialActivityFieldValues(subActivityKey ?? ''));
  }, [subActivityKey]);

  // Submit State
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string>('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  // T7: remember createdEntryId across photo-attach retries so Save never creates a duplicate row
  const createdEntryIdRef = useRef<string | null>(null);
  const [createdEntryId, setCreatedEntryId] = useState<string | null>(null);
  const [partialAttachFailures, setPartialAttachFailures] = useState<number>(0);
  const [voiceAttachFailed, setVoiceAttachFailed] = useState<boolean>(false);
  const voice = useVoiceNote();

  // Workforce State
  // Off by default: the worker list below is still placeholder data with no
  // real entry UI, and leaving the toggle on would persist fabricated labour
  // rows (and labour cost) on every save.
  const [isWorkforceEnabled, setIsWorkforceEnabled] = useState<boolean>(false);
  const [workers, setWorkers] = useState<WorkerEntry[]>(INITIAL_WORKERS);
  const [paymentStatus, setPaymentStatus] = useState<'Pending' | 'Paid'>('Pending');

  // Registered-worker picker ("Add Worker"). The roster is fetched each time
  // the picker opens -- not on mount -- so an entry with no workers never
  // calls the workforce API, and a worker registered a minute ago shows up.
  const [isWorkerPickerOpen, setIsWorkerPickerOpen] = useState<boolean>(false);
  const [workerPickerStatus, setWorkerPickerStatus] = useState<WorkerPickerStatus>('loading');
  const [registeredWorkers, setRegisteredWorkers] = useState<Worker[]>([]);
  const [pickedWorkerIds, setPickedWorkerIds] = useState<string[]>([]);
  // Bumped on every load and on close, so a slow response for a picker that
  // was closed (or retried) never overwrites the newer state.
  const workerPickerRequestRef = useRef<number>(0);

  // Attachments State
  const [photos, setPhotos] = useState<DiaryPhotoDraft[]>([]);
  const [isPhotoSourceModalOpen, setIsPhotoSourceModalOpen] = useState<boolean>(false);
  const [notes, setNotes] = useState<string>('');

  const handleFieldValueChange = (fieldKey: string, nextValue: unknown) => {
    setFieldValues((prev) => ({ ...prev, [fieldKey]: nextValue }));
    setFieldErrors((prev) => {
      if (!(fieldKey in prev)) return prev;
      const copy = { ...prev };
      delete copy[fieldKey];
      return copy;
    });
  };

  const handleRemoveWorker = (workerId: string) => {
    setWorkers((prev) => prev.filter((w) => w.id !== workerId));
  };

  const updateWorker = (workerId: string, patch: Partial<WorkerEntry>) => {
    setWorkers((prev) => prev.map((w) => (w.id === workerId ? { ...w, ...patch } : w)));
  };

  /**
   * `wageRatePaise` only updates when `text` parses cleanly. A mid-edit value
   * ("80.", empty) is left showing in `wageRateInput` without touching the
   * paise figure `totalCost` below (and the eventual `DiaryWorkerInput`) is
   * computed from — see `WorkerEntry.wageRateInput`'s docblock.
   */
  const handleWageInputChange = (workerId: string, text: string) => {
    setWorkers((prev) =>
      prev.map((w) => {
        if (w.id !== workerId) return w;
        try {
          const parsed = parseMoney(text);
          return { ...w, wageRateInput: text, wageRatePaise: toPaise(parsed) };
        } catch {
          return { ...w, wageRateInput: text };
        }
      }),
    );
  };

  /** "Add someone else": a day worker who is not registered. */
  const handleAddManualWorker = () => {
    const newId = `w_${Date.now()}`;
    // A genuinely blank row -- no fabricated name/role/task. The farmer fills
    // this in with the real editable fields below.
    setWorkers((prev) => [
      ...prev,
      {
        id: newId,
        initials: '',
        name: '',
        role: '',
        hoursWorked: '',
        wageRatePaise: 0,
        wageRateInput: '',
      },
    ]);
  };

  const loadRegisteredWorkers = async () => {
    workerPickerRequestRef.current += 1;
    const requestId = workerPickerRequestRef.current;
    setWorkerPickerStatus('loading');
    try {
      // Same farm resolution as the Workforce screens: a farmer is one
      // operation, and the diary flow carries no farmId of its own.
      const farms = await getFarms();
      const farmId = farms[0]?.id;
      const roster = farmId ? await listMyWorkers(farmId) : [];
      if (requestId !== workerPickerRequestRef.current) return;
      setRegisteredWorkers(roster);
      setWorkerPickerStatus('ready');
    } catch {
      if (requestId !== workerPickerRequestRef.current) return;
      setWorkerPickerStatus('error');
    }
  };

  const handleOpenWorkerPicker = () => {
    setPickedWorkerIds([]);
    setIsWorkerPickerOpen(true);
    void loadRegisteredWorkers();
  };

  const handleCloseWorkerPicker = () => {
    workerPickerRequestRef.current += 1;
    setIsWorkerPickerOpen(false);
    setPickedWorkerIds([]);
  };

  const handleTogglePickedWorker = (workerId: string) => {
    setPickedWorkerIds((prev) =>
      prev.includes(workerId) ? prev.filter((id) => id !== workerId) : [...prev, workerId],
    );
  };

  /** Each picked worker becomes a row pre-filled with name and role (and the
   * wage only when it is per hour -- see diaryWorkerPicker.ts). Hours are
   * left for the farmer; everything stays editable. */
  const handleAddPickedWorkers = () => {
    const stamp = Date.now();
    setWorkers((prev) => {
      const toAdd = registeredWorkers.filter(
        (w) => pickedWorkerIds.includes(w.id) && !isRegisteredWorkerAlreadyAdded(prev, w),
      );
      return [
        ...prev,
        ...toAdd.map((w): WorkerEntry => {
          const prefill = registeredWorkerPrefill(w);
          return {
            id: `w_${stamp}_${w.id}`,
            initials: '',
            name: prefill.name,
            role: prefill.role,
            hoursWorked: '',
            wageRatePaise: prefill.wageRatePaise,
            wageRateInput: prefill.wageRateInput,
                registeredWorkerId: prefill.registeredWorkerId,
          };
        }),
      ];
    });
    handleCloseWorkerPicker();
  };

  /** The manual option from inside the picker (e.g. an empty roster). */
  const handleAddManualWorkerFromPicker = () => {
    handleCloseWorkerPicker();
    handleAddManualWorker();
  };

  /** A worker row missing a required field, or whose wage doesn't currently
   * parse to something above zero, blocks Save (mirrors `missingIds` below). */
  const isWorkerRowInvalid = (w: WorkerEntry): boolean => {
    if (!w.name.trim() || !w.hoursWorked.trim()) return true;
    if (
      workerFieldError('name', w.name) !== null ||
      workerFieldError('hours', w.hoursWorked) !== null ||
      workerFieldError('wage', w.wageRateInput) !== null
    ) {
      return true;
    }
    const trimmedWage = w.wageRateInput.trim();
    if (!trimmedWage) return true;
    try {
      return toPaise(parseMoney(trimmedWage)) <= 0;
    } catch {
      return true;
    }
  };

  const handleRemovePhoto = (photoId: string) => {
    // uploadWithResume exposes no abort mechanism (see apps/mobile/src/roles/farmer/api/uploader.ts) --
    // an in-flight upload for a removed photo is simply ignored: its state update
    // below finds no matching id and is a no-op.
    setPhotos((prev) => prev.filter((p) => p.id !== photoId));
  };

  const startPhotoUpload = async (
    localUri: string,
    fileName: string,
    rawContentType: string,
  ) => {
    const photoId = `photo_${Date.now()}_${Math.round(Math.random() * 1e6)}`;

    setPhotos((prev) => [
      ...prev,
      {
        id: photoId,
        localUri,
        uploading: true,
        progress: 0,
        error: null,
        storageKey: null,
        mimeType: null,
        sizeBytes: null,
        attached: false,
      },
    ]);

    if (!isAllowedPhotoMimeType(rawContentType)) {
      setPhotos((prev) =>
        prev.map((p) =>
          p.id === photoId
            ? { ...p, uploading: false, error: t('farmer.farmDiary.newEntry.step3.photoUnsupportedType') }
            : p,
        ),
      );
      return;
    }

    try {
      const fileResp = await fetch(localUri);
      const buffer = await fileResp.arrayBuffer();
      const bytes = new Uint8Array(buffer);

      const signed = await signUpload({
        purpose: 'DIARY_PHOTO',
        fileName,
        contentType: rawContentType,
        sizeBytes: bytes.length,
      });

      await uploadWithResume({
        uploadUrl: signed.uploadUrl,
        fileUrl: signed.fileUrl,
        resumable: signed.resumable ?? false,
        data: bytes,
        contentType: rawContentType,
        headers: signed.headers,
        method: signed.method,
        onProgress: (pct) => {
          setPhotos((prev) => prev.map((p) => (p.id === photoId ? { ...p, progress: pct } : p)));
        },
      });

      const storageKey = signed.storageKey;

      setPhotos((prev) =>
        prev.map((p) =>
          p.id === photoId
            ? {
                ...p,
                uploading: false,
                progress: 100,
                storageKey,
                mimeType: rawContentType,
                sizeBytes: bytes.length,
                error: storageKey
                  ? null
                  : t('farmer.farmDiary.newEntry.step3.photoUploadError'),
              }
            : p,
        ),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('farmer.farmDiary.newEntry.step3.photoUploadError');
      setPhotos((prev) =>
        prev.map((p) => (p.id === photoId ? { ...p, uploading: false, error: msg } : p)),
      );
    }
  };

  const handlePickGalleryPhoto = async () => {
    setIsPhotoSourceModalOpen(false);
    let picked: DocumentPickerResponse;
    try {
      picked = await DocumentPicker.pickSingle({
        type: [DocumentPicker.types.images],
        copyTo: 'cachesDirectory',
      });
    } catch (err) {
      if (!DocumentPicker.isCancel(err)) {
        setSubmitError(t('farmer.farmDiary.newEntry.step3.photoPickError'));
      }
      return;
    }
    await startPhotoUpload(
      picked.fileCopyUri ?? picked.uri,
      picked.name ?? 'diary_photo.jpg',
      picked.type ?? '',
    );
  };

  const handleTakeCameraPhoto = async () => {
    setIsPhotoSourceModalOpen(false);
    try {
      const result = await launchCamera({
        mediaType: 'photo',
        quality: 0.85,
      });
      if (result.didCancel) return;
      if (result.errorCode || !result.assets?.[0]?.uri) {
        setSubmitError(t('farmer.farmDiary.newEntry.step3.photoPickError'));
        return;
      }
      const asset = result.assets[0];
      await startPhotoUpload(
        asset.uri!,
        asset.fileName ?? 'diary_camera.jpg',
        asset.type ?? 'image/jpeg',
      );
    } catch {
      setSubmitError(t('farmer.farmDiary.newEntry.step3.photoPickError'));
    }
  };

  const handleAddPhoto = () => {
    if (DIARY_STEP3_DEFAULTS.diaryPhotoCamera) {
      setIsPhotoSourceModalOpen(true);
    } else {
      void handlePickGalleryPhoto();
    }
  };

  // Calculations
  const totalCombinedHours = workers.reduce(
    (acc, w) => acc + (parseFloat(w.hoursWorked) || 0),
    0,
  );
  // Paise-safe: multiply each worker's rate by their (fractional) hours, then
  // sum exactly across workers — no raw float multiply-and-accumulate
  // (root CLAUDE.md §2.2, packages/shared-types/src/money.ts docblock).
  const perWorkerCosts: Money[] = workers.map((w) =>
    multiply(fromPaise(w.wageRatePaise), parseFloat(w.hoursWorked) || 0),
  );
  const totalCost: Money = sum(perWorkerCosts);
  const displayTotalCost = formatMoney(totalCost, { symbol: false });

  /** Picked workers that "Add selected" would actually add (never one already in the entry). */
  const pickedAddableCount = registeredWorkers.filter(
    (w) => pickedWorkerIds.includes(w.id) && !isRegisteredWorkerAlreadyAdded(workers, w),
  ).length;

  const formatFormValidationError = (
    err: ActivityFieldValidationError,
  ): string => {
    if (err.key === 'farmer.farmDiary.newEntry.step3.fieldRequired') {
      const fk = String(err.params?.['fieldKey'] ?? '');
      const fieldName = t(`farmer.farmDiary.activityField.${fk}.label` as TranslationKey);
      return t('farmer.farmDiary.newEntry.step3.fieldRequired', { field: fieldName });
    }
    return t(err.key, err.params);
  };

  const handleSave = async () => {
    if (isSubmitting) return;
    setSubmitError('');
    setFieldErrors({});

    if (isPlotMissing || !categoryKey || !subActivityKey) {
      setSubmitError(
        t('farmer.farmDiary.newEntry.step3.missingIdsError', { missing: missingIdsLabel }),
      );
      return;
    }

    const validation = validateActivityFieldsForm(subActivityKey, fieldValues, MAX_MINUTES);
    if (!validation.valid) {
      const nextErrors: Record<string, string> = {};
      for (const [k, err] of Object.entries(validation.errors)) {
        nextErrors[k] = formatFormValidationError(err);
      }
      setFieldErrors(nextErrors);
      return;
    }

    const minutes = parseMinutesValue(fieldValues);
    if (minutes === null || minutes <= 0 || minutes > MAX_MINUTES) {
      setFieldErrors({
        minutes: t('farmer.farmDiary.newEntry.step3.minutesValidationError', { max: MAX_MINUTES }),
      });
      return;
    }

    if (isWorkforceEnabled && workers.length > 0 && workers.some(isWorkerRowInvalid)) {
      setFieldErrors({
        workers: t('farmer.farmDiary.newEntry.step3.workerValidationError'),
      });
      return;
    }

    const trimmedNotes = notes.trim();
    const activityFields = buildDiaryActivityFieldsPayload(subActivityKey, fieldValues);
    // CROP: plotId + farmCropId, as always. FARM: never farmCropId, and
    // plotId only when a field was picked (none = whole farm). The server
    // derives the entry's kind from its category.
    const scope: Pick<CreateDiaryEntryInput, 'plotId' | 'farmCropId'> = {
      ...(plotId ? { plotId } : {}),
      ...(!isFarm && farmCropId ? { farmCropId } : {}),
    };
    const input: CreateDiaryEntryInput = {
      ...scope,
      categoryKey,
      subActivityKey,
      minutes,
      activityFields,
      ...(activityOn ? { activityOn } : {}),
      ...(activityTime ? { activityTime } : {}),
      ...(trimmedNotes ? { notes: trimmedNotes } : {}),
      // Omitted entirely (not []) when the toggle is off or nobody was added.
      ...(isWorkforceEnabled && workers.length > 0
        ? { workers: toWorkerInputs(workers, paymentStatus) }
        : {}),
    };

    setIsSubmitting(true);
    setVoiceAttachFailed(false);
    let entryId = createdEntryIdRef.current;
    if (entryId === null) {
      try {
        const createdEntry = await createDiaryEntry(input);
        entryId = createdEntry.id;
        createdEntryIdRef.current = entryId;
        setCreatedEntryId(entryId);
      } catch (err: unknown) {
        setSubmitError(formatErrorMessage(err, t('farmer.farmDiary.newEntry.step3.saveError')));
        const apiFieldErrors = extractFieldErrors(err);
        const stripped: Record<string, string> = {};
        for (const [k, msg] of Object.entries(apiFieldErrors)) {
          const cleanKey = k.replace(/^activityFields\./, '');
          stripped[cleanKey] = msg;
        }
        setFieldErrors(stripped);
        setIsSubmitting(false);
        return;
      }
    }

    // Attach every uploaded photo not yet attached (T7: retry never duplicates entry or re-attaches succeeded photos).
    const pendingPhotos = photos.filter(
      (p): p is DiaryPhotoDraft & { storageKey: string; mimeType: AllowedPhotoMimeType; sizeBytes: number } =>
        !p.attached && p.storageKey !== null && p.mimeType !== null && p.sizeBytes !== null,
    );
    let failedAttachCount = 0;
    const succeededIds = new Set<string>();
    let voiceFailed = false;
    let voiceValidationMsg: string | null = null;
    const pendingVoiceUploadId =
      voice.state.upload.status === 'uploaded' && !voice.state.attached
        ? voice.state.upload.uploadId
        : null;

    await Promise.all([
      ...pendingPhotos.map(async (p) => {
        const attachInput: AttachDiaryPhotoInput = {
          storageKey: p.storageKey,
          mimeType: p.mimeType,
          sizeBytes: p.sizeBytes,
        };
        try {
          await attachDiaryPhoto(entryId!, attachInput);
          succeededIds.add(p.id);
        } catch {
          failedAttachCount += 1;
        }
      }),
      pendingVoiceUploadId
        ? updateDiaryEntry(entryId!, { voiceNoteUploadId: pendingVoiceUploadId })
            .then(() => {
              voice.markAttached();
            })
            .catch((err: unknown) => {
              const errs = extractFieldErrors(err);
              const voiceMsg = errs['voiceNoteUploadId'] ?? errs['body.voiceNoteUploadId'];
              if (voiceMsg) {
                voiceValidationMsg = voiceMsg;
                voice.setServerValidationError(voiceMsg);
              }
              voiceFailed = true;
            })
        : Promise.resolve(),
    ]);

    if (succeededIds.size > 0) {
      setPhotos((prev) =>
        prev.map((p) => (succeededIds.has(p.id) ? { ...p, attached: true } : p)),
      );
    }

    setIsSubmitting(false);
    setPartialAttachFailures(failedAttachCount);
    setVoiceAttachFailed(voiceFailed && voiceValidationMsg === null);

    if (failedAttachCount > 0 || voiceFailed) {
      const messages: string[] = [];
      if (failedAttachCount > 0) {
        messages.push(
          t('farmer.farmDiary.newEntry.step3.photoAttachPartialFailure', { count: failedAttachCount }),
        );
      }
      if (voiceFailed && voiceValidationMsg === null) {
        messages.push(t('farmer.farmDiary.newEntry.step3.voice.attachFailure'));
      } else if (voiceValidationMsg !== null && failedAttachCount === 0) {
        messages.push(voiceValidationMsg);
      }
      setSubmitError(messages.join(' '));
      return;
    }

    const saveResult: NewFarmDiaryEntryStep3SaveResult = { failedAttachCount: 0 };
    if (onSave) {
      onSave(saveResult);
    } else if (onDone) {
      onDone(saveResult);
    }
  };

  const handleExit = onCancel ?? onBack;
  const SummaryCategoryIcon = iconForCategory(categoryIconKey);
  const displaySubActivityTitle = stripActivityBracket(entrySubActivity);
  const isSaveDisabled =
    isSubmitting ||
    missingIds.length > 0 ||
    photos.some((p) => p.uploading) ||
    voice.state.upload.status === 'uploading' ||
    (isWorkforceEnabled && workers.length > 0 && workers.some(isWorkerRowInvalid));

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={P.white} />

      {/* ── Top Header ── */}
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <TouchableOpacity
            style={styles.navCircleButton}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.farmDiary.common.goBackLabel')}
          >
            <ArrowBackIcon size={18} color={P.twGreen700} />
          </TouchableOpacity>

          <View style={styles.headerTitleBox}>
            <Text style={styles.headerTitle}>{t('farmer.farmDiary.common.newEntryTitle')}</Text>
            <Text style={styles.headerSubtitle}>{t('farmer.farmDiary.newEntry.step3.subtitle')}</Text>
          </View>

          <TouchableOpacity
            onPress={handleExit}
            activeOpacity={0.7}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.common.cancel')}
          >
            <Text style={styles.cancelBtnText}>{t('farmer.common.cancel')}</Text>
          </TouchableOpacity>
        </View>

        {/* ── 3-Segment Progress Bar (All 3 Active) ── */}
        <View style={styles.progressContainer}>
          <View style={[styles.progressSegment, styles.progressActive]} />
          <View style={[styles.progressSegment, styles.progressActive]} />
          <View style={[styles.progressSegment, styles.progressActive]} />
        </View>
      </View>

      <ScrollView
        style={styles.scrollContainer}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* ── 1. Top Summary Banner Card ── */}
        <View style={styles.summaryCard}>
          <View style={styles.summaryIconBox}>
            <SummaryCategoryIcon size={20} color={P.twGreen700} />
          </View>
          <View style={styles.summaryContent}>
            <Text style={styles.summaryTitle}>
              {(isFarm
                ? [displaySubActivityTitle, fieldZone || t('farmer.farmDiary.wholeFarm')]
                : [displaySubActivityTitle, cropName]
              )
                .filter(Boolean)
                .join(' · ')}
            </Text>
            <Text style={styles.summarySubtitle}>
              {(isFarm
                ? [entryCategory, t('farmer.farmDiary.farmEntry')]
                : [entryCategory, fieldZone]
              )
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </View>
        </View>

        {missingIds.length > 0 && (
          <View style={styles.errorBanner}>
            <Text style={styles.errorBannerText}>
              {t('farmer.farmDiary.newEntry.step3.missingIdsBanner', { missing: missingIdsLabel })}
            </Text>
          </View>
        )}

        {/* ── 2. Per-Activity Details Section ── */}
        {/* No heading here: the banner above already names the activity (owner: nothing above the fields). */}

        <ActivityFieldsForm
          subActivityKey={subActivityKey ?? ''}
          values={fieldValues}
          errors={fieldErrors}
          onChangeValue={handleFieldValueChange}
        />

        {/* ── 3. WORKFORCE Card ── */}
        <View style={styles.workforceCard}>
          {/* Workforce Header */}
          <View style={styles.workforceHeader}>
            <View style={styles.workforceTitleRow}>
              <UsersGroupIcon size={18} color={P.twGreen800} />
              <Text style={styles.workforceTitle}>{t('farmer.farmDiary.newEntry.step3.workforceTitle')}</Text>
            </View>
            <Switch
              value={isWorkforceEnabled}
              onValueChange={setIsWorkforceEnabled}
              trackColor={{ false: P.slate300, true: P.twGreen800 }}
              thumbColor={P.white}
            />
          </View>

          <Text style={styles.workforceSubtitle}>{t('farmer.farmDiary.newEntry.step3.workforceSubtitle')}</Text>

          {isWorkforceEnabled && (
            <>
              {/* Workers List */}
              {workers.map((worker) => (
                <View key={worker.id} style={styles.workerItemBox}>
                  {/* Worker Top Row */}
                  <View style={styles.workerTopRow}>
                    <View style={styles.avatarCircle}>
                      <Text style={styles.avatarText}>{getInitials(worker.name)}</Text>
                    </View>
                    <View style={styles.workerInfoBox}>
                      <TextInput
                        style={styles.workerNameInput}
                        value={worker.name}
                        onChangeText={(text) => updateWorker(worker.id, { name: text })}
                        placeholder={t('farmer.farmDiary.newEntry.step3.workerNamePlaceholder')}
                        placeholderTextColor={P.slate400}
                        maxLength={DIARY_WORKER_NAME_MAX_LENGTH}
                      />
                      {workerFieldMessage('name', worker.name) ? (
                        <Text style={styles.fieldErrorText}>{workerFieldMessage('name', worker.name)}</Text>
                      ) : null}
                      {worker.role.trim() !== '' ? <Text style={styles.workerRole}>{worker.role}</Text> : null}
                    </View>
                    <TouchableOpacity
                      onPress={() => handleRemoveWorker(worker.id)}
                      activeOpacity={0.7}
                      style={styles.removeWorkerBtn}
                      accessibilityRole="button"
                      accessibilityLabel={t('farmer.farmDiary.newEntry.step3.removeWorkerLabel', { name: worker.name })}
                    >
                      <CloseRedIcon size={14} color={P.twRed500} />
                    </TouchableOpacity>
                  </View>

                  {/* Stat Boxes Row */}
                  <View style={styles.statsRow}>
                    <View style={styles.statBox}>
                      <Text style={styles.statLabel}>{t('farmer.farmDiary.newEntry.step3.hoursWorkedLabel')}</Text>
                      <View style={[styles.statInputRow, workerFieldMessage('hours', worker.hoursWorked) ? styles.statInputRowError : null]}>
                        <TextInput
                          style={styles.statValueInput}
                          value={worker.hoursWorked}
                          onChangeText={(text) => updateWorker(worker.id, { hoursWorked: text.replace(/[^0-9.]/g, '') })}
                          keyboardType="decimal-pad"
                          maxLength={5}
                          placeholder="0.0"
                          placeholderTextColor={P.slate400}
                        />
                        <Text style={styles.statUnit}>{t('farmer.farmDiary.newEntry.step3.hrsUnit')}</Text>
                      </View>
                      {workerFieldMessage('hours', worker.hoursWorked) ? (
                        <Text style={styles.fieldErrorText}>{workerFieldMessage('hours', worker.hoursWorked)}</Text>
                      ) : null}
                    </View>

                    <View style={styles.statBox}>
                      <Text style={styles.statLabel}>{t('farmer.farmDiary.newEntry.step3.wageRateLabel')}</Text>
                      <View style={[styles.statInputRow, workerFieldMessage('wage', worker.wageRateInput) ? styles.statInputRowError : null]}>
                        <Text style={styles.statUnit}>₹</Text>
                        <TextInput
                          style={styles.statValueInput}
                          value={worker.wageRateInput}
                          onChangeText={(text) => handleWageInputChange(worker.id, text.replace(/[^0-9.]/g, ''))}
                          keyboardType="decimal-pad"
                          maxLength={8}
                          placeholder="0.00"
                          placeholderTextColor={P.slate400}
                        />
                        <Text style={styles.statUnit}>{t('farmer.farmDiary.newEntry.step3.perHrUnit')}</Text>
                      </View>
                      {workerFieldMessage('wage', worker.wageRateInput) ? (
                        <Text style={styles.fieldErrorText}>{workerFieldMessage('wage', worker.wageRateInput)}</Text>
                      ) : null}
                    </View>
                  </View>
                </View>
              ))}

              {/* Add Worker Dashed Button -- picks from the registered workers */}
              <TouchableOpacity
                style={styles.addWorkerButton}
                onPress={handleOpenWorkerPicker}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={t('farmer.farmDiary.newEntry.step3.addWorkerButton')}
              >
                <PlusCircleIcon size={18} color={P.twGreen800} />
                <Text style={styles.addWorkerButtonText}>{t('farmer.farmDiary.newEntry.step3.addWorkerButton')}</Text>
              </TouchableOpacity>

              {/* Manual row for a day worker who is not registered */}
              <TouchableOpacity
                style={styles.addManualWorkerBtn}
                onPress={handleAddManualWorker}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={t('farmer.farmDiary.newEntry.step3.addManualWorkerButton')}
              >
                <Text style={styles.continueAnywayText}>
                  {t('farmer.farmDiary.newEntry.step3.addManualWorkerButton')}
                </Text>
              </TouchableOpacity>

              {workers.some(isWorkerRowInvalid) ? (
                <Text style={styles.fieldErrorText}>
                  {t('farmer.farmDiary.newEntry.step3.workerValidationError')}
                </Text>
              ) : null}

              {/* Total Labour Cost Dark Banner */}
              <View style={styles.totalCostBanner}>
                <View style={styles.totalCostLeft}>
                  <Text style={styles.totalCostTitle}>{t('farmer.farmDiary.newEntry.step3.totalLabourCostLabel')}</Text>
                  <Text style={styles.totalCostSubtitle}>
                    {t(
                      workers.length === 1
                        ? 'farmer.farmDiary.newEntry.step3.totalLabourCostSubtitleOne'
                        : 'farmer.farmDiary.newEntry.step3.totalLabourCostSubtitle',
                      {
                        count: workers.length,
                        hours: totalCombinedHours.toFixed(1),
                      },
                    )}
                  </Text>
                </View>
                <Text style={styles.totalCostAmount}>₹ {displayTotalCost}</Text>
              </View>

              {/* Payment Status Segmented Control */}
              <View style={styles.paymentStatusRow}>
                <Text style={styles.paymentStatusLabel}>{t('farmer.farmDiary.newEntry.step3.paymentStatusLabel')}</Text>
                <View style={styles.paymentPillGroup}>
                  <TouchableOpacity
                    style={[
                      styles.paymentPill,
                      paymentStatus === 'Pending' && styles.paymentPillPendingActive,
                    ]}
                    onPress={() => setPaymentStatus('Pending')}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel={t('farmer.farmDiary.newEntry.step3.paymentPending')}
                  >
                    <Text
                      style={[
                        styles.paymentPillText,
                        paymentStatus === 'Pending' && styles.paymentPillTextPendingActive,
                      ]}
                    >
                      {t('farmer.farmDiary.newEntry.step3.paymentPending')}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.paymentPill,
                      paymentStatus === 'Paid' && styles.paymentPillPaidActive,
                    ]}
                    onPress={() => setPaymentStatus('Paid')}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel={t('farmer.farmDiary.newEntry.step3.paymentPaid')}
                  >
                    <Text
                      style={[
                        styles.paymentPillText,
                        paymentStatus === 'Paid' && styles.paymentPillTextPaidActive,
                      ]}
                    >
                      {t('farmer.farmDiary.newEntry.step3.paymentPaid')}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </>
          )}
        </View>

        {/* ── 4. Photos Section ── */}
        <View style={styles.attachmentSection}>
          <View style={styles.attachmentHeaderRow}>
            <CameraIcon size={16} color={P.slate600} />
            <Text style={styles.attachmentHeaderTitle}>{t('farmer.farmDiary.newEntry.step3.photosTitle')}</Text>
          </View>

          <View style={styles.photosGridRow}>
            {photos.map((photo) => (
              <View
                key={photo.id}
                style={[styles.photoThumbWrapper, photo.error ? styles.photoThumbWrapperError : null]}
              >
                <Image source={{ uri: photo.localUri }} style={styles.photoThumbImage} />
                {photo.uploading ? (
                  <View style={styles.photoUploadOverlay}>
                    <ActivityIndicator size="small" color={P.white} />
                  </View>
                ) : null}
                <TouchableOpacity
                  style={styles.photoRemoveBadge}
                  onPress={() => handleRemovePhoto(photo.id)}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={t('farmer.farmDiary.newEntry.step3.removePhotoLabel')}
                >
                  <CloseWhiteIcon size={8} color={P.white} />
                </TouchableOpacity>
              </View>
            ))}

            <TouchableOpacity
              style={styles.addPhotoCard}
              onPress={handleAddPhoto}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.farmDiary.newEntry.step3.addPhotoLabel')}
            >
              <CameraPlusIcon size={22} color={P.twGreen800} />
            </TouchableOpacity>
          </View>

          {photos.some((p) => p.error) ? (
            <Text style={styles.fieldErrorText}>
              {photos.find((p) => p.error)?.error}
            </Text>
          ) : null}
        </View>

        {/* ── 5. Voice Note Section ── */}
        <View style={styles.attachmentSection}>
          <View style={styles.attachmentHeaderRow}>
            <MicrophoneIcon size={16} color={P.slate600} />
            <Text style={styles.attachmentHeaderTitle}>{t('farmer.farmDiary.newEntry.step3.voiceNoteTitle')}</Text>
          </View>

          <VoiceNoteBlock
            state={voice.state}
            maxSeconds={voice.maxSeconds}
            onStartRecord={() => { void voice.startRecord(); }}
            onStopRecord={() => { void voice.stopRecord(); }}
            onTogglePlayback={() => { void voice.togglePlayback(); }}
            onDelete={() => { void voice.deleteNote(); }}
            onReplace={() => { void voice.replaceNote(); }}
            onRetryUpload={() => { void voice.retryUpload(); }}
            onOpenSettings={() => { void voice.openMicSettings(); }}
          />
        </View>

        {/* ── 6. Notes Section ── */}
        <View style={styles.attachmentSection}>
          <View style={styles.attachmentHeaderRow}>
            <NotesIcon size={16} color={P.slate600} />
            <Text style={styles.attachmentHeaderTitle}>{t('farmer.farmDiary.newEntry.step3.notesTitle')}</Text>
          </View>

          <TextInput
            style={styles.notesTextInput}
            placeholder={t('farmer.farmDiary.newEntry.step3.notesPlaceholder')}
            placeholderTextColor={P.slate400}
            value={notes}
            onChangeText={setNotes}
            multiline
            textAlignVertical="top"
            maxLength={DIARY_NOTES_MAX_LENGTH}
          />
          {notes.length > DIARY_NOTES_MAX_LENGTH ? (
            <Text style={styles.fieldErrorText}>
              {t('farmer.farmDiary.newEntry.step3.fieldInvalidText', { max: DIARY_NOTES_MAX_LENGTH })}
            </Text>
          ) : null}
        </View>

        {submitError ? (
          <View style={styles.errorBanner} accessibilityLiveRegion="polite">
            <Text style={styles.errorBannerText}>{submitError}</Text>
            {createdEntryId && (partialAttachFailures > 0 || voiceAttachFailed) ? (
              <TouchableOpacity
                style={styles.continueAnywayBtn}
                onPress={() =>
                  (onSave ?? onDone)?.({
                    failedAttachCount: partialAttachFailures,
                    voiceAttachFailed,
                  })
                }
                accessibilityRole="button"
                accessibilityLabel={t('farmer.farmDiary.newEntry.step3.continueToSaved')}
              >
                <Text style={styles.continueAnywayText}>
                  {t('farmer.farmDiary.newEntry.step3.continueToSaved')}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
      </ScrollView>

      {/* ── Bottom Sticky Action Bar ── */}
      <View style={styles.bottomBar}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={onBack}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.common.back')}
        >
          <Text style={styles.backButtonText}>{t('farmer.common.back')}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.saveButton, isSaveDisabled && styles.saveButtonDisabled]}
          onPress={() => {
            void handleSave();
          }}
          disabled={isSaveDisabled}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.farmDiary.newEntry.step3.saveEntryButton')}
          accessibilityState={{ disabled: isSaveDisabled, busy: isSubmitting }}
        >
          {isSubmitting ? (
            <ActivityIndicator size="small" color={P.white} />
          ) : (
            <CheckmarkIcon size={16} color={P.white} />
          )}
          <Text style={styles.saveButtonText}>
            {isSubmitting
              ? t('farmer.farmDiary.newEntry.step3.saving')
              : t('farmer.farmDiary.newEntry.step3.saveEntryButton')}
          </Text>
        </TouchableOpacity>
      </View>

      {/* ── Photo Source Chooser Modal (D11) ── */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        visible={isPhotoSourceModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsPhotoSourceModalOpen(false)}
      >
        <TouchableOpacity
          style={[styles.modalOverlay, { paddingBottom: insets.bottom }]}
          activeOpacity={1}
          onPress={() => setIsPhotoSourceModalOpen(false)}
        >
          <View style={styles.modalContent}>
            <Text style={styles.modalHeading}>{t('farmer.farmDiary.newEntry.step3.photoSourceTitle')}</Text>
            <TouchableOpacity
              style={styles.modalOption}
              onPress={() => {
                void handleTakeCameraPhoto();
              }}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.farmDiary.newEntry.step3.photoSourceCamera')}
            >
              <Text style={styles.modalOptionText}>{t('farmer.farmDiary.newEntry.step3.photoSourceCamera')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.modalOption}
              onPress={() => {
                void handlePickGalleryPhoto();
              }}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.farmDiary.newEntry.step3.photoSourceGallery')}
            >
              <Text style={styles.modalOptionText}>{t('farmer.farmDiary.newEntry.step3.photoSourceGallery')}</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ── Registered Worker Picker Modal ("Add Worker") ── */}
      {/* Same overlay pattern as FarmDiaryScreen's filter modals: a full-size
          backdrop button behind the card, so taps inside the card never close it. */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        testID="worker-picker-modal"
        visible={isWorkerPickerOpen}
        transparent
        animationType="fade"
        onRequestClose={handleCloseWorkerPicker}
      >
        <View style={[styles.modalOverlay, { paddingBottom: insets.bottom }]}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={handleCloseWorkerPicker}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.common.cancel')}
          />
          <View style={[styles.modalContent, styles.workerPickerContent]}>
            <Text style={styles.modalHeading}>{t('farmer.farmDiary.newEntry.step3.workerPickerTitle')}</Text>

            {workerPickerStatus === 'loading' ? (
              <View style={styles.workerPickerState}>
                <ActivityIndicator size="small" color={P.twGreen800} />
                <Text style={styles.workerRole}>{t('farmer.common.loading')}</Text>
              </View>
            ) : null}

            {workerPickerStatus === 'error' ? (
              <View style={styles.workerPickerState}>
                <Text style={styles.errorBannerText}>{t('farmer.farmDiary.newEntry.step3.workerPickerError')}</Text>
                <TouchableOpacity
                  testID="worker-picker-retry"
                  style={styles.workerPickerLinkBtn}
                  onPress={() => {
                    void loadRegisteredWorkers();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={t('farmer.common.retry')}
                >
                  <Text style={styles.continueAnywayText}>{t('farmer.common.retry')}</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {workerPickerStatus === 'ready' && registeredWorkers.length === 0 ? (
              <View style={styles.workerPickerState}>
                <Text style={styles.modalOptionText}>{t('farmer.farmDiary.newEntry.step3.workerPickerEmpty')}</Text>
              </View>
            ) : null}

            {/* The manual option stays reachable when there is nobody to pick. */}
            {workerPickerStatus === 'error' || (workerPickerStatus === 'ready' && registeredWorkers.length === 0) ? (
              <TouchableOpacity
                testID="worker-picker-add-manual"
                style={styles.workerPickerLinkBtn}
                onPress={handleAddManualWorkerFromPicker}
                accessibilityRole="button"
                accessibilityLabel={t('farmer.farmDiary.newEntry.step3.addManualWorkerButton')}
              >
                <Text style={styles.continueAnywayText}>
                  {t('farmer.farmDiary.newEntry.step3.addManualWorkerButton')}
                </Text>
              </TouchableOpacity>
            ) : null}

            {workerPickerStatus === 'ready' && registeredWorkers.length > 0 ? (
              <ScrollView style={styles.workerPickerList} keyboardShouldPersistTaps="handled">
                {registeredWorkers.map((w) => {
                  const alreadyAdded = isRegisteredWorkerAlreadyAdded(workers, w);
                  const picked = !alreadyAdded && pickedWorkerIds.includes(w.id);
                  const role = w.roleTitle?.trim() ?? '';
                  return (
                    <TouchableOpacity
                      key={w.id}
                      testID={`worker-picker-option-${w.id}`}
                      style={[
                        styles.modalOption,
                        styles.workerPickerOption,
                        picked && styles.modalOptionSelected,
                        alreadyAdded && styles.saveButtonDisabled,
                      ]}
                      onPress={() => {
                        if (!alreadyAdded) handleTogglePickedWorker(w.id);
                      }}
                      disabled={alreadyAdded}
                      activeOpacity={0.8}
                      accessibilityRole="checkbox"
                      accessibilityLabel={w.name}
                      accessibilityState={{ checked: picked, disabled: alreadyAdded }}
                    >
                      <View style={styles.workerPickerOptionInfo}>
                        <Text style={[styles.modalOptionText, picked && styles.modalOptionTextSelected]}>
                          {w.name}
                        </Text>
                        {role ? <Text style={styles.workerRole}>{role}</Text> : null}
                        {alreadyAdded ? (
                          <Text style={styles.workerRole}>
                            {t('farmer.farmDiary.newEntry.step3.workerPickerAlreadyAdded')}
                          </Text>
                        ) : null}
                      </View>
                      {picked ? (
                        <View testID={`worker-picker-tick-${w.id}`}>
                          <CheckmarkIcon size={16} color={P.twGreen800} />
                        </View>
                      ) : null}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            ) : null}

            <View style={styles.workerPickerFooter}>
              <TouchableOpacity
                testID="worker-picker-cancel"
                style={styles.backButton}
                onPress={handleCloseWorkerPicker}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={t('farmer.common.cancel')}
              >
                <Text style={styles.backButtonText}>{t('farmer.common.cancel')}</Text>
              </TouchableOpacity>
              {workerPickerStatus === 'ready' && registeredWorkers.length > 0 ? (
                <TouchableOpacity
                  testID="worker-picker-add-selected"
                  style={[styles.saveButton, pickedAddableCount === 0 && styles.saveButtonDisabled]}
                  onPress={handleAddPickedWorkers}
                  disabled={pickedAddableCount === 0}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel={t('farmer.farmDiary.newEntry.step3.workerPickerAddSelected')}
                  accessibilityState={{ disabled: pickedAddableCount === 0 }}
                >
                  <Text style={styles.saveButtonText}>
                    {t('farmer.farmDiary.newEntry.step3.workerPickerAddSelected')}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

// ─────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: P.white,
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    backgroundColor: P.white,
    borderBottomWidth: 1,
    borderBottomColor: P.slate100,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  navCircleButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: P.white,
    borderWidth: 1,
    borderColor: P.slate200,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleBox: {
    flex: 1,
    marginLeft: 14,
  },
  headerTitle: {
    color: P.slate900,
    fontSize: typography.bodyLarge,
    fontWeight: '700',
  },
  headerSubtitle: {
    color: P.slate500,
    fontSize: typography.bodySmall,
    marginTop: 2,
  },
  cancelBtnText: {
    color: P.slate600,
    fontSize: typography.body,
    fontWeight: '600',
  },

  /* 3-Segment Progress */
  progressContainer: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  progressSegment: {
    flex: 1,
    height: 3.5,
    borderRadius: 2,
  },
  progressActive: {
    backgroundColor: P.twGreen700,
  },

  scrollContainer: {
    flex: 1,
    backgroundColor: P.white,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 110,
  },

  /* Summary Card */
  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.mintTintBg,
    borderRadius: 16,
    padding: 14,
    marginBottom: 20,
  },
  summaryIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: P.white,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  summaryContent: {
    marginLeft: 12,
    flex: 1,
  },
  summaryTitle: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.slate900,
  },
  summarySubtitle: {
    fontSize: typography.bodySmall,
    color: P.slate500,
    marginTop: 2,
  },

  /* Section Headings */
  sectionHeading: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: P.slate500,
    letterSpacing: 0.6,
    marginBottom: 12,
  },

  /* Form Fields */
  fieldBlock: {
    marginBottom: 18,
  },
  fieldLabel: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.slate800,
    marginBottom: 8,
  },
  requiredAsterisk: {
    color: P.twRed500,
    fontWeight: '700',
  },

  /* Dropdown Box */
  dropdownBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: P.slate200,
    borderRadius: 12,
    paddingHorizontal: 16,
    height: 48,
    backgroundColor: P.white,
  },
  dropdownSelectedText: {
    fontSize: typography.body,
    fontWeight: '600',
    color: P.slate900,
  },

  /* Time Spent Input */
  timeSpentBox: {
    width: 140,
    height: 46,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: P.twGreen800,
    backgroundColor: P.white,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
  },
  timeSpentInput: {
    fontSize: typography.bodyLarge,
    fontWeight: '800',
    color: P.slate900,
    padding: 0,
    margin: 0,
  },
  timeSpentUnit: {
    fontSize: typography.bodySmall,
    color: P.slate600,
    marginLeft: 6,
    fontWeight: '500',
  },

  /* Workforce Container */
  workforceCard: {
    borderWidth: 1.5,
    borderColor: P.twGreen800,
    borderRadius: 16,
    padding: 16,
    backgroundColor: P.white,
    marginBottom: 22,
  },
  workforceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  workforceTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  workforceTitle: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.twGreen800,
    letterSpacing: 0.5,
  },
  workforceSubtitle: {
    fontSize: typography.bodySmall,
    color: P.slate500,
    marginTop: 4,
    marginBottom: 14,
  },

  /* Worker Card */
  workerItemBox: {
    backgroundColor: P.white,
    marginBottom: 14,
  },
  workerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  avatarCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: P.avatarMintBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.twGreen800,
  },
  workerInfoBox: {
    flex: 1,
    marginLeft: 10,
  },
  workerNameInput: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.slate900,
    padding: 0,
    margin: 0,
  },
  workerRole: {
    fontSize: typography.caption,
    color: P.slate500,
    marginTop: 1,
  },
  removeWorkerBtn: {
    padding: 6,
  },

  /* Stats Row */
  statsRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
  // Hours and wage are real input fields: a label above and a bordered, white box below (the same look as the
  // activity detail fields), so they read as editable. The wage uses the same style (no tinted card).
  statBox: {
    flex: 1,
  },
  statLabel: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.slate900,
    marginBottom: spacing.sm,
  },
  statUnit: {
    fontSize: typography.bodySmall,
    fontWeight: '600',
    color: P.slate500,
  },
  statInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1.5,
    borderColor: P.twGray200,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    height: 46,
    backgroundColor: P.white,
  },
  statInputRowError: {
    borderColor: P.twRed500,
  },
  statValueInput: {
    flex: 1,
    fontSize: typography.body,
    fontWeight: '700',
    color: P.slate900,
    padding: 0,
    margin: 0,
    minWidth: 32,
  },

  /* Add Worker Button */
  addWorkerButton: {
    height: 42,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: P.twGreen800,
    backgroundColor: P.mintTintBg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 4,
    marginBottom: 14,
  },
  addWorkerButtonText: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.twGreen800,
  },

  /* Total Cost Banner */
  totalCostBanner: {
    backgroundColor: P.darkForestBanner,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  totalCostLeft: {
    flex: 1,
  },
  totalCostTitle: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.white,
  },
  totalCostSubtitle: {
    fontSize: typography.caption,
    color: P.slate300,
    marginTop: 2,
  },
  totalCostAmount: {
    fontSize: typography.bodyLarge,
    fontWeight: '800',
    color: P.white,
  },

  /* Payment Status */
  paymentStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
  },
  paymentStatusLabel: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.slate800,
  },
  paymentPillGroup: {
    flexDirection: 'row',
    backgroundColor: P.slate100,
    borderRadius: 8,
    padding: 2,
  },
  paymentPill: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 6,
  },
  paymentPillPendingActive: {
    backgroundColor: P.twAmber100,
  },
  paymentPillPaidActive: {
    backgroundColor: P.twGreen100,
  },
  paymentPillText: {
    fontSize: typography.bodySmall,
    fontWeight: '600',
    color: P.slate500,
  },
  paymentPillTextPendingActive: {
    color: P.twAmber800,
    fontWeight: '700',
  },
  paymentPillTextPaidActive: {
    color: P.twGreen800,
    fontWeight: '700',
  },

  /* Attachments (Photos, Voice Note, Notes) */
  attachmentSection: {
    marginBottom: 20,
  },
  attachmentHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  attachmentHeaderTitle: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.slate700,
  },

  /* Photos Grid */
  photosGridRow: {
    flexDirection: 'row',
    gap: 12,
  },
  photoThumbWrapper: {
    width: 68,
    height: 68,
    borderRadius: 12,
    position: 'relative',
    overflow: 'visible',
  },
  photoThumbWrapperError: {
    borderWidth: 1.5,
    borderColor: P.twRed500,
  },
  photoThumbImage: {
    width: 68,
    height: 68,
    borderRadius: 12,
  },
  photoUploadOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoRemoveBadge: {
    position: 'absolute',
    top: -5,
    right: -5,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: P.slate800,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: P.white,
  },
  addPhotoCard: {
    width: 68,
    height: 68,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: P.twGreen500,
    backgroundColor: P.twGreen50,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Notes Text Input */
  notesTextInput: {
    borderWidth: 1,
    borderColor: P.slate200,
    borderRadius: 14,
    backgroundColor: P.white,
    minHeight: 70,
    padding: 12,
    fontSize: typography.bodySmall,
    color: P.slate900,
  },

  /* Bottom Bar */
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: P.white,
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 16,
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: P.slate100,
  },
  backButton: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: P.twGray200,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.white,
    padding: spacing.md,
  },
  backButtonText: {
    color: P.ink,
    fontSize: typography.body,
    fontWeight: '700',
  },
  saveButton: {
    flex: 1.5,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radius.pill,
    backgroundColor: P.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.md,
    gap: spacing.sm,
  },
  continueAnywayBtn: {
    marginTop: spacing.sm,
    alignSelf: 'flex-start',
  },
  continueAnywayText: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.primary,
  },
  saveButtonDisabled: {
    opacity: 0.6,
  },
  saveButtonText: {
    color: P.white,
    fontSize: typography.body,
    fontWeight: '700',
  },

  /* Errors */
  errorBanner: {
    backgroundColor: P.twRed50,
    borderWidth: 1,
    borderColor: P.twRed200,
    borderRadius: 12,
    padding: 12,
    marginBottom: 18,
  },
  errorBannerText: {
    fontSize: typography.bodySmall,
    color: P.twRed700,
    lineHeight: 18,
  },
  fieldErrorText: {
    fontSize: typography.caption,
    color: P.twRed700,
    marginTop: 6,
  },

  /* Modals */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalContent: {
    width: '100%',
    backgroundColor: P.white,
    borderRadius: 16,
    padding: 18,
    elevation: 6,
  },
  modalHeading: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.slate900,
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  modalOption: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 10,
    marginBottom: 4,
  },
  modalOptionSelected: {
    backgroundColor: P.twGreen50,
  },
  modalOptionText: {
    fontSize: typography.body,
    color: P.slate800,
    fontWeight: '500',
  },
  modalOptionTextSelected: {
    color: P.twGreen800,
    fontWeight: '700',
  },

  /* Registered Worker Picker (reuses the modal/button styles above; layout only, no new colours) */
  addManualWorkerBtn: {
    alignSelf: 'center',
    justifyContent: 'center',
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.sm,
  },
  workerPickerContent: {
    maxHeight: '80%',
  },
  workerPickerState: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.lg,
  },
  workerPickerLinkBtn: {
    alignSelf: 'center',
    justifyContent: 'center',
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.md,
  },
  workerPickerList: {
    flexShrink: 1,
  },
  workerPickerOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  workerPickerOptionInfo: {
    flex: 1,
  },
  workerPickerFooter: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.md,
  },
});

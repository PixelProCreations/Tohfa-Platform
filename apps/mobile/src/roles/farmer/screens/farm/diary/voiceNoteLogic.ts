/**
 * Pure voice-note state machine and formatting helpers (BR-272, M1).
 * Zero React or native dependencies.
 */
import type { MicPermissionResult } from '../../../native/voiceRecorder';

/** Exact 14 bar heights from the design (`farmer_new_entry_rich_details.html` l.518). */
export const VOICE_WAVEFORM_BARS: readonly number[] = [
  6, 10, 14, 8, 18, 12, 16, 9, 14, 7, 11, 15, 8, 13,
];

export const VOICE_NOTE_MIN_DURATION_MS = 1000;

export type VoiceNotePhase =
  | 'idle'
  | 'permissionDenied'
  | 'recording'
  | 'recorded'
  | 'playing';

export type VoiceNoteUploadStatus =
  | { status: 'none' }
  | { status: 'uploading'; pct: number }
  | { status: 'uploaded'; uploadId: string }
  | { status: 'failed'; message: string };

export type VoiceNoteNoticeCode =
  | 'tooShort'
  | 'limitReached'
  | 'micDenied'
  | 'micBusy';

export interface VoiceNoteState {
  phase: VoiceNotePhase;
  permissionBlocked: boolean;
  elapsedMs: number;
  positionMs: number;
  filePath: string | null;
  durationS: number;
  notice: VoiceNoteNoticeCode | null;
  upload: VoiceNoteUploadStatus;
  attached: boolean;
  serverError: string | null;
}

export type VoiceNoteEvent =
  | { type: 'recordPressed' }
  | { type: 'permissionResult'; result: MicPermissionResult; path?: string }
  | { type: 'tick'; elapsedMs: number }
  | { type: 'limitReached' }
  | { type: 'stopPressed' }
  | { type: 'playPressed' }
  | { type: 'pausePressed'; positionMs: number }
  | { type: 'playTick'; positionMs: number }
  | { type: 'playbackEnded' }
  | { type: 'deletePressed' }
  | { type: 'replaceConfirmed' }
  | { type: 'appBackgrounded' }
  | { type: 'uploadStarted' }
  | { type: 'uploadProgress'; pct: number }
  | { type: 'uploadSucceeded'; uploadId: string }
  | { type: 'uploadFailed'; message: string }
  | { type: 'attachSucceeded' }
  | { type: 'serverValidationFailed'; message: string }
  | { type: 'error'; kind: 'micBusy' | 'other'; message?: string };

export function initialVoiceNoteState(): VoiceNoteState {
  return {
    phase: 'idle',
    permissionBlocked: false,
    elapsedMs: 0,
    positionMs: 0,
    filePath: null,
    durationS: 0,
    notice: null,
    upload: { status: 'none' },
    attached: false,
    serverError: null,
  };
}

/** Formats non-negative whole seconds as `m:ss` (e.g. `0:07`, `1:00`). */
export function formatVoiceDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs < 10 ? `0${secs}` : String(secs)}`;
}

function finalizeRecording(
  state: VoiceNoteState,
  maxSeconds: number,
  reason: 'stop' | 'limit' | 'background',
): VoiceNoteState {
  if (state.phase !== 'recording') return state;
  if (state.elapsedMs < VOICE_NOTE_MIN_DURATION_MS && reason !== 'limit') {
    return {
      ...initialVoiceNoteState(),
      notice: 'tooShort',
    };
  }
  const rawSeconds = Math.round(state.elapsedMs / 1000);
  const durationS = Math.min(maxSeconds, Math.max(1, reason === 'limit' ? maxSeconds : rawSeconds));
  return {
    ...state,
    phase: 'recorded',
    positionMs: 0,
    durationS,
    notice: reason === 'limit' ? 'limitReached' : null,
    serverError: null,
  };
}

export function reduceVoiceNote(
  state: VoiceNoteState,
  event: VoiceNoteEvent,
  maxSeconds: number,
): VoiceNoteState {
  switch (event.type) {
    case 'recordPressed':
      return {
        ...state,
        notice: null,
        serverError: null,
      };
    case 'permissionResult':
      if (event.result === 'granted') {
        return {
          ...initialVoiceNoteState(),
          phase: 'recording',
          filePath: event.path ?? null,
        };
      }
      return {
        ...initialVoiceNoteState(),
        phase: 'permissionDenied',
        permissionBlocked: event.result === 'blocked',
        notice: 'micDenied',
      };
    case 'tick':
      if (state.phase !== 'recording') return state;
      return {
        ...state,
        elapsedMs: Math.max(0, event.elapsedMs),
      };
    case 'stopPressed':
      return finalizeRecording(state, maxSeconds, 'stop');
    case 'limitReached':
      return finalizeRecording(state, maxSeconds, 'limit');
    case 'appBackgrounded':
      return finalizeRecording(state, maxSeconds, 'background');
    case 'playPressed':
      if (state.phase !== 'recorded' || !state.filePath) return state;
      return {
        ...state,
        phase: 'playing',
      };
    case 'playTick':
      if (state.phase !== 'playing') return state;
      return {
        ...state,
        positionMs: Math.max(0, event.positionMs),
      };
    case 'pausePressed':
      if (state.phase !== 'playing') return state;
      return {
        ...state,
        phase: 'recorded',
        positionMs: Math.max(0, event.positionMs),
      };
    case 'playbackEnded':
      if (state.phase !== 'playing' && state.phase !== 'recorded') return state;
      return {
        ...state,
        phase: 'recorded',
        positionMs: 0,
      };
    case 'deletePressed':
    case 'replaceConfirmed':
      return initialVoiceNoteState();
    case 'uploadStarted':
      return {
        ...state,
        upload: { status: 'uploading', pct: 0 },
        serverError: null,
      };
    case 'uploadProgress':
      if (state.upload.status !== 'none' && state.upload.status !== 'uploading') return state;
      return {
        ...state,
        upload: { status: 'uploading', pct: event.pct },
      };
    case 'uploadSucceeded':
      return {
        ...state,
        upload: { status: 'uploaded', uploadId: event.uploadId },
        serverError: null,
      };
    case 'uploadFailed':
      return {
        ...state,
        upload: { status: 'failed', message: event.message },
      };
    case 'attachSucceeded':
      return {
        ...state,
        attached: true,
        serverError: null,
      };
    case 'serverValidationFailed':
      return {
        ...state,
        serverError: event.message,
      };
    case 'error':
      if (event.kind === 'micBusy') {
        return {
          ...initialVoiceNoteState(),
          notice: 'micBusy',
        };
      }
      return {
        ...initialVoiceNoteState(),
        serverError: event.message ?? null,
      };
    default:
      return state;
  }
}

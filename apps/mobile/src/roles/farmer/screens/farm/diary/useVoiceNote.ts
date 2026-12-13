/**
 * React hook managing diary voice-note recording, playback, auto-upload,
 * AppState background handling, limit enforcement, and temp file cleanup (BR-272, M1/M3).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import * as ReactNative from 'react-native';
import { t } from '../../../../../i18n/farmer';
import { FALLBACK_DIARY_VOICE_NOTE_MAX_SECONDS, getSystemConfig } from '../../../api/farmer';
import { signUpload } from '../../../api/registration';
import { uploadWithResume } from '../../../api/uploader';
import {
  deleteFile,
  isMicBusyError,
  newRecordingPath,
  pausePlayback,
  requestMicPermission,
  startPlayback,
  startRecording,
  stopPlayback,
  stopRecording,
  toFileUri,
} from '../../../native/voiceRecorder';
import {
  formatVoiceDuration,
  initialVoiceNoteState,
  reduceVoiceNote,
  VOICE_NOTE_MIN_DURATION_MS,
  type VoiceNoteEvent,
  type VoiceNoteState,
} from './voiceNoteLogic';

function readRnExport<T>(getter: () => T): T | undefined {
  try {
    return getter();
  } catch {
    return undefined;
  }
}

export interface UseVoiceNoteReturn {
  state: VoiceNoteState;
  maxSeconds: number;
  startRecord: () => Promise<void>;
  stopRecord: () => Promise<void>;
  togglePlayback: () => Promise<void>;
  deleteNote: () => Promise<void>;
  replaceNote: () => Promise<void>;
  retryUpload: () => Promise<void>;
  openMicSettings: () => Promise<void>;
  markAttached: () => void;
  setServerValidationError: (message: string) => void;
}

export function useVoiceNote(): UseVoiceNoteReturn {
  const [maxSeconds, setMaxSeconds] = useState<number>(FALLBACK_DIARY_VOICE_NOTE_MAX_SECONDS);
  const [state, setState] = useState<VoiceNoteState>(() => initialVoiceNoteState());

  const maxSecondsRef = useRef<number>(maxSeconds);
  maxSecondsRef.current = maxSeconds;
  const stateRef = useRef<VoiceNoteState>(state);
  stateRef.current = state;

  const stoppingRef = useRef<boolean>(false);
  const pathsToCleanRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef<boolean>(true);
  const savedAttachedRef = useRef<boolean>(false);

  const dispatch = useCallback((event: VoiceNoteEvent) => {
    setState((prev) => {
      const next = reduceVoiceNote(prev, event, maxSecondsRef.current);
      stateRef.current = next;
      return next;
    });
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;
    getSystemConfig()
      .then((cfg) => {
        if (!cancelled) {
          setMaxSeconds(cfg.diaryVoiceNoteMaxSeconds);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      mountedRef.current = false;
      void stopPlayback();
      if (stateRef.current.phase === 'recording') {
        void stopRecording().catch(() => undefined);
      }
      if (!savedAttachedRef.current) {
        for (const p of pathsToCleanRef.current) {
          void deleteFile(p);
        }
        pathsToCleanRef.current.clear();
      }
    };
  }, []);

  const uploadFile = useCallback(
    async (filePath: string) => {
      dispatch({ type: 'uploadStarted' });
      try {
        const resp = await fetch(toFileUri(filePath));
        const buffer = await resp.arrayBuffer();
        const bytes = new Uint8Array(buffer);

        const signed = await signUpload({
          purpose: 'DIARY_VOICE_NOTE',
          contentType: 'audio/mp4',
          sizeBytes: bytes.length,
          fileName: 'voice-note.m4a',
        });

        await uploadWithResume({
          uploadUrl: signed.uploadUrl,
          fileUrl: signed.fileUrl,
          resumable: signed.resumable ?? false,
          data: bytes,
          contentType: 'audio/mp4',
          headers: signed.headers,
          method: signed.method,
          onProgress: (pct) => {
            if (mountedRef.current) {
              dispatch({ type: 'uploadProgress', pct });
            }
          },
        });

        if (mountedRef.current) {
          dispatch({ type: 'uploadSucceeded', uploadId: signed.id });
        }
      } catch (err) {
        if (mountedRef.current) {
          const message =
            err instanceof Error && err.message
              ? err.message
              : t('farmer.farmDiary.newEntry.step3.voice.uploadFailed');
          dispatch({ type: 'uploadFailed', message });
        }
      }
    },
    [dispatch],
  );

  const finishRecording = useCallback(
    async (reason: 'stop' | 'limit' | 'background') => {
      if (stoppingRef.current || stateRef.current.phase !== 'recording') return;
      stoppingRef.current = true;
      const elapsed = stateRef.current.elapsedMs;
      const recordedPath = stateRef.current.filePath;
      try {
        await stopRecording();
      } catch {
        // Ignore stop errors and still settle state cleanly.
      }

      if (reason === 'limit') {
        dispatch({ type: 'limitReached' });
      } else if (reason === 'background') {
        dispatch({ type: 'appBackgrounded' });
      } else {
        dispatch({ type: 'stopPressed' });
      }
      stoppingRef.current = false;

      if (!recordedPath) return;
      if (elapsed < VOICE_NOTE_MIN_DURATION_MS && reason !== 'limit') {
        pathsToCleanRef.current.delete(recordedPath);
        void deleteFile(recordedPath);
        return;
      }

      const finalDurationS = Math.min(
        maxSecondsRef.current,
        Math.max(1, reason === 'limit' ? maxSecondsRef.current : Math.round(elapsed / 1000)),
      );
      const a11y = readRnExport(() => ReactNative.AccessibilityInfo);
      a11y?.announceForAccessibility?.(
        t('farmer.farmDiary.newEntry.step3.voice.recordedAnnounce', {
          duration: formatVoiceDuration(finalDurationS),
        }),
      );
      void uploadFile(recordedPath);
    },
    [dispatch, uploadFile],
  );

  useEffect(() => {
    const appState = readRnExport(() => ReactNative.AppState);
    const sub = appState?.addEventListener?.('change', (nextState) => {
      if (nextState !== 'active' && stateRef.current.phase === 'recording') {
        void finishRecording('background');
      }
    });
    return () => {
      sub?.remove();
    };
  }, [finishRecording]);

  const startRecord = useCallback(async () => {
    dispatch({ type: 'recordPressed' });
    await stopPlayback();
    const perm = await requestMicPermission();
    if (perm !== 'granted') {
      dispatch({ type: 'permissionResult', result: perm });
      return;
    }

    const path = newRecordingPath();
    pathsToCleanRef.current.add(path);
    dispatch({ type: 'permissionResult', result: 'granted', path });
    try {
      await startRecording(path, (elapsedMs) => {
        if (!mountedRef.current || stoppingRef.current) return;
        dispatch({ type: 'tick', elapsedMs });
        if (elapsedMs >= maxSecondsRef.current * 1000) {
          void finishRecording('limit');
        }
      });
    } catch (err) {
      pathsToCleanRef.current.delete(path);
      void deleteFile(path);
      if (isMicBusyError(err)) {
        dispatch({ type: 'error', kind: 'micBusy' });
      } else {
        const message = err instanceof Error ? err.message : undefined;
        dispatch({ type: 'error', kind: 'other', ...(message !== undefined ? { message } : {}) });
      }
    }
  }, [dispatch, finishRecording]);

  const stopRecord = useCallback(async () => {
    await finishRecording('stop');
  }, [finishRecording]);

  const togglePlayback = useCallback(async () => {
    const cur = stateRef.current;
    if (cur.phase === 'playing') {
      try {
        await pausePlayback();
      } catch {
        // Safe fallback
      }
      dispatch({ type: 'pausePressed', positionMs: cur.positionMs });
      return;
    }
    if (cur.phase !== 'recorded' || !cur.filePath) return;

    dispatch({ type: 'playPressed' });
    try {
      await startPlayback(
        cur.filePath,
        (posMs) => {
          if (mountedRef.current) dispatch({ type: 'playTick', positionMs: posMs });
        },
        () => {
          if (mountedRef.current) dispatch({ type: 'playbackEnded' });
        },
      );
    } catch {
      if (mountedRef.current) dispatch({ type: 'playbackEnded' });
    }
  }, [dispatch]);

  const deleteNote = useCallback(async () => {
    const oldPath = stateRef.current.filePath;
    await stopPlayback();
    dispatch({ type: 'deletePressed' });
    if (oldPath) {
      pathsToCleanRef.current.delete(oldPath);
      await deleteFile(oldPath);
    }
  }, [dispatch]);

  const replaceNote = useCallback(async () => {
    const oldPath = stateRef.current.filePath;
    await stopPlayback();
    dispatch({ type: 'replaceConfirmed' });
    if (oldPath) {
      pathsToCleanRef.current.delete(oldPath);
      await deleteFile(oldPath);
    }
    await startRecord();
  }, [dispatch, startRecord]);

  const retryUpload = useCallback(async () => {
    const path = stateRef.current.filePath;
    if (!path) return;
    await uploadFile(path);
  }, [uploadFile]);

  const openMicSettings = useCallback(async () => {
    const linking = readRnExport(() => ReactNative.Linking);
    await linking?.openSettings?.();
  }, []);

  const markAttached = useCallback(() => {
    savedAttachedRef.current = true;
    const oldPath = stateRef.current.filePath;
    dispatch({ type: 'attachSucceeded' });
    if (oldPath) {
      pathsToCleanRef.current.delete(oldPath);
      void deleteFile(oldPath);
    }
  }, [dispatch]);

  const setServerValidationError = useCallback(
    (message: string) => {
      dispatch({ type: 'serverValidationFailed', message });
    },
    [dispatch],
  );

  return {
    state,
    maxSeconds,
    startRecord,
    stopRecord,
    togglePlayback,
    deleteNote,
    replaceNote,
    retryUpload,
    openMicSettings,
    markAttached,
    setServerValidationError,
  };
}

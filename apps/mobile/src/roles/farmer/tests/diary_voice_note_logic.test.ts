/**
 * BR-272 M7 pure state machine & duration formatting tests.
 * Written test-first before M1 implementation.
 */
import { describe, expect, it } from 'vitest';
import {
  formatVoiceDuration,
  initialVoiceNoteState,
  reduceVoiceNote,
} from '../screens/farm/diary/voiceNoteLogic';

describe('BR-272 voiceNoteLogic pure state machine & formatting', () => {
  it('formats durations cleanly as m:ss', () => {
    expect(formatVoiceDuration(0)).toBe('0:00');
    expect(formatVoiceDuration(7)).toBe('0:07');
    expect(formatVoiceDuration(14)).toBe('0:14');
    expect(formatVoiceDuration(60)).toBe('1:00');
    expect(formatVoiceDuration(125)).toBe('2:05');
  });

  it('transitions permissionDenied -> recording -> recorded -> playing -> paused -> idle on delete', () => {
    let s = initialVoiceNoteState();
    expect(s.phase).toBe('idle');

    s = reduceVoiceNote(s, { type: 'permissionResult', result: 'denied' }, 60);
    expect(s.phase).toBe('permissionDenied');
    expect(s.permissionBlocked).toBe(false);
    expect(s.notice).toBe('micDenied');

    s = reduceVoiceNote(s, { type: 'permissionResult', result: 'blocked' }, 60);
    expect(s.phase).toBe('permissionDenied');
    expect(s.permissionBlocked).toBe(true);

    s = reduceVoiceNote(s, { type: 'permissionResult', result: 'granted', path: '/tmp/a.m4a' }, 60);
    expect(s.phase).toBe('recording');
    expect(s.filePath).toBe('/tmp/a.m4a');

    s = reduceVoiceNote(s, { type: 'tick', elapsedMs: 7400 }, 60);
    expect(s.elapsedMs).toBe(7400);

    s = reduceVoiceNote(s, { type: 'stopPressed' }, 60);
    expect(s.phase).toBe('recorded');
    expect(s.durationS).toBe(7);

    // Upload runs independently while playback starts/pauses/ends
    s = reduceVoiceNote(s, { type: 'uploadProgress', pct: 45 }, 60);
    expect(s.upload).toEqual({ status: 'uploading', pct: 45 });

    s = reduceVoiceNote(s, { type: 'playPressed' }, 60);
    expect(s.phase).toBe('playing');
    expect(s.upload).toEqual({ status: 'uploading', pct: 45 });

    s = reduceVoiceNote(s, { type: 'uploadSucceeded', uploadId: 'up-1' }, 60);
    expect(s.phase).toBe('playing');
    expect(s.upload).toEqual({ status: 'uploaded', uploadId: 'up-1' });

    s = reduceVoiceNote(s, { type: 'pausePressed', positionMs: 3200 }, 60);
    expect(s.phase).toBe('recorded');
    expect(s.positionMs).toBe(3200);

    s = reduceVoiceNote(s, { type: 'playbackEnded' }, 60);
    expect(s.phase).toBe('recorded');
    expect(s.positionMs).toBe(0);

    s = reduceVoiceNote(s, { type: 'deletePressed' }, 60);
    expect(s.phase).toBe('idle');
    expect(s.filePath).toBeNull();
    expect(s.upload).toEqual({ status: 'none' });
  });

  it('discards recordings under 1 s with tooShort notice', () => {
    let s = initialVoiceNoteState();
    s = reduceVoiceNote(s, { type: 'permissionResult', result: 'granted', path: '/tmp/short.m4a' }, 60);
    s = reduceVoiceNote(s, { type: 'tick', elapsedMs: 650 }, 60);
    s = reduceVoiceNote(s, { type: 'stopPressed' }, 60);
    expect(s.phase).toBe('idle');
    expect(s.filePath).toBeNull();
    expect(s.notice).toBe('tooShort');
  });

  it('auto-stops on limitReached with clamped duration and limitReached notice', () => {
    let s = initialVoiceNoteState();
    s = reduceVoiceNote(s, { type: 'permissionResult', result: 'granted', path: '/tmp/limit.m4a' }, 60);
    s = reduceVoiceNote(s, { type: 'tick', elapsedMs: 60400 }, 60);
    s = reduceVoiceNote(s, { type: 'limitReached' }, 60);
    expect(s.phase).toBe('recorded');
    expect(s.durationS).toBe(60);
    expect(s.notice).toBe('limitReached');
  });

  it('keeps recording when app goes to background while recording', () => {
    let s = initialVoiceNoteState();
    s = reduceVoiceNote(s, { type: 'permissionResult', result: 'granted', path: '/tmp/bg.m4a' }, 60);
    s = reduceVoiceNote(s, { type: 'tick', elapsedMs: 9200 }, 60);
    s = reduceVoiceNote(s, { type: 'appBackgrounded' }, 60);
    expect(s.phase).toBe('recorded');
    expect(s.durationS).toBe(9);
    expect(s.filePath).toBe('/tmp/bg.m4a');
  });

  it('handles replaceConfirmed and error/micBusy cleanly', () => {
    let s = initialVoiceNoteState();
    s = reduceVoiceNote(s, { type: 'permissionResult', result: 'granted', path: '/tmp/old.m4a' }, 60);
    s = reduceVoiceNote(s, { type: 'tick', elapsedMs: 5000 }, 60);
    s = reduceVoiceNote(s, { type: 'stopPressed' }, 60);
    s = reduceVoiceNote(s, { type: 'replaceConfirmed' }, 60);
    expect(s.phase).toBe('idle');
    expect(s.filePath).toBeNull();

    s = reduceVoiceNote(s, { type: 'error', kind: 'micBusy', message: 'busy' }, 60);
    expect(s.phase).toBe('idle');
    expect(s.notice).toBe('micBusy');

    s = reduceVoiceNote(s, { type: 'uploadFailed', message: 'Network error' }, 60);
    expect(s.upload).toEqual({ status: 'failed', message: 'Network error' });
  });
});

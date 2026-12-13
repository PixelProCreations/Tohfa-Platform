/**
 * Step 3 Voice Note UI block (BR-272, M2).
 * Built to the design's Step 3 Voice Note layout using only theme tokens.
 */
import React from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { t } from '../../../../../i18n/farmer';
import {
  authPalette as P,
  colors,
  MIN_TOUCH_TARGET,
  radius,
  spacing,
  typography,
  weights,
} from '../../../theme';
import {
  formatVoiceDuration,
  VOICE_WAVEFORM_BARS,
  type VoiceNoteState,
} from './voiceNoteLogic';

const VOICE_PLAY_CIRCLE_SIZE = 34;
const VOICE_PLAY_RADIUS = radius.pill;
const VOICE_PLAY_ICON_SIZE = 14;
const VOICE_CLOSE_SIZE = 20;
const VOICE_CLOSE_OFFSET = -spacing.sm;
const RECORD_DOT_SIZE = 8;
const BAR_WIDTH = 3;
const RECORD_CARD_MIN_HEIGHT = 64;
const RECORD_BADGE_SIZE = 44;
const RECORD_ICON_SIZE = 22;

function MicRowIcon({ color = P.twGreen800, size = 16 }: { color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"
        stroke={color}
        strokeWidth="2"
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

function PlayGlyph({ color = P.twGreen800 }: { color?: string }) {
  return (
    <Svg width={VOICE_PLAY_ICON_SIZE} height={VOICE_PLAY_ICON_SIZE} viewBox="0 0 24 24" fill="none">
      <Path d="M5 3l14 9-14 9V3z" fill={color} />
    </Svg>
  );
}

function PauseGlyph({ color = P.twGreen800 }: { color?: string }) {
  return (
    <Svg width={VOICE_PLAY_ICON_SIZE} height={VOICE_PLAY_ICON_SIZE} viewBox="0 0 24 24" fill="none">
      <Rect x="6" y="4" width="4" height="16" rx="1" fill={color} />
      <Rect x="14" y="4" width="4" height="16" rx="1" fill={color} />
    </Svg>
  );
}

function StopGlyph({ color = P.white }: { color?: string }) {
  return (
    <Svg width={VOICE_PLAY_ICON_SIZE} height={VOICE_PLAY_ICON_SIZE} viewBox="0 0 24 24" fill="none">
      <Rect x="6" y="6" width="12" height="12" rx="2" fill={color} />
    </Svg>
  );
}

function CloseGlyph({ color = P.white }: { color?: string }) {
  return (
    <Svg width={11} height={11} viewBox="0 0 24 24" fill="none">
      <Path
        d="M18 6L6 18M6 6l12 12"
        stroke={color}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export interface VoiceNoteBlockProps {
  state: VoiceNoteState;
  maxSeconds: number;
  onStartRecord: () => void;
  onStopRecord: () => void;
  onTogglePlayback: () => void;
  onDelete: () => void;
  onReplace: () => void;
  onRetryUpload: () => void;
  onOpenSettings: () => void;
}

export function VoiceNoteBlock({
  state,
  maxSeconds,
  onStartRecord,
  onStopRecord,
  onTogglePlayback,
  onDelete,
  onReplace,
  onRetryUpload,
  onOpenSettings,
}: VoiceNoteBlockProps): React.JSX.Element {
  const handleConfirmReplace = () => {
    Alert.alert(
      t('farmer.farmDiary.newEntry.step3.voice.replaceTitle'),
      t('farmer.farmDiary.newEntry.step3.voice.replaceBody'),
      [
        { text: t('farmer.farmDiary.newEntry.step3.voice.cancel'), style: 'cancel' },
        {
          text: t('farmer.farmDiary.newEntry.step3.voice.replaceConfirm'),
          style: 'destructive',
          onPress: onReplace,
        },
      ],
    );
  };

  const handleConfirmDelete = () => {
    Alert.alert(
      t('farmer.farmDiary.newEntry.step3.voice.deleteTitle'),
      t('farmer.farmDiary.newEntry.step3.voice.deleteBody'),
      [
        { text: t('farmer.farmDiary.newEntry.step3.voice.cancel'), style: 'cancel' },
        {
          text: t('farmer.farmDiary.newEntry.step3.voice.deleteConfirm'),
          style: 'destructive',
          onPress: onDelete,
        },
      ],
    );
  };

  const totalMs = Math.max(1, state.durationS * 1000);
  const progressRatio = state.phase === 'playing' ? Math.min(1, state.positionMs / totalMs) : 0;
  const activeBarsCount = Math.round(progressRatio * VOICE_WAVEFORM_BARS.length);

  return (
    <View>
      {state.phase === 'recording' ? (
        <View style={styles.voiceNoteCard}>
          <TouchableOpacity
            style={styles.voiceStopBtn}
            onPress={onStopRecord}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.farmDiary.newEntry.step3.voice.stop')}
          >
            <StopGlyph color={P.white} />
          </TouchableOpacity>

          <View style={styles.recordingDot} />

          <View style={styles.waveformContainer}>
            {VOICE_WAVEFORM_BARS.map((height, i) => (
              <View key={`rec_bar_${i}`} style={[styles.waveformBar, { height }]} />
            ))}
          </View>

          <Text style={styles.voiceDurationText}>
            {t('farmer.farmDiary.newEntry.step3.voice.recordingOf', {
              elapsed: formatVoiceDuration(Math.floor(state.elapsedMs / 1000)),
              max: formatVoiceDuration(maxSeconds),
            })}
          </Text>
        </View>
      ) : null}

      {state.phase === 'recorded' || state.phase === 'playing' ? (
        <>
          <View style={styles.voiceNoteCardWrap}>
            <View style={styles.voiceNoteCard}>
              <TouchableOpacity
                style={styles.voicePlayBtn}
                onPress={onTogglePlayback}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={
                  state.phase === 'playing'
                    ? t('farmer.farmDiary.newEntry.step3.voice.pause')
                    : t('farmer.farmDiary.newEntry.step3.playVoiceNoteLabel')
                }
              >
                {state.phase === 'playing' ? (
                  <PauseGlyph color={P.twGreen800} />
                ) : (
                  <PlayGlyph color={P.twGreen800} />
                )}
              </TouchableOpacity>

              <View style={styles.waveformContainer}>
                {VOICE_WAVEFORM_BARS.map((height, i) => (
                  <View
                    key={`bar_${i}`}
                    style={[
                      styles.waveformBar,
                      i < activeBarsCount ? styles.waveformBarActive : null,
                      { height },
                    ]}
                  />
                ))}
              </View>

              <Text style={styles.voiceDurationText}>
                {formatVoiceDuration(state.durationS)}
              </Text>
            </View>

            <TouchableOpacity
              style={styles.deleteBtn}
              onPress={handleConfirmDelete}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.farmDiary.newEntry.step3.voice.delete')}
            >
              <CloseGlyph color={P.white} />
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={styles.micRowBtn}
            onPress={handleConfirmReplace}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.farmDiary.newEntry.step3.voice.recordAnother')}
          >
            <MicRowIcon color={P.twGreen800} />
            <Text style={styles.micRowText}>
              {t('farmer.farmDiary.newEntry.step3.voice.recordAnother')}
            </Text>
          </TouchableOpacity>
        </>
      ) : null}

      {state.phase === 'idle' || state.phase === 'permissionDenied' ? (
        <TouchableOpacity
          style={styles.recordCardBtn}
          onPress={onStartRecord}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.farmDiary.newEntry.step3.voice.record')}
          testID="diary-voice-record"
        >
          <View style={styles.recordBadge}>
            <MicRowIcon color={P.white} size={RECORD_ICON_SIZE} />
          </View>
          <View style={styles.recordTextCol}>
            <Text style={styles.recordTitle}>{t('farmer.farmDiary.newEntry.step3.voice.record')}</Text>
            <Text style={styles.recordHint}>
              {t('farmer.farmDiary.newEntry.step3.voice.recordHint', { seconds: maxSeconds })}
            </Text>
          </View>
        </TouchableOpacity>
      ) : null}

      {state.phase === 'permissionDenied' ? (
        <View style={styles.statusRow}>
          <Text style={styles.statusErrorText}>
            {t('farmer.farmDiary.newEntry.step3.voice.micDenied')}
          </Text>
          {state.permissionBlocked ? (
            <TouchableOpacity
              onPress={onOpenSettings}
              style={styles.inlineActionBtn}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.farmDiary.newEntry.step3.voice.openSettings')}
            >
              <Text style={styles.inlineActionText}>
                {t('farmer.farmDiary.newEntry.step3.voice.openSettings')}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {state.notice === 'tooShort' ? (
        <Text style={styles.statusMutedText}>
          {t('farmer.farmDiary.newEntry.step3.voice.tooShort')}
        </Text>
      ) : null}
      {state.notice === 'limitReached' ? (
        <Text style={styles.statusMutedText}>
          {t('farmer.farmDiary.newEntry.step3.voice.limitReached', { seconds: maxSeconds })}
        </Text>
      ) : null}
      {state.notice === 'micBusy' ? (
        <Text style={styles.statusErrorText}>
          {t('farmer.farmDiary.newEntry.step3.voice.micBusy')}
        </Text>
      ) : null}

      {state.upload.status === 'uploading' ? (
        <Text style={styles.statusMutedText}>
          {t('farmer.farmDiary.newEntry.step3.voice.uploading', { pct: state.upload.pct })}
        </Text>
      ) : null}
      {state.upload.status === 'failed' ? (
        <View style={styles.statusRow}>
          <Text style={styles.statusErrorText}>
            {t('farmer.farmDiary.newEntry.step3.voice.uploadFailed')}
          </Text>
          <TouchableOpacity
            onPress={onRetryUpload}
            style={styles.inlineActionBtn}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.farmDiary.newEntry.step3.voice.retry')}
          >
            <Text style={styles.inlineActionText}>
              {t('farmer.farmDiary.newEntry.step3.voice.retry')}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {state.serverError ? (
        <Text style={styles.statusErrorText}>{state.serverError}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  voiceNoteCardWrap: {
    position: 'relative',
  },
  voiceNoteCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: P.slate200,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: P.white,
    gap: spacing.sm,
  },
  voicePlayBtn: {
    width: VOICE_PLAY_CIRCLE_SIZE,
    height: VOICE_PLAY_CIRCLE_SIZE,
    borderRadius: VOICE_PLAY_RADIUS,
    backgroundColor: P.mintTintBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voiceStopBtn: {
    width: VOICE_PLAY_CIRCLE_SIZE,
    height: VOICE_PLAY_CIRCLE_SIZE,
    borderRadius: VOICE_PLAY_RADIUS,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordingDot: {
    width: RECORD_DOT_SIZE,
    height: RECORD_DOT_SIZE,
    borderRadius: radius.pill,
    backgroundColor: colors.danger,
  },
  waveformContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginLeft: spacing.xs,
  },
  waveformBar: {
    width: BAR_WIDTH,
    borderRadius: radius.xs,
    backgroundColor: P.waveformBarBg,
  },
  waveformBarActive: {
    backgroundColor: P.twGreen800,
  },
  voiceDurationText: {
    fontSize: typography.caption,
    fontWeight: weights.semibold,
    color: P.slate500,
    marginLeft: spacing.sm,
  },
  deleteBtn: {
    position: 'absolute',
    top: VOICE_CLOSE_OFFSET,
    right: VOICE_CLOSE_OFFSET,
    width: VOICE_CLOSE_SIZE,
    height: VOICE_CLOSE_SIZE,
    borderRadius: radius.pill,
    backgroundColor: P.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Idle "record" button: a full-width tappable card (dashed green border like Add Worker / Add photo,
  // a round mic badge, a title and a short hint) so it reads clearly as a button.
  recordCardBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: RECORD_CARD_MIN_HEIGHT,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: P.twGreen800,
    backgroundColor: P.mintTintBg,
    marginTop: spacing.xs,
  },
  recordBadge: {
    width: RECORD_BADGE_SIZE,
    height: RECORD_BADGE_SIZE,
    borderRadius: radius.pill,
    backgroundColor: P.twGreen800,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordTextCol: {
    flex: 1,
  },
  recordTitle: {
    fontSize: typography.body,
    fontWeight: weights.bold,
    color: P.twGreen800,
  },
  recordHint: {
    fontSize: typography.caption,
    color: P.slate500,
    marginTop: spacing.xs,
  },
  micRowBtn: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  micRowText: {
    fontSize: typography.caption,
    fontWeight: weights.bold,
    color: P.twGreen800,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  statusMutedText: {
    fontSize: typography.caption,
    color: P.slate500,
    marginTop: spacing.xs,
  },
  statusErrorText: {
    fontSize: typography.caption,
    fontWeight: weights.semibold,
    color: colors.danger,
    marginTop: spacing.xs,
  },
  inlineActionBtn: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: P.twGreen800,
  },
  inlineActionText: {
    fontSize: typography.caption,
    fontWeight: weights.bold,
    color: P.twGreen800,
  },
});

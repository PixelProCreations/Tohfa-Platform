/**
 * "How's the app working for you?" on the Help & Support home: a star rating
 * and an optional comment, sent as a real help-desk ticket (BR-60,
 * POST /farmers/me/support-tickets).
 *
 * The thank-you is shown only after the server answers 2xx; on any failure the
 * typed text stays so the farmer can retry, and the error is shown.
 */
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { authPalette as P, MIN_TOUCH_TARGET, radius, spacing, typography, weights } from '../../../theme';
import { maxLength, useFieldValidation, type FieldRules } from '../../../utils/validation';
import { t } from '../../../../../i18n/farmer';
import { formatErrorMessage } from '../../../../../shell/api/client';
import { createSupportTicket } from '../../../api/supportTickets';

/**
 * Feedback is sent as a support ticket (CreateSupportTicketRequest: description
 * max 2000, which this cap plus the rating line stays under).
 */
const FEEDBACK_MAX_LENGTH = 1000;
const FEEDBACK_RULES: FieldRules<'feedback'> = { feedback: [maxLength(FEEDBACK_MAX_LENGTH)] };
const STARS = [1, 2, 3, 4, 5] as const;
const DEFAULT_RATING = 4;

function StarIcon({ size = 28, filled = false }: { size?: number; filled?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? P.twAmber500 : P.twGray200}>
      <Path
        d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"
        stroke={filled ? P.twAmber500 : P.twGray300}
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function AppFeedbackCard(): React.JSX.Element {
  const [rating, setRating] = useState<number>(DEFAULT_RATING);
  const [feedbackText, setFeedbackText] = useState('');
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // A ref, not only state: a second tap before React re-renders must not send twice.
  const sendingRef = useRef(false);

  const validation = useFieldValidation<'feedback'>({
    values: { feedback: feedbackText },
    rules: FEEDBACK_RULES,
  });

  // The written comment is optional: a star rating alone is sent. The rating line keeps the ticket
  // description non-empty, which CreateSupportTicketRequest requires.
  const submit = async (): Promise<void> => {
    if (sendingRef.current) return;
    if (!validation.validateAll().valid) return;
    const text = feedbackText.trim();
    const ratingLine = t('farmer.support.feedback.ratingLine', { rating });
    sendingRef.current = true;
    setSending(true);
    setFeedbackError(null);
    try {
      await createSupportTicket({
        categoryCode: 'OTHER',
        subject: t('farmer.support.feedback.subject', { rating }),
        description: text ? `${ratingLine}\n\n${text}` : ratingLine,
      });
      setFeedbackText('');
      Alert.alert(t('farmer.support.feedback.successTitle'), t('farmer.support.feedback.successBody', { rating }));
    } catch (err: unknown) {
      setFeedbackError(formatErrorMessage(err, t('farmer.support.feedback.failed')));
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const invalid = validation.messageFor('feedback');
  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t('farmer.support.feedback.title')}</Text>
      <View style={styles.starsRow}>
        {STARS.map((star) => (
          <TouchableOpacity
            key={star}
            onPress={() => setRating(star)}
            activeOpacity={0.7}
            style={styles.star}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.support.feedback.star', { rating: star })}
            accessibilityState={{ selected: star === rating }}
          >
            <StarIcon size={28} filled={star <= rating} />
          </TouchableOpacity>
        ))}
      </View>

      <TextInput
        style={styles.input}
        value={feedbackText}
        onChangeText={(value) => {
          setFeedbackText(value);
          setFeedbackError(null);
        }}
        onBlur={() => validation.onBlur('feedback')}
        maxLength={FEEDBACK_MAX_LENGTH + 100}
        placeholder={t('farmer.support.feedback.placeholder')}
        accessibilityLabel={t('farmer.support.feedback.placeholder')}
        placeholderTextColor={P.stoneMuted}
        multiline
        numberOfLines={3}
        editable={!sending}
      />
      {invalid ? <Text style={styles.error}>{invalid}</Text> : null}
      {feedbackError !== null ? <Text style={styles.error}>{feedbackError}</Text> : null}

      <TouchableOpacity
        style={styles.submit}
        onPress={() => void submit()}
        activeOpacity={0.85}
        disabled={sending}
        accessibilityRole="button"
        accessibilityLabel={t('farmer.support.feedback.submit')}
        accessibilityState={{ disabled: sending, busy: sending }}
      >
        {sending ? (
          <ActivityIndicator color={P.weatherCloudWhite} />
        ) : (
          <Text style={styles.submitText}>{t('farmer.support.feedback.submit')}</Text>
        )}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: P.weatherCloudWhite,
    borderWidth: 1,
    borderColor: P.sageBorder,
    borderRadius: radius.xl,
    padding: spacing.mdLg,
    marginBottom: spacing.lg,
  },
  title: { fontSize: typography.body, fontWeight: weights.bold, color: P.nearBlackDark2, marginBottom: spacing.md },
  starsRow: { flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.md },
  star: { width: MIN_TOUCH_TARGET, height: MIN_TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' },
  input: {
    backgroundColor: P.creamTint1,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: P.sageBorder,
    paddingHorizontal: spacing.mdLg,
    paddingVertical: spacing.smMd,
    fontSize: typography.body,
    color: P.nearBlackDark2,
    minHeight: MIN_TOUCH_TARGET + spacing.xl,
    textAlignVertical: 'top',
    marginBottom: spacing.md,
  },
  error: { color: P.red600, fontSize: typography.bodySmall, fontWeight: weights.semibold, marginBottom: spacing.smMd },
  submit: {
    backgroundColor: P.greenDeep2,
    borderRadius: radius.lg,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitText: { fontSize: typography.body, fontWeight: weights.bold, color: P.weatherCloudWhite },
});

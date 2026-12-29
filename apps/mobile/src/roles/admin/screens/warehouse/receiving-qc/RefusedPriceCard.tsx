/**
 * BR-335.13: the three ways on after a farmer refused the price offered at the
 * quality check, or let it lapse. Part of the receipt detail; built from the
 * same parts as Close Short (ShipmentDetailScreen).
 *
 * `decision` is the server's: it is sent only while the choice is open, so the
 * card disappears as soon as anyone has chosen. Buying and returning ask once
 * more first, because neither can be undone here. `can` only decides what is
 * worth rendering; the server checks the permission, the warehouse and the
 * state again (CLAUDE.md 2.1).
 */
import React, { useRef, useState } from 'react';
import { Alert, StyleSheet, Text, TextInput, View } from 'react-native';
import { format } from '@tohfa/shared-types';

import { adminErrorKey } from '../../../api/errors';
import {
  DELIVERY_REJECTION_REASONS,
  type CounterOfferCreate,
  type DeliveryRejectionReason,
  type RefusedPriceDecisionDto,
  type ReturnToFarmerCreate,
} from '../../../api/receiving';
import { t, type TranslationKey } from '../../../i18n';
import { formatKg } from '../../../money/quantity';
import { adminColors, adminRadius, adminSpacing, adminType } from '../../../theme';
import { ChipGroup, InfoNote, SectionTitle, WalletButton } from '../wallet-cashtopup/WalletParts';
import { REJECTION_REASON_LABEL, buildCounterOfferBody } from './mappers';
import { RECEIVING_CODES } from './ReceivingParts';

/** The API's limit on the note and the message. */
const NOTE_MAX = 500;

export interface RefusedPriceCardProps {
  can: (code: string) => boolean;
  /** GET /admin/goods-receipts/{id} `priceDecision`; null when there is nothing to choose. */
  decision: RefusedPriceDecisionDto | null;
  /** What passed the check: the weight all three choices are about. */
  acceptedGrams: number | null;
  onBuy: () => Promise<unknown>;
  onOffer: (body: CounterOfferCreate) => Promise<unknown>;
  onReturn: (body: ReturnToFarmerCreate) => Promise<unknown>;
}

export function RefusedPriceCard({ can, decision, acceptedGrams, onBuy, onOffer, onReturn }: RefusedPriceCardProps) {
  const [form, setForm] = useState<'none' | 'offer' | 'return'>('none');
  const [price, setPrice] = useState('');
  const [message, setMessage] = useState('');
  const [reason, setReason] = useState<DeliveryRejectionReason | undefined>(undefined);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState<TranslationKey | null>(null);
  const sendingRef = useRef(false);

  if (!can(RECEIVING_CODES.counterOffer)) return null;

  const send = async (write: () => Promise<unknown>, success: TranslationKey) => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setError(null);
    try {
      await write();
      setDone(success);
      setForm('none');
    } catch (err) {
      setError(err);
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const errorLine = error !== null ? <Text style={styles.errorText}>{t(adminErrorKey(error))}</Text> : null;
  if (done !== null) return <InfoNote tone="success">{t(done)}</InfoNote>;
  // Someone else chose first: the refreshed receipt has no decision, and the refusal still needs saying.
  if (decision === null || acceptedGrams === null) return errorLine;

  const qty = formatKg(acceptedGrams);
  const agreed = format(decision.agreedPricePerKg);
  const offerBody = buildCounterOfferBody({ priceInput: price, quantityGrams: acceptedGrams, message });
  const ask = (title: TranslationKey, body: string, action: TranslationKey, onConfirm: () => void) =>
    Alert.alert(t(title), body, [
      { text: t('receiving.refused.cancel'), style: 'cancel' },
      { text: t(action), onPress: onConfirm },
    ]);

  const confirmBuy = () =>
    ask('receiving.refused.buy', t('receiving.refused.buyBody', { qty, price: agreed }), 'receiving.refused.buy', () =>
      void send(onBuy, 'receiving.refused.bought'),
    );
  const confirmReturn = () => {
    if (reason === undefined) return;
    const trimmed = note.trim();
    const body: ReturnToFarmerCreate = { reasonCode: reason, ...(trimmed === '' ? {} : { note: trimmed }) };
    ask(
      'receiving.refused.return',
      t('receiving.refused.returnBody', { reason: t(REJECTION_REASON_LABEL[reason]) }),
      'receiving.refused.returnConfirm',
      () => void send(() => onReturn(body), 'receiving.refused.returned'),
    );
  };
  const textField = (value: string, onChangeText: (next: string) => void) => (
    <TextInput
      style={[styles.input, styles.multiline]}
      multiline
      numberOfLines={3}
      maxLength={NOTE_MAX}
      value={value}
      onChangeText={onChangeText}
      editable={!sending}
    />
  );
  const formButtons = (label: TranslationKey, onPress: () => void, ready: boolean) => (
    <View style={[styles.actions, styles.row]}>
      <WalletButton flex variant="neutral" label={t('receiving.refused.cancel')} onPress={() => setForm('none')} disabled={sending} />
      <WalletButton flex label={t(sending ? 'receiving.refused.sending' : label)} onPress={onPress} disabled={sending || !ready} />
    </View>
  );

  return (
    <>
      <SectionTitle>{t('receiving.refused.title')}</SectionTitle>
      <View style={styles.card}>
        <Text style={styles.meta}>
          {t(decision.lastOffer === 'LAPSED' ? 'receiving.refused.lapsedLine' : 'receiving.refused.refusedLine', {
            offered: format(decision.offeredPricePerKg),
            agreed,
            qty,
          })}
        </Text>

        {form === 'none' ? (
          <View style={styles.actions}>
            <WalletButton label={t('receiving.refused.buy')} onPress={confirmBuy} disabled={sending} />
            {decision.canOfferAgain ? (
              <WalletButton variant="outline" label={t('receiving.refused.offer')} onPress={() => setForm('offer')} disabled={sending} />
            ) : (
              <Text style={styles.meta}>{t('receiving.refused.noRounds')}</Text>
            )}
            <WalletButton variant="outline" label={t('receiving.refused.return')} onPress={() => setForm('return')} disabled={sending} />
          </View>
        ) : null}

        {form === 'offer' ? (
          <>
            <Text style={styles.fieldLabel}>{t('receiving.refused.priceLabel')}</Text>
            <TextInput
              style={styles.input}
              value={price}
              onChangeText={(next) => setPrice(next.replace(/[^0-9.]/g, ''))}
              keyboardType="decimal-pad"
              placeholder="0.00"
              placeholderTextColor={adminColors.placeholder}
              editable={!sending}
            />
            <Text style={styles.fieldLabel}>{t('receiving.refused.messageLabel')}</Text>
            {textField(message, setMessage)}
            {formButtons(
              'receiving.refused.offerSend',
              () => {
                if (offerBody !== null) void send(() => onOffer(offerBody), 'receiving.token.offerSent');
              },
              offerBody !== null,
            )}
          </>
        ) : null}

        {form === 'return' ? (
          <>
            <Text style={styles.fieldLabel}>{t('receiving.refused.reasonLabel')}</Text>
            <ChipGroup<DeliveryRejectionReason | ''>
              options={DELIVERY_REJECTION_REASONS}
              value={reason ?? ''}
              onChange={(next) => {
                if (next !== '') setReason(next);
              }}
              labelOf={(option) => (option === '' ? '' : t(REJECTION_REASON_LABEL[option]))}
            />
            <Text style={styles.fieldLabel}>{t('receiving.refused.noteLabel')}</Text>
            {textField(note, setNote)}
            {formButtons('receiving.refused.returnConfirm', confirmReturn, reason !== undefined)}
          </>
        ) : null}
        {errorLine}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.md,
    marginBottom: adminSpacing.lg,
  },
  meta: { ...adminType.rowMeta, color: adminColors.muted },
  fieldLabel: { ...adminType.caption, color: adminColors.ink, fontWeight: '700', marginTop: adminSpacing.md, marginBottom: adminSpacing.xs },
  input: {
    ...adminType.body,
    color: adminColors.ink,
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    padding: adminSpacing.md,
  },
  multiline: { textAlignVertical: 'top' },
  actions: { marginTop: adminSpacing.md, gap: adminSpacing.sm },
  row: { flexDirection: 'row' },
  errorText: { ...adminType.rowMeta, color: adminColors.danger.text, marginTop: adminSpacing.sm },
});

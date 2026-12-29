/**
 * BR-335: the farmer brings the goods and a six-digit token. This step sends
 * the token (in a request body, never a URL) and opens the accepted offer it
 * belongs to; receiving and the quality check then run in the wizard. A Sub
 * scope sends its own warehouse (BR-30); the Main view may pick one, which the
 * server asks for only when the token is not enough to tell the delivery apart.
 *
 * Gate: inventory.goods_receipt.record. Wrong tokens are counted by the server.
 */
import React, { useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type { DeliveryTokenLookupDto, DeliveryTokenLookupInput } from '../../../api/receiving';
import type { WarehouseOption } from '../../../api/warehouseList';
import { t } from '../../../i18n';
import { adminColors, adminRadius, adminSpacing, adminType } from '../../../theme';
import {
  ChipGroup,
  InfoNote,
  ScopeHeader,
  SectionTitle,
  WalletButton,
  WalletFooter,
  WalletScreen,
  walletLayout,
} from '../wallet-cashtopup/WalletParts';
import { DELIVERY_TOKEN_LENGTH, deliveryTokenProblem, isMainScope, tokenLookupErrorKey } from './mappers';
import { PermissionNote, RECEIVING_CODES } from './ReceivingParts';
import type { WarehouseScreenBaseProps } from './types';

const ALL_WAREHOUSES = 'All';

export interface TokenEntryScreenProps extends WarehouseScreenBaseProps {
  /** The warehouse the lookup starts with: a Sub scope's own, or the Main pick. */
  warehouseId: string | undefined;
  /** Main: the warehouses to pick from (GET /warehouses). Never given to a Sub scope (BR-30). */
  warehouseOptions?: readonly Pick<WarehouseOption, 'warehouseId' | 'warehouseName'>[] | undefined;
  lookup: (input: DeliveryTokenLookupInput) => Promise<DeliveryTokenLookupDto>;
  onFound: (offer: DeliveryTokenLookupDto, token: string) => void;
}

export function TokenEntryScreen({ scope, can, onBack, warehouseId, warehouseOptions = [], lookup, onFound }: TokenEntryScreenProps) {
  const [token, setToken] = useState('');
  const [picked, setPicked] = useState(warehouseId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // A ref, not only state: a second tap in the same frame must not count as a second attempt.
  const busyRef = useRef(false);
  const mainView = isMainScope(scope);

  const header = {
    title: t('receiving.token.title'),
    onBack,
    headerExtra: <ScopeHeader scope={scope} label={mainView ? undefined : scope.warehouseName ?? scope.warehouseId} />,
  };

  if (!can(RECEIVING_CODES.receiptRecord)) {
    return (
      <WalletScreen {...header}>
        <View style={walletLayout.scrollContent}>
          <PermissionNote message={t('receiving.dashboard.noRecordPermission')} />
        </View>
      </WalletScreen>
    );
  }

  const submit = async () => {
    if (busyRef.current || deliveryTokenProblem(token)) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      onFound(await lookup({ token, warehouseId: picked }), token);
    } catch (err) {
      setError(err);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <WalletScreen
      {...header}
      footer={
        <WalletFooter>
          <WalletButton
            label={t(busy ? 'receiving.token.checking' : 'receiving.token.continue')}
            disabled={busy || deliveryTokenProblem(token)}
            onPress={() => void submit()}
          />
        </WalletFooter>
      }
    >
      <ScrollView contentContainerStyle={walletLayout.scrollContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <SectionTitle>{t('receiving.token.label')}</SectionTitle>
        <TextInput
          style={styles.input}
          value={token}
          onChangeText={(value) => {
            setToken(value.replace(/\D/g, ''));
            setError(null);
          }}
          keyboardType="number-pad"
          maxLength={DELIVERY_TOKEN_LENGTH}
          editable={!busy}
          accessibilityLabel={t('receiving.token.label')}
        />
        {error !== null ? <Text style={styles.problem}>{t(tokenLookupErrorKey(error))}</Text> : null}

        {mainView && warehouseOptions.length > 0 ? (
          <>
            <SectionTitle>{t('receiving.filters.warehouse')}</SectionTitle>
            <ChipGroup
              options={[ALL_WAREHOUSES, ...warehouseOptions.map((w) => w.warehouseId)]}
              value={picked ?? ALL_WAREHOUSES}
              onChange={(id) => setPicked(id === ALL_WAREHOUSES ? undefined : id)}
              labelOf={(id) =>
                id === ALL_WAREHOUSES ? t('filters.warehouse.all') : warehouseOptions.find((w) => w.warehouseId === id)?.warehouseName ?? id
              }
            />
          </>
        ) : null}

        <InfoNote tone="brandSoft">{t('receiving.token.hint')}</InfoNote>
      </ScrollView>
    </WalletScreen>
  );
}

const styles = StyleSheet.create({
  input: {
    ...adminType.title,
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    padding: adminSpacing.md,
    color: adminColors.ink,
    marginBottom: adminSpacing.sm,
  },
  problem: { ...adminType.rowMeta, color: adminColors.danger.text, marginBottom: adminSpacing.sm },
});

/**
 * Market open / close as its own screen, for an admin whose home has no market
 * card: the existing card (BR-296) and the existing schedule form behind it.
 */
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';

import type { UpcomingScheduleGroup } from '../../api/marketControlModel';
import { BackArrowIcon } from '../../components/AdminIcons';
import { t } from '../../i18n';
import type { Can } from '../../permissions/can';
import { adminColors, adminSpacing, adminType } from '../../theme';
import { useFlowBack } from '../warehouse/useFlowBack';
import { MarketControlCard } from './MarketControlCard';
import { ScheduleMarketOpenCloseScreen } from './ScheduleMarketOpenCloseScreen';

export interface MarketControlScreenProps {
  can: Can;
  onBack: () => void;
}

export function MarketControlScreen({ can, onBack }: MarketControlScreenProps) {
  const [schedule, setSchedule] = useState<{ edit?: UpcomingScheduleGroup | undefined } | null>(null);
  useFlowBack(() => {
    if (schedule === null) return false;
    setSchedule(null);
    return true;
  });

  if (schedule !== null) {
    const { edit } = schedule;
    return (
      <ScheduleMarketOpenCloseScreen
        can={can}
        initialMode={edit?.mode === 'CLOSE' ? 'close' : 'open'}
        initialDate={edit?.scheduleDate}
        initialTime={edit?.scheduleTime}
        initialRepeat={edit?.repeatRule}
        initialNotes={edit?.notes ?? undefined}
        replaceMembers={edit?.members}
        onBack={() => setSchedule(null)}
      />
    );
  }
  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
      <View style={styles.header}>
        <TouchableOpacity
          testID="marketControl.back"
          onPress={onBack}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('moduleWiring.back')}
        >
          <BackArrowIcon size={adminSpacing.xl} color={adminColors.onBrand} />
        </TouchableOpacity>
        <Text style={styles.title}>{t('moduleWiring.market.title')}</Text>
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <MarketControlCard can={can} onOpenSchedule={(edit) => setSchedule({ edit })} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: adminColors.canvas },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.brand,
    padding: adminSpacing.md,
    gap: adminSpacing.sm,
  },
  title: { ...adminType.title, color: adminColors.onBrand },
  body: { padding: adminSpacing.md },
});

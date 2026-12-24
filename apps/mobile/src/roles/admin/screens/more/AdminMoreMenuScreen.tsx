/**
 * The shared admin "More" menu: one screen for every admin role.
 *
 * Ported from the design (origin/tofhafarmfin-rbac AdminMoreMenuScreen): the
 * brand header with a back arrow, then one card row per destination with the
 * design's icon, label and chevron. The design chose between two row lists by
 * role name; here the rows come from moreMenuRows.ts, gated by rbac.json
 * codes (`can`), by what the host can open (`handlers`), and by what the host
 * already shows as a bottom tab (`hiddenRows`). See visibleMoreRows.
 *
 * The host owns navigation: this screen never decides where a row goes, it
 * calls the handler the host passed for that row.
 */
import React, { useEffect, useState } from 'react';
import { Alert, BackHandler, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import { AdminConfirmDialog } from '../../components';
import type { Can } from '../../permissions/can';
import { t } from '../../i18n';
import { adminColors } from '../../theme';
import { BackArrowWhiteIcon, ChevronRightIcon, MORE_ROW_ICONS } from './moreMenuIcons';
import {
  MORE_GROUPS,
  groupMoreRows,
  moreRowDef,
  visibleMoreRows,
  type MoreRowHandlers,
  type MoreRowId,
} from './moreMenuRows';
import { moreMenuStyles as styles } from './moreMenuStyles';

export type { MoreRowId } from './moreMenuRows';
export { visibleMoreRows } from './moreMenuRows';

export interface AdminMoreMenuScreenProps {
  onBack: () => void;
  /** Permission check from /auth/me. Missing means no code-gated rows (fail closed). */
  can: Can;
  /** What each row opens. A row with no handler still shows; it toasts "Not available yet" on press. */
  handlers: MoreRowHandlers;
  /** Rows the host already offers elsewhere (e.g. a bottom tab). */
  hiddenRows?: MoreRowId[];
  /** True when /auth/me says the user holds more than one role. */
  canSwitchRole?: boolean;
  onLogout: () => void;
  /**
   * Draw the rows under the Super Admin More screen's section headers
   * (Farm & Produce, Sales & Money, People, System). Off by default so the
   * other admin hosts keep the flat list they were designed with.
   */
  grouped?: boolean | undefined;
}

function groupTitleKey(id: (typeof MORE_GROUPS)[number]['id']) {
  const def = MORE_GROUPS.find((g) => g.id === id);
  if (!def) throw new Error(`Unknown More group: ${id}`);
  return def.titleKey;
}

export function AdminMoreMenuScreen({
  onBack,
  can,
  handlers,
  hiddenRows,
  canSwitchRole,
  onLogout,
  grouped = false,
}: AdminMoreMenuScreenProps) {
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);

  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  const confirmLogout = () => {
    setShowLogoutConfirm(true);
  };
  const LogoutIcon = MORE_ROW_ICONS.logout;

  const rows = visibleMoreRows({ can, handlers, hiddenRows, canSwitchRole, onLogout });

  const onPressRow = (id: MoreRowId) => {
    if (id === 'logout') {
      confirmLogout();
      return;
    }
    const opener = handlers[id];
    if (opener) {
      opener();
    } else {
      Alert.alert(t('tohfaHome.notAvailable.title'), t('tohfaHome.notAvailable.body'));
    }
  };

  const renderRow = (id: MoreRowId) => {
    const Icon = MORE_ROW_ICONS[id];
    const label = t(moreRowDef(id).labelKey);
    return (
      <TouchableOpacity
        key={id}
        testID={`moreMenu.row.${id}`}
        style={styles.menuItemCard}
        onPress={() => onPressRow(id)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        <View style={styles.menuItemLeft}>
          <View style={styles.menuIconBox}>
            <Icon />
          </View>
          <Text style={[styles.menuItemLabel, id === 'logout' && styles.menuItemLabelDanger]}>{label}</Text>
        </View>
        <ChevronRightIcon />
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      <View style={styles.headerBanner}>
        <TouchableOpacity
          testID="moreMenu.back"
          style={styles.headerBackBtn}
          onPress={onBack}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={t('moreMenu.back')}
        >
          <BackArrowWhiteIcon />
          <Text style={styles.headerTitle}>{t('moreMenu.title')}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {grouped ? (
          groupMoreRows(rows).map(({ group, rows: groupRows }) => (
            <View key={group} testID={`moreMenu.groupBox.${group}`} style={styles.groupContainer}>
              <Text testID={`moreMenu.group.${group}`} style={styles.groupHeader} accessibilityRole="header">
                {t(groupTitleKey(group))}
              </Text>
              <View style={styles.menuContainer}>{groupRows.map(renderRow)}</View>
            </View>
          ))
        ) : (
          <View style={styles.menuContainer}>{rows.map(renderRow)}</View>
        )}

        <View style={styles.bottomSpacer} />
      </ScrollView>

      <AdminConfirmDialog
        visible={showLogoutConfirm}
        title={t('moreMenu.logout.confirmTitle')}
        message={t('moreMenu.logout.confirmMessage')}
        confirmLabel={t('moreMenu.logout.confirm')}
        cancelLabel={t('moreMenu.logout.cancel')}
        destructive
        icon={<LogoutIcon />}
        onConfirm={() => {
          setShowLogoutConfirm(false);
          onLogout();
        }}
        onCancel={() => setShowLogoutConfirm(false)}
      />
    </SafeAreaView>
  );
}

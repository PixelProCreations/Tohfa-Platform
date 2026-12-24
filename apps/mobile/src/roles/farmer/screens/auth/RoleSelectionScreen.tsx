import React, { useState } from 'react';
import { View, StyleSheet, Text, TouchableOpacity, ScrollView, Image } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useTheme, authPalette as P, typography, spacing, MIN_TOUCH_TARGET } from '../../theme';
import customerCardImage from '../../assets/customer.jpg';
import farmerCardImage from '../../assets/farmer.jpg';
import { t, getLocale, setLocale } from '../../../../i18n/farmer';
import { setLocale as setCustomerLocale } from '../../../../i18n/customer';

interface RoleSelectionProps {
  onNavigate: (screen: 'Login' | 'Register' | 'Welcome' | 'CustomerWelcome') => void;
}

export const RoleSelectionScreen: React.FC<RoleSelectionProps> = ({ onNavigate }) => {
  const theme = useTheme();
  const { colors } = theme;
  // No safe-area inset here: the app root (`StatusBarInset` in farmer/App.tsx) already reserves the
  // status bar height for every non-Customer screen, so adding it again doubled the top gap.
  const [locale, setLocaleState] = useState(getLocale());

  // The real language switch: both role catalogues follow, so the screens opened next (customer or
  // farmer) are in the language picked here.
  const toggleLocale = () => {
    const next = locale === 'en' ? 'ta' : 'en';
    setLocale(next);
    setCustomerLocale(next);
    setLocaleState(next);
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.bgLight }]}>
      {/* Custom Header matching the design */}
      <View style={styles.header}>
        <TouchableOpacity
          activeOpacity={0.7}
          hitSlop={{ top: spacing.sm, bottom: spacing.sm, left: spacing.sm, right: spacing.sm }}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.auth.roleSelect.backA11y')}
          style={[
            styles.backButtonCircle,
            {
              borderColor: colors.borderMedium,
              backgroundColor: colors.white,
            },
          ]}
          onPress={() => onNavigate('Login')}
        >
          <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
            <Path d="M15 5L8 12L15 19" stroke={colors.brandGreen} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.7}
          style={[styles.localeSelect, { borderColor: colors.borderMedium, backgroundColor: colors.white }]}
          onPress={toggleLocale}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.auth.roleSelect.languageA11y')}
        >
          <Text style={[styles.localeText, { color: colors.brandGreen }]}>{locale.toUpperCase()}</Text>
          <Text style={[styles.localeArrow, { color: colors.brandGreen }]}> ▾</Text>
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.scrollArea} contentContainerStyle={styles.scrollContent}>
        <Text style={[styles.title, { color: colors.textDark }]}>{t('farmer.auth.roleSelect.title')}</Text>
        <Text style={[styles.subtitle, { color: colors.textSubtle }]}>{t('farmer.auth.roleSelect.subtitle')}</Text>

        {/* Customer Card */}
        <TouchableOpacity
          activeOpacity={0.8}
          style={[styles.card, { borderColor: colors.borderMedium, backgroundColor: colors.white }]}
          onPress={() => onNavigate('CustomerWelcome')}
        >
          <Image
            source={customerCardImage}
            style={styles.cardImage}
          />
          <View style={styles.cardTextContainer}>
            <Text style={[styles.cardTitle, { color: colors.textDark }]}>{t('farmer.auth.roleSelect.customer.title')}</Text>
            <Text style={[styles.cardDesc, { color: colors.textSubtle }]}>
              {t('farmer.auth.roleSelect.customer.desc')}
            </Text>
          </View>
        </TouchableOpacity>

        {/* Farmer Card */}
        <TouchableOpacity
          activeOpacity={0.8}
          style={[
            styles.card,
            { borderColor: colors.brandGreen, backgroundColor: colors.white },
            styles.activeCardShadow
          ]}
          onPress={() => onNavigate('Register')}
        >
          <Image
            source={farmerCardImage}
            style={styles.cardImage}
          />
          <View style={styles.cardTextContainer}>
            <Text style={[styles.cardTitle, { color: colors.textDark }]}>{t('farmer.auth.roleSelect.farmer.title')}</Text>
            <Text style={[styles.cardDesc, { color: colors.textSubtle }]}>
              {t('farmer.auth.roleSelect.farmer.desc')}
            </Text>
          </View>
        </TouchableOpacity>

        {/* Info Box */}

      </ScrollView>

      {/* Footer */}
      <View style={styles.footer}>
        <Text style={[styles.footerText, { color: colors.textSubtle }]}>{t('farmer.auth.roleSelect.haveAccount')} </Text>
        <TouchableOpacity onPress={() => onNavigate('Login')}>
          <Text style={[styles.footerLoginLink, { color: colors.brandGreen }]}>{t('farmer.auth.roleSelect.login')}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingTop: 16,
    paddingBottom: 24,
  },
  backButtonCircle: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: MIN_TOUCH_TARGET / 2,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  localeSelect: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    height: MIN_TOUCH_TARGET,
    borderRadius: MIN_TOUCH_TARGET / 2,
    borderWidth: 1.5,
  },
  localeText: {
    fontSize: typography.body,
    fontWeight: '600',
  },
  localeArrow: {
    fontSize: typography.bodySmall,
    fontWeight: '600',
  },
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 24,
    paddingBottom: 32,
  },
  title: {
    fontSize: typography.headline,
    fontWeight: '800',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: typography.bodyLarge,
    marginBottom: 32,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
  },
  cardImage: {
    width: 64,
    height: 64,
    borderRadius: 12,
    marginRight: 16,
  },
  activeCardShadow: {
    shadowColor: P.primary,
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.15,
    shadowRadius: 24,
    elevation: 8,
  },
  cardTextContainer: {
    flex: 1,
  },
  cardTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    marginBottom: 4,
  },
  cardDesc: {
    fontSize: typography.body,
    lineHeight: 18,
  },
  infoBox: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 16,
    marginTop: 16,
  },
  infoText: {
    fontSize: typography.body,
    lineHeight: 18,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    paddingBottom: 32,
    paddingTop: 16,
  },
  footerText: {
    fontSize: typography.body,
  },
  footerLoginLink: {
    fontSize: typography.body,
    fontWeight: '700',
  },
});

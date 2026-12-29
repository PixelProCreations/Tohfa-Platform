import React, { useEffect, useMemo, useState } from 'react';
import {
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, ScreenStatusBar, appAlert } from '@tohfa/mobile-ui';
import { authPalette as P, MIN_TOUCH_TARGET, radius, spacing, typography, weights } from '../../theme';
import { getLocale, t } from '../../../../i18n/farmer';
import { fetchSupportHelpline, SUPPORT_HELPLINE_FALLBACK } from '../../api/supportTickets';
import { AppFeedbackCard } from './support/AppFeedbackCard';
import {
  ChevronDownSvg,
  ChevronRightSvg,
  ChevronUpSvg,
  ClipboardTicketIcon,
  HeadsetIcon,
  PhoneCallIcon,
  SearchSvg,
  SupportAgentIllustration,
  SupportScreenHeader,
} from './support/supportComponents';

export interface AboutSupportScreenProps {
  onBack: () => void;
  onNavigateToCreateTicket?: (() => void) | undefined;
  onNavigateToTickets?: (() => void) | undefined;
}

interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

function getFaqItems(): FaqItem[] {
  return [
    { id: 'list_products', question: t('farmer.support.faq.q1'), answer: t('farmer.support.faq.a1') },
    { id: 'payment_orders', question: t('farmer.support.faq.q2'), answer: t('farmer.support.faq.a2') },
    { id: 'market_price', question: t('farmer.support.faq.q3'), answer: t('farmer.support.faq.a3') },
    { id: 'update_farm', question: t('farmer.support.faq.q4'), answer: t('farmer.support.faq.a4') },
    { id: 'kyc_docs', question: t('farmer.support.faq.q5'), answer: t('farmer.support.faq.a5') },
    { id: 'raise_ticket', question: t('farmer.support.faq.q6'), answer: t('farmer.support.faq.a6') },
  ];
}

export function AboutSupportScreen({
  onBack,
  onNavigateToCreateTicket,
  onNavigateToTickets,
}: AboutSupportScreenProps): React.JSX.Element {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>('list_products');
  const [helplinePhone, setHelplinePhone] = useState(SUPPORT_HELPLINE_FALLBACK);

  useEffect(() => {
    const controller = new AbortController();
    const locale = getLocale() === 'ta' ? 'ta' : 'en';
    void fetchSupportHelpline(locale, controller.signal).then((phone) => {
      if (!controller.signal.aborted) setHelplinePhone(phone);
    });
    return () => controller.abort();
  }, []);

  const faqs = getFaqItems();
  const filteredFaqs = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    if (!needle) return faqs;
    return faqs.filter(
      (item) =>
        item.question.toLowerCase().includes(needle) ||
        item.answer.toLowerCase().includes(needle),
    );
  }, [faqs, searchQuery]);

  const handleCallSupport = () => {
    const tel = `tel:${helplinePhone.replace(/\s+/g, '')}`;
    Linking.openURL(tel).catch(() => {
      appAlert(t('farmer.support.call.title'), t('farmer.support.call.fallbackBody', { phone: helplinePhone }));
    });
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={P.weatherCloudWhite} />

      <SupportScreenHeader
        title={t('farmer.support.home.title')}
        subtitle={t('farmer.support.home.subtitle')}
        onBack={onBack}
        backLabel={t('farmer.common.back')}
      />

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {/* Hero Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroTextCol}>
            <Text style={styles.heroTitle}>{t('farmer.support.home.heroTitle')}</Text>
            <Text style={styles.heroSubtitle}>{t('farmer.support.home.heroSubtitle')}</Text>
          </View>
          <View style={styles.heroIllustrationWrap}>
            <SupportAgentIllustration />
          </View>
        </View>

        {/* Search Input */}
        <View style={styles.searchBar}>
          <SearchSvg size={18} color={P.greenDeep1} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder={t('farmer.support.home.searchPlaceholder')}
            placeholderTextColor={P.stoneMuted}
            style={styles.searchInput}
            accessibilityLabel={t('farmer.support.home.searchPlaceholder')}
            testID="farmer-support-faq-search"
            returnKeyType="search"
          />
          {searchQuery.length > 0 ? (
            <TouchableOpacity
              onPress={() => setSearchQuery('')}
              style={styles.clearBtn}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.support.home.clearSearch')}
            >
              <Text style={styles.clearBtnText}>✕</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {/* FAQs */}
        <Text style={styles.sectionHeading}>{t('farmer.support.home.faqsTitle')}</Text>
        <View style={styles.faqList}>
          {filteredFaqs.length === 0 ? (
            <View style={styles.emptySearchBox}>
              <Text style={styles.emptySearchText}>{t('farmer.support.home.faqsEmpty')}</Text>
            </View>
          ) : (
            filteredFaqs.map((item) => {
              const isOpen = expandedId === item.id;
              return (
                <TouchableOpacity
                  key={item.id}
                  style={[styles.faqCard, isOpen && styles.faqCardExpanded]}
                  onPress={() => setExpandedId((prev) => (prev === item.id ? null : item.id))}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isOpen }}
                  testID={`farmer-support-faq-${item.id}`}
                >
                  <View style={styles.faqQuestionRow}>
                    <Text style={[styles.faqQuestionText, isOpen && styles.faqQuestionTextExpanded]}>
                      {item.question}
                    </Text>
                    {isOpen ? (
                      <ChevronUpSvg size={18} color={P.greenDeep1} />
                    ) : (
                      <ChevronDownSvg size={18} color={P.twGray600} />
                    )}
                  </View>
                  {isOpen ? (
                    <Text style={styles.faqAnswerText}>{item.answer}</Text>
                  ) : null}
                </TouchableOpacity>
              );
            })
          )}
        </View>

        {/* Raise a Support Request */}
        <Text style={styles.sectionHeading}>{t('farmer.support.home.raiseTitle')}</Text>
        <TouchableOpacity
          style={styles.navCard}
          onPress={onNavigateToCreateTicket}
          activeOpacity={0.78}
          accessibilityRole="button"
          testID="farmer-support-create-ticket-card"
        >
          <View style={styles.navCardIconBox}>
            <HeadsetIcon size={22} color={P.greenDeep1} />
          </View>
          <View style={styles.navCardTextCol}>
            <Text style={styles.navCardTitle}>{t('farmer.support.home.createTicketTitle')}</Text>
            <Text style={styles.navCardSubtitle}>{t('farmer.support.home.createTicketSubtitle')}</Text>
          </View>
          <ChevronRightSvg size={20} color={P.twGray500} />
        </TouchableOpacity>

        {/* My Requests */}
        <Text style={styles.sectionHeading}>{t('farmer.support.home.myRequestsTitle')}</Text>
        <TouchableOpacity
          style={styles.navCard}
          onPress={onNavigateToTickets}
          activeOpacity={0.78}
          accessibilityRole="button"
          testID="farmer-support-view-tickets-card"
        >
          <View style={styles.navCardIconBox}>
            <ClipboardTicketIcon size={22} color={P.greenDeep1} />
          </View>
          <View style={styles.navCardTextCol}>
            <Text style={styles.navCardTitle}>{t('farmer.support.home.viewTicketsTitle')}</Text>
            <Text style={styles.navCardSubtitle}>{t('farmer.support.home.viewTicketsSubtitle')}</Text>
          </View>
          <ChevronRightSvg size={20} color={P.twGray500} />
        </TouchableOpacity>

        {/* App feedback (BR-60: sent as a support ticket) */}
        <Text style={styles.sectionHeading}>{t('farmer.support.feedback.section')}</Text>
        <AppFeedbackCard />

        {/* Need Immediate Help */}
        <View style={styles.callBanner}>
          <View style={styles.callIconBox}>
            <PhoneCallIcon size={20} color={P.twOrange700} />
          </View>
          <View style={styles.callTextCol}>
            <Text style={styles.callTitle}>{t('farmer.support.home.needHelpTitle')}</Text>
            <Text style={styles.callSubtitle}>{t('farmer.support.home.needHelpSubtitle')}</Text>
          </View>
          <TouchableOpacity
            style={styles.callBtn}
            onPress={handleCallSupport}
            activeOpacity={0.8}
            accessibilityRole="button"
            testID="farmer-support-call-btn"
          >
            <PhoneCallIcon size={15} color={P.twOrange700} />
            <Text style={styles.callBtnText}>{t('farmer.support.home.callBtn')}</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: P.weatherCloudWhite,
  },
  scrollContent: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  heroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.greenTint3,
    borderRadius: radius.xl,
    paddingLeft: spacing.lg,
    paddingTop: spacing.md,
    paddingRight: spacing.xs,
    overflow: 'hidden',
    marginBottom: spacing.mdLg,
  },
  heroTextCol: {
    flex: 1,
    paddingBottom: spacing.md,
    paddingRight: spacing.xs,
  },
  heroTitle: {
    fontSize: typography.title,
    fontWeight: weights.bold,
    color: P.nearBlackDark2,
    lineHeight: 26,
  },
  heroSubtitle: {
    fontSize: typography.bodySmall,
    color: P.greenDeep3,
    marginTop: spacing.xsSm,
    lineHeight: 18,
  },
  heroIllustrationWrap: {
    alignSelf: 'flex-end',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.weatherCloudWhite,
    borderWidth: 1,
    borderColor: P.sageBorder,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.mdLg,
    minHeight: MIN_TOUCH_TARGET + 4,
    gap: spacing.smMd,
    marginBottom: spacing.lg,
  },
  searchInput: {
    flex: 1,
    fontSize: typography.body,
    color: P.nearBlackDark2,
    paddingVertical: spacing.sm,
  },
  clearBtn: {
    padding: spacing.xs,
  },
  clearBtnText: {
    fontSize: typography.body,
    color: P.greyMid1,
    fontWeight: weights.bold,
  },
  sectionHeading: {
    fontSize: typography.bodyLarge,
    fontWeight: weights.bold,
    color: P.nearBlackDark2,
    marginBottom: spacing.smMd,
  },
  faqList: {
    gap: spacing.smMd,
    marginBottom: spacing.lg,
  },
  faqCard: {
    backgroundColor: P.weatherCloudWhite,
    borderWidth: 1,
    borderColor: P.sageBorder,
    borderRadius: radius.xl,
    paddingHorizontal: spacing.mdLg,
    paddingVertical: spacing.mdLg,
  },
  faqCardExpanded: {
    backgroundColor: P.greenTint3,
    borderColor: P.greenTint5,
  },
  faqQuestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.smMd,
  },
  faqQuestionText: {
    flex: 1,
    fontSize: typography.body,
    fontWeight: weights.semibold,
    color: P.nearBlackDark2,
    lineHeight: 20,
  },
  faqQuestionTextExpanded: {
    color: P.greenDeep1,
    fontWeight: weights.bold,
  },
  faqAnswerText: {
    marginTop: spacing.smMd,
    fontSize: typography.bodySmall,
    color: P.greenDeep3,
    lineHeight: 19,
  },
  emptySearchBox: {
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: P.creamTint1,
    borderWidth: 1,
    borderColor: P.sageBorder,
    alignItems: 'center',
  },
  emptySearchText: {
    fontSize: typography.body,
    color: P.greyMid1,
  },
  navCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.weatherCloudWhite,
    borderWidth: 1,
    borderColor: P.sageBorder,
    borderRadius: radius.xl,
    padding: spacing.mdLg,
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  navCardIconBox: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: radius.lg,
    backgroundColor: P.greenTint3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navCardTextCol: {
    flex: 1,
  },
  navCardTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: weights.bold,
    color: P.nearBlackDark2,
  },
  navCardSubtitle: {
    fontSize: typography.bodySmall,
    color: P.greyMid1,
    marginTop: 2,
  },
  callBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.warnCardBg,
    borderWidth: 1,
    borderColor: P.warnCardBorder,
    borderRadius: radius.xl,
    padding: spacing.mdLg,
    gap: spacing.md,
  },
  callIconBox: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: radius.lg,
    backgroundColor: P.twOrange100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  callTextCol: {
    flex: 1,
  },
  callTitle: {
    fontSize: typography.body,
    fontWeight: weights.bold,
    color: P.twOrange700,
  },
  callSubtitle: {
    fontSize: typography.bodySmall,
    color: P.rustDeep1,
    marginTop: 2,
  },
  callBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xsSm,
    backgroundColor: P.weatherCloudWhite,
    borderWidth: 1,
    borderColor: P.twOrange500,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    minHeight: MIN_TOUCH_TARGET - 4,
  },
  callBtnText: {
    fontSize: typography.bodySmall,
    fontWeight: weights.bold,
    color: P.twOrange700,
  },
});

import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ErrorState, SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import { authPalette as P, MIN_TOUCH_TARGET, radius, spacing, typography, weights } from '../../theme';
import { t } from '../../../../i18n/farmer';
import {
  formatTicketTimestamp,
  getMySupportTicket,
  listSupportTicketCategories,
  type FarmerSupportTicketDetail,
  type SupportTicketAttachment,
  type SupportTicketCategory,
  type SupportTicketPriority,
} from '../../api/supportTickets';
import {
  CalendarSmallSvg,
  ChatBubbleSvg,
  CopySvg,
  HeadsetIcon,
  PaperclipSvg,
  PriorityBarsSvg,
  ReplyEditSvg,
  SupportAttachmentCard,
  SupportCategoryPill,
  SupportScreenHeader,
  SupportStatusPill,
} from './support/supportComponents';
import { Svg, Circle, Path } from 'react-native-svg';

export interface SupportTicketDetailScreenProps {
  ticketId: string;
  onBack: () => void;
  onNavigateToReply: (ticketId: string) => void;
}

function FarmerSenderIcon({ size = 18, color = P.greenDeep1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="8" r="4" stroke={color} strokeWidth="1.9" />
      <Path d="M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
    </Svg>
  );
}

export function SupportTicketDetailScreen({
  ticketId,
  onBack,
  onNavigateToReply,
}: SupportTicketDetailScreenProps): React.JSX.Element {
  const [detail, setDetail] = useState<FarmerSupportTicketDetail | null>(null);
  const [categories, setCategories] = useState<SupportTicketCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedNotice, setCopiedNotice] = useState(false);

  const loadDetail = useCallback(async (signal?: AbortSignal) => {
    setError(null);
    if (!ticketId) {
      setError(t('farmer.support.detail.notFound'));
      setLoading(false);
      return;
    }
    try {
      const [ticketRes, catsRes] = await Promise.all([
        getMySupportTicket(ticketId, signal),
        listSupportTicketCategories(signal).catch(() => [] as SupportTicketCategory[]),
      ]);
      if (signal?.aborted) return;
      setDetail(ticketRes);
      if (catsRes.length > 0) setCategories(catsRes);
    } catch (err) {
      if (signal?.aborted) return;
      setError(err instanceof Error ? err.message : t('farmer.support.detail.loadFailed'));
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [ticketId]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void loadDetail(controller.signal);
    return () => controller.abort();
  }, [loadDetail]);

  const handleCopyTicketId = async (ticketNumber: string) => {
    setCopiedNotice(true);
    try {
      await Share.share({ message: ticketNumber });
    } catch {
      // User dismissed share sheet; notice still clears cleanly.
    }
    setTimeout(() => setCopiedNotice(false), 1800);
  };

  const resolveCategoryName = (code: string): string => {
    const match = categories.find((c) => c.code === code);
    if (match) return match.name;
    if (code === 'LISTINGS') return t('farmer.support.categories.listings');
    if (code === 'PAYMENTS') return t('farmer.support.categories.payments');
    if (code === 'CROPS_HARVESTING') return t('farmer.support.categories.cropsHarvesting');
    if (code === 'INVENTORY_STOCK') return t('farmer.support.categories.inventoryStock');
    if (code === 'ACCOUNT') return t('farmer.support.categories.account');
    return t('farmer.support.categories.other');
  };

  const priorityMeta = (priority: SupportTicketPriority) => {
    if (priority === 'URGENT') return { label: t('farmer.support.priority.urgent'), color: P.twRed600 };
    if (priority === 'HIGH') return { label: t('farmer.support.priority.high'), color: P.twOrange600 };
    if (priority === 'LOW') return { label: t('farmer.support.priority.low'), color: P.greyMid1 };
    return { label: t('farmer.support.priority.normal'), color: P.greenDeep1 };
  };

  const collectAttachments = (d: FarmerSupportTicketDetail): SupportTicketAttachment[] => {
    const msgAttachments = d.messages.flatMap((m) => m.attachments ?? []);
    return [...(d.ticket.attachments ?? []), ...msgAttachments];
  };

  const ticket = detail?.ticket ?? null;
  const allAttachments = detail ? collectAttachments(detail) : [];
  const pInfo = ticket ? priorityMeta(ticket.priority) : null;

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={P.weatherCloudWhite} />

      <SupportScreenHeader
        title={t('farmer.support.detail.title')}
        subtitle={t('farmer.support.detail.subtitle')}
        onBack={onBack}
      />

      {loading && detail === null ? (
        <View style={styles.loaderWrap}>
          <ActivityIndicator size="large" color={P.greenDeep1} />
        </View>
      ) : error || !ticket || !detail ? (
        <View style={styles.errorWrap}>
          <ErrorState
            message={error ?? t('farmer.support.detail.notFound')}
            onRetry={() => {
              setLoading(true);
              void loadDetail();
            }}
          />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void loadDetail();
              }}
              colors={[P.greenDeep1]}
            />
          }
        >
          {/* Main Ticket Summary Card */}
          <View style={styles.summaryCard}>
            <View style={styles.topRow}>
              <View>
                <Text style={styles.ticketIdCaption}>{t('farmer.support.detail.ticketIdLabel')}</Text>
                <View style={styles.ticketNumberRow}>
                  <Text style={styles.ticketNumberText} testID="farmer-support-detail-number">
                    {ticket.ticketNumber}
                  </Text>
                  <TouchableOpacity
                    onPress={() => void handleCopyTicketId(ticket.ticketNumber)}
                    style={styles.copyBtn}
                    accessibilityRole="button"
                    accessibilityLabel={t('farmer.support.detail.copyId')}
                    testID="farmer-support-copy-id-btn"
                  >
                    <CopySvg size={17} color={P.greenDeep1} />
                  </TouchableOpacity>
                  {copiedNotice ? (
                    <Text style={styles.copiedBadge}>{t('farmer.support.detail.copied')}</Text>
                  ) : null}
                </View>
              </View>
              <SupportStatusPill status={ticket.status} />
            </View>

            <View style={styles.divider} />

            <Text style={styles.subjectText}>{ticket.subject}</Text>
            <Text style={styles.descriptionText}>{ticket.description}</Text>

            <View style={styles.divider} />

            <View style={styles.metaRow}>
              <SupportCategoryPill
                code={ticket.categoryCode}
                label={resolveCategoryName(ticket.categoryCode)}
              />
              <View style={styles.dateRow}>
                <CalendarSmallSvg size={14} color={P.greyMid1} />
                <Text style={styles.dateText}>{formatTicketTimestamp(ticket.createdAt)}</Text>
              </View>
            </View>

            {pInfo ? (
              <View style={styles.priorityRow}>
                <View style={styles.priorityBarAccent} />
                <PriorityBarsSvg size={15} color={pInfo.color} />
                <Text style={styles.priorityLabel}>
                  {t('farmer.support.detail.priorityPrefix')}{' '}
                  <Text style={[styles.priorityValue, { color: pInfo.color }]}>{pInfo.label}</Text>
                </Text>
              </View>
            ) : null}
          </View>

          {/* Attachments Section */}
          {allAttachments.length > 0 ? (
            <View style={styles.groupCard} testID="farmer-support-detail-attachments">
              <View style={styles.groupHeader}>
                <PaperclipSvg size={17} color={P.greenDeep1} />
                <Text style={styles.groupTitle}>
                  {t('farmer.support.detail.attachmentsTitle', { count: allAttachments.length })}
                </Text>
              </View>
              <View style={styles.groupBody}>
                {allAttachments.map((att) => (
                  <SupportAttachmentCard
                    key={att.id}
                    fileName={att.fileName}
                    mimeType={att.mimeType}
                    sizeBytes={att.sizeBytes}
                    fileUrl={att.fileUrl}
                  />
                ))}
              </View>
            </View>
          ) : null}

          {/* Updates & Conversations */}
          <View style={styles.groupCard} testID="farmer-support-detail-conversations">
            <View style={styles.groupHeader}>
              <ChatBubbleSvg size={17} color={P.greenDeep1} />
              <Text style={styles.groupTitle}>{t('farmer.support.detail.conversationsTitle')}</Text>
            </View>

            <View style={styles.threadContainer}>
              {/* Initial farmer description counts as first conversation entry if thread empty or always shown cleanly */}
              {detail.messages.length === 0 ? (
                <View style={[styles.messageBubble, styles.farmerBubble]}>
                  <View style={styles.msgAvatarFarmer}>
                    <FarmerSenderIcon size={18} color={P.greenDeep1} />
                  </View>
                  <View style={styles.msgContentCol}>
                    <View style={styles.msgHeaderRow}>
                      <Text style={styles.msgAuthor}>{t('farmer.support.detail.senderYou')}</Text>
                      <Text style={styles.msgTimestamp}>{formatTicketTimestamp(ticket.createdAt)}</Text>
                    </View>
                    <Text style={styles.msgBodyText}>{ticket.description}</Text>
                  </View>
                </View>
              ) : (
                detail.messages.map((msg) => {
                  const isSupport = msg.senderRole === 'SUPPORT';
                  return (
                    <View
                      key={msg.id}
                      style={[styles.messageBubble, isSupport ? styles.supportBubble : styles.farmerBubble]}
                    >
                      <View style={[styles.msgAvatarFarmer, isSupport && styles.msgAvatarSupport]}>
                        {isSupport ? (
                          <HeadsetIcon size={18} color={P.greenDeep1} />
                        ) : (
                          <FarmerSenderIcon size={18} color={P.greenDeep1} />
                        )}
                      </View>
                      <View style={styles.msgContentCol}>
                        <View style={styles.msgHeaderRow}>
                          <Text style={styles.msgAuthor}>
                            {isSupport ? t('farmer.support.detail.senderSupport') : t('farmer.support.detail.senderYou')}
                          </Text>
                          <Text style={styles.msgTimestamp}>{formatTicketTimestamp(msg.createdAt)}</Text>
                        </View>
                        <Text style={styles.msgBodyText}>{msg.message}</Text>
                      </View>
                    </View>
                  );
                })
              )}
            </View>
          </View>

          {/* Add a Reply Button */}
          {ticket.status !== 'CLOSED' ? (
            <TouchableOpacity
              style={styles.replyBtn}
              onPress={() => onNavigateToReply(ticket.id)}
              activeOpacity={0.8}
              accessibilityRole="button"
              testID="farmer-support-add-reply-btn"
            >
              <ReplyEditSvg size={18} color={P.greenDeep1} />
              <Text style={styles.replyBtnText}>{t('farmer.support.detail.addReplyBtn')}</Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: P.weatherCloudWhite,
  },
  loaderWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorWrap: {
    padding: spacing.lg,
  },
  scrollContent: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.lg,
  },
  summaryCard: {
    backgroundColor: P.weatherCloudWhite,
    borderWidth: 1,
    borderColor: P.sageBorder,
    borderRadius: radius.xl,
    padding: spacing.lg,
    gap: spacing.md,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  ticketIdCaption: {
    fontSize: typography.bodySmall,
    color: P.greyMid1,
  },
  ticketNumberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: 2,
  },
  ticketNumberText: {
    fontSize: typography.title,
    fontWeight: weights.bold,
    color: P.nearBlackDark2,
  },
  copyBtn: {
    padding: spacing.xs,
  },
  copiedBadge: {
    fontSize: typography.caption,
    fontWeight: weights.bold,
    color: P.greenDeep1,
  },
  divider: {
    height: 1,
    backgroundColor: P.borderGreyLight,
  },
  subjectText: {
    fontSize: typography.bodyLarge + 1,
    fontWeight: weights.bold,
    color: P.nearBlackDark2,
  },
  descriptionText: {
    fontSize: typography.body,
    color: P.twGray700,
    lineHeight: 22,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  dateText: {
    fontSize: typography.bodySmall,
    color: P.greyMid1,
  },
  priorityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  priorityBarAccent: {
    width: 2,
    height: 16,
    backgroundColor: P.sageBorder,
    borderRadius: radius.pill,
  },
  priorityLabel: {
    fontSize: typography.bodySmall,
    color: P.greyMid1,
  },
  priorityValue: {
    fontWeight: weights.bold,
  },
  groupCard: {
    backgroundColor: P.greenTint3,
    borderRadius: radius.xl,
    padding: spacing.mdLg,
    gap: spacing.md,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  groupTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: weights.bold,
    color: P.nearBlackDark2,
  },
  groupBody: {
    gap: spacing.sm,
  },
  threadContainer: {
    backgroundColor: P.weatherCloudWhite,
    borderRadius: radius.xl,
    padding: spacing.md,
    gap: spacing.md,
    borderWidth: 1,
    borderColor: P.sageBorder,
  },
  messageBubble: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: radius.xl,
    padding: spacing.md,
    gap: spacing.md,
    borderWidth: 1,
  },
  farmerBubble: {
    backgroundColor: P.weatherCloudWhite,
    borderColor: P.sageBorder,
  },
  supportBubble: {
    backgroundColor: P.greenTint3,
    borderColor: P.greenTint5,
  },
  msgAvatarFarmer: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    backgroundColor: P.greenTint3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  msgAvatarSupport: {
    backgroundColor: P.greenTint5,
  },
  msgContentCol: {
    flex: 1,
    gap: spacing.xs,
  },
  msgHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  msgAuthor: {
    fontSize: typography.body,
    fontWeight: weights.bold,
    color: P.nearBlackDark2,
  },
  msgTimestamp: {
    fontSize: typography.caption,
    color: P.greyMid1,
  },
  msgBodyText: {
    fontSize: typography.body,
    color: P.twGray700,
    lineHeight: 20,
  },
  replyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: P.weatherCloudWhite,
    borderWidth: 1.5,
    borderColor: P.greenDeep1,
    borderRadius: radius.xl,
    minHeight: MIN_TOUCH_TARGET + 8,
  },
  replyBtnText: {
    fontSize: typography.bodyLarge,
    fontWeight: weights.bold,
    color: P.greenDeep1,
  },
});

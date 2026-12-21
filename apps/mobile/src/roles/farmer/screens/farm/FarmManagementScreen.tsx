import React, { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScreenStatusBar, SafeAreaView, appAlert } from '@tohfa/mobile-ui';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { t } from '../../../../i18n/farmer';
import { authPalette as P, colors, typography } from '../../theme';
import { maxLength, required, useFieldValidation, type FieldRules } from '../../utils/validation';
import { listAllActiveFarmCrops } from '../../api/crops';
import { listDiaryEntries } from '../../api/farmDiary';
import { listAnimals, listProductionLogs } from '../../api/livestock';
import { getFarms } from '../../api/farms';
import { evalCertificateWarning, FALLBACK_CERT_EXPIRY_WARNING_DAYS, getMyCertifications } from '../../api/farmer';
import { listMyFarmAttendanceForDate, listMyWorkers } from '../../api/workforce';
import { computeFarmAttentionModules, isWithdrawalActiveOn, type AttentionModuleId } from './farmManagementAttention';
import { CropManagementSheet } from './crops/CropManagementSheet';

/** Quick-diary note: required; 2000 is the diary `notes` limit in docs/openapi.yaml. */
const DIARY_NOTE_MAX_LENGTH = 2000;
type DiaryNoteField = 'note';
const DIARY_NOTE_RULES: FieldRules<DiaryNoteField> = { note: [required(), maxLength(DIARY_NOTE_MAX_LENGTH)] };

// ─────────────────────────────────────────────
// Inline SVG Icons
// ─────────────────────────────────────────────

function ArrowBackIcon({ size = 20, color = P.white }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M15 18L9 12L15 6" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function ChevronRightIcon({ size = 18, color = P.twGray400 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M9 18l6-6-6-6" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function ExclamationCircleIcon({ size = 24 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" fill={P.twOrange600} />
      <Line x1="12" y1="7" x2="12" y2="13" stroke={P.white} strokeWidth="2" strokeLinecap="round" />
      <Circle cx="12" cy="17" r="1.2" fill={P.white} />
    </Svg>
  );
}

function PencilEditIcon({ size = 20, color = P.twOrange600 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function PlusIcon({ size = 14, color = P.white }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Line x1="12" y1="5" x2="12" y2="19" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
      <Line x1="5" y1="12" x2="19" y2="12" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
    </Svg>
  );
}

function PlantSproutIcon({ size = 20, color = P.twGreen700 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M7 20h10M12 20v-8M12 12a5 5 0 0 1 5-5h2v2a5 5 0 0 1-5 5h-2zM12 14a5 5 0 0 0-5-5H5v2a5 5 0 0 0 5 5h2z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function CalendarMiniIcon({ size = 12, color = P.deepGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="4" width="18" height="18" rx="2" stroke={color} strokeWidth="2" />
      <Line x1="16" y1="2" x2="16" y2="6" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="8" y1="2" x2="8" y2="6" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="3" y1="10" x2="21" y2="10" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}



function UsersIcon({ size = 20, color = P.twGreen700 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx="9" cy="7" r="4" stroke={color} strokeWidth="2" />
      <Path d="M23 21v-2a4 4 0 0 0-3-3.87" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Path d="M16 3.13a4 4 0 0 1 0 7.75" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function CheckmarkCircleIcon({ size = 16, color = P.twGreen700 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={color} strokeWidth="2" />
      <Path d="M8 12l2.5 2.5L16 9" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function PawPrintIcon({ size = 20, color = P.twOrange600 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="15" r="4.5" fill={color} />
      <Circle cx="6.5" cy="10" r="2.2" fill={color} />
      <Circle cx="10" cy="5.5" r="2.2" fill={color} />
      <Circle cx="14" cy="5.5" r="2.2" fill={color} />
      <Circle cx="17.5" cy="10" r="2.2" fill={color} />
    </Svg>
  );
}

function DropWaterIcon({ size = 22, color = P.teal400, fill }: { size?: number; color?: string; fill?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill={fill || 'none'}
      />
    </Svg>
  );
}

// ─────────────────────────────────────────────
// Real-data helpers for the module cards below
//
// Crop Management and Dairy & Produce call their own real endpoints on mount,
// independently of each other (same "a failing widget never blanks the others"
// shape DashboardScreen's own widgets use) -- a slow/failed call degrades only
// its own card to a dash, never fakes a number.
// ─────────────────────────────────────────────

/** Whole days from today (local) to an ISO date; null when the date is missing or unparsable. */
function daysUntil(isoDate: string | null | undefined): number | null {
  if (!isoDate) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return null;
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const targetUtc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Math.round((targetUtc - todayUtc) / 86400000);
}

function todayIsoDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** Trims a trailing ".0" (18 -> "18", 18.5 -> "18.5") without the repeating-
 *  decimal artifacts of summing floats from several production logs. */
function formatQuantity(value: number): string {
  return String(Math.round(value * 10) / 10);
}

// ─────────────────────────────────────────────
// Component Implementation
// ─────────────────────────────────────────────

interface FarmManagementScreenProps {
  onBack?: () => void;
  onNavigateToAudits?: () => void;
  onNavigateToDiary?: () => void;
  onNavigateToCalendar?: () => void;
  /** Rows of the Crop Management popup (owner 2026-12-15: it replaced the Crop Management screen). */
  onNavigateToInputManagement?: (() => void) | undefined;
  onNavigateToPestManagement?: (() => void) | undefined;
  onNavigateToAttendance?: () => void;
  onNavigateToWorkforce?: () => void;
  onNavigateToLivestock?: () => void;
  onNavigateToDairyProduce?: () => void;
  onNavigateToCertifications?: () => void;
  onNavigateToProduceCalendar?: () => void;
  onNavigateToSoilManagement?: (() => void) | undefined;
}

export function FarmManagementScreen({
  onBack,
  onNavigateToAudits,
  onNavigateToDiary,
  onNavigateToCalendar,
  onNavigateToInputManagement,
  onNavigateToPestManagement,
  onNavigateToAttendance,
  onNavigateToWorkforce,
  onNavigateToLivestock,
  onNavigateToDairyProduce,
  onNavigateToCertifications,
  onNavigateToProduceCalendar,
  onNavigateToSoilManagement,
}: FarmManagementScreenProps): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const [isDiaryModalOpen, setIsDiaryModalOpen] = useState(false);
  const [isAttentionModalOpen, setIsAttentionModalOpen] = useState(false);
  // Owner 2026-12-15: the Crop Management card opens a popup (Input / Soil / Pest), not a screen.
  const [showCropManagementSheet, setShowCropManagementSheet] = useState(false);
  const [diaryNote, setDiaryNote] = useState('');
  const diaryValidation = useFieldValidation<DiaryNoteField>({
    values: { note: diaryNote },
    rules: DIARY_NOTE_RULES,
  });

  // Crop Management -- real active (GROWING + PLANNED) crop count across
  // every plot, the same ACTIVE_FARM_CROP_STATUSES definition the Dashboard's
  // Active Crops card and ActiveCropsScreen use. null = still loading/failed.
  const [activeCropCount, setActiveCropCount] = useState<number | null>(null);
  // Soonest upcoming harvest among the active crops (null = none known).
  const [nextHarvest, setNextHarvest] = useState<{ crop: string; days: number } | null>(null);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const result = await listAllActiveFarmCrops();
        if (!cancelled) {
          setActiveCropCount(result.items.length);
          let soonest: { crop: string; days: number } | null = null;
          for (const { crop } of result.items) {
            const days = daysUntil(crop.expectedHarvestOn);
            if (days === null || days < 0) continue;
            if (soonest === null || days < soonest.days) soonest = { crop: crop.cropName, days };
          }
          setNextHarvest(soonest);
        }
      } catch {
        if (!cancelled) {
          setActiveCropCount(null);
          setNextHarvest(null);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Certificates -- how many of the farmer's own certificates are still valid
  // (not expired; one expiring soon still counts), plus how many need
  // attention (expired or expiring soon), using the same server-computed
  // daysToExpiry the Certifications screen uses. null = loading/failed ('—').
  const [validCertCount, setValidCertCount] = useState<number | null>(null);
  const [certAlertCount, setCertAlertCount] = useState<number | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await getMyCertifications(undefined, 100, controller.signal);
        let valid = 0;
        let warnings = 0;
        for (const cert of res.items) {
          const status = evalCertificateWarning(cert.daysToExpiry, FALLBACK_CERT_EXPIRY_WARNING_DAYS);
          if (!status.isExpired) valid += 1;
          if (status.isWarning) warnings += 1;
        }
        if (!controller.signal.aborted) {
          setValidCertCount(valid);
          setCertAlertCount(warnings);
        }
      } catch {
        if (!controller.signal.aborted) {
          setValidCertCount(null);
          setCertAlertCount(null);
        }
      }
    })();
    return () => controller.abort();
  }, []);

  // Farm Diary -- today's logged entry count from the same diary endpoint
  // FarmDiaryScreen uses. null = still loading/failed ('—').
  const [todayDiaryCount, setTodayDiaryCount] = useState<number | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await listDiaryEntries({ date: todayIsoDate(), limit: 100 }, controller.signal);
        if (!controller.signal.aborted) setTodayDiaryCount(res.items.length);
      } catch {
        if (!controller.signal.aborted) setTodayDiaryCount(null);
      }
    })();
    return () => controller.abort();
  }, []);

  // Livestock -- active animal count and active withdrawal alerts, matching
  // LivestockScreen's own isWithdrawalActive convention. null = loading/failed.
  const [livestockSummary, setLivestockSummary] = useState<{
    activeCount: number;
    withdrawalAlertCount: number;
  } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await listAnimals({ limit: 100 }, controller.signal);
        const today = todayIsoDate();
        const withdrawalAlertCount = res.items.filter((animal) =>
          isWithdrawalActiveOn(animal.withdrawalUntil, today),
        ).length;
        if (!controller.signal.aborted) {
          setLivestockSummary({ activeCount: res.items.length, withdrawalAlertCount });
        }
      } catch {
        if (!controller.signal.aborted) setLivestockSummary(null);
      }
    })();
    return () => controller.abort();
  }, []);

  // Workforce -- today's real check-in count: workers on the roster vs. attendance
  // rows marked present today, for the same farm (first farm) the Daily
  // Attendance screen resolves. null = still loading or failed (shows '—').
  const [workforceToday, setWorkforceToday] = useState<{ checkedIn: number; total: number } | null>(null);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const farms = await getFarms();
        const farm = farms[0];
        if (!farm) {
          if (!cancelled) setWorkforceToday({ checkedIn: 0, total: 0 });
          return;
        }
        const [workers, attendance] = await Promise.all([
          listMyWorkers(farm.id),
          listMyFarmAttendanceForDate(farm.id, todayIsoDate()),
        ]);
        const present = new Set(attendance.filter((row) => row.present).map((row) => row.workerId));
        const checkedIn = workers.filter((worker) => present.has(worker.id)).length;
        if (!cancelled) setWorkforceToday({ checkedIn, total: workers.length });
      } catch {
        if (!cancelled) setWorkforceToday(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Dairy & Produce -- today's real milk/egg totals, same "sum today's
  // production logs" convention DairyProduceScreen's own summary tiles use.
  const [todaysProduce, setTodaysProduce] = useState<{ milkLiters: number; eggs: number } | null>(null);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const result = await listProductionLogs();
        const today = todayIsoDate();
        const todaysLogs = result.items.filter((log) => log.loggedOn === today);
        const milkLiters = todaysLogs
          .filter((log) => log.productType === 'MILK')
          .reduce((sum, log) => sum + log.quantity, 0);
        const eggs = todaysLogs
          .filter((log) => log.productType === 'EGGS')
          .reduce((sum, log) => sum + log.quantity, 0);
        if (!cancelled) setTodaysProduce({ milkLiters, eggs });
      } catch {
        if (!cancelled) setTodaysProduce(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSaveDiary = () => {
    if (!diaryValidation.validateAll().valid) {
      if (!diaryNote.trim()) {
        appAlert(t('farmer.farmManagement.diary.requiredTitle'), t('farmer.farmManagement.diary.requiredBody'), undefined, { tone: 'warning' });
      }
      return; // other failures (too long) show inline under the field
    }
    appAlert(t('farmer.farmManagement.diary.successTitle'), t('farmer.farmManagement.diary.successBody'), undefined, { tone: 'success' });
    setIsDiaryModalOpen(false);
    setDiaryNote('');
    diaryValidation.reset();
  };

  const handleLivestockReview = () => {
    if (onNavigateToLivestock) {
      onNavigateToLivestock();
    } else {
      appAlert(t('farmer.farmManagement.livestock.alertTitle'), t('farmer.farmManagement.livestock.alertBody'));
    }
  };

  const openModuleById = (id: AttentionModuleId) => {
    switch (id) {
      case 'diary':
        if (onNavigateToDiary) onNavigateToDiary();
        else setIsDiaryModalOpen(true);
        return;
      case 'workforce':
        (onNavigateToAttendance ?? onNavigateToWorkforce)?.();
        return;
      case 'livestock':
        handleLivestockReview();
        return;
      case 'certifications':
        (onNavigateToCertifications ?? onNavigateToAudits)?.();
        return;
    }
  };

  const rawAttentionModules = computeFarmAttentionModules({
    todayDiaryCount,
    workforceToday,
    livestockSummary,
    certAlertCount,
  });

  const attentionItems = rawAttentionModules.map((item) => {
    switch (item.id) {
      case 'diary':
        return {
          ...item,
          title: t('farmer.farmManagement.module.diary.title'),
          reason: t('farmer.farmManagement.attention.reason.diary'),
          onPress: () => openModuleById('diary'),
        };
      case 'workforce':
        return {
          ...item,
          title: t('farmer.farmManagement.module.workforce.title'),
          reason:
            item.pendingCount === 1
              ? t('farmer.farmManagement.attention.reason.workforceOne')
              : t('farmer.farmManagement.attention.reason.workforceMany', { count: item.pendingCount }),
          onPress: () => openModuleById('workforce'),
        };
      case 'livestock':
        return {
          ...item,
          title: t('farmer.farmManagement.module.livestock.title'),
          reason:
            item.pendingCount === 1
              ? t('farmer.farmManagement.attention.reason.livestockOne')
              : t('farmer.farmManagement.attention.reason.livestockMany', { count: item.pendingCount }),
          onPress: () => openModuleById('livestock'),
        };
      case 'certifications':
        return {
          ...item,
          title: t('farmer.farmManagement.certifications.title'),
          reason:
            item.pendingCount === 1
              ? t('farmer.farmManagement.attention.reason.certificationsOne')
              : t('farmer.farmManagement.attention.reason.certificationsMany', { count: item.pendingCount }),
          onPress: () => openModuleById('certifications'),
        };
    }
  });

  const handleAttentionBannerPress = () => {
    if (attentionItems.length === 1) {
      attentionItems[0]!.onPress();
    } else if (attentionItems.length > 1) {
      setIsAttentionModalOpen(true);
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={P.deepGreen} />

      {/* ── Dark Green Header with Summary Stats ── */}
      <View style={styles.topHeader}>
        <View style={styles.headerRow}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.common.back')}
          >
            <ArrowBackIcon size={20} color={P.white} />
          </TouchableOpacity>
          <View style={styles.headerTitleCol}>
            <Text style={styles.headerTitle}>{t('farmer.farmManagement.title')}</Text>
            <Text style={styles.headerSubtitle}>{t('farmer.farmManagement.headerSubtitle', { date: 'Wed, 16 Jul 2026' })}</Text>
          </View>
        </View>

        {/* 3 Summary Stats Cards */}
        <View style={styles.summaryStatsRow}>
          <TouchableOpacity
            style={styles.summaryStatCard}
            activeOpacity={0.8}
            onPress={onNavigateToProduceCalendar}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.farmManagement.stat.activeCrops')}
          >
            <Text style={styles.summaryStatNumber}>{activeCropCount === null ? '—' : activeCropCount}</Text>
            <Text style={styles.summaryStatLabel}>{t('farmer.farmManagement.stat.activeCrops')}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.summaryStatCard}
            activeOpacity={0.8}
            onPress={onNavigateToAttendance}
            accessibilityRole="button"
          >
            <Text style={styles.summaryStatNumber}>{workforceToday === null ? '—' : workforceToday.checkedIn}</Text>
            <Text style={styles.summaryStatLabel}>{t('farmer.farmManagement.stat.workersToday')}</Text>
          </TouchableOpacity>

          <TouchableOpacity

            style={styles.summaryStatCard}

            activeOpacity={0.8}

            onPress={onNavigateToCertifications ?? onNavigateToAudits}
            accessibilityRole="button"

          >
            <Text style={styles.summaryStatNumber}>{validCertCount === null ? '—' : validCertCount}</Text>
            <Text style={styles.summaryStatLabel}>{t('farmer.farmManagement.stat.certsValid')}</Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* ── Attention Banner ── */}
        {attentionItems.length > 0 && (
          <Pressable
            style={({ pressed }) => [styles.attentionBanner, pressed && styles.attentionBannerPressed]}
            onPress={handleAttentionBannerPress}
            accessibilityRole="button"
            testID="farmManagement.attentionBanner"
          >
            <ExclamationCircleIcon size={24} />
            <View style={styles.attentionContent}>
              <Text style={styles.attentionTitle}>
                {attentionItems.length === 1
                  ? t('farmer.farmManagement.attention.titleOne')
                  : t('farmer.farmManagement.attention.title', { count: attentionItems.length })}
              </Text>
              <Text style={styles.attentionSubtitle}>
                {attentionItems.length === 1
                  ? t('farmer.farmManagement.attention.subtitle')
                  : t('farmer.farmManagement.attention.subtitleMultiple')}
              </Text>
            </View>
            <ChevronRightIcon size={18} color={P.twAmber800} />
          </Pressable>
        )}

        {/* ── Grid of Modules (2 Columns) ── */}
        <View style={styles.modulesGrid}>
          {/* 1. Farm Diary */}
          <TouchableOpacity
            style={styles.moduleCard}
            activeOpacity={0.88}
            onPress={onNavigateToDiary ? onNavigateToDiary : () => setIsDiaryModalOpen(true)}
            accessibilityRole="button"
          >
            <View style={styles.moduleCardTop}>
              <View style={[styles.iconBadge, { backgroundColor: P.twOrange100 }]}>
                <PencilEditIcon size={20} color={P.twOrange600} />
              </View>
            </View>

            <View style={styles.moduleTextSection}>
              <Text style={styles.moduleTitle}>{t('farmer.farmManagement.module.diary.title')}</Text>
              <Text style={styles.moduleDesc}>
                {todayDiaryCount === null
                  ? '—'
                  : todayDiaryCount === 0
                    ? t('farmer.farmManagement.module.diary.desc')
                    : todayDiaryCount === 1
                      ? t('farmer.farmManagement.module.diary.loggedOne')
                      : t('farmer.farmManagement.module.diary.loggedMany', { count: todayDiaryCount })}
              </Text>
            </View>

            <TouchableOpacity
              style={styles.logEntryBtn}
              activeOpacity={0.85}
              onPress={onNavigateToDiary ? onNavigateToDiary : () => setIsDiaryModalOpen(true)}
              accessibilityRole="button"
            >
              <PlusIcon size={13} color={P.white} />
              <Text style={styles.logEntryBtnText}>{t('farmer.farmManagement.module.diary.logEntry')}</Text>
            </TouchableOpacity>
          </TouchableOpacity>

          {/* 2. Dairy & Produce */}
          <TouchableOpacity
            style={styles.moduleCard}
            activeOpacity={0.85}
            onPress={onNavigateToDairyProduce}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.farmManagement.module.dairyProduce.title')}
          >
            <View style={styles.moduleCardTop}>
              <View style={[styles.iconBadge, { backgroundColor: P.mintTintBg }]}>
                <DropWaterIcon size={20} color={P.teal400} fill={P.teal400} />
              </View>
            </View>

            <View style={styles.moduleTextSection}>
              <Text style={styles.moduleTitle}>{t('farmer.farmManagement.module.dairyProduce.title')}</Text>
              <Text style={styles.moduleDesc}>
                {todaysProduce
                  ? t('farmer.farmManagement.module.dairyProduce.desc', {
                      liters: formatQuantity(todaysProduce.milkLiters),
                      eggs: todaysProduce.eggs,
                    })
                  : '—'}
              </Text>
            </View>

            <View style={styles.dairyLinkRow}>
              <Text style={styles.dairyLinkText}>{t('farmer.common.manage')}</Text>
              <ChevronRightIcon size={14} color={P.teal400} />
            </View>
          </TouchableOpacity>

          {/* 3. Produce Calendar */}
          <TouchableOpacity
            style={styles.moduleCard}
            activeOpacity={0.7}
            onPress={onNavigateToProduceCalendar}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.farmManagement.module.calendar.title')}
          >
            <View style={styles.moduleCardTop}>
              <View style={[styles.iconBadge, { backgroundColor: P.twEmerald100 }]}>
                <PlantSproutIcon size={20} color={P.twGreen700} />
              </View>
            </View>

            <View style={styles.moduleTextSection}>
              <Text style={styles.moduleTitle}>{t('farmer.farmManagement.module.calendar.title')}</Text>
              <Text style={styles.moduleDesc}>
                {activeCropCount === null ? '—' : t('farmer.farmManagement.module.calendar.desc', { count: activeCropCount })}
              </Text>
            </View>

            {nextHarvest !== null && (
              <TouchableOpacity
                style={styles.producePill}
                activeOpacity={0.85}
                onPress={onNavigateToCalendar}
                accessibilityRole="button"
              >
                <CalendarMiniIcon size={12} color={P.deepGreen} />
                <Text style={styles.producePillText}>{t('farmer.farmManagement.module.calendar.harvestInNamed', { crop: nextHarvest.crop, days: nextHarvest.days })}</Text>
              </TouchableOpacity>
            )}
          </TouchableOpacity>

          {/* 4. Crop Management */}
          <TouchableOpacity
            style={styles.moduleCard}
            activeOpacity={0.88}
            onPress={() => setShowCropManagementSheet(true)}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.farmManagement.module.cropManagement.title')}
          >
            <View style={styles.moduleCardTop}>
              <View style={[styles.iconBadge, { backgroundColor: P.twEmerald100 }]}>
                <PlantSproutIcon size={20} color={P.twGreen700} />
              </View>
            </View>

            <View style={styles.moduleTextSection}>
              <Text style={styles.moduleTitle}>{t('farmer.farmManagement.module.cropManagement.title')}</Text>
              <Text style={styles.moduleDesc}>
                {activeCropCount === null
                  ? '—'
                  : t('farmer.farmManagement.module.cropManagement.desc', { count: activeCropCount })}
              </Text>
            </View>

            <View style={styles.statusRowGreen}>
              <CheckmarkCircleIcon size={16} color={P.twGreen700} />
              <Text style={styles.statusRowGreenText}>
                {activeCropCount === null
                  ? '—'
                  : t('farmer.farmManagement.module.cropManagement.activeCount', { count: activeCropCount })}
              </Text>
            </View>
          </TouchableOpacity>

          {/* 5. Workforce */}
          <TouchableOpacity
            style={styles.moduleCard}
            activeOpacity={0.85}
            onPress={onNavigateToWorkforce || onNavigateToAttendance}
          >
            <View style={styles.moduleCardTop}>
              <View style={[styles.iconBadge, { backgroundColor: P.twEmerald100 }]}>
                <UsersIcon size={20} color={P.twGreen700} />
              </View>
            </View>

            <View style={styles.moduleTextSection}>
              <Text style={styles.moduleTitle}>{t('farmer.farmManagement.module.workforce.title')}</Text>
              <Text style={styles.moduleDesc}>
                {workforceToday === null
                  ? '—'
                  : workforceToday.total === 0
                    ? t('farmer.farmManagement.module.workforce.noWorkers')
                    : t('farmer.farmManagement.module.workforce.desc', {
                        checkedIn: workforceToday.checkedIn,
                        total: workforceToday.total,
                      })}
              </Text>
            </View>

            <TouchableOpacity
              style={styles.statusRowGreen}
              activeOpacity={0.8}
              onPress={onNavigateToAttendance}
              accessibilityRole="button"
            >
              <CheckmarkCircleIcon size={16} color={P.twGreen700} />
              <Text style={styles.statusRowGreenText}>
                {workforceToday !== null && workforceToday.total > 0 && workforceToday.checkedIn >= workforceToday.total
                  ? t('farmer.farmManagement.module.workforce.upToDate')
                  : t('farmer.farmManagement.module.workforce.markAttendance')}
              </Text>
            </TouchableOpacity>
          </TouchableOpacity>

          {/* 6. Livestock */}
          <TouchableOpacity
            style={styles.moduleCard}
            activeOpacity={0.85}
            onPress={onNavigateToLivestock || handleLivestockReview}
          >
            <View style={styles.moduleCardTop}>
              <View style={[styles.iconBadge, { backgroundColor: P.twOrange100 }]}>
                <PawPrintIcon size={20} color={P.twOrange600} />
              </View>
            </View>

            <View style={styles.moduleTextSection}>
              <Text style={styles.moduleTitle}>{t('farmer.farmManagement.module.livestock.title')}</Text>
              <Text style={styles.moduleDesc}>
                {livestockSummary === null
                  ? '—'
                  : livestockSummary.withdrawalAlertCount > 0
                    ? livestockSummary.withdrawalAlertCount === 1
                      ? t('farmer.farmManagement.module.livestock.alertOne')
                      : t('farmer.farmManagement.module.livestock.alertMany', {
                          count: livestockSummary.withdrawalAlertCount,
                        })
                    : livestockSummary.activeCount === 0
                      ? t('farmer.farmManagement.module.livestock.none')
                      : livestockSummary.activeCount === 1
                        ? t('farmer.farmManagement.module.livestock.allClearOne')
                        : t('farmer.farmManagement.module.livestock.allClearMany', {
                            count: livestockSummary.activeCount,
                          })}
              </Text>
            </View>

            {livestockSummary !== null && livestockSummary.withdrawalAlertCount > 0 ? (
              <View style={styles.reviewNeededRow}>
                <Text style={styles.reviewNeededText}>{t('farmer.farmManagement.module.livestock.reviewNeeded')}</Text>
                <ChevronRightIcon size={14} color={P.twOrange600} />
              </View>
            ) : (
              <View style={styles.reviewNeededRow}>
                <Text style={styles.statusRowGreenText}>{t('farmer.farmManagement.module.livestock.view')}</Text>
                <ChevronRightIcon size={14} color={P.twGreen700} />
              </View>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* ── Attention Modules Sheet ── */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setIsAttentionModalOpen(false)}
        visible={isAttentionModalOpen}
        transparent
        animationType="slide"
      >
        <View style={[styles.modalOverlay, { paddingBottom: insets.bottom }]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setIsAttentionModalOpen(false)}
            accessibilityLabel={t('farmer.common.close')}
          />
          <View style={styles.modalCard} testID="farmManagement.attentionModal">
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleCol}>
                <Text style={styles.modalTitle}>{t('farmer.farmManagement.attention.modalTitle')}</Text>
                <Text style={styles.modalSub}>{t('farmer.farmManagement.attention.modalSubtitle')}</Text>
              </View>
              <TouchableOpacity
                style={styles.modalCloseBtn}
                onPress={() => setIsAttentionModalOpen(false)}
                accessibilityRole="button"
                accessibilityLabel={t('farmer.common.close')}
              >
                <Text style={styles.modalCloseBtnText}>✕</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.attentionList}>
              {attentionItems.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  style={styles.attentionListRow}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  testID={`farmManagement.attentionItem.${item.id}`}
                  onPress={() => {
                    setIsAttentionModalOpen(false);
                    item.onPress();
                  }}
                >
                  <ExclamationCircleIcon size={22} />
                  <View style={styles.attentionContent}>
                    <Text style={styles.attentionRowTitle}>{item.title}</Text>
                    <Text style={styles.attentionRowReason}>{item.reason}</Text>
                  </View>
                  <ChevronRightIcon size={16} color={P.twGray500} />
                </TouchableOpacity>
              ))}
            </View>

            {attentionItems.length > 0 && (
              <TouchableOpacity
                style={styles.attentionJumpBtn}
                activeOpacity={0.85}
                accessibilityRole="button"
                testID="farmManagement.attentionJumpFirst"
                onPress={() => {
                  const first = attentionItems[0];
                  setIsAttentionModalOpen(false);
                  first?.onPress();
                }}
              >
                <Text style={styles.saveBtnText}>{t('farmer.farmManagement.attention.jumpToFirst')}</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </Modal>

      {/* ── Modal for Farm Diary Entry ── */}
      <Modal statusBarTranslucent navigationBarTranslucent onRequestClose={() => setIsDiaryModalOpen(false)} visible={isDiaryModalOpen} transparent animationType="slide">
        <View style={[styles.modalOverlay, { paddingBottom: insets.bottom }]}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>{t('farmer.farmManagement.diary.modalTitle')}</Text>
                <Text style={styles.modalSub}>{t('farmer.farmManagement.diary.modalSub', { date: 'Today' })}</Text>
              </View>
              <TouchableOpacity
                style={styles.modalCloseBtn}
                onPress={() => setIsDiaryModalOpen(false)}
                accessibilityRole="button"
                accessibilityLabel={t('farmer.common.close')}
              >
                <Text style={styles.modalCloseBtnText}>✕</Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.fieldLabel}>{t('farmer.farmManagement.diary.fieldLabel')}</Text>
            <TextInput
              style={styles.diaryTextInput}
              multiline
              numberOfLines={4}
              placeholder={t('farmer.farmManagement.diary.placeholder')}
              placeholderTextColor={P.twGray400}
              value={diaryNote}
              onChangeText={setDiaryNote}
              maxLength={DIARY_NOTE_MAX_LENGTH}
              onBlur={() => diaryValidation.onBlur('note')}
              accessibilityLabel={t('farmer.farmManagement.diary.fieldLabel')}
            />
            {diaryValidation.messageFor('note') ? (
              <Text style={styles.diaryFieldError}>{diaryValidation.messageFor('note')}</Text>
            ) : null}

            <View style={styles.modalActionRow}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setIsDiaryModalOpen(false)}
                accessibilityRole="button"
              >
                <Text style={styles.cancelBtnText}>{t('farmer.common.cancel')}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.saveBtn}
                onPress={handleSaveDiary}
                accessibilityRole="button"
              >
                <Text style={styles.saveBtnText}>{t('farmer.farmManagement.diary.saveEntry')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <CropManagementSheet
        visible={showCropManagementSheet}
        onClose={() => setShowCropManagementSheet(false)}
        onNavigateToInputManagement={onNavigateToInputManagement}
        onNavigateToSoilManagement={onNavigateToSoilManagement}
        onNavigateToPestManagement={onNavigateToPestManagement}
      />
    </SafeAreaView>
  );
}

// ─────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: P.lightSurfaceAlt,
  },
  topHeader: {
    backgroundColor: P.deepGreen,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 18,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleCol: {
    flex: 1,
  },
  headerTitle: {
    fontSize: typography.title,
    fontWeight: '800',
    color: P.white,
  },
  headerSubtitle: {
    fontSize: typography.bodySmall,
    fontWeight: '500',
    color: P.green100,
    marginTop: 2,
  },
  summaryStatsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  summaryStatCard: {
    flex: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  summaryStatNumber: {
    fontSize: typography.title,
    fontWeight: '800',
    color: P.white,
  },
  summaryStatLabel: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.brandGreenLight,
    marginTop: 2,
  },

  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 28,
  },

  /* Attention Banner */
  attentionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.twAmber50,
    borderWidth: 1,
    borderColor: P.twAmber200,
    borderRadius: 16,
    padding: 14,
    gap: 12,
    marginBottom: 16,
  },
  attentionBannerPressed: {
    opacity: 0.82,
  },
  attentionContent: {
    flex: 1,
  },
  attentionTitle: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.twAmber900,
  },
  attentionSubtitle: {
    fontSize: typography.bodySmall,
    color: P.twAmber800,
    marginTop: 2,
  },

  /* 2-Column Modules Grid */
  modulesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  moduleCard: {
    width: '48%',
    backgroundColor: P.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: P.twGray200,
    padding: 14,
    minHeight: 172,
    justifyContent: 'space-between',
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  moduleCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  iconBadge: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusIndicatorDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: 4,
  },
  moduleTextSection: {
    marginVertical: 10,
  },
  moduleTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.twGray900,
  },
  moduleDesc: {
    fontSize: typography.bodySmall,
    color: P.twGray500,
    lineHeight: 16,
    marginTop: 4,
  },

  /* Card Bottom Actions */
  logEntryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: P.twGreen700,
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 10,
  },
  logEntryBtnText: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.white,
  },
  dairyLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
  },
  dairyLinkText: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.teal400,
  },
  producePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.brandGreenLight,
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  producePillText: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: P.deepGreen,
  },
  markLoggedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1.5,
    borderColor: P.twGreen700,
    borderRadius: 10,
    paddingVertical: 8,
  },
  markLoggedBtnText: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.twGreen700,
  },
  statusRowGreen: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  statusRowGreenText: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.twGreen700,
  },
  reviewNeededRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
  },
  reviewNeededText: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.twOrange600,
  },

  /* Modal */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: P.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 28,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: P.surfaceMuted,
  },
  modalTitle: {
    fontSize: typography.title,
    fontWeight: '700',
    color: P.twGray900,
  },
  modalTitleCol: {
    flex: 1,
    paddingRight: 12,
  },
  modalSub: {
    fontSize: typography.bodySmall,
    color: P.twGray500,
    marginTop: 2,
  },
  attentionList: {
    gap: 10,
    marginBottom: 16,
  },
  attentionListRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.twAmber50,
    borderWidth: 1,
    borderColor: P.twAmber200,
    borderRadius: 14,
    padding: 12,
    gap: 12,
  },
  attentionRowTitle: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.twGray900,
  },
  attentionRowReason: {
    fontSize: typography.bodySmall,
    color: P.twAmber800,
    marginTop: 2,
  },
  attentionJumpBtn: {
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: P.twGreen700,
    alignItems: 'center',
  },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: P.twGray100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseBtnText: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.twGray500,
  },
  fieldLabel: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.twGray700,
    marginBottom: 8,
  },
  diaryFieldError: {
    fontSize: typography.bodySmall,
    color: P.twRed500,
    marginTop: 4,
  },
  diaryTextInput: {
    borderWidth: 1,
    borderColor: P.twGray300,
    borderRadius: 12,
    padding: 12,
    fontSize: typography.body,
    color: P.twGray900,
    minHeight: 100,
    textAlignVertical: 'top',
    marginBottom: 16,
  },
  modalActionRow: {
    flexDirection: 'row',
    gap: 12,
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: P.twGray300,
    alignItems: 'center',
  },
  cancelBtnText: {
    fontSize: typography.bodyLarge,
    fontWeight: '600',
    color: P.twGray700,
  },
  saveBtn: {
    flex: 1.4,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: P.twGreen700,
    alignItems: 'center',
  },
  saveBtnText: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.white,
  },
});

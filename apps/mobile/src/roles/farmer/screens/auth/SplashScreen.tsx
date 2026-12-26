import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { ErrorState, ScreenStatusBar } from '@tohfa/mobile-ui';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '../../../../i18n/farmer';
import { ApiError, DEFAULT_TIMEOUT_MS } from '../../../../shell/api/client';
import { fetchMe, resolveRouteAfterAuth } from '../../api/auth';
import { getAccessToken } from '../../storage/tokenStorage';
import { readEntryRole, rolesForSession } from '../../../../shell/auth/entryRole';
import { GradientOverlay } from './GradientOverlay';
import { authPalette as P, radius, spacing, typography } from '../../theme';
import tohfaLogo from '../../assets/tohfa-logo.png';
import splashTeaGarden from '../../assets/splash-bg.jpg';

interface SplashScreenProps {
  onNavigate: (
    screen: 'Welcome' | 'RoleSelection' | 'ApplicationStatus' | 'MainTabs' | 'AdminMain' | 'CustomerMain' | 'CustomerProfileName' | 'Unsupported' | 'CreatePassword',
    params?: Record<string, string | number | undefined>,
  ) => void;
}

/**
 * Approved splash design (branding guidelines, Screen 1).
 *
 * Full-bleed Nilgiris tea-garden photo, bottom-weighted black gradient, centred
 * logo + TOHFA wordmark + association tagline, three pulsing loading dots and
 * the build version in the free corner.
 */

/** Wordmark and build tag - literal copies of the approved mockup. */
const BRAND_NAME = 'TOHFA';
const BRAND_TAGLINE_KEY = 'farmer.auth.splash.tagline';
const APP_VERSION = 'v1.0.0';

/** Logo frame, wordmark and dots taken straight from the mockup. */
const LOGO_SIZE = 96;
const DOT_SIZE = 8;
const DOT_STAGGER_MS = 200;
const BOUNCE_CYCLE_MS = 1400;

/**
 * Splash gradient stops (design): bottom-weighted so text stays readable over
 * the tea-garden photo while the top stays natural.
 */
const SPLASH_GRADIENT_STOPS: ReadonlyArray<{ position: number; opacity: number }> = [
  { position: 0, opacity: 0.78 },
  { position: 0.45, opacity: 0.5 },
  { position: 1, opacity: 0.28 },
];
type SplashTarget = Parameters<SplashScreenProps['onNavigate']>[0];
type SessionOutcome =
  | { kind: 'signedOut' }
  | { kind: 'route'; name: SplashTarget; params?: Record<string, string | number | undefined> | undefined }
  | { kind: 'retry' };

/** The first check waits for the brand animation. */
const FIRST_CHECK_DELAY_MS = 1200;
/**
 * Upper bound on one whole check: GET /auth/me (the client's own deadline),
 * the client's 401 -> refresh, and the resent /auth/me. Only a safety net for
 * a request that never settles; reaching it means Retry, not sign-out.
 */
const SESSION_CHECK_DEADLINE_MS = 3 * DEFAULT_TIMEOUT_MS;

/**
 * Where a cold start goes. Only two things sign the farmer out here: no stored
 * token, or the server rejecting the session (401 after the API client's normal
 * refresh-and-retry). Anything else -- no internet, a timeout, a 5xx, a storage
 * read that failed -- keeps the session and asks for Retry; the token is never
 * deleted here for a network problem.
 */
async function readSession(): Promise<SessionOutcome> {
  let token: string | null;
  try {
    token = await getAccessToken();
  } catch {
    return { kind: 'retry' };
  }
  if (!token) return { kind: 'signedOut' };

  try {
    const me = await fetchMe();
    // BR-135: reopen the side this session was signed in through (farmer
    // Login or customer sign-in); /auth/me lists every role the account holds.
    const entry = await readEntryRole();
    const route = resolveRouteAfterAuth({ ...me, roles: rolesForSession(entry, me.roles) });
    return { kind: 'route', name: route.name, params: route.params };
  } catch (err: unknown) {
    if (err instanceof ApiError && err.status === 401) return { kind: 'signedOut' };
    return { kind: 'retry' };
  }
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ onNavigate }) => {
  const dotProgress = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  const brandProgress = useRef(new Animated.Value(0)).current;
  // Full-bleed photo: only the bottom-anchored dots and build tag need to
  // clear the navigation bar.
  const insets = useSafeAreaInsets();

  // True when the session could not be checked (no internet, timeout, server
  // error): the farmer stays signed in and is offered Retry.
  const [needsRetry, setNeedsRetry] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setNeedsRetry(false);
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    let deadline: ReturnType<typeof setTimeout> | null = null;

    async function checkSession() {
      // A check that never answers (a hung refresh has no timeout of its own)
      // ends in Retry, never in RoleSelection.
      const timedOut = new Promise<SessionOutcome>((resolve) => {
        deadline = setTimeout(() => resolve({ kind: 'retry' }), SESSION_CHECK_DEADLINE_MS);
      });
      const outcome = await Promise.race([readSession(), timedOut]);
      if (deadline !== null) clearTimeout(deadline);
      if (!active) return;
      if (outcome.kind === 'signedOut') onNavigate('RoleSelection');
      else if (outcome.kind === 'route') onNavigate(outcome.name, outcome.params);
      else setNeedsRetry(true);
    }

    // The first check waits for the brand animation; a Retry checks at once.
    const timer = setTimeout(() => void checkSession(), attempt === 0 ? FIRST_CHECK_DELAY_MS : 0);
    return () => {
      active = false;
      clearTimeout(timer);
      if (deadline !== null) clearTimeout(deadline);
    };
  }, [onNavigate, attempt]);

  useEffect(() => {
    // Brand block slides up + fades in once (tohfaFade 0.6s ease).
    const brandFadeIn = Animated.timing(brandProgress, {
      toValue: 1,
      duration: 600,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    brandFadeIn.start();

    // Loading dots pulse scale/opacity on a 1.4s cycle, staggered 200ms
    // (tohfaBounce: scale .6>1, opacity .5>1, stagger 0/.2/.4s).
    const bounceLoops = dotProgress.map((value, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * DOT_STAGGER_MS),
          Animated.timing(value, {
            toValue: 1,
            duration: 560,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(value, {
            toValue: 0,
            duration: BOUNCE_CYCLE_MS - 560,
            easing: Easing.in(Easing.quad),
            useNativeDriver: true,
          }),
        ]),
      ),
    );
    bounceLoops.forEach((loop) => loop.start());

    return () => {
      brandFadeIn.stop();
      bounceLoops.forEach((loop) => loop.stop());
    };
  }, [brandProgress, dotProgress]);

  return (
    <View style={styles.container}>
      <ScreenStatusBar barStyle="light-content" translucent />
      <View style={StyleSheet.absoluteFill}>
        <Image
          source={splashTeaGarden}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          accessibilityLabel={t('farmer.auth.splash.tagline')}
        />
        {/* Bottom-weighted dark gradient so text stays readable over the photo. */}
        <GradientOverlay stops={SPLASH_GRADIENT_STOPS} />

        {/* Centred brand block */}
        <Animated.View
          style={[
            styles.brand,
            {
              opacity: brandProgress,
              transform: [
                {
                  translateY: brandProgress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [8, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <View style={styles.logoFrame}>
            <Image source={tohfaLogo} style={styles.logoImage} resizeMode="cover" />
          </View>
          <Text style={styles.brandName}>{BRAND_NAME}</Text>
          <Text style={styles.tagline}>{t(BRAND_TAGLINE_KEY)}</Text>
        </Animated.View>

        {needsRetry ? (
          // Could not check the session (offline, timeout, server error): the
          // farmer is still signed in; Retry checks again.
          <View style={[styles.retryCard, { marginBottom: insets.bottom }]}>
            <ErrorState
              isOffline
              title={t('farmer.auth.splash.retryTitle')}
              message={t('farmer.auth.splash.retryMessage')}
              retryTitle={t('farmer.auth.splash.retry')}
              onRetry={retry}
            />
          </View>
        ) : (
          /* Loading dots */
          <View style={[styles.loadingRow, { marginBottom: insets.bottom }]} pointerEvents="none">
            {dotProgress.map((value, i) => (
              <Animated.View
                key={i}
                style={[
                  styles.loadingDot,
                  {
                    opacity: value.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }),
                    transform: [
                      { scale: value.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
                    ],
                  },
                ]}
              />
            ))}
          </View>
        )}

        {/* Build tag */}
        <Text style={[styles.version, { marginBottom: insets.bottom }]}>{APP_VERSION}</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: P.deepGreen,
  },
  brand: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoFrame: {
    width: LOGO_SIZE,
    height: LOGO_SIZE,
  },
  logoImage: {
    width: '100%',
    height: '100%',
  },
  brandName: {
    fontSize: typography.display,
    fontWeight: '800',
    letterSpacing: 2,
    color: P.white,
    marginTop: 20,
  },
  tagline: {
    fontSize: typography.bodySmall,
    fontWeight: '400',
    color: 'rgba(255, 255, 255, 0.85)',
    maxWidth: 260,
    textAlign: 'center',
    lineHeight: 17,
    marginTop: 8,
  },
  loadingRow: {
    position: 'absolute',
    bottom: 60,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 10,
  },
  retryCard: {
    position: 'absolute',
    bottom: spacing.xl,
    left: spacing.lg,
    right: spacing.lg,
    borderRadius: radius.xl,
    backgroundColor: P.white,
  },
  loadingDot: {
    width: DOT_SIZE,
    height: DOT_SIZE,
    borderRadius: DOT_SIZE / 2,
    backgroundColor: P.leafGreen,
  },
  version: {
    position: 'absolute',
    bottom: 24,
    left: 0,
    right: 0,
    textAlign: 'center',
    fontSize: typography.caption,
    color: 'rgba(255, 255, 255, 0.5)',
  },
});

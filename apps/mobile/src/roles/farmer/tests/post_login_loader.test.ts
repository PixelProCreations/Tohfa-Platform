/**
 * Post-login loaders (utils/postLogin.ts): after a completed sign-in the
 * farmer sees the seedling-to-tree loader and the customer the product loader
 * before their dashboard; a Splash session restore and an account switch show
 * neither. Plain Node: the decisions are pure, and App.tsx's wiring is pinned
 * by reading its source, as navigation_session.test.ts does.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  CUSTOMER_POST_LOGIN_LOADER,
  FARMER_GROWTH_ANIMATION_MS,
  FARMER_POST_LOGIN_LOADER,
  FARMER_POST_LOGIN_MIN_DISPLAY_MS,
  POST_LOGIN_SOURCES,
  isPostLoginLoader,
  postLoginDestination,
  postLoginTargetFor,
} from '../utils/postLogin';
import { emptyHistoryBackTarget, resetsHistoryOn } from '../utils/navigationSession';
import { isFarmerFontScreen } from '../theme/farmerFontScreens';
import { resolveRouteAfterAuth } from '../api/auth';
import type { UserMe } from '../api/auth';

const ROOT = path.join(__dirname, '..');
const APP_SOURCE = fs.readFileSync(path.join(ROOT, 'App.tsx'), 'utf8');
const AUTH_ROUTES_SOURCE = fs.readFileSync(path.join(ROOT, 'routes', 'authRoutes.tsx'), 'utf8');
const LOADER_SOURCE = fs.readFileSync(path.join(ROOT, 'screens', 'auth', 'FarmerGrowthLoader.tsx'), 'utf8');
const EN = JSON.parse(fs.readFileSync(path.join(ROOT, '..', '..', 'i18n', 'farmer.en.json'), 'utf8')) as Record<string, string>;
const TA = JSON.parse(fs.readFileSync(path.join(ROOT, '..', '..', 'i18n', 'farmer.ta.json'), 'utf8')) as Record<string, string>;

describe('which completed sign-ins open a loader', () => {
  it('a farmer landing on the dashboard from Login, OTP or Create Password sees the growth loader first', () => {
    for (const from of ['Login', 'Otp', 'CreatePassword']) {
      expect(postLoginTargetFor(from, 'MainTabs')).toEqual({
        screen: FARMER_POST_LOGIN_LOADER,
        params: { target: 'MainTabs' },
      });
    }
  });

  it('a customer landing on CustomerMain from Login (BR-135 chooser) or the customer OTP sees the product loader first', () => {
    for (const from of ['Login', 'Otp', 'CustomerOtp']) {
      expect(postLoginTargetFor(from, 'CustomerMain')).toEqual({ screen: CUSTOMER_POST_LOGIN_LOADER, params: {} });
    }
  });

  it('a Splash session restore never shows a loader', () => {
    expect(POST_LOGIN_SOURCES).not.toContain('Splash');
    expect(postLoginTargetFor('Splash', 'MainTabs')).toBeNull();
    expect(postLoginTargetFor('Splash', 'CustomerMain')).toBeNull();
  });

  it('an account switch (BR-262, from Settings / CustomerMain) never shows a loader', () => {
    expect(postLoginTargetFor('Settings', 'CustomerMain')).toBeNull();
    expect(postLoginTargetFor('CustomerMain', 'MainTabs')).toBeNull();
  });

  it('admin shells, application status, onboarding and Create Password keep their direct route', () => {
    for (const to of ['AdminMain', 'ApplicationStatus', 'CustomerProfileName', 'CreatePassword', 'Unsupported', 'Otp', 'Register']) {
      expect({ to, route: postLoginTargetFor('Login', to) }).toEqual({ to, route: null });
      expect({ to, route: postLoginTargetFor('Otp', to) }).toEqual({ to, route: null });
    }
  });

  it('the loaders themselves are not sources, so continuing from one never loops back into it', () => {
    expect(postLoginTargetFor(FARMER_POST_LOGIN_LOADER, 'MainTabs')).toBeNull();
    expect(postLoginTargetFor(CUSTOMER_POST_LOGIN_LOADER, 'CustomerMain')).toBeNull();
  });

  it('customer onboarding already ends on the product loader, so it is not rerouted again (shown once)', () => {
    for (const from of ['CustomerProfileName', 'CustomerProfileAgeGender', 'CustomerProfilePreferences', 'CustomerPermissions', 'CustomerAddAddress']) {
      expect(postLoginTargetFor(from, 'CustomerMain')).toBeNull();
      expect(postLoginTargetFor(from, 'CustomerLoadingMarket')).toBeNull();
    }
  });
});

describe('BR-135: the entry-role routing itself is unchanged; the loader only rewrites the final hop', () => {
  const base: UserMe = {
    id: 'u1',
    mobile: '+919876543210',
    status: 'ACTIVE',
    hasPassword: true,
  } as unknown as UserMe;
  const roles = (...codes: string[]) => codes.map((code) => ({ code })) as UserMe['roles'];

  it('BR-135: a farmer-side session still resolves to MainTabs, which the loader then continues to', () => {
    const route = resolveRouteAfterAuth({ ...base, roles: roles('FARMER') });
    expect(route.name).toBe('MainTabs');
    const loader = postLoginTargetFor('Login', route.name);
    expect(postLoginDestination(loader?.params)).toBe('MainTabs');
  });

  it('BR-135: a customer-side session still resolves to CustomerMain, opened through the product loader', () => {
    const route = resolveRouteAfterAuth({ ...base, roles: roles('CUSTOMER'), profileComplete: true } as UserMe);
    expect(route.name).toBe('CustomerMain');
    expect(postLoginTargetFor('Login', route.name)?.screen).toBe('CustomerLoadingMarket');
  });

  it('BR-135: a staff (admin) session is untouched by the loader', () => {
    const route = resolveRouteAfterAuth({ ...base, roles: roles('SUPER_ADMIN') });
    expect(route.name).toBe('AdminMain');
    expect(postLoginTargetFor('Login', route.name)).toBeNull();
  });
});

describe('the farmer loader continues to its target', () => {
  it('reads the carried target, and falls back to the farmer dashboard (never an admin shell) when missing or unknown', () => {
    expect(postLoginDestination({ target: 'MainTabs' })).toBe('MainTabs');
    expect(postLoginDestination({})).toBe('MainTabs');
    expect(postLoginDestination(undefined)).toBe('MainTabs');
    expect(postLoginDestination({ target: 'AdminMain' })).toBe('MainTabs');
    expect(postLoginDestination({ target: 42 })).toBe('MainTabs');
  });

  it('stays up long enough for the growth animation to finish, and not much longer', () => {
    expect(FARMER_POST_LOGIN_MIN_DISPLAY_MS).toBeGreaterThanOrEqual(FARMER_GROWTH_ANIMATION_MS);
    expect(FARMER_POST_LOGIN_MIN_DISPLAY_MS).toBeLessThanOrEqual(FARMER_GROWTH_ANIMATION_MS + 1000);
    expect(FARMER_POST_LOGIN_MIN_DISPLAY_MS).toBeLessThanOrEqual(3500);
  });
});

describe('back never returns to a loader or to Login', () => {
  it('the loaders and CustomerMain start a fresh history', () => {
    expect(resetsHistoryOn('PostLoginLoading')).toBe(true);
    expect(resetsHistoryOn('CustomerLoadingMarket')).toBe(true);
    expect(resetsHistoryOn('CustomerMain')).toBe(true);
    expect(resetsHistoryOn('MainTabs')).toBe(true);
  });

  it('with an empty history they are roots: back leaves the app instead of falling through to MainTabs', () => {
    expect(emptyHistoryBackTarget('PostLoginLoading')).toBeNull();
    expect(emptyHistoryBackTarget('CustomerLoadingMarket')).toBeNull();
    expect(emptyHistoryBackTarget('CustomerMain')).toBeNull();
  });

  it('Android back is swallowed while a loader is up', () => {
    expect(isPostLoginLoader('PostLoginLoading')).toBe(true);
    expect(isPostLoginLoader('CustomerLoadingMarket')).toBe(true);
    expect(isPostLoginLoader('MainTabs')).toBe(false);
  });
});

describe('wiring', () => {
  it("App.tsx's navigate() asks postLoginTargetFor with the screen being left, and the back handler swallows loaders", () => {
    expect(APP_SOURCE).toContain('postLoginTargetFor(screen, requestedScreen)');
    expect(APP_SOURCE).toContain('if (isPostLoginLoader(screen)) {');
  });

  it('the farmer route registry renders the loader and continues via postLoginDestination', () => {
    expect(AUTH_ROUTES_SOURCE).toContain("case 'PostLoginLoading':");
    expect(AUTH_ROUTES_SOURCE).toContain('<FarmerGrowthLoader');
    expect(AUTH_ROUTES_SOURCE).toContain('navigate(postLoginDestination(params) as ScreenName)');
  });

  it('the loader respects reduce motion, uses the native driver, and is one accessible element', () => {
    expect(LOADER_SOURCE).toContain('useReduceMotion()');
    expect(LOADER_SOURCE).toContain('useNativeDriver: true');
    expect(LOADER_SOURCE).toContain('testID="farmer-post-login-loader"');
    expect(LOADER_SOURCE).toContain("accessibilityLabel={t('farmer.auth.postLogin.a11yLabel')}");
    expect(LOADER_SOURCE).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(LOADER_SOURCE).not.toMatch(/require\(|\.(png|jpe?g|webp)'|from 'lottie-react-native'/);
  });

  it('the caption renders in Poppins: a patched plain Text on an allow-listed screen', () => {
    // Animated.Text wraps react-native's internal Text module directly, so the
    // FarmerFontProvider patch never reaches it and it falls back to the system font.
    expect(LOADER_SOURCE).not.toContain('<Animated.Text');
    expect(LOADER_SOURCE).toContain("<Text style={styles.caption}>{t('farmer.auth.postLogin.caption')}</Text>");
    expect(isFarmerFontScreen('PostLoginLoading')).toBe(true);
    expect(isFarmerFontScreen('CustomerLoadingMarket')).toBe(false);
  });

  it('its strings exist in both the English and Tamil catalogues', () => {
    for (const key of ['farmer.auth.postLogin.caption', 'farmer.auth.postLogin.a11yLabel']) {
      expect(EN[key]).toBeTruthy();
      expect(TA[key]).toBeTruthy();
      expect(TA[key]).not.toBe(EN[key]);
    }
  });
});

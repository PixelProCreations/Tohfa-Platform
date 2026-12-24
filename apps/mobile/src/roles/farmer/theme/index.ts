/**
 * Farmer app theme.
 *
 * Everything here is derived from @tohfa/design-tokens — no hex literals, no
 * magic numbers. The farmer and customer theme files used to differ in exactly
 * one way, their brand colour; the approved design system dropped per-app brand
 * colours, so both now resolve to the same universal primary.
 */
import { tokens, neutral, semantic } from '@tohfa/design-tokens';

export const colors = {
  primary: semantic('primary'),
  primaryPressed: semantic('primaryPressed'),
  secondary: semantic('secondary'),
  danger: semantic('danger'),
  success: semantic('success'),
  info: semantic('info'),
  surface: semantic('surface'),
  onSurface: semantic('onSurface'),
  accent: semantic('accent'),
  white: neutral('white'),
  brand: semantic('primary'),
  surfaceVariant: neutral('neutral100'),
  surfacePressed: neutral('neutral300'),
  onSurfaceVariant: neutral('neutral600'),
  textMuted: neutral('neutral700'),
  brandGreen: '#2E7D32',
  brandGreenLight: '#E8F5E9',
  bgLight: '#FCFCFC',
  borderLight: '#E8E6DD',
  borderMedium: '#E0DDD2',
  borderDivider: '#EAE7DD',
  borderSoft: '#F0EEE6',
  prefixBg: '#F0EEE6',
  textDark: '#1A2E1A',
  textBody: '#3A3A3A',
  textSubtle: '#6B7566',
  textPlaceholder: '#8A927F',
  requiredRed: semantic('danger'), // identical to `danger` above — the shared error token
} as const;

/** Values are px, which map 1:1 to React Native `dp`. */
export const typography = {
  caption: tokens.typeScale.caption,
  footnote: tokens.typeScale.caption,
  bodySmall: tokens.typeScale.small,
  body: tokens.typeScale.body,
  bodyLarge: tokens.typeScale.bodyLarge,
  title: tokens.typeScale.h2,
  headline: tokens.typeScale.h1,
  display: tokens.typeScale.display,
} as const;

export const weights = {
  regular: String(tokens.fontWeight.regular) as '400',
  medium: String(tokens.fontWeight.medium) as '500',
  semibold: String(tokens.fontWeight.semibold) as '600',
  bold: String(tokens.fontWeight.bold) as '700',
} as const;

export const lineHeights = tokens.lineHeight;
export const spacing = tokens.spacing;
// card/sm/md/lg used to be patched in here by hand; the design system now names
// every step, so the whole map comes straight from the tokens.
export const radius = tokens.radius;


/**
 * Minimum tappable size. Farmers use this outdoors, one-handed, often with wet
 * or gloved hands — do not shrink it "to fit the design".
 */
export const MIN_TOUCH_TARGET = tokens.size.minTouchTarget;

/**
 * Palette for the approved mockups (branding guidelines, Screens 10-12, plus
 * the farmer dashboard/profile/registration screens carried over from the
 * `mobile-app-suba` branch). Those screens use fixed colours that differ from
 * the token primary scale, so this is where the hex-lint guard permits raw
 * values. Screens must import from here — never inline hex literals.
 *
 * The named entries below the original auth set are additive: one field per
 * distinct colour actually used by a screen, named after the standard
 * Material/Tailwind swatch it matches (e.g. `orange700` = Material Orange
 * 700) so the mapping from hex to name is unambiguous and the same field is
 * reused wherever that exact colour recurs. A handful with no standard-swatch
 * match keep a short descriptive name instead (e.g. `noticeBg`).
 */
export const authPalette = {
  primary: '#2E7D32',
  brandGreen: '#2E7D32',
  ink: '#1a2e1a',
  muted: '#6b7566',
  lightGreen: '#EAF3DE',
  border: '#e8e6dd',
  bg: '#FCFCFC',
  progressInactive: '#e0ddd2',
  divider: '#eae7dd',
  legal: '#b8b6aa',
  white: neutral('white'),
  googleBlue: '#4285F4',
  facebookBlue: '#1877F2',
  black: neutral('black'),
  deepGreen: '#1B5E20',
  leafGreen: '#66BB6A',
  splashDark: '#0B1A16',
  borderLight: '#EEEEEE',

  // Green
  green100: '#c8e6c9',
  green200: '#a5d6a7',
  green700: '#388e3c',
  greenPaleBg: '#d4eed8',
  sageTintBg: '#e8f0e6',
  sageButtonBg: '#a3c2a4',
  sageBorder: '#e0e5df',
  sageMutedText: '#5f735c',
  oliveGreen: '#3e5c26',
  successTint: '#eaf4e8',
  successDark: '#0f5132',
  // Teal / Light-Green
  teal400: '#26a69a',
  teal800: '#00695c',
  tealAccent: '#00bfa5',
  lightGreen50: '#f1f8e9',
  lightGreen900: '#33691e',
  // Orange / Amber / Yellow
  orange50: '#fff3e0',
  orange100: '#ffe0b2',
  orange400: '#ffa726',
  orange500: '#ff9800',
  orange600: '#fb8c00',
  orange700: '#f57c00',
  orange800: '#ef6c00',
  orange900: '#e65100',
  deepOrange600: '#f4511e',
  deepOrange800: '#d84315',
  darkOrange: '#ff8c00',
  amber50: '#fff8e1',
  amber200: '#ffe082',
  amber600: '#ffb300',
  amberAccent: '#f5a623',
  amberDeep: '#b76e00',
  yellow500: '#ffeb3b',
  yellow900: '#f57f17',
  gold: '#ffd700',
  twOrange50: '#fff7ed',
  twOrange600: '#ea580c',
  twAmber900: '#78350f',
  // Red
  red50: '#ffebee',
  red100: '#ffcdd2',
  red500: '#f44336',
  red600: '#e53935',
  red700: '#d32f2f',
  red800: '#c62828',
  redAccent200: '#ff5252',
  twRed500: '#ef4444',
  twRed700: '#b91c1c',
  // Blue / Sky
  blue50: '#e3f2fd',
  blue100: '#bbdefb',
  blue200: '#90caf9',
  blue700: '#1976d2',
  lightBlue50: '#e1f5fe',
  lightBlue700: '#0288d1',
  sky100: '#e0f2fe',
  sky600: '#0284c7',
  // Purple
  deepPurple400: '#7e57c2',
  deepPurple600: '#5e35b1',
  deepPurple800: '#4527a0',
  violetAccent: '#7c5cfc',
  violetTint: '#f0edff',
  // Slate / Grey / Blue-Grey
  slate50: '#f8fafc',
  slate100: '#f1f5f9',
  slate200: '#e2e8f0',
  slate300: '#cbd5e1',
  slate400: '#94a3b8',
  slate500: '#64748b',
  slate600: '#475569',
  slate800: '#1e293b',
  grey100: '#f5f5f5',
  grey200: '#eeeeee',
  grey300: '#e0e0e0',
  grey500: '#9e9e9e',
  grey600: '#757575',
  grey800: '#424242',
  grey900: '#212121',
  blueGrey100: '#cfd8dc',
  blueGrey400: '#78909c',
  blueGrey600: '#546e7a',
  blueGrey700: '#455a64',
  blueGrey800: '#37474f',
  brown400: '#8d6e63',
  placeholderGrey: '#888888',
  nearBlack: '#1a1a1a',
  darkSlateText: '#2c3e50',
  coolBorder: '#d4d6d2',
  // Info / notice boxes
  noticeBg: '#f0f4f8',
  noticeBorder: '#d0d9e0',
  noticeBorderAlt: '#d1e0ee',
  noticeText: '#2a4a6a',
  noticeTextAlt: '#4a5b6d',
  coolTintBg: '#ebf4fa',
  coolSurfaceBg: '#eef2f6',
  paleBlueBg: '#ebf4ff',
  // Misc pale tints / cards
  surfaceMuted: '#f0f0f0',
  paleLavenderBg: '#f0f0ff',
  paleSkyBg: '#f0f8ff',
  paleMintBg: '#f0fff0',
  palePeachBg: '#fff0ed',
  palePinkBg: '#fff0f5',
  paleAmberBg2: '#fff3d6',
  paleCreamBg: '#fff5e6',
  paleSurface: '#f3f5f2',
  blushBg: '#f5e6e6',
  lightSurfaceAlt: '#f8f9fa',
  certCardBg: '#f8faf6',
  certCardBgAlt: '#f8faf7',
  warnCardBg: '#fff8f0',
  warnCardBorder: '#ffe8d6',
  alertBgCream: '#fffdf9',
  // OTP screen (distinct cream/green scheme from the rest of the auth flow)
  creamBg: '#f3f3e9',
  otpInk: '#1a4314',
  // Application-status timeline placeholders
  pendingGrey: '#d8d8d8',
  pendingTextGrey: '#b0b0b0',
  pendingSubGrey: '#c0c0c0',

  // ---------------------------------------------------------------------
  // Added for the audits / farm-management / weather / ratings / soil-test /
  // notifications / personal-details screens ported from the `farm-rating`
  // branch. Those mockups were built against a Tailwind-derived palette, so
  // the names below carry the `tw` prefix + the Tailwind swatch number they
  // came from, exactly like the existing `twOrange600` / `twRed500` entries
  // above. Material-swatch and one-off descriptive names follow the same
  // conventions already used in this object.
  // ---------------------------------------------------------------------

  // Tailwind gray
  twGray50: '#f9fafb',
  twGray100: '#f3f4f6',
  twGray200: '#e5e7eb',
  twGray300: '#d1d5db',
  twGray400: '#9ca3af',
  twGray500: '#6b7280',
  twGray600: '#4b5563',
  twGray700: '#374151',
  twGray800: '#1f2937',
  twGray900: '#111827',
  // Tailwind green / emerald
  twGreen50: '#f0fdf4',
  twGreen100: '#dcfce7',
  twGreen300: '#86efac',
  twGreen500: '#22c55e',
  twGreen600: '#16a34a',
  twGreen700: '#15803d',
  twGreen800: '#166534',
  twGreen900: '#14532d',
  twEmerald100: '#d1fae5',
  // Tailwind red
  twRed50: '#fef2f2',
  twRed100: '#fee2e2',
  twRed200: '#fecaca',
  twRed300: '#fca5a5',
  twRed600: '#dc2626',
  // Tailwind orange / amber
  twOrange100: '#ffedd5',
  twOrange200: '#fed7aa',
  twOrange500: '#f97316',
  twOrange700: '#c2410c',
  twAmber50: '#fffbeb',
  twAmber100: '#fef3c7',
  twAmber200: '#fde68a',
  twAmber300: '#fcd34d',
  twAmber600: '#d97706',
  twAmber800: '#92400e',
  // Tailwind blue / sky
  twBlue50: '#eff6ff',
  twBlue500: '#3b82f6',
  twBlue600: '#2563eb',
  twBlue700: '#1d4ed8',
  twBlue800: '#1e40af',
  twSky200: '#bae6fd',
  twSky700: '#0369a1',
  skyTint: '#bae0fd',
  // Tailwind purple
  twPurple100: '#f3e8ff',
  twPurple600: '#9333ea',
  // Tailwind slate (extends the slate ramp already above)
  slate700: '#334155',
  slate900: '#0f172a',
  // Material additions
  blue600: '#1e88e5',
  blue800: '#1565c0',
  orange300: '#ffb74d',
  deepOrange400: '#ff7043',
  deepOrange900: '#bf360c',
  grey50: '#fafafa',
  // Greys used as literal short hex in the ported mockups
  darkGreyText: '#333333',
  midGrey: '#666666',
  mutedGrey: '#999999',
  inkBlack: '#222222',
  borderGreyLight: '#eaeaea',
  // One-offs with no standard-swatch match
  paleStoneBg: '#f5f5f3',
  paleStoneBgAlt: '#f7f7f5',
  mintTintBg: '#eaf6ec',
  forestGreen: '#236b36',
  mossGreen: '#4b9b63',
  coralRed: '#e24b4a',
  tanBrown: '#d4a373',
  earthBrown: '#8a4b1a',
  stoneMuted: '#8a927f',
  // Weather scene and alert palette tokens (Screen 33)
  weatherSceneMorningTop: '#0288D1',
  weatherSceneMorningBottom: '#01579B',
  weatherSceneAfternoonTop: '#1E88E5',
  weatherSceneAfternoonBottom: '#0D47A1',
  weatherSceneEveningTop: '#E65100',
  weatherSceneEveningBottom: '#4A148C',
  weatherSceneNightTop: '#0F172A',
  weatherSceneNightBottom: '#020617',
  frostAlertBg: '#FEF3E2',
  frostAlertBgEnd: '#FDE4C4',
  frostAlertBorder: '#F0562A',
  frostAlertText: '#7A2E0E',
  frostAlertSub: '#9A4E28',
  frostAlertDetail: '#7A3E1E',
  rainAlertBorder: '#2E93D9',
  rainAlertIcon: '#1E6FB8',
  weatherSunGold: '#FFD54F',
  weatherSunCore: '#FFA000',
  weatherSunGlow: '#FFF9C4',
  weatherCloudWhite: '#FFFFFF',
  weatherCloudShadow: '#CFD8DC',

  // Added while fixing S-41 hex-literal violations after the farm-rating/
  // weather/OAuth merge -- same rule as above: one field per distinct colour
  // actually used, Tailwind/Material name where it matches a standard swatch,
  // a short descriptive name (grouped by hue/lightness) otherwise.
  blueDeep1: '#43566b',
  blueGrey500: '#607d8b',
  blueMid1: '#8a9bae',
  blueTint1: '#e8f2fd',
  blueTint2: '#d0d9e4',
  brown700: '#5d4037',
  brownDeep1: '#85582e',
  brownDeep2: '#8d5b3a',
  brownDeep3: '#7a5c3d',
  coralMid1: '#e0533c',
  coralMid2: '#d85b3b',
  coralMid3: '#e55a30',
  coralMid4: '#a05c48',
  coralTint1: '#fdece8',
  coralTint2: '#fcd8d0',
  coralTint3: '#fbd8d0',
  creamTint1: '#fafaf7',
  creamTint2: '#faf9f6',
  creamTint3: '#f9f8f5',
  creamTint4: '#f9f9f5',
  creamTint5: '#e8e5dc',
  creamTint6: '#e8e4d8',
  deepPurple500: '#673ab7',
  green300: '#81c784',
  green500: '#4caf50',
  green600: '#43a047',
  greenDeep1: '#1e5e2b',
  greenDeep10: '#205b28',
  greenDeep2: '#256f2b',
  greenDeep3: '#556557',
  greenDeep4: '#6e8b2a',
  greenDeep5: '#3a5a3a',
  greenDeep6: '#6d8b2f',
  greenDeep7: '#558b2f',
  greenDeep8: '#4e8744',
  greenDeep9: '#3b6334',
  greenTint1: '#eef8f1',
  greenTint2: '#edf6e8',
  greenTint3: '#eaf5e9',
  greenTint4: '#eaf5e7',
  greenTint5: '#d5ebd5',
  greenTint6: '#d5e9cc',
  greyDeep1: '#616161',
  greyLight1: '#bdbdbd',
  greyMid1: '#718274',
  greyMid2: '#8c9088',
  greyMid3: '#8a988d',
  greyMid4: '#7d8c80',
  greyTint1: '#ebebeb',
  lightGreen100: '#dcedc8',
  nearBlackDark1: '#000000',
  nearBlackDark2: '#162616',
  nearBlackDark3: '#1c3029',
  nearBlackDark4: '#132514',
  nearWhiteTint1: '#f5f5f2',
  nearWhiteTint2: '#f5f7f5',
  pink50: '#fce4ec',
  pink800: '#ad1457',
  purple50: '#f3e5f5',
  purple600: '#8e24aa',
  rustDeep1: '#8b4b3b',
  tanTint1: '#f3efe6',
  tanTint10: '#f6efe5',
  tanTint11: '#f5ebe1',
  tanTint2: '#ece8dd',
  tanTint3: '#f0ece1',
  tanTint4: '#efece6',
  tanTint5: '#f5f1e8',
  tanTint6: '#f3efe9',
  tanTint7: '#eae4d6',
  tanTint8: '#fde9e1',
  tanTint9: '#faf8f5',
  teal900: '#004d40',
  twAmber400: '#fbbf24',
  twAmber500: '#f59e0b',
  twAmber700: '#b45309',
  twBlue100: '#dbeafe',
  twBlue400: '#60a5fa',
  twEmerald800: '#065f46',
  twEmerald900: '#064e3b',
  twGreen400: '#4ade80',
  twOrange800: '#9a3412',
  twPurple200: '#e9d5ff',
  twPurple50: '#faf5ff',
  twPurple700: '#7e22ce',
  twPurple800: '#6b21a8',
  twSky50: '#f0f9ff',
  twStone500: '#78716c',
  twViolet600: '#7c3aed',
  violetDeep1: '#55348b',
  violetLight1: '#9b71e1',
  violetMid1: '#7b4bc6',
  violetTint1: '#fbf9ff',
  violetTint2: '#f3eefc',
  violetTint3: '#e1d4fa',

  // Added while fixing the 2 extra S-41 violations the test's stateful
  // `RegExp.test()` with a `/g` flag reused across files had skipped.
  twLime100: '#ecfccb',
  creamTint7: '#e8ebd8',
  creamTint8: '#f6f7f0',
  darkForestBanner: '#0d3326',
  avatarMintBg: '#d1eae0',
  waveformBarBg: '#c3e5d4',

  // Farmer post-login growth loader (screens/auth/FarmerGrowthLoader.tsx):
  // a naturalistic foliage ramp (deep crown shade -> sunlit leaf tips, olive
  // rather than Material green so the tree reads as real, not cartoon) and
  // a bark ramp (fissure -> sunlit ridge).
  growthLeafCore: '#1d3518',
  growthLeafDeep: '#28461f',
  growthLeafShade: '#335726',
  growthLeafMid: '#40692c',
  growthLeafMidLight: '#4f7c33',
  growthLeafLight: '#64903b',
  growthLeafSun: '#80a848',
  growthLeafSunTip: '#a2c063',
  growthLeafFallen: '#9a8a4a',
  growthBarkFissure: '#271b13',
  growthBarkDark: '#3a2a1e',
  growthBarkMid: '#584030',
  growthBarkLight: '#7b5e45',
  growthBarkRidge: '#a08467',
} as const;

export const theme = {
  colors,
  typography,
  weights,
  lineHeights,
  spacing,
  radius,
  minTouchTarget: MIN_TOUCH_TARGET,
} as const;

export type Theme = typeof theme;

export function useTheme() {
  return {
    ...theme,
    colors: {
      ...colors,
      // Legacy ramp names, repointed at the nearest step of the new 50→950 scale.
      grey100: neutral('neutral300'),
      grey300: neutral('neutral400'),
      grey500: neutral('neutral500'),
      grey700: neutral('neutral700'),
    },
  };
}

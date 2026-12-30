/**
 * The loader shown between a successful sign-in and the screen it opens.
 *
 * Owner request: after a sign-in succeeds, show a loader first and only then
 * the dashboard. A farmer sees the seedling-to-tree loader
 * (screens/auth/FarmerGrowthLoader.tsx, route 'PostLoginLoading'); a customer
 * sees the existing product loader (customer CustomerLoadingMarketScreen, route
 * 'CustomerLoadingMarket') before CustomerMainApp.
 *
 * Why the decision lives in App.tsx's navigate() and keys on the screen the
 * user is LEAVING, rather than in each sign-in screen: every completed sign-in
 * (password, OTP, Google/Facebook, the BR-135 "Continue as Farmer / Customer"
 * chooser, Create Password, customer OTP) already leaves one of
 * POST_LOGIN_SOURCES for the role route resolveRouteAfterAuth picked. Rewriting
 * that one hop covers all of them without touching their routing, so BR-135
 * and BR-142 behave exactly as before. A Splash session restore leaves
 * 'Splash', which is deliberately not a source: a cold start with a saved
 * session opens the dashboard directly, with no loader. Account switching
 * (BR-262) leaves Settings / CustomerMain, so it shows none either.
 *
 * Only the two dashboards are rerouted. Admin and warehouse shells, the
 * application-status screen, customer onboarding and Create Password keep
 * today's behaviour. Customer onboarding already ends on CustomerLoadingMarket
 * (CustomerAddAddress / CustomerPermissions / profile screens), so it is not
 * rerouted again and the product loader never shows twice.
 *
 * Plain TypeScript, no React: tested in plain Node by
 * ../tests/post_login_loader.test.ts.
 */

/** The farmer loader's route key. */
export const FARMER_POST_LOGIN_LOADER = 'PostLoginLoading';

/** The customer loader's route key (the existing product loader screen). */
export const CUSTOMER_POST_LOGIN_LOADER = 'CustomerLoadingMarket';

/**
 * How long the seedling takes to grow into the full tree. Not a design token:
 * the token set has no motion scale.
 */
export const FARMER_GROWTH_ANIMATION_MS = 2800;

/**
 * Minimum time the farmer loader stays up: the growth animation plus a short
 * hold on the grown tree, so the animation is never cut off mid-growth. The
 * loader never waits on the network; the dashboard loads its own data.
 */
export const FARMER_POST_LOGIN_MIN_DISPLAY_MS = 3200;

/** Screens a completed sign-in leaves from. 'Splash' (session restore) is deliberately absent. */
export const POST_LOGIN_SOURCES: readonly string[] = ['Login', 'Otp', 'CreatePassword', 'CustomerOtp'];

/** Where the farmer loader may continue to. Only the farmer dashboard today. */
export const FARMER_POST_LOGIN_TARGETS: readonly string[] = ['MainTabs'];

/** The route params the farmer loader carries: the screen it continues to. */
export interface PostLoginLoadingParams {
  target: string;
}

export interface PostLoginRoute {
  screen: string;
  params: Record<string, unknown>;
}

/**
 * The loader route to open instead of `to`, when leaving `from` for `to` is a
 * completed sign-in landing on a dashboard; null to navigate as asked.
 */
export function postLoginTargetFor(from: string, to: string): PostLoginRoute | null {
  if (!POST_LOGIN_SOURCES.includes(from)) return null;
  if (FARMER_POST_LOGIN_TARGETS.includes(to)) {
    const params: PostLoginLoadingParams = { target: to };
    return { screen: FARMER_POST_LOGIN_LOADER, params: { ...params } };
  }
  if (to === 'CustomerMain') {
    return { screen: CUSTOMER_POST_LOGIN_LOADER, params: {} };
  }
  return null;
}

/**
 * Where the farmer loader continues to, read from its route params. Anything
 * not in FARMER_POST_LOGIN_TARGETS (a missing or tampered param) falls back to
 * the farmer dashboard, never to an admin shell.
 */
export function postLoginDestination(params: Readonly<Record<string, unknown>> | null | undefined): string {
  const target = params?.['target'];
  return typeof target === 'string' && FARMER_POST_LOGIN_TARGETS.includes(target) ? target : 'MainTabs';
}

/** True for a post-login loader: Android back is swallowed there (it never returns to Login). */
export function isPostLoginLoader(screen: string): boolean {
  return screen === FARMER_POST_LOGIN_LOADER || screen === CUSTOMER_POST_LOGIN_LOADER;
}

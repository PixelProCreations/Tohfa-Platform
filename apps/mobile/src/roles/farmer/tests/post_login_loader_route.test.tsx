/**
 * The 'PostLoginLoading' route in the farmer route registry: it renders the
 * growth loader, and when the loader is done it continues to the farmer
 * dashboard on the Home tab. Every screen module the registry imports is
 * replaced by a named string component (as in
 * create_password_route_registry.test.tsx), so only the routing is under test.
 */
import { describe, expect, it, vi } from 'vitest';
import type React from 'react';

vi.mock('../screens/auth/CreatePasswordScreen', () => ({ CreatePasswordScreen: 'CreatePasswordScreen' }));
vi.mock('../screens/auth/FarmerGrowthLoader', () => ({ FarmerGrowthLoader: 'FarmerGrowthLoader' }));
vi.mock('../screens/auth/ApplicationStatusScreen', () => ({ ApplicationStatusScreen: 'ApplicationStatusScreen' }));
vi.mock('../screens/auth/ForgotPasswordScreen', () => ({ ForgotPasswordScreen: 'ForgotPasswordScreen' }));
vi.mock('../screens/auth/LoginScreen', () => ({ LoginScreen: 'LoginScreen' }));
vi.mock('../screens/auth/OtpScreen', () => ({ OtpScreen: 'OtpScreen' }));
vi.mock('../screens/auth/ResetPasswordScreen', () => ({ ResetPasswordScreen: 'ResetPasswordScreen' }));
vi.mock('../screens/auth/PasswordChangedSuccessScreen', () => ({
  PasswordChangedSuccessScreen: 'PasswordChangedSuccessScreen',
}));
vi.mock('../screens/auth/RoleSelectionScreen', () => ({ RoleSelectionScreen: 'RoleSelectionScreen' }));
vi.mock('../screens/auth/SplashScreen', () => ({ SplashScreen: 'SplashScreen' }));
vi.mock('../screens/auth/WelcomeScreen', () => ({ WelcomeScreen: 'WelcomeScreen' }));
vi.mock('../screens/registration/RegistrationFlowScreen', () => ({
  RegistrationFlowScreen: 'RegistrationFlowScreen',
}));

import { renderAuthRoute } from '../routes/authRoutes';
import type { FarmerRouteContext } from '../routes/types';
import type { NavParams, ScreenName } from '../routes/routeParams';

function ctx(screen: ScreenName, params: NavParams, navigate = vi.fn(), setCurrentTab = vi.fn()): FarmerRouteContext {
  return {
    screen,
    params,
    navigate,
    goBack: vi.fn(),
    exitFlow: vi.fn(),
    history: [],
    nav: { setCurrentTab } as unknown as FarmerRouteContext['nav'],
    selections: {} as FarmerRouteContext['selections'],
  };
}

describe("the 'PostLoginLoading' route", () => {
  it('renders the farmer growth loader', () => {
    const element = renderAuthRoute(ctx('PostLoginLoading', { target: 'MainTabs' })) as React.ReactElement | undefined;
    expect(element?.type).toBe('FarmerGrowthLoader');
  });

  it('when done, opens the carried target on the Home tab', () => {
    const navigate = vi.fn();
    const setCurrentTab = vi.fn();
    const element = renderAuthRoute(
      ctx('PostLoginLoading', { target: 'MainTabs' }, navigate, setCurrentTab),
    ) as React.ReactElement<{ onDone: () => void }>;
    element.props.onDone();
    expect(setCurrentTab).toHaveBeenCalledWith('Home');
    expect(navigate).toHaveBeenCalledWith('MainTabs');
  });

  it('a missing or unknown target still lands on the farmer dashboard, never an admin shell', () => {
    const navigate = vi.fn();
    const element = renderAuthRoute(
      ctx('PostLoginLoading', { target: 'AdminMain' }, navigate),
    ) as React.ReactElement<{ onDone: () => void }>;
    element.props.onDone();
    expect(navigate).toHaveBeenCalledWith('MainTabs');
  });
});

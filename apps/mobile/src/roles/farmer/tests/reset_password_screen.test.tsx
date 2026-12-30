/**
 * Reset Password (forgot-password OTP flow), found on the emulator run of
 * FM-AUTH-087: a new password the server refuses on length (422
 * VALIDATION_FAILED on `newPassword`, openapi `/auth/reset-password` 10..128)
 * showed the generic "check the highlighted details" message with nothing
 * highlighted. It must say what the policy is, exactly like Create Password
 * (BR-142f) does for the same 422, since both share NewPasswordForm.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Path: 'Path' }));
vi.mock('@tohfa/mobile-ui', () => ({ ErrorState: 'ErrorState', Icon: 'Icon' }));
vi.mock('../assets/icons/AssetIcons', () => ({ BackButtonIcon: 'BackButtonIcon', LockIcon: 'LockIcon' }));

const authApi = vi.hoisted(() => ({ resetPassword: vi.fn() }));
vi.mock('../api/auth', () => ({ resetPassword: authApi.resetPassword }));

import { ResetPasswordScreen } from '../screens/auth/ResetPasswordScreen';
import { ApiError } from '../../../shell/api/client';
import { t } from '../../../i18n/farmer';

function textOf(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
}

function apiError(code: string, status: number, errors?: Record<string, string[]>): ApiError {
  return new ApiError({ type: 'about:blank', title: code, status, code, ...(errors ? { errors } : {}) } as never);
}

async function mountAndSubmit(password: string): Promise<{ tree: renderer.ReactTestRenderer; onNavigate: ReturnType<typeof vi.fn> }> {
  const onNavigate = vi.fn();
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<ResetPasswordScreen challengeId="c1" code="123456" onNavigate={onNavigate} />);
  });
  for (const label of [t('farmer.auth.reset.newPassword'), t('farmer.auth.reset.confirmPassword')]) {
    const input = tree.root.find((n) => (n.type as unknown) === 'TextInput' && n.props.accessibilityLabel === label);
    await act(async () => input.props.onChangeText(password));
  }
  const submit = tree.root.findAll(
    (n) => (n.type as unknown) === 'TouchableOpacity' && textOf(n) === t('farmer.auth.reset.submit'),
  );
  expect(submit).toHaveLength(1);
  await act(async () => submit[0]!.props.onPress());
  return { tree, onNavigate };
}

afterEach(() => authApi.resetPassword.mockReset());

describe('Reset Password screen errors', () => {
  it('BR-142f: a new password the server refuses on length (422) shows the password policy, not a generic message', async () => {
    authApi.resetPassword.mockRejectedValue(
      apiError('VALIDATION_FAILED', 422, { 'body.newPassword': ['String must contain at least 10 character(s)'] }),
    );
    const { tree, onNavigate } = await mountAndSubmit('Abcdefg1@');

    expect(onNavigate).not.toHaveBeenCalled();
    const errors = tree.root.findAll((n) => (n.type as unknown) === 'ErrorState');
    expect(errors).toHaveLength(1);
    expect(errors[0]!.props.message).toBe(t('farmer.auth.password.policy'));
  });

  it('BR-32: a wrong reset code (401 OTP_INVALID) stays on the screen with the translated OTP error', async () => {
    authApi.resetPassword.mockRejectedValue(apiError('OTP_INVALID', 401));
    const { tree, onNavigate } = await mountAndSubmit('Abcdefgh1@');

    expect(onNavigate).not.toHaveBeenCalled();
    const errors = tree.root.findAll((n) => (n.type as unknown) === 'ErrorState');
    expect(errors[0]!.props.message).toBe(t('error.OTP_INVALID' as Parameters<typeof t>[0]));
  });
});

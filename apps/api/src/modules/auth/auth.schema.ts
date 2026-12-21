import { z } from 'zod';

const mobileRegex = /^\+[1-9][0-9]{7,14}$/;
const otpCodeRegex = /^[0-9]{6}$/;

export const 
registerCustomerBody = z.object({
  mobile: z.string().regex(mobileRegex, { message: 'Must be a valid E.164 mobile number (+91...)' }),
  fullName: z.string().trim().min(2).max(120),
  email: z.string().email().optional(),
  password: z.string().min(10).max(128),
  preferredLocale: z.enum(['en', 'ta']).default('en'),
  preferredWarehouseId: z.string().uuid().optional(),
});
export type RegisterCustomerBody = z.infer<typeof registerCustomerBody>;

export const sendOtpBody = z.object({
  mobile: z.string().regex(mobileRegex, { message: 'Must be a valid E.164 mobile number (+91...)' }),
  purpose: z.enum(['REGISTRATION', 'LOGIN', 'PASSWORD_RESET', 'MOBILE_CHANGE', 'DELIVERY', 'PICKUP']),
});
export type SendOtpBody = z.infer<typeof sendOtpBody>;
/**
 * The purposes the OTP issuer accepts from inside the API. WALLET_TRANSFER (BR-327) is issued only
 * by POST /wallets/me/transfers/otp to the caller's own mobile, so it is deliberately NOT in the
 * public /auth/otp/send schema above.
 */
export type OtpIssuePurpose = SendOtpBody['purpose'] | 'WALLET_TRANSFER';
export type OtpIssueInput = Omit<SendOtpBody, 'purpose'> & { purpose: OtpIssuePurpose };

export const verifyOtpBody = z.object({
  challengeId: z.string().uuid(),
  code: z.string().regex(otpCodeRegex, { message: 'Code must be 6 digits' }),
  // BR-39: identifies which verified (provider, subject, email, fullName,
  // photoUrl) tuple — minted by `POST /auth/oauth/{provider}`'s NOT_LINKED
  // response — to link once this OTP verification succeeds. Optional: a plain
  // mobile+OTP verify never sends one.
  linkToken: z.string().optional(),
});
export type VerifyOtpBody = z.infer<typeof verifyOtpBody>;

/** BR-153: passwordless customer sign-in, step 1. Purpose is fixed server-side (LOGIN). */
export const customerOtpSendBody = z
  .object({
    mobile: z.string().regex(mobileRegex, { message: 'Must be a valid E.164 mobile number (+91...)' }),
  })
  .strict();
export type CustomerOtpSendBody = z.infer<typeof customerOtpSendBody>;

/** BR-153: passwordless customer sign-in, step 2. */
export const customerOtpVerifyBody = z
  .object({
    mobile: z.string().regex(mobileRegex, { message: 'Must be a valid E.164 mobile number (+91...)' }),
    challengeId: z.string().uuid(),
    otp: z.string().regex(otpCodeRegex, { message: 'OTP must be 6 digits' }),
    preferredLocale: z.enum(['en', 'ta']).optional(),
    deviceInfo: z
      .object({
        deviceId: z.string().min(1).max(120).optional(),
        platform: z.enum(['ios', 'android', 'web']).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type CustomerOtpVerifyBody = z.infer<typeof customerOtpVerifyBody>;

export const oauthProviders = ['google', 'facebook'] as const;
export type OAuthProviderCode = (typeof oauthProviders)[number];

export const oauthProviderParams = z.object({
  provider: z.enum(oauthProviders),
});
export type OAuthProviderParams = z.infer<typeof oauthProviderParams>;

export const oauthLoginBody = z.object({
  // A Google ID token or a Facebook access token, depending on `:provider`.
  token: z.string().min(1),
  deviceId: z.string().optional(),
  platform: z.enum(['ios', 'android', 'web']).optional(),
  roleCode: z.string().optional(),
});
export type OAuthLoginBody = z.infer<typeof oauthLoginBody>;

export const oauthLinkBody = z.object({
  provider: z.enum(oauthProviders),
  token: z.string().min(1),
});
export type OAuthLinkBody = z.infer<typeof oauthLinkBody>;

export const loginBody = z.object({
  mobile: z.string().regex(mobileRegex, { message: 'Must be a valid E.164 mobile number (+91...)' }),
  password: z.string().min(1),
  deviceId: z.string().optional(),
  platform: z.enum(['ios', 'android', 'web']).optional(),
  roleCode: z.string().optional(),
});
export type LoginBody = z.infer<typeof loginBody>;

export const refreshTokenBody = z.object({
  refreshToken: z.string().min(1),
});
export type RefreshTokenBody = z.infer<typeof refreshTokenBody>;

/**
 * BR-262: the role to make active. Only the two BR-135 roles that each have
 * their own app on mobile; a staff role is never switched into.
 */
export const switchRoleBody = z
  .object({
    roleCode: z.enum(['FARMER', 'CUSTOMER']),
  })
  .strict();
export type SwitchRoleBody = z.infer<typeof switchRoleBody>;

export const forgotPasswordBody = z.object({
  mobile: z.string().regex(mobileRegex, { message: 'Must be a valid E.164 mobile number (+91...)' }),
});
export type ForgotPasswordBody = z.infer<typeof forgotPasswordBody>;

export const resetPasswordBody = z.object({
  challengeId: z.string().uuid(),
  code: z.string().regex(otpCodeRegex, { message: 'Code must be 6 digits' }),
  newPassword: z.string().min(10).max(128),
});
export type ResetPasswordBody = z.infer<typeof resetPasswordBody>;

export const terminateSessionParams = z.object({
  id: z.string().uuid(),
});
export type TerminateSessionParams = z.infer<typeof terminateSessionParams>;

export const changePasswordBody = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(10).max(128),
});
export type ChangePasswordBody = z.infer<typeof changePasswordBody>;

/**
 * BR-142: the first password of an account that has none (it signed in by OTP).
 * Same length policy as reset and change. No `currentPassword`: there is none.
 */
export const setPasswordBody = z.object({
  newPassword: z.string().min(10).max(128),
});
export type SetPasswordBody = z.infer<typeof setPasswordBody>;

/**
 * BR-82: the admin's own-profile edit. `mobile` and `email` are accepted by the
 * SHAPE only so the service can refuse them with 403 FIELD_LOCKED (BR-33)
 * instead of the schema masking the lock as a 422; any other key is a 422.
 * `.refine` keeps `{}` from being an accepted no-op request.
 */
export const updateMeBody = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    preferredLocale: z.enum(['en', 'ta']).optional(),
    mobile: z.unknown().optional(),
    email: z.unknown().optional(),
  })
  .strict()
  .refine(
    (body) =>
      body.fullName !== undefined ||
      body.preferredLocale !== undefined ||
      'mobile' in body ||
      'email' in body,
    { message: 'Send at least one of fullName, preferredLocale.' },
  );
export type UpdateMeBody = z.infer<typeof updateMeBody>;

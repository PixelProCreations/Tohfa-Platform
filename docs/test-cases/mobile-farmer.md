# TOHFA Mobile - Farmer Role: Test Case Document

Scope: completed Farmer modules of `apps/mobile/src/roles/farmer`. Cases are derived from the real screens
(`screens/*`), API clients (`api/*`), validators and `docs/openapi.yaml` / `docs/rules.md`. Every case is written to be
run manually first and then automated (the "Auto" hint in section 2 names the layer).

## 1. Conventions

| Item | Meaning |
|---|---|
| ID | `FM-<MODULE>-NNN`. Stable; never renumber. |
| Type | `Func` functional, `Neg` negative, `Edge` boundary/edge, `Sec` security, `i18n` language/layout, `Off` offline/slow network/lifecycle |
| Priority | P0 release blocker (money, auth, data loss, privacy), P1 core flow, P2 polish/rare |
| Ref | Business rule (`BR-xx`, only IDs that exist as headings in `docs/rules.md`), endpoint, or source file |
| Test users | `F-NEW` farmer with no application; `F-DRAFT` mid-registration; `F-PEND` application submitted (DOCS_REVIEW); `F-INFO` application INFO_REQUESTED; `F-OK` approved farmer, has farm/plot/crop, wallet balance > 0; `F-NOPWD` approved farmer, `hasPassword=false`; `F-CUST` customer-only account; `F-DUAL` FARMER+CUSTOMER account; `F-OTHER` second approved farmer (cross-scope checks) |
| Device matrix | Android low-end (2 GB), Android current, iOS current. Locale `en` unless stated; `ta` cases are labelled. |
| Network profiles | ONLINE, SLOW (3G, 1.5 s latency), OFFLINE (airplane), FLAKY (drops mid-request). Client default request deadline is 5 s (`shell/api/client.ts` `DEFAULT_TIMEOUT_MS`). |

Shared failure rendering (applies to every module, not repeated per case): RFC 9457 problem -> `formatErrorMessage(err, fallback)`;
offline/timeout -> `NetworkError` ("offline / timed out, retry"); a 401 on a non-auth path triggers one silent `POST /auth/refresh`
then one replay of the request (`_isRetry`); failed refresh clears tokens and routes to Welcome.

## 2. Automation guidance

| Layer | Use for | Existing harness in repo |
|---|---|---|
| Unit (vitest) | validators, reducers (`voiceNoteLogic`, `renderOtpState`, `validateStep`, `validateCertificationForm`, `buildCreateListingInput`) | `apps/mobile/src/roles/farmer/tests/*.test.ts(x)` |
| Component (react-test-renderer) | screen wiring, button disabled states, alert text | `tests/*.test.tsx` |
| API contract | Postman/Newman or Supertest against `docs/openapi.yaml` for the rows marked "API" | `apps/api` test suites |
| E2E (Detox/Maestro) | rows marked "E2E" - kill/restart, permissions, background, real keyboard | not present in repo; recommended |

Test data rule: any case that needs an expired/locked OTP, a 24-hour offer expiry or a 4th counter-offer round should seed state via the
API/DB or set `system_config` (`counter_offer_window_hours`, `diary.voice_note_max_seconds`, cert expiry window) rather than waiting.

---

## 3. AUTH - Login, OTP, forgot/reset, create/change password, session

Source: `screens/auth/*`, `api/auth.ts`, `shell/api/client.ts`. Endpoints: `POST /auth/login`, `/auth/otp/send`, `/auth/otp/verify`,
`/auth/forgot-password`, `/auth/reset-password`, `/auth/me/set-password`, `/auth/me/change-password`, `/auth/refresh`, `/auth/logout`, `GET /auth/me`.
Rules: BR-32 (6-digit, 60 s resend, 3-attempt lock), BR-142 (OTP first sign-in -> Create Password; unknown number at send is 404), BR-135 (farmer entry refuses customer-only), BR-39 (OAuth link only).
Client rules: mobile must be a 10-digit Indian number starting 6-9 (accepts `+91`, `91`, `0` prefixes); password login applies **no** minimum length; reset/create password 10-128 chars; OTP is exactly 6 digits.

### 3.1 Password login

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-AUTH-001 | Password login success (approved farmer) | F-OK | Welcome > Role > Login > Password tab; enter valid mobile + password; Sign in | `/auth/login` 200; `/auth/me` fetched; lands on MainTabs (Dashboard) | Func | P0 | POST /auth/login |
| FM-AUTH-002 | Mobile accepts +91 / 91 / 0 prefixes | F-OK | Enter `+919876543210`, `919876543210`, `09876543210`, `9876543210` in turn | All normalised to same number; login succeeds for each | Func | P1 | validators.localIndianMobile |
| FM-AUTH-003 | Mobile starting 0-5 rejected | - | Enter `5123456789` and tap Sign in | Inline mobile error; no request sent | Neg | P1 | validators.indianMobile |
| FM-AUTH-004 | Mobile too short / too long / letters | - | Enter `98765`, `98765432101234`, `98765abcde` | Inline error each; no request | Neg | P1 | validators |
| FM-AUTH-005 | Empty mobile and empty password | - | Tap Sign in with both blank | Both fields show Required; no request; field order focus mobile first | Neg | P1 | loginRules |
| FM-AUTH-006 | Wrong password | F-OK | Valid mobile, wrong password | 401 UNAUTHENTICATED -> message `invalidCredentials` that also points to OTP sign-in; no Retry button | Neg | P0 | BR-142.3 |
| FM-AUTH-007 | Unknown mobile gives identical message to wrong password (no enumeration) | - | Valid-format number with no account | Same `invalidCredentials` text and timing class as FM-AUTH-006 | Sec | P0 | BR-142.3 |
| FM-AUTH-008 | Account with no password tries password login | F-NOPWD | Enter mobile + any password | 401 -> same generic message pointing to OTP | Sec | P1 | BR-142.3 |
| FM-AUTH-009 | Short legacy password is accepted by client | account with 6-char password | Login with it | No client length error; server decides (login has no minimum) | Edge | P2 | authValidation.ts |
| FM-AUTH-010 | Password with spaces, emoji, 128+ chars | F-OK | Paste 200-char password; password with leading/trailing spaces; emoji password | Raw (untrimmed) value sent; no crash; server result shown | Edge | P2 | authValidation.passwordLength |
| FM-AUTH-011 | Double-tap Sign in | F-OK | Double-tap quickly | One `/auth/login` request; button shows loading and is disabled | Edge | P0 | LoginScreen loading state |
| FM-AUTH-012 | Offline sign in | OFFLINE | Tap Sign in | NetworkError banner with Retry; Retry after reconnect succeeds; no token stored | Off | P1 | client NetworkError |
| FM-AUTH-013 | Slow network > 5 s | SLOW (7 s response) | Sign in | Request times out at 5 s -> timeout banner + Retry; no duplicate session created on Retry | Off | P1 | DEFAULT_TIMEOUT_MS |
| FM-AUTH-014 | Customer-only account on farmer entry | F-CUST | Password login on farmer Login | Session just minted is logged out; `notFarmerAccount` shown; not opened as customer | Sec | P0 | BR-135 |
| FM-AUTH-015 | Dual-role account opens farmer side | F-DUAL | Login | Farmer shell opens regardless of role order returned | Func | P1 | BR-135 |
| FM-AUTH-016 | Account with `hasPassword=false` forced to Create Password | F-NOPWD | Complete any sign-in | Routed to CreatePassword before any role shell | Func | P0 | BR-142.4 |
| FM-AUTH-017 | Application not approved routes to status | F-PEND | Login | Lands on ApplicationStatus (not MainTabs) | Func | P0 | resolveRouteAfterAuth |
| FM-AUTH-018 | Admin role never lands on farmer shell | account with admin role | Login on farmer entry | Routes to AdminMain; unsupported role -> Unsupported, never an admin shell by default | Sec | P1 | resolveRouteAfterAuth |
| FM-AUTH-019 | Rate limit on repeated bad logins | F-OK | Submit wrong password 10+ times quickly | 429 RATE_LIMITED surfaced via `formatErrorMessage`; honours `Retry-After` (`retryAfterSeconds`) | Sec | P1 | ApiError.retryAfterSeconds |
| FM-AUTH-020 | Back from Login returns to RoleSelection | - | Press back arrow / Android back | Navigates to RoleSelection; entered mobile not leaked to next screen | Func | P2 | LoginScreen |
| FM-AUTH-021 | Password field masked and toggle | - | Type password; toggle show/hide | Masked by default; toggle works; value preserved on rotate/background | Func | P2 | Login UI |

### 3.2 OTP login (request + verify)

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-AUTH-030 | Request OTP success | F-OK | OTP tab; valid mobile; Send OTP | 202 challenge; navigates to Otp with `challengeId`, `resendAvailableAt`, `attemptsRemaining=3`; subtitle shows mobile | Func | P0 | POST /auth/otp/send |
| FM-AUTH-031 | Unknown mobile at OTP send | no account, no application | Send OTP | 404 NOT_FOUND -> mobile field error `checkNumber`; no challenge created | Func | P1 | BR-142.6 |
| FM-AUTH-032 | Number with live application can request OTP | F-PEND | Send OTP | 202; after verify routes to ApplicationStatus (OTP verified, no tokens case handled) | Func | P1 | BR-142.6, BR-142.5 |
| FM-AUTH-033 | Invalid mobile blocks OTP request | - | Enter 9 digits; Send OTP | `mobileInvalid`; no request | Neg | P1 | handleOtpLogin |
| FM-AUTH-034 | Verify with correct code | F-OK | Enter 6-digit code; Verify | `/auth/otp/verify` 200; `/auth/me`; routes by account state | Func | P0 | POST /auth/otp/verify |
| FM-AUTH-035 | Verify disabled until 6 digits | - | Type 1-5 digits | Verify button disabled; tapping handler path shows "complete 6-digit code" if reached | Neg | P1 | canVerify |
| FM-AUTH-036 | Non-digit paste / 7+ digits | - | Paste `12a456`, `1234567`, emoji | Only digits accepted, capped at 6 | Edge | P2 | OtpScreen input |
| FM-AUTH-037 | Wrong code decrements attempts | fresh challenge | Enter wrong code | OTP_INVALID message; local `attemptsRemaining` 3 -> 2; code field clearable | Neg | P0 | BR-32 |
| FM-AUTH-038 | Lockout after 3 wrong codes | fresh challenge | Enter 3 wrong codes, then the correct code | Locked banner (`lockedTitle/lockedSubtitle`); Verify disabled; server 429 OTP_LOCKED even for correct code; Resend becomes available | Sec | P0 | BR-32a |
| FM-AUTH-039 | Server says OTP_LOCKED on first try (stale local count) | challenge locked from another device | Verify | `attemptsRemaining` forced to 0; locked UI | Edge | P1 | OtpScreen catch |
| FM-AUTH-040 | Expired code | wait past expiry (or seed) | Enter correct-but-expired code | OTP_EXPIRED message; request a new code via Resend works | Neg | P0 | OTP_EXPIRED |
| FM-AUTH-041 | Reused code (already consumed) | verified once, then re-submit same challenge | Verify again | 400 OTP_INVALID, no second session | Sec | P0 | openapi /auth/otp/verify |
| FM-AUTH-042 | Code from a previous challenge after resend | resent once | Enter old code | Rejected (new challengeId supersedes) | Neg | P1 | BR-32 |
| FM-AUTH-043 | Resend disabled during 60 s countdown | fresh challenge | Observe link | Shows `resendIn {seconds}` counting down each second; not tappable | Func | P0 | BR-32b, renderOtpState |
| FM-AUTH-044 | Resend enabled at 0 s | wait 60 s | Tap Resend | New challenge; countdown restarts; attempts reset to server value; error banner cleared | Func | P0 | BR-32b |
| FM-AUTH-045 | Resend throttling enforced server-side | modified client / API | POST /auth/otp/send at 59 s | 429 OTP_RESEND_TOO_SOON; at 61 s 202 | Sec | P0 | BR-32b (API) |
| FM-AUTH-046 | Resend double-tap | resend available | Double-tap Resend | One request (button shows `...` while loading) | Edge | P1 | resendLoading |
| FM-AUTH-047 | Countdown survives device clock change | fresh challenge | Set device clock +1 h then back | Countdown not corrupted permanently; server still authoritative | Edge | P2 | renderOtpState uses Date.now |
| FM-AUTH-048 | App backgrounded during countdown | fresh challenge | Background 70 s, return | Countdown shows 0 and Resend is available | Off | P1 | setInterval + resendAvailableAt |
| FM-AUTH-049 | Kill app on OTP screen | on Otp | Kill and reopen | Splash -> Welcome/Login (no stale challenge resumed) | Off | P2 | Splash |
| FM-AUTH-050 | "Change mobile" returns to Login | on Otp | Tap change number | Back to Login with number editable | Func | P2 | otp.changeMobile |
| FM-AUTH-051 | OTP verify offline then retry | OFFLINE on verify | Verify; reconnect; verify again | First: network error and **attempt not consumed**; second succeeds | Off | P1 | NetworkError |
| FM-AUTH-052 | Provider unavailable | simulate 503 | Verify | 503 OTP_PROVIDER_UNAVAILABLE shown; code not consumed (retry works) | Neg | P2 | openapi 503 |
| FM-AUTH-053 | SMS delivery failure | simulate 502 | Send OTP | 502 OTP_SMS_DELIVERY_FAILED shown with Retry | Neg | P2 | openapi 502 |
| FM-AUTH-054 | Verified number with no account | number with no account/application | Verify | `{verified:true}` no tokens; `otp.noAccount` message; `/auth/me` NOT called | Func | P0 | BR-142g |
| FM-AUTH-055 | OTP double-tap Verify | valid code | Double-tap | One verify call (loading disables) | Edge | P0 | handleVerify |
| FM-AUTH-056 | Customer-only number via farmer OTP | F-CUST | Verify | Logged out and `notFarmerAccount` | Sec | P0 | BR-135 |
| FM-AUTH-057 | Dev mock code only in `__DEV__` | release build | Open OTP screen | No mock code hint, no prefill | Sec | P0 | OtpScreen devHint |
| FM-AUTH-058 | OTP autofill / paste from SMS | Android/iOS | Use SMS suggestion | 6 digits fill; Verify enabled but still requires tap | Func | P2 | OtpScreen |

### 3.3 Social sign-in (BR-39)

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-AUTH-070 | Google sign-in linked account | account linked to Google | Tap Google | Signs in via `/auth/oauth/GOOGLE`; routes normally | Func | P1 | BR-39 |
| FM-AUTH-071 | Social sign-in cancelled | - | Open Google sheet, cancel | No error shown; stays on Login | Func | P2 | SocialSignInCancelledError |
| FM-AUTH-072 | Not-linked provider identity needs mobile OTP | unlinked Google identity | Tap Google with empty mobile | Prompt focuses mobile field (guidance, not error); with mobile entered: OTP sent with `purpose: LOGIN` and `linkToken`; verify links atomically | Func | P1 | BR-39 |
| FM-AUTH-073 | OAuth is never a bypass | unlinked identity | Try to proceed without OTP | No tokens issued until OTP verifies | Sec | P0 | BR-39 |

### 3.4 Forgot / reset / create / change password

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-AUTH-080 | Forgot password request | F-OK | Forgot > mobile > Send | 202 challenge; navigates to Otp with `purpose=PASSWORD_RESET` | Func | P0 | POST /auth/forgot-password |
| FM-AUTH-081 | Forgot with invalid mobile | - | Enter 8 digits | `mobileInvalid`, no request | Neg | P1 | forgotRules |
| FM-AUTH-082 | Forgot with unknown mobile | no account | Submit | Server error shown through `error.<code>` mapping; no account existence leak beyond documented rule | Sec | P1 | ForgotPasswordScreen catch |
| FM-AUTH-083 | Reset OTP step does not hit server verify | PASSWORD_RESET challenge | Enter 6 digits; Verify | Navigates straight to ResetPassword with `challengeId` + `code` (code is verified by reset call) | Func | P1 | OtpScreen.handleVerify |
| FM-AUTH-084 | Reset password success | valid challenge+code | Enter new 12-char password twice | `/auth/reset-password` 204; PasswordChangedSuccess; old password no longer works; login with new works | Func | P0 | POST /auth/reset-password |
| FM-AUTH-085 | Reset with wrong code | wrong code | Submit new password | OTP_INVALID/EXPIRED mapped via `error.<code>`; password not changed; can go back | Neg | P0 | reset endpoint |
| FM-AUTH-086 | Reset lockout (3 wrong codes) | 3 failed resets | 4th attempt with right code | OTP_LOCKED; need new challenge | Sec | P0 | BR-32a |
| FM-AUTH-087 | Password length boundaries | - | New password lengths 9, 10, 128, 129 | 9 rejected `tooShort`; 10 ok; 128 ok; 129 rejected `tooLong` | Edge | P0 | PASSWORD_MIN/MAX |
| FM-AUTH-088 | Confirm mismatch | - | Different confirm | `passwordMismatch` inline; no request | Neg | P1 | NewPasswordForm |
| FM-AUTH-089 | Submit disabled until both fields filled | - | Leave confirm blank | Button disabled | Neg | P2 | NewPasswordForm.disabled |
| FM-AUTH-090 | Password with unicode/Tamil/emoji | - | Set `பாஸ்வேர்ட்123456`, emoji | Accepted if within length; login with same string works | Edge | P2 | passwordLength |
| FM-AUTH-091 | Reset double-tap | valid | Double-tap Submit | One request; second would be OTP_INVALID - UI must not show a false failure after first success | Edge | P1 | ResetPasswordScreen |
| FM-AUTH-092 | Create password (first sign-in) | F-NOPWD | After OTP, set password twice | `POST /auth/me/set-password` 204; `/auth/me` reloaded; routes to role shell | Func | P0 | BR-142f |
| FM-AUTH-093 | Create Password has no back/skip | F-NOPWD | Press Android back | App exits (fresh back stack); no access to shell | Sec | P0 | BR-142.4 |
| FM-AUTH-094 | Kill app on Create Password | F-NOPWD | Kill, reopen | Splash restores session, `/auth/me` hasPassword=false -> CreatePassword again | Off | P0 | BR-142.4 |
| FM-AUTH-095 | PASSWORD_ALREADY_SET treated as success | set from another device | Submit | 409 swallowed; flow continues to role route | Edge | P1 | CreatePasswordScreen |
| FM-AUTH-096 | Create password < 10 chars | F-NOPWD | Submit 9 chars | VALIDATION_FAILED inline; nothing stored | Neg | P0 | BR-142d |
| FM-AUTH-097 | Create password mismatch | F-NOPWD | Different confirm | Nothing sent | Neg | P1 | BR-142f |
| FM-AUTH-098 | Change password success | F-OK, Settings > Change password | Enter current, new, confirm | `/auth/me/change-password`; sessions handled per server; relogin with new works | Func | P0 | ChangePasswordScreen |
| FM-AUTH-099 | Change password wrong current | F-OK | Wrong current | Error shown; password unchanged | Neg | P0 | ChangePasswordScreen |
| FM-AUTH-100 | Change password boundaries & same-as-old | F-OK | New = 9 / 10 / 128 / 129 chars; new = current | Length rules as FM-AUTH-087; same-as-current outcome follows server (record actual) | Edge | P1 | profileValidation |
| FM-AUTH-101 | Change password current field max | - | Type 200 chars in current | Input capped at 129 (max+1) so overflow is detected | Edge | P2 | ChangePasswordScreen maxLength |

### 3.5 Session, token refresh, logout

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-AUTH-110 | Silent refresh on expired access token | access token expired, refresh valid | Open any list screen | 401 -> one `/auth/refresh` -> original request replayed once; user sees no error | Func | P0 | client.request |
| FM-AUTH-111 | Parallel 401s collapse to one refresh | expired access token | Open screen firing 5 requests | Exactly one `/auth/refresh` call (`refreshPromise`) | Edge | P0 | refreshAuthTokens |
| FM-AUTH-112 | Refresh token expired/revoked | refresh invalid | Any authed call | Tokens cleared, `onAuthFailure` -> Welcome; no infinite loop | Sec | P0 | refreshAuthTokens |
| FM-AUTH-113 | Replayed refresh token revokes family | capture refresh token; use twice | Replay old token | 401; whole session family revoked; app signs out on next call | Sec | P0 | openapi /auth/refresh |
| FM-AUTH-114 | Refresh endpoint 401 does not recurse | - | Force /auth/refresh 401 | `isAuthEndpoint` guard prevents refresh-on-refresh | Edge | P1 | client.isAuthEndpoint |
| FM-AUTH-115 | Bad credentials 401 does not trigger refresh | - | Wrong password / wrong OTP | No `/auth/refresh` call; user not signed out | Edge | P0 | AUTH_ENDPOINTS list |
| FM-AUTH-116 | Cold start session restore | valid session | Kill app, reopen | Splash -> `/auth/me` -> role route without login | Func | P1 | Splash |
| FM-AUTH-117 | Cold start with offline | OFFLINE, valid tokens | Reopen | Does not wipe tokens on transport error; shows retry; works after reconnect | Off | P0 | hasSessionCredentials |
| FM-AUTH-118 | Logout | F-OK | Settings > Sign out > confirm | `/auth/logout` called; tokens + caches cleared; back button cannot reach shell | Func | P0 | utils/signOut.ts |
| FM-AUTH-119 | Logout while offline | OFFLINE | Sign out | Local session cleared regardless; no stuck UI | Off | P1 | logout() finally |
| FM-AUTH-120 | Tokens stored in secure storage | - | Inspect device storage | Tokens only in Keychain/Keystore (`tokenStorage.ts`), not AsyncStorage | Sec | P0 | storage/tokenStorage.ts |
| FM-AUTH-121 | Account switch FARMER<->CUSTOMER rollback | F-DUAL | Switch account while `/auth/me` fails | Previous tokens restored; error shown; no half-switched state | Sec | P1 | BR-262, switchAccountWithProfile |
| FM-AUTH-122 | Disabled farmer account | admin disables farmer | Any request | 401/403 handled; user signed out with message; cannot reactivate on device | Sec | P1 | BR-34 |
| FM-AUTH-123 | Sessions across two devices | two devices | Logout on A | B remains valid until its own logout/expiry (record behaviour); change-password effect per server policy | Sec | P2 | BR-67 |
| FM-AUTH-124 | Correlation ID on every request | proxy capture | Perform any action | `x-correlation-id` header present and unique | Func | P2 | client.request |

---

## 4. REG - 5-step registration and application status

Source: `screens/registration/*`, `storage/registrationDraft.ts`, `api/registration.ts`, `screens/auth/ApplicationStatusScreen.tsx`.
Endpoints: `POST /farmers/applications`, `GET /farmers/applications/{id}`, `PATCH /farmers/applications/{id}/steps/{1..5}`, `POST .../submit`, `POST .../resubmit`, `POST /uploads/sign` (application-scoped), `GET /farmers/applications/{id}/status`, `GET /zones` (public).
Rules: BR-69 (step bodies validated, no farmer without a located farm), BR-214 / BR-217 (review stages, INFO_REQUESTED + resubmit), BR-32 (mobile OTP verify in step 1), BR-33 (Aadhaar/mobile locked after approval).
Limits used below (from `step1Personal/validate.ts`, `validation.ts`, `locationInputRules.ts`): name 2-120; address 300; village/taluk 100; pincode `^[1-9][0-9]{5}$`; Aadhaar 12 digits (step-1 UI; step validator also accepts 4); experience integer 0-120; farm name 120; area acres <= 100000, 4 decimals, 6 integer digits; location label 120; upload max 25 MiB, types jpeg/png/webp/pdf.

### 4.1 Step 1 - Personal (+ mobile OTP)

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-REG-001 | Happy path step 1 | F-NEW | Fill all fields; verify mobile by OTP; Next | `POST /farmers/applications` creates application id; step 1 PATCHed; advances to step 2 | Func | P0 | POST /farmers/applications |
| FM-REG-002 | Full name boundaries | F-NEW | Names of 1, 2, 120, 121 chars | 1 -> `fullNameMin`; 2 and 120 ok; 121 -> `tooLong` | Edge | P1 | FULL_NAME_MAX |
| FM-REG-003 | Name charset: digits, emoji, only symbols | F-NEW | `Ravi123`, `Ravi 😀`, `@@@`, `S. Anand-Kumar`, `O'Neil`, Tamil `ரவி குமார்` | digits/emoji/symbols -> `nameInvalid`; initials, hyphen, apostrophe, Tamil letters accepted | Edge | P1 | validators.NAME (\p{L}\p{M}) |
| FM-REG-004 | DOB required / future / invalid | F-NEW | blank; tomorrow; 31/02/2000 | each rejected (`dobRequired`, `dateInFuture`, invalid) | Neg | P1 | dateNotInFuture |
| FM-REG-005 | Gender required | F-NEW | Leave unselected; Next | `genderRequired` | Neg | P2 | validate.ts |
| FM-REG-006 | Mobile format | F-NEW | 9 digits; starts with 5; with spaces `98765 43210` | invalid rejected; spaces stripped and accepted | Neg | P1 | mobileInvalid |
| FM-REG-007 | Next blocked until mobile verified | F-NEW | Fill everything but skip OTP | `mobileUnverified` / `otpRequired`; no application created | Neg | P0 | isMobileVerified |
| FM-REG-008 | OTP auto-verifies on 6th digit | F-NEW | Send OTP; type 6 digits | Green "verified" badge appears without extra tap; wrong code shows error | Func | P1 | useStep1Form |
| FM-REG-009 | Edit mobile after verifying | F-NEW | Verify, then change last digit | Verified state cleared; challenge invalid; must verify again | Sec | P0 | useStep1Form.isMobileVerified |
| FM-REG-010 | Registration OTP lockout & resend | F-NEW | 3 wrong codes; resend before 60 s | OTP_LOCKED then new challenge needed; resend before 60 s -> OTP_RESEND_TOO_SOON message | Sec | P0 | BR-32 |
| FM-REG-011 | Mobile already has an account/application | F-OK mobile | Complete step 1 with F-OK's number | 409 CONFLICT; if `meta.applicationId` present, draft restored from server and, if not a draft, jumps to ApplicationStatus; otherwise error banner | Neg | P0 | RegistrationFlowScreen CONFLICT branch |
| FM-REG-012 | Duplicate Aadhaar | existing farmer with same Aadhaar | Submit step 1 | Server rejection shown in API banner; no draft corruption (record error code) | Neg | P1 | BR-33 / step PATCH |
| FM-REG-013 | Aadhaar format | F-NEW | 11 digits, 12 digits, 13 digits, `1234 5678 9012`, letters | non-12-digit rejected `aadhaarInvalid`; spaces stripped; 12 ok | Edge | P0 | validate.cleanAadhaar |
| FM-REG-014 | Aadhaar never echoed/stored in clear on device UI after save | F-DRAFT | Return to step 1 after saving | Value handled per masking policy; not shown in logs/screenshots (privacy check) | Sec | P1 | BR-33b, BR-69e |
| FM-REG-015 | Address/village/taluk/district required | F-NEW | Blank each | respective `*Required` errors | Neg | P1 | validate.ts |
| FM-REG-016 | Address 300 / 301 chars; village 100 / 101 | F-NEW | Type at limits | 301/101 rejected `tooLong`; limit accepted | Edge | P2 | ADDRESS_MAX, PLACE_NAME_MAX |
| FM-REG-017 | Pincode rules | F-NEW | `012345`, `12345`, `1234567`, `600 001` | leading 0 and wrong length rejected; spaces stripped | Edge | P1 | pincode regex |
| FM-REG-018 | Special chars / emoji / RTL in address | F-NEW | `No. 5/2, "Amma" Nagar 🌾` | Accepted and round-trips on re-open; no SQL/JSON errors | Edge | P2 | PATCH step 1 |
| FM-REG-019 | Double-tap Next | F-NEW | Double-tap | One `POST /farmers/applications` (no duplicate application) | Edge | P0 | updateStepAndAdvance |
| FM-REG-020 | Offline on Next | OFFLINE | Tap Next | Error banner "Failed to create application..."; stays on step 1; typed data preserved | Off | P0 | setApiError |

### 4.2 Steps 2-4 - Farm, Location, Documents

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-REG-030 | Farm name/type/experience/area/farms required | F-DRAFT step 2 | Submit blank | each `*Required` | Neg | P1 | validateStep(2) |
| FM-REG-031 | Experience boundaries | step 2 | -1, 0, 120, 121, 2.5 | -1 negative error; 0 and 120 ok; 121 / 2.5 whole-number error | Edge | P1 | validation.ts |
| FM-REG-032 | Total area > 0 | step 2 | 0, -1, 0.0001, 100001 | 0/-1 `totalAreaPositive`; tiny positive ok; >100000 rejected by input rule | Edge | P1 | AREA_ACRES_MAX |
| FM-REG-033 | Number of farms integer >= 1 | step 2 | 0, 1.5, 2 | 0 and 1.5 rejected; 2 ok | Edge | P2 | validation.ts |
| FM-REG-034 | Stated area vs parcel area may differ | step 2 total 10 ac; step 3 parcels 3 ac | Proceed | Not blocked; Step 5 surfaces the difference | Func | P1 | registrationDraft.ts docblock |
| FM-REG-035 | Farm name 120 / 121 chars, emoji | step 2 | type | 121 rejected; emoji/Tamil accepted | Edge | P2 | farmNameTooLong |
| FM-REG-036 | Location: label & area required | step 3 | Add parcel without label / area | `locationLabelRequired`, `locationAreaPositive` | Neg | P1 | validateStep(3) |
| FM-REG-037 | Location: coordinates required | step 3 | Parcel with no pin | `locationCoordinatesRequired`; cannot proceed | Neg | P0 | BR-69b |
| FM-REG-038 | Draw polygon on map | step 3, GPS allowed | Draw >=3 points | Polygon + area computed; GeoJSON ring closed on save | Func | P1 | manualPoints.closeRing |
| FM-REG-039 | Manual points: 1 / 2 / 3 / collinear / duplicates | step 3 manual | Enter 1 point; 2; 3 valid; 3 collinear; repeated point | 1 = pin; 2 = `tooFew` not committed; 3 valid = polygon; collinear = `noArea`; duplicates ignored | Edge | P1 | manualPoints.ts |
| FM-REG-040 | Coordinates out of range / too long | step 3 manual | lat 91, lng 181, 25-char input | rejected (input capped at 20 chars; server 422 on out-of-range) | Neg | P1 | BR-69g |
| FM-REG-041 | Location permission denied | OS permission denied | Tap Locate Me | No crash; map stays on default/last region; manual entry still possible | Edge | P1 | FarmBoundaryMap fallback |
| FM-REG-042 | GPS off / poor accuracy / offline map tiles | GPS off or OFFLINE | Open step 3 | Map degrades gracefully; manual lat/lng fallback available; search shows error not spinner forever | Off | P1 | BR-69 note (manual fallback) |
| FM-REG-043 | Multiple parcels, delete one | step 3 | Add 3 parcels, delete 2nd | Remaining keep ids/labels; active parcel starts from clean map | Func | P2 | Step3Location |
| FM-REG-044 | Switching boundary mode confirms before clearing | step 3 | Typed polygon then draw on map | Confirmation shown before discarding the other mode's geometry | Edge | P2 | Step3Location |
| FM-REG-045 | Location search overlay | step 3 | Search 100+ char query; special chars | Query capped at 100; no crash | Edge | P2 | SEARCH_QUERY_MAX_LENGTH |
| FM-REG-046 | Location label 120 / 121 | step 3 | type | 121 rejected | Edge | P2 | LOCATION_LABEL_MAX_LENGTH |
| FM-REG-047 | Documents: ID proof and farm doc mandatory | step 4 | Upload only ID proof | Next blocked; `mandatoryDocuments` at submit | Neg | P0 | validateCrossStepSubmission |
| FM-REG-048 | Document type chosen before upload | step 4 | Tap upload without choosing sub-type | Prompted `chooseType`; `documentSubTypeRequired` if skipped | Neg | P1 | needsTypeSelection |
| FM-REG-049 | Allowed file types | step 4 | Upload jpg, png, webp, pdf, heic, gif, docx, mp4 | jpg/png/webp/pdf ok; HEIC/HEIF normalised to jpeg; gif/docx/mp4 rejected with message | Neg | P1 | pickAndUpload ALLOWED_TYPES |
| FM-REG-050 | Large upload at limit | step 4 | 24.9 MiB, 25 MiB, 25 MiB + 1 B file | within limit uploads with progress; over limit rejected (sign step 422) with error on row | Edge | P0 | signUploadBody max 25 MiB |
| FM-REG-051 | Upload progress, cancel, retry | SLOW | Upload 10 MB; background app; return | Progress shown; resumable upload resumes or row shows error with retry; no duplicate file entries | Off | P1 | uploadWithResume |
| FM-REG-052 | Upload fails mid-way (FLAKY) | FLAKY | Drop network at 50 % | Row error, `uploading=false`, can re-pick; Next stays blocked until success | Off | P1 | pickAndUpload catch |
| FM-REG-053 | Application missing on server during upload (dev DB reset) | draft applicationId unknown to server | Upload | Client re-creates application from step 1 data and replays steps 1-3, then signs upload | Edge | P2 | pickAndUpload NOT_FOUND branch |
| FM-REG-054 | Optional certificate upload | step 4 | Skip certificate | Allowed; submit still works | Func | P2 | Step4Documents |
| FM-REG-055 | Replace an uploaded document | step 4 | Upload ID proof, then another | Latest replaces; after approval flow marks replaced doc pending again | Func | P1 | BR-215 |
| FM-REG-056 | Filename special chars / very long / Tamil | step 4 | Upload `விவசாய ஆவணம் (1).pdf`, 200-char name | Sign succeeds; name displays truncated without layout break | Edge | P2 | signBody.fileName |

### 4.3 Step 5 review, submit, resume, kill

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-REG-060 | Review shows all entered data | steps 1-4 complete | Open step 5 | Data matches; Edit buttons jump to correct step; stated-vs-parcel area difference surfaced | Func | P1 | Step5Review |
| FM-REG-061 | Terms must be accepted | step 5 | Submit unchecked | Blocking message; no request | Neg | P0 | handleSubmit |
| FM-REG-062 | Submit success | step 5 valid | Accept; Submit | steps re-saved, step 5 confirmed, `POST /submit` OK, navigates to ApplicationStatus (DOCS_REVIEW) | Func | P0 | POST .../submit |
| FM-REG-063 | Cross-step guard | tamper: remove step 3 locations | Submit | `stepNIncomplete` / `locatedLandRequired`; server 422 names step 3 and application stays draft | Neg | P0 | BR-69b |
| FM-REG-064 | Double-tap Submit | step 5 | Double-tap | One submit; button text "Submitting..." and disabled | Edge | P0 | submitting state |
| FM-REG-065 | Submit retry idempotency | FLAKY (response lost) | Submit; response dropped; tap Submit again | Server must not create a second submission. NOTE: client builds key `sub-<id>-<Date.now()>` so the key differs on each tap - verify server dedups by state; log defect if not | Edge | P0 | submitFarmerApplication |
| FM-REG-066 | Submit offline | OFFLINE | Submit | Error "Failed to submit... check your connection"; draft kept; retry works | Off | P0 | Step5Review catch |
| FM-REG-067 | Submit already-submitted application | submitted elsewhere | Submit | CONFLICT/state error shown; app routes to status or shows message | Neg | P1 | BR-146 |
| FM-REG-068 | App killed mid-registration (each of steps 1-5) | step N filled | Kill app; reopen; login via OTP | Local draft (AsyncStorage `TOHFA_FARMER_REGISTRATION_DRAFT_V1`) and/or server draft restore same step with data intact | Off | P0 | registrationDraft.ts |
| FM-REG-069 | Kill app during upload | step 4 upload in progress | Kill; reopen | Row shows not-uploaded; no ghost document counted | Off | P1 | step4 |
| FM-REG-070 | Draft restored from another device | draft saved on device A | Login on B | Server draft (`GET /farmers/applications/{id}`) restores steps 1-4 | Func | P2 | restoreFullDraft |
| FM-REG-071 | Back navigation preserves state | steps 1-3 | Back from 3 to 1 and forward | All previously entered values retained | Func | P0 | draft store |
| FM-REG-072 | Android hardware back on step 1 | step 1 | Back | Exits to previous screen without wiping draft (or confirms) | Edge | P2 | RegistrationFlowScreen |
| FM-REG-073 | Draft cleared after submit | submitted | Start new registration on same device with another number | Does not prefill previous farmer's PII | Sec | P1 | registrationDraft |
| FM-REG-074 | Unknown keys / tampered step payload | API | PATCH step with extra key, bad dob, unclosed ring, empty locations | 422 VALIDATION_FAILED each; earlier boundary survives; value not echoed | Sec | P1 | BR-69a, BR-69e, BR-69f |
| FM-REG-075 | Step save failure surfaces banner | step 2, server 500 | Next | Banner with dismiss; step does not advance silently | Neg | P1 | saveFarmerApplicationStep catch |
| FM-REG-076 | Language switch mid-registration | any step | Switch to Tamil (pre-login i18n) | Labels re-render; typed data and step preserved | i18n | P2 | registration i18n |
| FM-REG-077 | Hard-coded English on Step 5 | locale ta | Open Step 5 | NOTE: `Review & Submit`, `Submit`, `Submitting...` and terms error are literals in `Step5Review.tsx` (violates root CLAUDE.md 2.7); expect English in Tamil - log defect | i18n | P2 | Step5Review.tsx |

### 4.4 Application status (view; pending-gate behaviour excluded)

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-REG-090 | Timeline reflects server status | F-PEND | Open ApplicationStatus | Steps SUBMITTED/DOCS_REVIEW/FARM_VERIFICATION/AUDIT/APPROVED derived from `status`, not fabricated | Func | P0 | GET .../status |
| FM-REG-091 | Status fetch failure | OFFLINE / 500 | Open screen | Real error + retry; never a fake "Documents Under Review" | Off | P0 | ApplicationStatusScreen:66 |
| FM-REG-092 | INFO_REQUESTED shows checklist and message | F-INFO | Open | `infoRequest.items` + admin message + CTA to resubmit | Func | P0 | BR-217 |
| FM-REG-093 | Resubmit CTA opens first requested step | F-INFO items = [documents] | Tap CTA | Opens registration at the first step matching requested items with `isResubmit` banner; draft loaded from server | Func | P1 | firstStepForRequestedItems |
| FM-REG-094 | Resubmit uses resubmit endpoint | F-INFO | Edit and submit | `POST .../resubmit` (not `/submit`); status returns to review | Func | P0 | BR-217 |
| FM-REG-095 | Resubmit load failure | F-INFO, OFFLINE | Tap CTA | Inline resubmit error; no navigation | Off | P1 | setResubmitError |
| FM-REG-096 | REJECTED shows reason | rejected application | Open | Reason from latest REJECTED step note displayed; no resubmit CTA | Func | P1 | ApplicationStatusScreen |
| FM-REG-097 | Approved moves to farmer shell | admin approves | Re-login/refresh | `/auth/me` status ACTIVE/APPROVED -> MainTabs | Func | P0 | resolveRouteAfterAuth |
| FM-REG-098 | Long INFO_REQUESTED message / many items | F-INFO | 2000-char message, 20 items; locale ta | Scrolls; no overflow/truncation of CTA | i18n | P2 | actionCard |
| FM-REG-099 | Cross-farmer application id | F-OTHER id | Open status by id | 404/empty, not another farmer's data | Sec | P0 | BR-36 |

---

## 5. CERT - Certifications

Source: `screens/certifications/*`, `certificationForm.ts`, `api/farmer.ts`. Endpoints: `GET/POST /farmers/me/certifications`, `PATCH/DELETE /farmers/me/certifications/{id}`, `GET .../{id}/document`, `GET /config/farmer`.
Rules: BR-01 (expired blocks listing), BR-02 (unverified blocks listing), BR-48 (strict entry validation, expiry window), BR-49 (edit sends back for verification), BR-50 (soft delete), certificate document read via short-lived signed URL (BR-142 duplicate heading "A certificate's document is read only through a short-lived signed URL").
Limits: type PGS/NPOP/OTHER; custom type name (OTHER) <= 80; cert number 1-80; issuing body 1-160; expiry window defaults 365 days past / 730 days future (overridden by `/config/farmer`); warning threshold 30 days.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-CERT-001 | List shows status chips | F-OK with valid, expiring (<=30 d), expired certs | Open Certifications | Cards show active / expiring / expired badge and VerificationLabel (UNVERIFIED/VERIFIED/REJECTED); expiring/expired show warning rows | Func | P1 | CertificationsScreen |
| FM-CERT-002 | Empty state | F-OK no certs | Open | Empty state with Add CTA | Func | P2 | CertificationsScreen |
| FM-CERT-003 | Pagination of > page size certs | 60 certs | Scroll list | All pages loaded via cursor (`CERT_PAGE_SIZE`); no duplicates | Edge | P2 | farmer.ts:578 |
| FM-CERT-004 | Add PGS certificate success | F-OK | Type PGS; number; body; dates; Save | 201; success alert; list shows UNVERIFIED | Func | P0 | POST /farmers/me/certifications |
| FM-CERT-005 | Type required | F-OK | Save without type | `typeRequired` | Neg | P1 | validateCertificationForm |
| FM-CERT-006 | OTHER requires custom name | F-OK | Choose OTHER, blank name; then 81 chars | `customNameRequired`; `customNameTooLong` at 81; 80 ok; displays "Other (name)" | Edge | P1 | CUSTOM_TYPE_NAME_MAX_LENGTH |
| FM-CERT-007 | Cert number required / 80 / 81 | F-OK | blank, 80, 81 chars, only spaces, emoji | blank/spaces -> required; 81 -> `numberTooLong`; 80 ok; emoji accepted if server accepts | Edge | P1 | CERT_NUMBER_MAX_LENGTH |
| FM-CERT-008 | Issuing body required / 160 / 161 | F-OK | same | analogous | Edge | P1 | ISSUING_BODY_MAX_LENGTH |
| FM-CERT-009 | Duplicate certificate number | existing cert number | Save same number | Server 422 on `body.certNumber` -> inline `certNumberTaken` | Neg | P0 | serverCertificationFieldErrors |
| FM-CERT-010 | Issued date in the future | F-OK | issuedOn = tomorrow (IST) | `issuedInFuture`; boundary: today accepted | Edge | P1 | todayInKolkata |
| FM-CERT-011 | Expiry not after issue | F-OK | expiry = issue; expiry < issue | `expiryNotAfterIssue` | Edge | P1 | BR-48 |
| FM-CERT-012 | Expiry window boundaries | F-OK, window 365/730 | expiry = today-365, today-366, today+730, today+731 | -365 and +730 accepted; -366 `expiryTooOld`, +731 `expiryTooFar` with computed date in message | Edge | P0 | BR-48 |
| FM-CERT-013 | Window follows server config | `/config/farmer` returns different days | Reopen Add | Boundaries move accordingly; config fetch failure falls back to 365/730 | Edge | P1 | FALLBACK_CERT_EXPIRY_* |
| FM-CERT-014 | Invalid calendar date | F-OK | 31/02/2026, 00/00/0000, year 0 | `dateInvalid`; blank -> `dateRequired` | Neg | P2 | isCalendarDate |
| FM-CERT-015 | Leap day | F-OK | issued 29/02/2024 | accepted; 29/02/2025 rejected | Edge | P2 | isCalendarDate |
| FM-CERT-016 | Attach PDF / JPG / PNG | F-OK | Attach each | Metadata (size, kind) shown; upload on Save; certificate stores `documentUrl` | Func | P1 | resolveCertificateContentType |
| FM-CERT-017 | Unsupported file type | F-OK | Attach .docx/.gif/.mp4 | Rejected with pick error; nothing attached | Neg | P1 | certificateDocument.ts |
| FM-CERT-018 | Large file (25 MiB, 25 MiB + 1) | F-OK | Attach | at limit ok; over limit upload-failed alert and certificate NOT created | Edge | P0 | signUpload |
| FM-CERT-019 | Upload ok but create fails then retry | F-OK, create returns 500 once | Save, then Save again | Document not re-uploaded (`uploadedRef` reuses fileUrl); one certificate created | Edge | P1 | AddCertificationScreen |
| FM-CERT-020 | Save double-tap | F-OK | Double-tap Save | One POST (`submittingRef`) | Edge | P0 | AddCertificationScreen |
| FM-CERT-021 | Save offline | OFFLINE | Save | Network-specific message; nothing created; form retained | Off | P1 | certificationErrorKind |
| FM-CERT-022 | Back with unsaved form | F-OK | Fill, back | State not persisted (document it) or confirm shown | Off | P2 | Add screen |
| FM-CERT-023 | Edit VERIFIED certificate warns re-verification | VERIFIED cert | Open Edit, change expiry, Save | Warning that status returns to UNVERIFIED; after save status UNVERIFIED | Func | P0 | BR-49, editNeedsReverification |
| FM-CERT-024 | Edit UNVERIFIED does not warn | UNVERIFIED cert | Edit | No re-verification warning | Func | P2 | editNeedsReverification |
| FM-CERT-025 | Edit sends only changed fields | any cert | Change only issuer | PATCH body has only `issuingBody` | Func | P1 | buildCertificationPatch |
| FM-CERT-026 | Edit with no changes | any cert | Save unchanged | No request or no-op success | Edge | P2 | buildCertificationPatch |
| FM-CERT-027 | Switch type OTHER -> PGS clears custom name | OTHER cert | Change type | `customTypeName` sent as null | Edge | P2 | buildCertificationPatch |
| FM-CERT-028 | Delete certificate | any cert | Delete > confirm | 204; removed from list; listing eligibility recomputed | Func | P0 | BR-50 |
| FM-CERT-029 | Delete cert already deleted elsewhere | deleted on another device | Delete | Message "already gone", list refreshes (`onDeleted`) | Edge | P1 | EditCertificationScreen:226 |
| FM-CERT-030 | Another farmer's certificate id | F-OTHER id | Edit/Delete/document by id | 404, no data | Sec | P0 | BR-36 |
| FM-CERT-031 | View certificate document | cert with doc | Tap document | Opens via short-lived signed URL; URL not cached/persisted; expired URL re-fetched | Sec | P1 | GET .../document |
| FM-CERT-032 | Listing gating states | certs: none / UNVERIFIED / expired / VERIFIED | Open Create Listing for each | market state: missing/pending/expired/valid; server errors CERT_MISSING/CERT_UNVERIFIED/CERT_EXPIRED displayed | Func | P0 | BR-01, BR-02 |
| FM-CERT-033 | Expiry crossing midnight IST | cert expires today | Check at 23:59 / 00:01 IST | Status derived from server `daysToExpiry`, not device clock | Edge | P2 | farmer.ts:316 |
| FM-CERT-034 | Tamil layout | locale ta | Open list/add/edit | Labels, warnings, date messages do not clip; long Tamil issuer names wrap | i18n | P2 | certifications keys |
| FM-CERT-035 | Special characters in text | F-OK | number `PGS/TN-01/2026#A`, body with quotes/emoji | Saved and displayed verbatim; no injection | Edge | P2 | POST body |

---

## 6. AUD - Audits (view)

Source: `screens/audits/*`, `api/audits.ts`. Endpoints: `GET /farmers/me/audits`, `GET /farmers/me/audits/{id}`, `GET /farmers/me/audits/{id}/report?variant=generated|agency&redirect=true`.
Rules: BR-03 (four audits per year, one per quarter), BR-04 (rating scale and tiers POOR/MODERATE/GOOD/EXCELLENT), BR-05 (major violation threshold), BR-06 (10 categories x 10 points).

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-AUD-001 | Tabs External / Internal | F-OK with both types | Open Audits; switch tabs | Default External; lists filter by `auditType`; upcoming and past sections per tab | Func | P1 | AuditsScreen |
| FM-AUD-002 | Empty state | F-OK no audits | Open | `empty.title/body`; per-tab "no past" text | Func | P2 | AuditsScreen |
| FM-AUD-003 | Row content | completed audit | Inspect | Quarter + fiscal year label, auditor/agency, major-count pill, tier + score pill (`score/max`) | Func | P1 | audits.pill.* |
| FM-AUD-004 | Latest tier summary | several completed | Inspect header | Latest tier shown; "Not rated" when none | Func | P2 | notRatedShort |
| FM-AUD-005 | Audit detail | COMPLETED audit | Tap row | Category scores (10 categories, max 10 each, total max 100), findings with severity MAJOR/MINOR/OBSERVATION, due date, resolved state | Func | P0 | BR-06 |
| FM-AUD-006 | Cancelled audit | CANCELLED audit | Open | `cancelledReason` shown; no score | Func | P2 | FarmerAuditDetail |
| FM-AUD-007 | Open major findings highlighted | audit with openMajor > 0 | Open | Count of open major findings visible; resolved ones show resolution | Func | P1 | BR-05 |
| FM-AUD-008 | Null score / null tier | IN_PROGRESS audit | Open | Dashes, no NaN or "null" | Edge | P1 | totalScore null |
| FM-AUD-009 | Download generated report | COMPLETED | Tap report | PDF fetched with Bearer token; opens in viewer | Func | P1 | variant=generated |
| FM-AUD-010 | Agency report only when present | `hasAgencyReport` true / false | Inspect | Agency variant offered only if true | Func | P2 | hasAgencyReport |
| FM-AUD-011 | Report 401 refreshes then retries | expired access token | Open report | One refresh, one retry, no error | Edge | P1 | getMyAuditReportDocument |
| FM-AUD-012 | Report 404 / offline | no report / OFFLINE | Open | Problem message / network message; inline modal fallback does not crash | Off | P1 | AuditsScreen:131 |
| FM-AUD-013 | Cross-farmer audit id | F-OTHER audit id | Open by id | 404 | Sec | P0 | BR-36 |
| FM-AUD-014 | Pagination | > 20 audits | Scroll | `nextCursor` followed; no duplicate rows | Edge | P2 | ListMyAuditsResult |
| FM-AUD-015 | Read-only | any | Look for edit controls | None; farmer cannot alter scores or findings | Sec | P1 | BR-36 |
| FM-AUD-016 | Profile audit card consistent | completed audits | Compare Profile Audits card and Audits screen | Same latest tier/score | Func | P2 | useProfileAudits |
| FM-AUD-017 | Tamil layout | locale ta | Open list/detail | Pills and tier names do not overflow | i18n | P2 | audits keys |

---

## 7. LST - Listings, counter-offers, withdraw

Source: `screens/listings/*`, `api/listings.ts`. Endpoints: `GET /listings/growable-crops`, `GET /fair-prices`, `POST /listings`, `GET /listings`, `POST /listings/{id}/withdraw`, `POST /listings/{id}/counter-offers/{offerId}/accept|reject|counter`.
Rules: BR-07 (price <= fair price ceiling, `PRICE_ABOVE_CEILING`), BR-10 (24 h response window, `COUNTER_OFFER_EXPIRED`), BR-11 (farmer may counter back at most 3 times; 4th -> `COUNTER_LIMIT_REACHED`), BR-68 (Idempotency-Key on create/withdraw/accept/reject/counter; reuse with different body = 409 `IDEMPOTENCY_KEY_REUSED`), BR-253 (only a crop the farmer grows, `LISTING_CROP_NOT_GROWN`), BR-01/BR-02 (cert gate), BR-16 (no farm identity to customers).
Client facts: quantity regex `^\d+(\.\d{1,3})?$` with at least one non-zero digit, max 9 integer digits, input max 13 chars; price must be valid Money; client pre-check compares in integer paise; grade picker offers GRADE_1/2/3 only (not REJECT); same idempotency key reused for the same body, new key once body changes.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-LST-001 | Step 1 shows only growable crops | F-OK growing 3 crops | Open Create Listing | List equals `/listings/growable-crops`; images shown or neutral placeholder | Func | P1 | BR-253 |
| FM-LST-002 | No growable crops | F-OK no crops | Open | Empty state pointing to add crop | Func | P2 | CreateListingScreen |
| FM-LST-003 | Create listing happy path | F-OK, VERIFIED cert, ceiling Rs100 | Crop; GRADE_1; qty 50; price 90; Submit | 201 `PENDING_APPROVAL`; estimated total shown = 4500.00; success callback; appears in My Listings | Func | P0 | POST /listings |
| FM-LST-004 | Price exactly at ceiling | ceiling 100.00 | Price 100 / 100.00 | Accepted; listing stores `fairPriceId` | Edge | P0 | BR-07b |
| FM-LST-005 | Price one paisa above ceiling | ceiling 100.00 | Price 100.01 | Inline ABOVE_CEILING and Submit blocked; (API) 422 `PRICE_ABOVE_CEILING` | Edge | P0 | BR-07a |
| FM-LST-006 | Ceiling changes between load and submit | ceiling lowered meanwhile | Submit price previously valid | Server 422 `PRICE_ABOVE_CEILING`; screen adopts `meta` ceiling and refetches; alert with message | Edge | P0 | readCeilingFromPriceError |
| FM-LST-007 | Ceiling lowered after acceptance | accepted listing | Admin lowers ceiling | Existing listing remains valid and unchanged | Func | P1 | BR-07c |
| FM-LST-008 | No ceiling for crop+grade | no fair price row | Enter price | `noCeiling` blocks submit (product not sold without price) | Neg | P1 | BR-09 note |
| FM-LST-009 | Ceiling lookup error / loading | ceiling API 500 / SLOW | Choose grade | Submit disabled while loading; error state with retry; switching grade does not show previous grade's ceiling | Off | P1 | ceilingOwnerKeyRef |
| FM-LST-010 | Grade required | crop chosen | Submit without grade | `noGrade` alert; REJECT grade never offered | Neg | P1 | SELLABLE_GRADES |
| FM-LST-011 | Quantity boundaries | - | `0`, `0.000`, `0.001`, `999999999.999`, `1000000000`, `1.2345`, `-5`, `abc`, `1,000` | 0/0.000 invalid; 0.001 ok; 9 integer digits ok; 10 digits/4 decimals/negative/letters/comma invalid | Edge | P0 | checkQuantity |
| FM-LST-012 | Price formats | - | `0`, `-1`, `90.5`, `90.555`, `.5`, `9e1`, `Rs 90`, 11+ digits | zero/negative/3-decimals/exponent/text invalid; 90.5 ok | Edge | P0 | isMoney |
| FM-LST-013 | Float safety | price 0.1, qty 0.2 / price 33.33, qty 3 | Inspect total | Totals computed in integer paise (0.02, 99.99); no floating artefacts | Edge | P1 | lineTotal, Money |
| FM-LST-014 | Double-tap Submit | valid | Double-tap | One POST; button disabled (`inFlightRef`) | Edge | P0 | handleSubmit |
| FM-LST-015 | Retry after lost response reuses key | FLAKY | Submit (response lost); Submit again unchanged | Same Idempotency-Key -> server returns original listing; exactly one listing | Edge | P0 | BR-68b |
| FM-LST-016 | Body changed after failure gets new key | after FM-LST-015 | Edit qty; Submit | New key; new listing; no 409 IDEMPOTENCY_KEY_REUSED | Edge | P1 | createIdempotencyKeyCache |
| FM-LST-017 | Missing key (API) | API | POST /listings without header | 422 VALIDATION_FAILED naming header | Sec | P0 | BR-68a |
| FM-LST-018 | Cert missing / unverified / expired | each cert state | Submit | Server `CERT_MISSING` / `CERT_UNVERIFIED` / `CERT_EXPIRED` mapped to specific messages (no generic error) | Neg | P0 | BR-01, BR-02 |
| FM-LST-019 | Crop not grown | tamper cropId | Submit via API | 422 `LISTING_CROP_NOT_GROWN` | Sec | P1 | BR-253 |
| FM-LST-020 | Free tier limit | free tier at limit | Submit | `FREE_TIER_LIMIT` message | Neg | P1 | BR-14 |
| FM-LST-021 | Offline submit | OFFLINE | Submit | `listings.error.network`; nothing created; form retained | Off | P0 | listingErrorMessageKey |
| FM-LST-022 | Unmount during submit | SLOW | Submit then press back | No state update crash (`mountedRef`); listing may exist - verify in My Listings | Edge | P2 | mountedRef |
| FM-LST-023 | Listing photos | - | Look for photo upload | NOTE: photo box is a placeholder; photo upload is not wired (no EXIF test possible from this screen) | Neg | P2 | CreateListingStep2Screen header comment |
| FM-LST-024 | My Listings list and counts | mixed statuses | Open | Cards with status badge, time-left for counter offers, active count = PENDING_APPROVAL+COUNTER_OFFERED+ACCEPTED | Func | P1 | ACTIVE_LISTING_STATUSES |
| FM-LST-025 | Status filter dropdown | - | Tap "All statuses" | NOTE: control is disabled by design (no filtering) | Func | P2 | MyListingsScreen:139 |
| FM-LST-026 | Listing detail | any status | Open | Crop, grade, qty, asking price, ceiling, remarks (rejection reason or admin message); payment/gross value only when ACCEPTED | Func | P1 | ListingDetailScreen |
| FM-LST-027 | Cross-farmer listing | F-OTHER id | Open/act by id | Empty/404 | Sec | P0 | BR-36 |
| FM-LST-028 | Pagination > 100 listings | 250 listings | Open My Listings | All pages collected (cap 50 pages) with `complete` flag; no duplicates | Edge | P2 | listAllMyListings |
| FM-LST-029 | Farm identity not exposed | listing ACCEPTED, customer app | Inspect customer catalog for it | No farmerId/farm name/GPS/FMB | Sec | P0 | BR-16 |

### 7.1 Counter-offers (BR-10, BR-11)

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-LST-040 | Counter-offer card & countdown | listing COUNTER_OFFERED, offer PENDING | Open Counter Offer | Admin price/qty/message, % change, ticking countdown (hh mm), Accept/Counter/Reject enabled | Func | P0 | CounterOfferScreen |
| FM-LST-041 | Accept | PENDING offer | Accept | `/accept` with Idempotency-Key; listing ACCEPTED with final price/qty; success | Func | P0 | BR-68 |
| FM-LST-042 | Reject with note | PENDING offer | Reject > confirm | `/reject`; listing returns to prior state (PENDING_APPROVAL, or ACCEPTED when a PO exists) | Func | P0 | BR-10 |
| FM-LST-043 | Counter back valid | PENDING, ceiling 100 | Counter price 95 qty 40 note | `/counter` 201; round increments; offer shows COUNTERED/farmer offer | Func | P0 | BR-11 |
| FM-LST-044 | Counter price above ceiling | ceiling 100 | Counter price 100.01 | Inline ceiling error, Submit disabled; (API) 422 `PRICE_ABOVE_CEILING` | Edge | P0 | BR-07d |
| FM-LST-045 | Counter price at ceiling | ceiling 100 | Counter 100.00 | Accepted | Edge | P1 | BR-07d |
| FM-LST-046 | Counter qty / price invalid | PENDING | qty 0, price 0, blank, 4 decimals | QUANTITY_INVALID / PRICE_INVALID inline; no request | Neg | P1 | buildCounterBack |
| FM-LST-047 | Counter qty above original quantity | PENDING | qty > listing qty | Record actual behaviour (server rule not stated in rules.md) | Edge | P2 | spec gap |
| FM-LST-048 | Counter note length | PENDING | very long note, emoji, Tamil | Accepted up to server limit; over-limit 422 shown | Edge | P2 | CounterOfferCreateInput.message |
| FM-LST-049 | 3 counter-backs allowed | admin counter + farmer counters x3 (rounds 2,4,6 ...) | Perform 3 farmer counters | All succeed; `counterRoundsUsed` increases | Func | P0 | BR-11 |
| FM-LST-050 | 4th farmer counter refused | 3 farmer counters done, admin countered again | Counter 4th time | 409 `COUNTER_LIMIT_REACHED`: "No counter rounds are left. Accept or decline"; round count unchanged | Edge | P0 | BR-11a |
| FM-LST-051 | Client does not pre-disable Counter at limit | at limit | Observe | NOTE: `canCounterBack` exists but is unused by screens; Counter is enabled until server refuses - log as UX gap | Edge | P1 | api/listings.ts canCounterBack |
| FM-LST-052 | Concurrent double counter | two devices / double-tap | Counter simultaneously | One round written (`UNIQUE(listing_id, round)`), other 409 or replay result; no duplicate round | Edge | P0 | BR-11b |
| FM-LST-053 | Offer expired (countdown hits 0) | window 24 h (seed short) | Wait to 0 | Buttons disabled; `expiredHint`; timer shows Expired | Func | P0 | BR-10 |
| FM-LST-054 | Act at expires_at + 1 s via API | expired offer | Accept/Counter | 409 `COUNTER_OFFER_EXPIRED`; UI shows stale-listing OK button that refreshes | Edge | P0 | BR-10a |
| FM-LST-055 | Device clock skew | device clock +2 h / -2 h | Open offer | Countdown uses server time basis (`computeRemainingTime` server-now), not raw device clock | Edge | P1 | listings.ts parseServerTime |
| FM-LST-056 | Offer lapsed by expiry job | offer unanswered > window | Reopen list | Listing back to prior state; offer LAPSED | Func | P1 | BR-10b |
| FM-LST-057 | Stale state conflicts | admin changed listing meanwhile | Respond | `CONFLICT` / `LISTING_NOT_PENDING` shown; OK refreshes data | Edge | P1 | isStaleListingError |
| FM-LST-058 | Replay accept with same key | FLAKY after accept | Accept again (same key) | Original result, no spurious `LISTING_NOT_PENDING` | Edge | P0 | BR-68b |
| FM-LST-059 | Same key different body | API | counter with key K body A then body B | 409 `IDEMPOTENCY_KEY_REUSED` | Sec | P1 | BR-68c |
| FM-LST-060 | Offline respond | OFFLINE | Accept | Network error; offer still PENDING; countdown continues | Off | P1 | CounterOfferScreen |
| FM-LST-061 | Respond to another farmer's offer | F-OTHER ids | API accept | 404 | Sec | P0 | BR-36 |
| FM-LST-062 | Counter modal dismissed keeps nothing | modal open | Cancel, reopen | Fields reset | Func | P2 | CounterOfferScreen |
| FM-LST-063 | Quality counter-offer at goods receipt | receipt counter on ACCEPTED listing | View listing | Appears as another round (shares 4-round budget) and is answerable via same screen | Edge | P2 | BR-10 note |

### 7.2 Withdraw listing

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-LST-070 | Withdraw (API) PENDING_APPROVAL | listing PENDING_APPROVAL | POST /withdraw with key and `version` | 200 WITHDRAWN | Func | P1 | BR-68 |
| FM-LST-071 | Withdraw UI entry point | any listing | Look for Withdraw on Listing Detail/My Listings | BLOCKED: `withdrawListing()` and `updateListing()` have no caller in `screens/` (button on Counter Offer screen labelled "withdraw" actually calls reject). Raise as gap before automating | Func | P1 | api/listings.ts |
| FM-LST-072 | Withdraw stale version | version mismatch | POST with old version | 409 CONFLICT | Edge | P1 | UpdateListingInput.version |
| FM-LST-073 | Withdraw replay / missing key | API | same key twice; no key | replay returns original; missing -> 422 | Sec | P1 | BR-68a/b |
| FM-LST-074 | Withdraw non-pending listing | ACCEPTED | POST /withdraw | Refused (`LISTING_NOT_PENDING` or `INVALID_STATE_TRANSITION`) | Neg | P1 | listing state machine |

---

## 8. CROP - Farm management: crops, inputs, milestones, plantings

Source: `screens/farm/crops/*`, `screens/dashboard/*Crops*`, `api/crops.ts`, `api/treePlantings.ts`. Endpoints: `POST /farmers/me/plots/{plotId}/crops`, `GET/PATCH /farmers/me/crops/{id}`, `GET/PATCH/DELETE /farmers/me/crops/{id}/inputs/{inputId}`, `GET /farmers/me/crop-inputs`, `GET /farmers/me/plots/{id}/crop-rotation`, `/farmers/me/tree-plantings`.
Rules: BR-46 (one GROWING crop per plot), BR-56 (input applications own-data, positive quantity, NPK contribution), BR-57 (milestones template-driven, strict sequence), BR-55 (tree plantings positive count), BR-36 (own-data).
Limits: seed variety/company <= 160; quantity used 10 int digits, 3 decimals; cost Money (10 int, 2 dec); area 8 int digits; expected qty 10 int / 3 dec; input product <= 200, quantity >= 0.01 (8 int, 2 dec), notes <= 2000; fertigation phiDays 0-365; planting species required <= 200, tree count integer 1..2147483647, zone <= 200, purpose <= 500.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-CROP-001 | Add crop happy path (2-step wizard) | F-OK with free plot | New Crop: crop, plot, seed details, dates, grade, Save | 201; crop appears in Active Crops as GROWING; harvest date suggestion shown | Func | P0 | POST /plots/{id}/crops |
| FM-CROP-002 | Second GROWING crop on same plot | plot already GROWING | Add another | Server refuses (conflict); message shown; no duplicate | Neg | P0 | BR-46 |
| FM-CROP-003 | Seed fields boundaries | wizard | seedVariety 160 / 161 chars | 161 rejected | Edge | P2 | NEW_CROP_RULES |
| FM-CROP-004 | Quantity used limits | wizard | `1,234.5`, 10 int digits, 4 decimals, negative, `abc` | commas stripped; 4 decimals / >10 digits / negative / letters rejected | Edge | P1 | newCropFieldValues |
| FM-CROP-005 | Cost Rs limits | wizard | `100.555`, 11 digits, `0`, blank | 3 decimals / 11 digits rejected; blank allowed | Edge | P1 | MONEY_MAX_* |
| FM-CROP-006 | Area and expected qty | wizard | area 9 digits; expected qty 4 decimals | rejected per limits | Edge | P2 | AREA_MAX_INTEGER_DIGITS |
| FM-CROP-007 | Date pickers | wizard | sowing far future; harvest before sowing | Rejected or warned per CalendarModal rules (record behaviour) | Edge | P1 | DatesGradeStep |
| FM-CROP-008 | Double-tap Save / lost response | FLAKY | Double-tap; retry after lost response | One crop created (optional Idempotency-Key reused) | Edge | P0 | api/crops.ts:520 |
| FM-CROP-009 | Back navigation in wizard | step 2 | Back to step 1 | Values retained; step-1 errors evaluated for step-1 fields only | Func | P1 | NEW_CROP_STEP_ONE_FIELDS |
| FM-CROP-010 | Crop picker categories and Tamil names | locale ta | Open picker | Category chips filter list; `nameTa` shown; scroll position stable | i18n | P2 | CropCategoryChips |
| FM-CROP-011 | Crop detail | crop exists | Open detail | Hero, stat grid, details, recent diary, linked records are real data | Func | P1 | CropDetailScreen |
| FM-CROP-012 | Harvested crop read-only | HARVESTED crop | Open detail | Edit/add actions hidden or disabled | Func | P1 | crop_detail_harvested_readonly test |
| FM-CROP-013 | Milestones in strict sequence | crop with template | Complete milestone 3 before 2 | Refused; only next milestone completable; stage updates | Neg | P0 | BR-57 |
| FM-CROP-014 | Stage freshness | stage changed on other device | Reopen crop | Fresh stage, no stale snapshot | Edge | P2 | crop_stage_freshness test |
| FM-CROP-015 | Add input applied | active crop | Product, qty 0.01, date-time, notes | 201; in history; NPK contribution updated | Func | P0 | BR-56 |
| FM-CROP-016 | Input quantity boundaries | add input | 0, 0.009, 0.01, 99999999.99, 100000000, 3 decimals | 0 / 0.009 / 3 decimals / over-digits rejected; 0.01 and max accepted | Edge | P0 | INPUT_APPLIED_RULES |
| FM-CROP-017 | Input product/notes limits | add input | product 201, notes 2001, emoji | over-limit rejected; emoji ok | Edge | P2 | INPUT_APPLIED_RULES |
| FM-CROP-018 | Edit / delete input | existing input | Edit qty; delete | PATCH/DELETE; NPK recalculated; removed from history | Func | P1 | BR-56 |
| FM-CROP-019 | Other farmer's crop/input id | F-OTHER ids | open by id | 404 | Sec | P0 | BR-36 |
| FM-CROP-020 | Fertigation log | active crop | Quantity 0.01; phiDays 0 / 365 / 366 / -1 | 366 and -1 rejected; others ok | Edge | P1 | FERTIGATION_RULES |
| FM-CROP-021 | Fertigation quantity parse | log | `.5`, `5.`, `0.00`, `000`, 9 digits | `.5` ok; `0.00` / `000` / 9 digits rejected | Edge | P2 | parseQuantity |
| FM-CROP-022 | NPK contribution screen | inputs logged | Open | Totals equal sum of inputs; empty crop shows empty state, not NaN | Func | P1 | CropNPKContributionScreen |
| FM-CROP-023 | Crop rotation | plot | View/plan rotation | PUT/GET plan; invalid sequence rejected by server | Func | P2 | api/soil.ts crop-rotation |
| FM-CROP-024 | Workforce hours per crop | crop with diary labour | Open | Hours aggregate matches diary entries | Func | P2 | CropWorkforceHoursScreen |
| FM-CROP-025 | Tree planting add | farm | Species + count 1; count 0, -1, 1.5, 2147483648 | 0 / -1 / 1.5 / overflow rejected; 1 ok | Edge | P1 | BR-55, PLANTING_RULES |
| FM-CROP-026 | Planting edit/delete | planting exists | Edit; delete | Persisted; list refreshes only after server success | Func | P1 | remove_item_honest_delete test |
| FM-CROP-027 | Active / Harvested lists | mixed crops | Open Dashboard crops | Counts and cards match server; harvested filter correct | Func | P1 | ActiveCropsScreen |
| FM-CROP-028 | Offline crop list | OFFLINE | Open | Error state with retry; stale cache not shown as fresh | Off | P1 | queryClient |
| FM-CROP-029 | Tamil overflow on crop cards | locale ta | Long Tamil crop/variety names | Wrap/ellipsize; no overlap with image/status | i18n | P2 | CropHeroCard |

---

## 9. DIARY - Farm diary incl. voice notes

Source: `screens/farm/diary/*`, `api/farmDiary.ts`. Endpoints: `GET /farmers/me/diary/plots`, `.../plots/{id}/active-crops`, `.../taxonomy`, `POST/GET /farmers/me/diary/entries`, `GET .../entries/calendar?month=`, `GET/PATCH/DELETE .../entries/{id}`, `POST/DELETE .../entries/{id}/photos`, `POST /uploads/sign` (`DIARY_PHOTO`, `DIARY_VOICE_NOTE`).
Rules: BR-40 (own-data), BR-41 (never customer-visible), BR-42 (valid category/sub-activity pair, active crop on plot, minutes > 0), BR-43 (edit and soft-delete by owner only), BR-44 (workforce hours and Money wage), BR-45 (taxonomy admin-managed), BR-258 (activity limited to crop types), BR-272 (one private voice note, AAC/MP4, <= `diary.voice_note_max_seconds`, default 60, range 5-180), BR-273 (labour for registered worker never paid twice).
Limits: minutes integer 1..max, input <= 4 chars; notes <= 2000; worker name <= 120; hours 0 < h <= 24, 2 decimals; wage positive Money; voice minimum 1000 ms; size ceiling = maxSeconds x 32,768 bytes.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-DIARY-001 | Create CROP entry (3 steps) | F-OK, plot with GROWING crop | Step 1 kind CROP + plot + crop; step 2 category/sub-activity; step 3 minutes 30 + notes; Save | 201; saved screen; entry in list and calendar | Func | P0 | POST /diary/entries |
| FM-DIARY-002 | Create FARM entry | F-OK | Kind FARM | Payload carries no `farmCropId`; entry shown under farm | Func | P1 | Step3 comment |
| FM-DIARY-003 | Plot without active crop | plot with no GROWING crop | Kind CROP | Crop list empty/blocked with message; API 422 | Neg | P0 | BR-42 |
| FM-DIARY-004 | Invalid category/sub-activity pair (API) | API | POST mismatched pair | 422 | Sec | P1 | BR-42 |
| FM-DIARY-005 | Activity limited to crop types | taxonomy limits an activity | Pick a crop outside the limit | Activity not offered / rejected | Edge | P2 | BR-258 |
| FM-DIARY-006 | Minutes boundaries | step 3 | 0, 1, max, max+1, 1.5, blank, `-5`, 5 digits | 0 / over-max / decimal / blank / negative rejected; 1 and max accepted; input capped at 4 chars | Edge | P0 | diaryEntryRules |
| FM-DIARY-007 | Notes 2000 / 2001 chars, emoji, Tamil | step 3 | type | 2001 shows `fieldInvalidText` and Save blocked; emoji/Tamil round-trip | Edge | P1 | DIARY_NOTES_MAX_LENGTH |
| FM-DIARY-008 | Workers on entry | step 3 | name 121 chars / digits-only; hours 0, 24, 24.01, 2.555; wage 0, -1, 10.999 | invalid name / hours outside (0,24] or > 2 decimals / non-positive wage rejected | Edge | P0 | BR-44 |
| FM-DIARY-009 | Registered worker labour not paid twice | worker with attendance same day | Log diary labour | Pay counted once for that day | Func | P1 | BR-273 |
| FM-DIARY-010 | Photos on entry | camera/gallery permission | Add photos | Each signs `DIARY_PHOTO`, uploads, then `POST .../photos`; thumbnails; remove works | Func | P1 | uploads/sign |
| FM-DIARY-011 | Camera permission denied | permission denied | Tap camera | Guidance shown; gallery still works | Edge | P1 | step 3 |
| FM-DIARY-012 | Large / HEIC / non-image photo | gallery | 25 MiB + 1 file; HEIC; PDF | Over-limit and non-image rejected; HEIC converted or rejected with message | Edge | P1 | uploads/sign |
| FM-DIARY-013 | EXIF/GPS stripped from diary photo | photo with GPS EXIF | Upload, inspect stored object | Stored image has no EXIF/GPS | Sec | P0 | BR-16, BR-41 |
| FM-DIARY-014 | Entry created, photo upload fails | FLAKY | Save with 2 photos, drop network | Entry exists once; retry attaches missing photos without recreating entry | Off | P0 | BR-272.6 pattern |
| FM-DIARY-015 | Double-tap Save | step 3 | Double-tap | One entry | Edge | P0 | Step 3 |
| FM-DIARY-016 | App kill during step 3 | partially filled | Kill and reopen | Unsaved data discarded (record) but no half-created entry | Off | P1 | useSessionState |
| FM-DIARY-017 | Back navigation across steps | steps 1-3 | Back and forward | Selections retained | Func | P1 | hooks/useSessionState |
| FM-DIARY-018 | Edit entry | own entry | Change minutes/notes | PATCH; list updated | Func | P1 | BR-43 |
| FM-DIARY-019 | Delete entry | own entry | Delete + confirm | Soft-deleted; gone from list/calendar; voice/photos no longer served | Func | P1 | BR-43, BR-272d |
| FM-DIARY-020 | Other farmer's entry | F-OTHER id | GET/PATCH/DELETE | 404 | Sec | P0 | BR-40 |
| FM-DIARY-021 | Diary never customer-visible | customer app/API | Search for diary data | None | Sec | P0 | BR-41 |
| FM-DIARY-022 | Calendar month view | entries in 2 months | Open Diary Calendar; change month | Per-day marks match `/entries/calendar`; month ends, leap Feb, IST day boundaries correct | Edge | P1 | DiaryCalendarScreen |
| FM-DIARY-023 | List filters and pagination | many entries | Filter crop/category; scroll | Results correct; empty-filter state; cursor pagination without duplicates | Func | P2 | CropDiaryEntriesScreen |
| FM-DIARY-024 | Taxonomy load failure | taxonomy 500 | Open step 2 | Error + retry; cannot proceed with empty list | Off | P1 | getDiaryTaxonomy |

### 9.1 Voice notes (BR-272)

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-DIARY-040 | Record, play, save | mic permission granted | Record 5 s; stop; play; Save entry | Local playback works; upload `audio/mp4` signed `DIARY_VOICE_NOTE`; entry created then `PATCH voiceNoteUploadId`; duration shown | Func | P0 | BR-272.6 |
| FM-DIARY-041 | Mic permission denied | permission denied | Tap record | `permissionDenied` phase + `micDenied` notice; retry possible | Edge | P0 | voiceNoteLogic |
| FM-DIARY-042 | Mic permission blocked ("don't ask again") | blocked | Tap record | `permissionBlocked` guidance to open settings; entry still savable without voice | Edge | P0 | VoiceNoteBlock |
| FM-DIARY-043 | Too-short recording | - | Record 0.5 s; stop | `tooShort` notice; file discarded; no upload | Edge | P1 | VOICE_NOTE_MIN_DURATION_MS |
| FM-DIARY-044 | Max duration auto-stop | default 60 s | Record to the limit | Auto-stops at 60 s with `limitReached`; durationS clamped to 60 | Edge | P0 | BR-272.1 |
| FM-DIARY-045 | Configured cap respected | config 5 and 180 | Record | Cap follows `diaryVoiceNoteMaxSeconds`; config fetch failure falls back to 60 | Edge | P1 | FALLBACK_DIARY_VOICE_NOTE_MAX_SECONDS |
| FM-DIARY-046 | App backgrounded while recording | recording | Background app | Recording finalised via `appBackgrounded`; no crash; consistent state on return | Off | P0 | voiceNoteLogic |
| FM-DIARY-047 | Incoming call / mic busy | recording | Receive call | `micBusy` notice; no corrupt file saved | Off | P1 | VoiceNoteNoticeCode |
| FM-DIARY-048 | Replace / delete recording | recorded | Re-record then confirm replace; delete | Replace confirmation; delete clears upload; one note per entry | Func | P1 | BR-272.2 |
| FM-DIARY-049 | Voice upload fails | FLAKY | Save with voice | Upload status `failed` with message; retry without duplicating entry | Off | P0 | uploadFailed |
| FM-DIARY-050 | Server rejects voice upload | API: wrong MIME / oversize / reused upload id | attach | 422 on `body.voiceNoteUploadId` surfaces `serverValidationFailed` | Neg | P1 | BR-272b/c |
| FM-DIARY-051 | Playback uses fresh signed URL | saved note | Play; wait > 15 min; play again | New signed URL fetched each time; expired URL never reused | Sec | P0 | BR-272.5 |
| FM-DIARY-052 | Voice note not visible to others | F-OTHER / customer | Request entry/storage URL | 404 / no URL; tampered signature 404 | Sec | P0 | BR-272d |
| FM-DIARY-053 | Playback interruptions | playing | Pause, background, finish | Position tracked; `playbackEnded` resets | Func | P2 | voiceNoteLogic |
| FM-DIARY-054 | Storage full / low-end device | low storage | Record | Clean error, no crash | Edge | P2 | voiceRecorder |

---

## 10. SOIL - Soil management

Source: `screens/farm/soil/*`, `soilForms/*`, `soilFormRules.ts`, `api/soil.ts`. Endpoints: `/farms/{farmId}/plots/{plotId}/soil-tests` (GET/POST/GET one), amendments, erosion notes, moisture, `GET/PUT .../crop-rotation`, lab report via signed URL.
Rules: BR-40 (second heading: soil classification bands are server-configured, not client-literal), BR-260 (lab report readable only by its farmer through short-lived signed URL), BR-248 (admins read-only), BR-36.
Limits: pH 0-14; organic carbon 0-100; EC >= 0 (6 int digits); TDS integer 0..1,000,000; N/P/K >= 0; test date not in future; next due required and not before test date; amendment type required <= 120; quantity kg > 0 (7 int, 3 dec); notes <= 2000; log date not in future.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-SOIL-001 | Upload soil test happy path | farm + plot | Fill date, next due, OC, pH, EC, optional TDS/NPK, lime status, lab report; Save | 201; success modal; appears in Test Records and Health Tracker | Func | P0 | POST soil-tests |
| FM-SOIL-002 | pH boundaries | form | -0.1, 0, 14, 14.01, `abc`, blank | 0 and 14 ok; others rejected; blank required | Edge | P0 | soilTestRules |
| FM-SOIL-003 | Organic carbon boundaries | form | 0, 100, 100.1 | 100.1 rejected | Edge | P1 | soilTestRules |
| FM-SOIL-004 | EC / N / P / K limits | form | 6 vs 7 integer digits; negative | 7 digits and negative rejected | Edge | P1 | SOIL_READING_MAX_INTEGER_DIGITS |
| FM-SOIL-005 | TDS integer range | form | 0, 1000000, 1000001, 12.5 | over-range and decimal rejected | Edge | P2 | SOIL_TDS_MAX |
| FM-SOIL-006 | Dates | form | test date tomorrow; next due before test date; same day | future test date rejected; `nextDueBeforeTestDate`; same day ok | Edge | P0 | soilDateNotBefore |
| FM-SOIL-007 | Classification labels from server | server bands changed | Reload | Labels/hints reflect server bands, not client literals | Func | P1 | BR-40 (soil) |
| FM-SOIL-008 | Lab report attach | form | pdf/jpg; 25 MiB + 1; unsupported type | supported ok; oversize/unsupported rejected; failed create after upload does not duplicate on retry | Edge | P1 | LabReportField |
| FM-SOIL-009 | Lab report access | saved test | Open report | Short-lived signed URL; farmer-only; other farmer gets 404 | Sec | P0 | BR-260 |
| FM-SOIL-010 | Double-tap Save / offline | form | double-tap; OFFLINE | single record; offline error keeps form | Edge | P0 | UploadNewSoilTestScreen |
| FM-SOIL-011 | Farm picker with multiple farms | 2 farms | Open soil | Picker shown; single farm skips picker | Func | P2 | soilFarmChoice |
| FM-SOIL-012 | Honest empty and error states | no tests / API 500 | Open | Empty and error states distinct; no fabricated values | Func | P1 | soil_honest_empty_state test |
| FM-SOIL-013 | Soil amendment log | plot | type blank; qty 0, 4 decimals, 8 int digits; date future | blank / 0 / 4 decimals / future rejected; valid saved | Edge | P1 | AMENDMENT_FORM_RULES |
| FM-SOIL-014 | Erosion note | plot | blank notes allowed; 2001 chars; future date | 2001 and future date rejected | Edge | P2 | EROSION_FORM_RULES |
| FM-SOIL-015 | Moisture and type classification screens | data present/absent | Open | Values from server; absent -> empty state | Func | P2 | SoilMoistureTrackingScreen |
| FM-SOIL-016 | Export soil reports | tests exist | Export | Preview matches selection; file generated; permission errors handled | Func | P2 | ExportSoilReportsScreen |
| FM-SOIL-017 | Other farmer's plot/test | F-OTHER ids | open | 404/empty | Sec | P0 | BR-36 |
| FM-SOIL-018 | Tamil hints overflow | locale ta | Open upload form | No clipping of hints/badges | i18n | P2 | uploadSoilTest hints |

---

## 11. LIVE - Livestock

Source: `screens/farm/livestock/*`, `api/livestock.ts`. Endpoints: `/farmers/me/livestock/animals` (POST/GET/PATCH), `/farmers/me/livestock/production-logs` (POST), health/breeding/feed/housing records.
Rules: BR-137 (owner-scoped), BR-138 (withdrawal window only extends), BR-139 (produce under withdrawal stored restricted from sale), BR-140 (breeding only female), BR-141 (housing space vs configured standard), BR-47 (animal exits herd at most once).
Limits: tag required <= 40, breed <= 120, source farm <= 160 (only when purchased); sale price Money >= 0; buyer/destination <= 160; reason <= 500; milk qty >= 0.001 (7 int, 3 dec), fat 0-100 (2 dec); eggs count 1..9,999,999, damaged 0..max; notes <= 2000.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-LIVE-001 | Register animal | F-OK | Species, tag, breed, DOB, purchased? | 201; in list under species filter | Func | P0 | POST /animals |
| FM-LIVE-002 | Tag required / 40 / 41 / duplicate | form | blank; 41 chars; existing tag | blank -> required message; 41 rejected; duplicate -> server error shown | Edge | P1 | ANIMAL_TEXT_RULES |
| FM-LIVE-003 | Source farm validated only when purchased | form | long source farm, purchased off/on | length checked only when purchased | Edge | P2 | validateAnimalText |
| FM-LIVE-004 | Date picker bounds | form | future DOB | rejected/disabled per picker rules | Edge | P2 | DatePickerModal |
| FM-LIVE-005 | Edit animal | animal | change breed | PATCH; list updated | Func | P1 | EditAnimalScreen |
| FM-LIVE-006 | Species filter | mixed herd | Filter each species | Counts correct; "all" resets | Func | P2 | speciesFilterModel |
| FM-LIVE-007 | Health records | animal | Add checkup/treatment/deworming | Saved; treatment with withdrawal days extends withdrawal date, never shortens | Func | P0 | BR-138 |
| FM-LIVE-008 | Withdrawal restricts produce | animal under withdrawal | Log milk | Produce stored restricted from sale; UI states it | Func | P0 | BR-139 |
| FM-LIVE-009 | Breeding on male animal | male animal | Open breeding tab / API | Not offered; API 422 | Neg | P1 | BR-140 |
| FM-LIVE-010 | Feed plan and feed log | animal | Add | Saved; invalid numeric values rejected | Func | P2 | FeedPlanModal |
| FM-LIVE-011 | Housing vs standard | animal | Space below configured standard | Flagged vs standard (value from config, not hard-coded) | Func | P2 | BR-141 |
| FM-LIVE-012 | Milk log boundaries | dairy | qty 0, 0.001, 8 int digits, 4 decimals; fat 100.01 | 0 / over-digits / over-decimals / fat > 100 rejected | Edge | P1 | produceRules |
| FM-LIVE-013 | Eggs boundaries | poultry | count 0, 1, 9,999,999, 10,000,000; damaged > count | limits enforced; damaged > count behaviour recorded | Edge | P1 | produceRules |
| FM-LIVE-014 | Curd/paneer milk used | value-added | milkUsed 0 | positive required when provided | Edge | P2 | produceRules |
| FM-LIVE-015 | Sale / transfer / cull | animal | Sale price -1, 3 decimals, 11 digits; buyer 161 | invalid rejected; valid saved; animal leaves herd | Edge | P0 | saleTransferCullValidation |
| FM-LIVE-016 | Second exit refused | exited animal | Sell/cull again | Blocked in UI; API 409 | Neg | P0 | BR-47 |
| FM-LIVE-017 | Double-tap on sale | form | double-tap | Single event | Edge | P0 | SaleTransferCullScreen |
| FM-LIVE-018 | Attachment on record | record form | image/PDF; oversize | Accepted types only; oversize rejected | Edge | P2 | animalAttachment |
| FM-LIVE-019 | Other farmer's animal | F-OTHER id | open | 404 | Sec | P0 | BR-137 |
| FM-LIVE-020 | Tamil catalogue gap | locale ta | Open Animal Detail tabs | NOTE: 235 `farmer.livestock.detail.*` keys missing from `farmer.ta.json`; verify English fallback renders, never raw keys | i18n | P1 | catalogue diff |
| FM-LIVE-021 | Offline add record | OFFLINE | Add checkup | Error shown; nothing silently queued | Off | P1 | useAnimalRecords |

---

## 12. PEST - Pest management

Source: `screens/farm/pest/*`, `api/pest.ts`. Endpoints: `GET /pest-library/{id}`, `GET /weather-risk-notes`, `GET /farms/{id}/pest-analytics/summary`, detections and treatment logs.
Limits: pest type required <= 120; notes <= 2000; interval days 0-365; PHI days 0-365; reminder name required <= 160.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-PEST-001 | Report detection | crop | Pest type, severity, notes, photo | Saved; appears in log with badges | Func | P1 | ReportDetectionModal |
| FM-PEST-002 | Type/notes limits | modal | type blank / 120 / 121; notes 2001 | limits enforced | Edge | P1 | REPORT_DETECTION_RULES |
| FM-PEST-003 | Detection photo: EXIF, permission, size | modal | GPS-tagged photo; permission denied; oversize | EXIF stripped server-side; denial handled; oversize rejected | Sec | P1 | BR-16 |
| FM-PEST-004 | Treatment intervals | form | interval/PHI -1, 0, 365, 366, 1.5 | 366 / -1 / decimal rejected | Edge | P1 | PEST_TREATMENT_RULES |
| FM-PEST-005 | Treatment reminder | form | name blank / 161; past date | blank/161 rejected; past-date behaviour recorded | Edge | P2 | REMINDER_RULES |
| FM-PEST-006 | Pest library search/detail | library data | Search special chars; open entry; crop filter | No crash; detail shows real data | Func | P2 | usePestLibrary |
| FM-PEST-007 | Weather risk analytics | notes + analytics | Open | Values match API; empty state when none | Func | P2 | WeatherRiskAnalyticsScreen |
| FM-PEST-008 | Detection alerts | open detections | Open hub | Alerts reflect open detections | Func | P2 | alerts.ts |
| FM-PEST-009 | Double-tap / offline save | modal | double-tap; OFFLINE | single record; error retained | Edge | P1 | useReportForm |

---

## 13. WORK - Workforce, attendance, payroll

Source: `screens/farm/workforce/*`, `api/workforce.ts`. Endpoints: `/farms/{farmId}/workers` (GET/POST/PATCH/DELETE), `.../workers/{id}/payouts` (GET/POST, Idempotency-Key required), `.../workforce/summary`, attendance.
Rules: BR-44 (hours valid, wage Money), BR-41 (second heading: pay computed, never stored), BR-273, BR-36.
Limits: name required <= 200; account digits only <= 40; IFSC `^[A-Za-z]{4}0[A-Za-z0-9]{6}$` <= 20; UPI `^[A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9.-]{1,63}$` <= 120; wage positive Money (<= 13 chars); hours (0,24], 2 decimals.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-WORK-001 | Add worker | farm | Name, wage, optional bank/UPI, DOB, gender | 201 with Idempotency-Key; in list | Func | P0 | POST /workers |
| FM-WORK-002 | Name rules | form | blank, 201 chars, `Raj 123`, Tamil | blank / over-limit / digits rejected; Tamil ok | Edge | P1 | WORKER_RULES |
| FM-WORK-003 | Wage rules | form | 0, -1, 10.999, 14 chars, `Rs 500` | invalid rejected; positive with <= 2 decimals ok | Edge | P0 | positiveAmount |
| FM-WORK-004 | IFSC / account / UPI invalid | form | IFSC `ABCD1234567`; account `12ab`; UPI `a@b`, `user@`, spaces | invalid rejected with specific messages; lower-case IFSC accepted by client | Edge | P1 | workerRules |
| FM-WORK-005 | Add worker double-tap / retry | FLAKY | Retry | Same key -> one worker | Edge | P0 | api/workforce.ts |
| FM-WORK-006 | Avatar upload | form | image / oversize / permission denied | handled as profile-photo cases | Edge | P2 | AvatarSection |
| FM-WORK-007 | Daily attendance hours | workers | hours 0, 8, 24, 24.01, 2.555 | 0 / 24.01 / 3 decimals rejected | Edge | P0 | ATTENDANCE_MAX_HOURS |
| FM-WORK-008 | One attendance row per worker per day | marked today | Mark again | Updates, not duplicates | Func | P1 | BR-44 |
| FM-WORK-009 | Payroll is computed | attendance + wage | Open Payroll | Due = hours x wage, derived live; equals `/workforce/summary.payrollDueThisMonthPaise` | Func | P0 | BR-41 (workforce) |
| FM-WORK-010 | Worker payout idempotent | due > 0 | Pay; retry same key | One payout; replay safe | Edge | P0 | api/workforce.ts |
| FM-WORK-011 | Payout precision | wage 333.33, hours 3 | Compute | 999.99 in integer paise, no float drift | Edge | P1 | Money |
| FM-WORK-012 | Edit / delete worker | worker | Edit wage; delete | PATCH/DELETE; history preserved; deleted not listed | Func | P1 | WorkerDetailScreen |
| FM-WORK-013 | Other farm's worker | F-OTHER ids | open | 404 | Sec | P0 | BR-36 |
| FM-WORK-014 | Diary labour vs attendance overlap | same day both | Check payroll | Not paid twice | Func | P1 | BR-273 |

---

## 14. WEA - Weather

Source: `screens/dashboard/FarmerHomeWeatherCard.tsx`, `WeatherScreen.tsx`, `api/weather.ts`. Endpoint: `GET /farmers/me/weather` (server derives location from the farm; no device GPS involved on this screen).

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-WEA-001 | Home card and detail | farm with location | Open Dashboard, then Weather | Current + forecast match API; units consistent | Func | P1 | WeatherScreen |
| FM-WEA-002 | Farm without location | farm without GPS | Open | Honest empty/prompt, not zero values | Edge | P1 | api/weather.ts |
| FM-WEA-003 | Offline / slow | OFFLINE / SLOW | Open | Error or stale indicator with retry; hero animation does not block UI | Off | P1 | FarmerHomeWeatherCard |
| FM-WEA-004 | Provider failure | API 502 | Open | Handled message; no crash on null fields | Neg | P2 | getFarmWeather |
| FM-WEA-005 | Day boundary in IST | cross midnight | Observe | Day labels in IST | Edge | P2 | tohfaCalendarText |
| FM-WEA-006 | Tamil weather text | locale ta | Open | Condition names translated; layout intact | i18n | P2 | weather keys |

---

## 15. CAL - Tohfa Calendar

Source: `screens/dashboard/TohfaCalendar*`, `api/calendar.ts`. Endpoint: `GET /farmers/me/calendar?from=&to=`; categories PLATFORM_EVENT, AUDIT, CERTIFICATE_EXPIRY, CROP_HARVEST. Rule: BR-58 (bounded date ranges, multi-domain aggregation).

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-CAL-001 | Month grid shows events | events in month | Open | Marks per category on correct days; selecting a day lists items | Func | P1 | TohfaCalendarMonthGrid |
| FM-CAL-002 | Month navigation edges | - | Move across year end and leap February | Correct grid; `from/to` within server bound | Edge | P1 | tohfaCalendarGrid |
| FM-CAL-003 | Range beyond bound (API) | API | from/to wider than allowed | 422 | Neg | P2 | BR-58 |
| FM-CAL-004 | Crops section and crop detail | crops | Open a crop from calendar; return | Real harvest/stage info; return preserves month | Func | P2 | tohfa_calendar_return test |
| FM-CAL-005 | Own data only | F-OTHER events | Compare | Never shows other farmer's audits/crops | Sec | P0 | BR-58, BR-36 |
| FM-CAL-006 | Offline | OFFLINE | Open | Error + retry | Off | P2 | TohfaCalendarScreen |
| FM-CAL-007 | Community planting section | community data | Open | Aggregates only, no farmer identity | Sec | P1 | BR-136 |
| FM-CAL-008 | Tamil month/day names | locale ta | Open | Localised; grid not overflowing | i18n | P2 | tohfaCalendarText |

---

## 16. LRN - Learning hub and community

Source: `screens/learning/*`, `api/learning.ts`, `api/community.ts`. Endpoints: `/farmers/me/learning/articles|videos|trainings|groups|communities`, `POST|DELETE .../trainings/{id}/enroll`, `POST .../groups/{id}/join`, `DELETE .../groups/{id}/leave`, `POST|DELETE .../groups/{id}/posts`, `GET /farmers/community/planting-summary|planting-filters`.
Rules: BR-59 (Learning Hub and lightweight community participation), BR-136 (k-anonymous planting summary).
Limits: search <= 100 chars; post message required <= 1000.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-LRN-001 | Tabs Blog / Videos / Trainings / Groups / Communities | content seeded | Switch tabs | Each lists real data; empty tabs show empty state | Func | P1 | useLearningHub |
| FM-LRN-002 | Search | content | Search emoji, 101 chars, regex chars `.*(`, Tamil | Input capped at 100; no crash; results filtered | Edge | P2 | LEARNING_SEARCH_MAX_LENGTH |
| FM-LRN-003 | Blog reader | article | Open | Content and photos render; offline shows error | Func | P2 | BlogReaderModal |
| FM-LRN-004 | Enroll / unenroll training | training | Enroll; enroll again; unenroll | State toggles; duplicate enroll handled | Func | P1 | enrollTraining |
| FM-LRN-005 | Join / leave group | group | Join, leave | Membership toggles | Func | P1 | joinGroup |
| FM-LRN-006 | Post to group | member | blank; 1000; 1001 chars; emoji/Tamil | blank and 1001 rejected; others ok | Edge | P1 | messageError |
| FM-LRN-007 | Post media | member | oversize image; HEIC; GPS-tagged photo | Signed as `GROUP_POST_MEDIA`; EXIF stripped; oversize rejected | Sec | P1 | groupMedia.ts |
| FM-LRN-008 | Delete own post only | own and others' posts | Delete | Own removable; others show no control; API 403/404 | Sec | P0 | deleteGroupPost |
| FM-LRN-009 | Post double-tap | member | double-tap | One post | Edge | P1 | GroupDetailScreen |
| FM-LRN-010 | Non-member posting (API) | not joined | post | 403/404 | Sec | P1 | BR-59 |
| FM-LRN-011 | Planting summary anonymity | community | Open | Aggregates only; small cohorts suppressed | Sec | P0 | BR-136 |
| FM-LRN-012 | Community detail / bad id | community | Open valid and invalid id | Detail renders; invalid -> not-found state | Func | P2 | CommunityDetailScreen |
| FM-LRN-013 | Tamil overflow in cards | locale ta | Long titles | Truncation/wrap OK | i18n | P2 | GroupCard |

---

## 17. FARM - Farm management hub, plots, assets, inventory

Source: `screens/farm/FarmManagementScreen.tsx`, `FarmInventoryScreen.tsx`, `assets/*`, `api/farms.ts`, `api/farmAssets.ts`. Endpoints: `/farms`, `/farms/{id}/plots`, `/farmers/me/farm-assets`.
Limits: asset name required <= 160; make/model <= 160; fuel type <= 80; service interval integer 1..36500 days (config may lower); equipment coverage 0..100000, 2 decimals.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-FARM-001 | Hub attention badges | overdue items | Open Farm Management | Attention counts match underlying lists | Func | P2 | farmManagementAttention |
| FM-FARM-002 | Add tool / machinery / equipment | farm | Name, interval 1 | 201; appears in the right list | Func | P1 | POST /farm-assets |
| FM-FARM-003 | Interval boundaries | form | 0, 1, 36500, 36501, 1.5 | 0 / 36501 / decimal rejected | Edge | P1 | serviceIntervalRules |
| FM-FARM-004 | Coverage boundaries | equipment | -1, 0, 100000, 100001, 3 decimals | out-of-range rejected | Edge | P2 | equipmentRules |
| FM-FARM-005 | Purchase date | tool | Future date | Rejected per `toolPurchaseDate` rule | Edge | P2 | toolPurchaseDate.ts |
| FM-FARM-006 | Edit / remove asset | asset | Edit; remove | List updates only after server success; on failure item stays | Func | P1 | remove_item_honest_delete test |
| FM-FARM-007 | Catalog dropdown unavailable | catalog API 500 | Open Add | Dropdown error state; fallback per design | Off | P2 | CatalogDropdown |
| FM-FARM-008 | Delete plot with active crop | plot with GROWING crop | Delete plot | Refused or warned; no orphaned crops | Neg | P1 | DELETE /plots |
| FM-FARM-009 | Other farmer's farm/plot | F-OTHER ids | open | 404 | Sec | P0 | BR-36 |
| FM-FARM-010 | Inventory view | inventory | Open | Values from server; empty state | Func | P2 | FarmInventoryScreen |

---

## 18. WAL - Wallet and payout history (withdraw funds excluded)

Source: `screens/wallet/WalletScreen.tsx`, `screens/payment/{AddMoney,CashTopUp,WalletTransactionDetail,PayoutHistory,PayoutDetail}Screen.tsx`, `api/wallet.ts`. Endpoints: `GET /wallets/me`, `GET /wallets/me/transactions?type=...`, `GET /invoices`, `GET /invoices/{id}/download`.
Rules: BR-18 (cash top-up credited server-side after the fiscal cash tag), BR-19 (cash top-up cap, value from system_config), ledger append-only (root CLAUDE.md 2.3), BR-36. The wallet is read-only on the farmer app: balance is a trigger-maintained cache; the client never writes it.
Facts: amount is signed (negative = debit); txn types TOPUP_CASH, TOPUP_DIGITAL, ORDER_DEBIT, ORDER_REFUND, PAYOUT_DEBIT, SALE_CREDIT, SUBSCRIPTION_DEBIT, ADJUSTMENT. Payout History is built from `PAYOUT_DEBIT` wallet transactions and every row is labelled `Paid`, so the Processing/Failed tabs cannot populate today.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-WAL-001 | Balance and recent transactions | F-OK | Open Wallet | Balance equals `/wallets/me.balance` formatted as Money; recent list newest first | Func | P0 | GET /wallets/me |
| FM-WAL-002 | Credit vs debit rendering | mixed txns | Inspect | Sign read from amount: `+ Rs` for credit, `- Rs` for debit; label from `farmer.wallet.type.*`; balanceAfter shown | Func | P0 | toTransactionItem |
| FM-WAL-003 | Money precision | amounts 0.10, 0.20, 1234567.89, 10 int digits | Inspect | Displayed exactly; no float artefacts | Edge | P0 | formatMoneyAmount |
| FM-WAL-004 | Empty wallet | new wallet | Open | Zero balance and `emptyTransactions` | Func | P2 | WalletScreen |
| FM-WAL-005 | Load failure and retry | API 500 / OFFLINE | Open | Error title/body with retry; balance not shown as 0 | Off | P0 | wallet.error.* |
| FM-WAL-006 | Transaction detail | any txn | Tap | Shows ref, order id, channel, performedAt, balanceAfter | Func | P1 | WalletTransactionDetailScreen |
| FM-WAL-007 | Null refs | txn with null refId/refType | Open detail | No "null"/blank labels | Edge | P2 | toTransactionItem |
| FM-WAL-008 | Add Money screen is informational | F-OK | Open Add Money, Cash Top-Up | Explains cash tag; wallet credited only by server after cash tag; app has no endpoint that credits the wallet | Sec | P0 | BR-18 |
| FM-WAL-009 | Amount entry rules on Add Money | F-OK | `0`, `-5`, `Rs 500`, `1,000`, `10000`, `10000.01`, 11 digits | non-positive rejected; `Rs` and commas stripped; cap/min come from server config, none hard-coded; over-cap rejected | Edge | P1 | BR-19, amountRules |
| FM-WAL-010 | Another farmer's wallet / transaction | F-OTHER | Request by id | Only own wallet returned | Sec | P0 | BR-36 |
| FM-WAL-011 | Ledger immutability (API) | DB | Attempt UPDATE/DELETE on wallet_transactions | Rejected by DB trigger | Sec | P0 | root CLAUDE.md 2.3 |
| FM-WAL-012 | Pagination of transactions | > 100 txns | Scroll | Cursor followed; no duplicates | Edge | P2 | buildWalletQueryUrl |
| FM-WAL-013 | Invoices list/download | invoices exist | Open, download | `downloadUrl` short-lived; opens; failure message on expiry | Func | P2 | GET /invoices |
| FM-WAL-014 | Payout history lists payouts | PAYOUT_DEBIT txns | Open | Rows show amount (unsigned), date, ref, destination label (bank last-4 or UPI) | Func | P0 | PayoutHistoryScreen |
| FM-WAL-015 | Payout history empty vs filtered | none / tab selected | Open each tab | `emptyTitle/Body` vs `emptyFiltered` | Func | P2 | PayoutHistoryScreen |
| FM-WAL-016 | Processing/Failed tabs | any | Select Processing / Failed | KNOWN GAP: always empty because every row is `Paid`; confirm intended before automating | Func | P1 | PayoutHistoryScreen |
| FM-WAL-017 | Destination label fallback | bank/UPI list call fails | Open | History still loads (destination lookups are `.catch`-ed); generic labels | Edge | P2 | loadPayouts |
| FM-WAL-018 | Payout detail not found | stale id | Open | `payoutDetail.notFound` | Neg | P2 | PayoutDetailScreen |
| FM-WAL-019 | Hard-coded English | locale ta | Open Payout History | NOTE: header `Payout History`, `Go back`, `Payout to ...` literals are not translated; log defect | i18n | P2 | PayoutHistoryScreen |

---

## 19. BANK - Bank account and UPI payout destinations

Source: `screens/payment/BankAccountScreen.tsx`, `UpiIdScreen.tsx`, `BankPaymentScreen.tsx`, `paymentValidation.ts`, `api/payoutDestinations.ts`. Endpoints: `GET/POST /farmers/me/bank-accounts`, `PATCH/DELETE .../{id}`, `POST .../{id}/default`, `GET/PUT/DELETE /farmers/me/upi`.
Rule: BR-53 (own-data, masked, server-validated, verification cannot be self-asserted; one default; soft delete; delete refused while an unsettled payout references it). Related: BR-70 (payout bank account must be an active destination of the farmer), BR-36.
Limits: holder required, name charset, <= 120; bank 2-120; account `^[0-9]{9,18}$`; IFSC `^[A-Za-z]{4}0[A-Za-z0-9]{6}$` (uppercased on send; stored uppercase); branch <= 120; UPI `^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$`.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-BANK-001 | Add first bank account | F-OK no bank | Fill holder, bank, account, IFSC | 201; shown masked (`accountNumberLast4` only); pending-verification pill; becomes default | Func | P0 | BR-53.4 |
| FM-BANK-002 | Full account number never returned/displayed | any account | Inspect UI, API bodies, logs | Only last 4 digits anywhere | Sec | P0 | BR-53a |
| FM-BANK-003 | Account number length | form | 8, 9, 18, 19 digits, with letters/spaces/dashes | 8 and 19 / letters rejected; 9 and 18 ok; spaces/dashes rejected | Edge | P0 | ACCOUNT_NUMBER |
| FM-BANK-004 | IFSC validation | form | `ABCD0123456`, `abcd0123456`, `ABCD1123456`, `ABC0123456`, 12 chars, special chars | valid and lower-case ok (sent uppercase); 5th char != 0, wrong length, specials rejected | Edge | P0 | BR-53b |
| FM-BANK-005 | Holder name rules | form | blank, digits, emoji, 121 chars, `S. Kumar`, Tamil | blank/digits/emoji/121 rejected; initials and Tamil ok | Edge | P1 | name({max:120}) |
| FM-BANK-006 | Bank / branch limits | form | bank 1 char, 121; branch 121 | rejected | Edge | P2 | bankRules |
| FM-BANK-007 | Required fields | form | Save blank | validateAll shows every error; no request | Neg | P1 | handleSave |
| FM-BANK-008 | Duplicate bank account | same number + IFSC exists | Add again | Server conflict/validation message shown; no second row (record error code) | Neg | P0 | BR-53 |
| FM-BANK-009 | Edit account keeps number unless retyped | existing | Change branch only | PATCH only `branchName`; number untouched; unchanged form closes without request | Func | P1 | handleSave patch |
| FM-BANK-010 | Edit triggers re-verification | verified account | Change IFSC | Alert "submitted to TOHFA Admin for re-verification"; `isVerified` false | Func | P0 | BR-53c |
| FM-BANK-011 | No self-verification | API | POST/PATCH with `isVerified:true` | Ignored/422; always false | Sec | P0 | BR-53c |
| FM-BANK-012 | Set default and one default only | 2 destinations | Set second default | Exactly one default; first cleared | Func | P1 | BR-53d |
| FM-BANK-013 | Delete default promotes next | 2 destinations | Delete default | Newest remaining becomes default | Func | P1 | BR-53i |
| FM-BANK-014 | Delete blocked by unsettled payout | payout REQUESTED/PENDING_APPROVAL/APPROVED/PROCESSING | Delete | 409 INVALID_STATE_TRANSITION message; account remains | Neg | P0 | BR-53e |
| FM-BANK-015 | Soft delete | settled payouts | Delete; check history | Row soft-deleted; old payouts keep destination | Func | P1 | BR-53e |
| FM-BANK-016 | Double-tap Save | form | double-tap | One account (`saving` guard) | Edge | P0 | BankAccountScreen |
| FM-BANK-017 | Concurrent default creates (API) | 2 parallel POST isDefault:true | send | Both succeed, exactly one default | Edge | P2 | BR-53i |
| FM-BANK-018 | Offline / server error on save | OFFLINE | Save | Error; form retained | Off | P1 | BankAccountScreen |
| FM-BANK-019 | Load error disables editing | list API 500 | Open | `loadError` shown; edit disabled | Off | P1 | editDisabled |
| FM-BANK-020 | Cross-farmer access | F-OTHER id | PATCH/DELETE | 404 | Sec | P0 | BR-53f |
| FM-BANK-021 | Audit row on mutation | DB | Create/update/default/delete | audit_log row with masked images in same transaction | Sec | P1 | BR-53g |
| FM-BANK-022 | Special characters / injection | form | holder `Robert'); DROP TABLE--`, branch with emoji | Holder rejected by charset; branch stored/escaped verbatim | Sec | P1 | BR-53 |
| FM-BANK-030 | Add UPI id | F-OK | `farmer@okaxis` | PUT 200; shown with pending pill; default if first destination | Func | P0 | PUT /farmers/me/upi |
| FM-BANK-031 | UPI invalid formats | form | `farmer`, `a@b`, `@bank`, `farmer@`, `far mer@upi`, `farmer@bank1`, 322+ chars | rejected `upiInvalid`; `name.in-1_x@ybl` ok | Edge | P0 | UPI_VPA |
| FM-BANK-032 | UPI blank | form | Save blank | Required | Neg | P1 | upiRules |
| FM-BANK-033 | UPI default switch only sent when touched | existing UPI | Change VPA without touching switch | `isDefault` omitted (flag preserved) | Edge | P1 | BR-53i |
| FM-BANK-034 | UPI 404 on first load | no UPI | Open | Treated as "not set", not an error | Edge | P1 | UpiIdScreen:100 |
| FM-BANK-035 | UPI on bank route / reverse (API) | API | cross-use ids | 404 | Sec | P2 | BR-53h |
| FM-BANK-036 | UPI re-verification after change | verified UPI | Change VPA | `isVerified` false | Func | P1 | BR-53c |
| FM-BANK-037 | Delete UPI blocked by unsettled payout | active payout | Delete | 409 with message | Neg | P1 | BR-53e |
| FM-BANK-038 | Bank Payment summary | wallet + destination | Open BankPayment | Balance and destination summary match APIs; masked number | Func | P2 | BankPaymentScreen |
| FM-BANK-039 | Tamil catalogue gaps | locale ta | Open bank/UPI screens | NOTE: `farmer.payment.bank.*`, `.upi.*`, `.summary.*`, `.status.*` keys partly missing in Tamil; some Alert titles ('Account Updated') are English literals | i18n | P2 | catalogue diff |

---

## 20. SUP - Support

Source: `screens/profile/AboutSupportScreen.tsx`, `api/supportTickets.ts`, `tests/support_feedback.test.tsx`. Endpoint: `POST /farmers/me/support-tickets` (categories ACCOUNT, PAYMENTS, LISTINGS, APP_PROBLEM, OTHER; subject 1-250; description 1-2000; priority must not be sent).
Rule: BR-60 (scoped lifecycle, strict body, ticket starts OPEN/NORMAL, farmer view hides staff identity).

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-SUP-001 | Submit feedback creates a real ticket | F-OK | Select rating; enter text; Submit | EXPECTED per BR-60 and `support_feedback.test.tsx`: `POST /farmers/me/support-tickets`; thank-you only after 2xx. KNOWN DEFECT: current screen shows the thank-you alert locally and never calls `createSupportTicket`; this case must FAIL until fixed | Func | P0 | BR-60 |
| FM-SUP-002 | Failure must not show success | API 500 / OFFLINE | Submit | Server/network error shown; no thank-you; text retained | Off | P0 | support_feedback test |
| FM-SUP-003 | Empty feedback refused locally | - | Submit blank | No request | Neg | P1 | handleSubmitFeedback |
| FM-SUP-004 | Length boundaries | - | 1000, 1001, 1100 chars | Field has 1000 limit (input accepts +100 to show error); 1001 shows error; server max 2000 | Edge | P1 | FEEDBACK_MAX_LENGTH |
| FM-SUP-005 | Emoji / special characters | - | `Test 🌾 <b>x</b> "q"` | Stored and displayed as text | Edge | P2 | POST body |
| FM-SUP-006 | Double-tap Submit | - | Double-tap | One ticket | Edge | P1 | BR-60 |
| FM-SUP-007 | Ticket body strictness (API) | API | send `priority`, extra keys | 422 | Sec | P1 | BR-60f |
| FM-SUP-008 | Helpline and email links | device with dialer/mail | Tap call / email | `tel:18004251661` / `mailto:support@tohfa.org` opens; fallback alert if unavailable | Func | P2 | AboutSupportScreen |
| FM-SUP-009 | Ticket list/detail | - | Look for "My tickets" | NOT AVAILABLE: only `createSupportTicket` exists in the farmer client; no list/reply UI | Func | P2 | api/supportTickets.ts |
| FM-SUP-010 | Terms / privacy links | - | Tap | Currently shows placeholder alert text ("Opening ... document"); verify before release | Func | P2 | AboutSupportScreen:248 |
| FM-SUP-011 | Cross-farmer ticket (API) | F-OTHER id | GET | 404 | Sec | P0 | BR-60a |

---

## 21. PROF - Profile, personal details, documents, farm map

Source: `screens/profile/*`, `profileSections/*`, `api/farmer.ts`. Endpoints: `GET/PATCH /farmers/me`, `POST /farmers/me/email/otp`, `POST /farmers/me/email/verify`, `GET /farmers/me/documents`, `GET /farmers/me/rating`, `/farms/{id}`.
Rules: BR-33 (Aadhaar and mobile locked), BR-54 (documents own-data, masked Aadhaar, signed URLs), BR-259 (profile photo private, EXIF-stripped), BR-06 (farm rating), BR-36, BR-32 (email OTP lockout reuse).
Limits: full name 2-120 charset; DOB format `D Mon YYYY`, not future; experience integer 0-90; farm name <= 120; address <= 300; alt mobile Indian number and different from primary; email <= 254 valid; gender MALE/M/FEMALE/F/OTHER/O; acres > 0 <= 100000; zones <= 1000.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-PROF-001 | Profile header and cards | F-OK | Open Profile | Name, initials/photo, farm, certifications, audits, rating, soil cards from real data | Func | P1 | ProfileScreen |
| FM-PROF-002 | Aadhaar and mobile locked | F-OK | Open Personal Details | Both show lock badge, not editable; masked Aadhaar (never full number) | Sec | P0 | BR-33 |
| FM-PROF-003 | Locked fields via API | F-OK token | PATCH `{mobile}` / `{aadhaar}` | 403 FIELD_LOCKED; other fields in same request not applied | Sec | P0 | BR-33a |
| FM-PROF-004 | Edit name | F-OK | Change name; Save | PATCH 200; header updates | Func | P1 | PersonalDetailsScreen |
| FM-PROF-005 | Name validation | edit | blank, 1 char, 121, digits, emoji | rejected; Tamil ok | Edge | P1 | PERSONAL_RULES |
| FM-PROF-006 | DOB parsing | edit | `5 Mar 1980`, `05/03/1980`, `31 Feb 2000`, future date, `5 mar 1980` | `D Mon YYYY` (case-insensitive month) ok; others `invalidFormat` / `dateInFuture` | Edge | P1 | parseDobInput |
| FM-PROF-007 | Experience boundaries | edit | -1, 0, 90, 91, 2.5 | -1/91/decimal rejected | Edge | P2 | FARMING_EXPERIENCE_* |
| FM-PROF-008 | Alt mobile rules | edit | same as primary, 9 digits, `+91 98765 43210`, letters | same-as-primary rejected (`altMobileSameAsPrimary`); input filtered to digits/+/space/-, capped at 10/12/11 digits | Edge | P1 | limitAltMobileInput |
| FM-PROF-009 | Email add with OTP | F-OK | Enter email; request code; verify | `POST /farmers/me/email/otp` then `/verify`; email saved verified | Func | P1 | farmer.ts:474 |
| FM-PROF-010 | Email OTP wrong x3 / expired / resend | email challenge | wrong codes; wait | `emailCodeLocked` on OTP_LOCKED; expired -> new code; resend throttled | Sec | P0 | BR-32 |
| FM-PROF-011 | Email format | edit | `a@b`, `a@b.c`, 255 chars, spaces | invalid / too long rejected | Edge | P2 | EMAIL |
| FM-PROF-012 | Gender text | edit | `male`, `X` | male ok; X invalid | Edge | P2 | genderText |
| FM-PROF-013 | Edit farm sheet | F-OK | Change farm name 121 / acres 0 / acres 100001 / zones 1001 | rejected by rules | Edge | P1 | EditFarmSheet |
| FM-PROF-014 | Save double-tap / offline / back | edit | double-tap; OFFLINE; back with unsaved | one PATCH; error retained; unsaved edits discarded (record) | Off | P1 | useProfileEditForms |
| FM-PROF-015 | Profile photo from camera | camera permission | Take photo | Downscaled, signed as `PROFILE_PHOTO`, uploaded, `PATCH photoUploadId`; avatar updates | Func | P0 | BR-259 |
| FM-PROF-016 | Photo permission denied | denied | Camera | `permissionDenied` message; gallery still works | Edge | P1 | profilePhoto.ts |
| FM-PROF-017 | Photo type/size | gallery | jpeg/png/webp; GIF; 26 MiB | allowed types ok; GIF rejected locally; oversize rejected | Edge | P1 | normalizeProfilePhotoType |
| FM-PROF-018 | EXIF/GPS stripped | photo with GPS | Upload then fetch stored | No EXIF/GPS in stored image | Sec | P0 | BR-259.4, BR-16 |
| FM-PROF-019 | Photo private | any | Inspect URLs | Signed URL expires in 15 min; photo key never in API; no photo in any customer response | Sec | P0 | BR-259.5/6 |
| FM-PROF-020 | Remove photo | has photo | Remove | `photoUploadId: null`; initials avatar shown | Func | P2 | profilePhotoActions |
| FM-PROF-021 | Another user's upload id (API) | API | PATCH with other user's upload | 422 VALIDATION_FAILED | Sec | P0 | BR-259.2 |
| FM-PROF-022 | Documents view | docs uploaded | Open Documents | Masked Aadhaar; document opens via short-lived signed URL | Sec | P0 | BR-54 |
| FM-PROF-023 | Farm rating | rated farm | Open Ratings | 10 categories, tier, bars sum consistent; "not rated" when none | Func | P2 | BR-06 |
| FM-PROF-024 | Farm map / FMB sketch | farm with boundary | Open map | Saved boundary shown; fullscreen modal works; location permission denied still shows saved boundary | Edge | P1 | FarmMapPanel |
| FM-PROF-025 | Edit boundary / zones | farm | Draw, undo, clear, save | Polygon valid (>= 3 points); invalid rejected; point-in-ring checks | Edge | P1 | useZoneBoundaryEditor |
| FM-PROF-026 | Settings: notification categories | F-OK | Toggle a category | Persists; failure rolls back toggle with alert | Func | P1 | BR-52, SettingsScreen |
| FM-PROF-027 | Notifications list | notifications | Open; mark read | Only own notifications; mark-read persists | Func | P2 | BR-65 |
| FM-PROF-028 | Other farmer's profile (API) | F-OTHER id | access | No cross-farmer read | Sec | P0 | BR-36 |

---

## 22. I18N - English / Tamil

Source: `src/i18n/farmer.en.json` (4337 keys), `farmer.ta.json` (4059 keys), `runtime.ts`, `SettingsScreen.handleSwitchLanguage`. Measured catalogue diff: 278 keys missing in Tamil (livestock.detail 235, payment.summary 8, support.feedback 8, payment.bank 5, listing.create 4, listing.status 4, payment.status 3, payment.upi 2, removeItem 3, home 3, payment misc 3), 104 keys identical to English, 0 extra Tamil keys.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-I18N-001 | Switch language en -> ta | F-OK | Settings > Language > Tamil | Immediate UI switch; `PATCH /farmers/me {preferredLocale:'ta'}`; persists across restart | Func | P0 | handleSwitchLanguage |
| FM-I18N-002 | Switch failure rolls back | PATCH fails | Switch | Locale reverts to previous; alert `languageSaveFailedTitle` | Off | P1 | SettingsScreen:563 |
| FM-I18N-003 | Locale restored on login | preferredLocale=ta | Login on new device | Tamil applied after profile load | Func | P1 | SettingsScreen:436 |
| FM-I18N-004 | Pre-login screens in Tamil | fresh install | Switch on Welcome/Login | Auth screens localised | Func | P1 | auth_i18n_keys test |
| FM-I18N-005 | Missing Tamil keys fallback | locale ta | Visit screens in section 22 list | English fallback shown; never a raw key string like `farmer.livestock.detail.x` | Neg | P1 | catalogue diff |
| FM-I18N-006 | Hard-coded English literals | locale ta | Visit OTP error banners, Step 5 Review, Payout History, About & Support, bank Alert titles, asset-list alerts | Log each English literal as a CLAUDE.md 2.7 defect; none should crash | i18n | P2 | OtpScreen, Step5Review |
| FM-I18N-007 | Parameterised strings | locale ta | OTP `resendIn {seconds}`, certificate expiry `{days}/{date}`, `tooLong {max}` | Placeholders substituted, none leaked as `{max}` | i18n | P1 | t(key, params) |
| FM-I18N-008 | Overflow: buttons | locale ta | Login, OTP, Submit, listing CTAs | Tamil text (up to ~1.7x English length, e.g. `otp.resendIn` 27 -> 46 chars) wraps/ellipsizes; no clipped tap target | i18n | P1 | catalogue lengths |
| FM-I18N-009 | Overflow: tables/cards | locale ta | Wallet rows, listing cards, audit pills, calendar | No overlap; numbers and Rs symbol remain aligned | i18n | P2 | screens |
| FM-I18N-010 | Numerals and dates | locale ta | Check amounts, dates | Consistent format (Latin digits expected for Money); dates not mis-parsed on re-entry | i18n | P2 | formatMoneyAmount |
| FM-I18N-011 | Server error messages | locale ta | Trigger OTP_INVALID, PRICE_ABOVE_CEILING | Client strings (`error.<code>`, `listings.error.*`) localised; where server `detail` is shown it stays English (record) | i18n | P2 | errors.ta.json |
| FM-I18N-012 | Font rendering | low-end Android | Tamil text | Glyphs render (no tofu); line-height not clipped | i18n | P1 | farmer_font_provider test |
| FM-I18N-013 | Tamil input in forms | locale ta | Enter Tamil in name, address, notes, diary | Accepted/stored/displayed; length limits count characters not bytes | Edge | P1 | validators |

---

## 23. XCUT - Cross-cutting: offline, lifecycle, security, accessibility

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| FM-XCUT-001 | Airplane mode mid-request | any write | Toggle airplane during POST | `NetworkError` offline message; no partial UI success | Off | P0 | client.NetworkError |
| FM-XCUT-002 | Retry after offline for money-adjacent writes | listing create, worker payout | Retry with same body | Same Idempotency-Key reused; single effect | Off | P0 | BR-68, createIdempotencyKeyCache |
| FM-XCUT-003 | Slow network skeletons | SLOW | Open lists | Skeleton/loader then data; no flicker to empty state | Off | P2 | Skeleton |
| FM-XCUT-004 | 5 s default timeout | server 8 s | Any call | Timeout message with retry; late response ignored | Off | P1 | DEFAULT_TIMEOUT_MS |
| FM-XCUT-005 | Android hardware back | each wizard | Press back | Goes back one step; no exit with unsaved data silently; login/create-password rules per FM-AUTH-093 | Func | P1 | BackHandler usage |
| FM-XCUT-006 | Background/foreground | any form | Background 5 min, return | State intact; token refreshed silently | Off | P1 | refresh flow |
| FM-XCUT-007 | App kill during write | any write | Kill after tap | No duplicate on reopen; user sees server truth | Off | P1 | idempotency |
| FM-XCUT-008 | 403 vs empty on cross-scope reads | F-OTHER ids | Sample 10 endpoints | Reads return 404/empty, not 403 revealing existence | Sec | P0 | root CLAUDE.md 2.1 |
| FM-XCUT-009 | Farm anonymity | customer account | Browse catalog for farmer's listing | No farmerId, farm name, location, GPS, FMB, photo | Sec | P0 | BR-16 |
| FM-XCUT-010 | Image EXIF strip on every farmer upload type | GPS-tagged image | Upload as profile, diary, certificate image, soil report image, pest, group post | None of stored images keep EXIF | Sec | P0 | BR-16, BR-259 |
| FM-XCUT-011 | Logs contain no secrets | debug build | Perform login, bank add | No tokens, OTP, full account number, Aadhaar in logs (note `console.error` in LoginScreen catch prints the error object) | Sec | P1 | LoginScreen:387 |
| FM-XCUT-012 | Screenshot / task-switcher privacy | bank screen | Background app | Sensitive screens obscure per policy (record) | Sec | P2 | - |
| FM-XCUT-013 | Accessibility labels | TalkBack/VoiceOver | Traverse Login, OTP, Listings, Wallet | Buttons have labels and states (`accessibilityState.busy/disabled`); tap targets >= 44 | Func | P2 | accessibility.test.ts |
| FM-XCUT-014 | Font scale 200 % | OS large font | Main flows | No clipped primary actions | i18n | P2 | farmer_font_provider |
| FM-XCUT-015 | Device matrix | 3 devices | Smoke P0 cases | Pass on all | Func | P1 | device_matrix.test.ts |
| FM-XCUT-016 | Hard-coded colours/strings sweep | code | Grep for hex/English in components | Report violations of CLAUDE.md 2.7 (several known; see I18N-006) | Func | P2 | root CLAUDE.md 2.7 |

---

## 24. Grounding notes, gaps and defects found while writing

Items that could not be fully grounded, or that look wrong in code, so testers do not assume expected results that the product cannot deliver today.

1. Withdraw listing: `withdrawListing()` and `updateListing()` exist in `api/listings.ts` but no screen calls them (FM-LST-071). The "withdraw" button on the Counter Offer screen calls reject.
2. Counter-back limit: `canCounterBack()` is unused; the UI relies on the server `COUNTER_LIMIT_REACHED` (FM-LST-051). BR-11 wording is "up to 3 times"; `rules.md` BR-10 note says 4 rounds in total including the admin's.
3. Support: `AboutSupportScreen` does not call `createSupportTicket`, contradicting BR-60 and `tests/support_feedback.test.tsx` (FM-SUP-001). There is no ticket list/reply UI.
4. Payout history: every row is `Paid` because it is derived from `PAYOUT_DEBIT` ledger rows; Processing/Failed tabs are dead (FM-WAL-016). Payout statuses REQUESTED/APPROVED/PROCESSING are not visible to the farmer.
5. Add Money / Cash Top-Up are informational; no top-up endpoint is called from the farmer app, so BR-19 cap tests are API-side only.
6. Registration submit builds a new `Idempotency-Key` (`sub-<id>-<Date.now()>`) on each tap, so client-side retries are not key-idempotent (FM-REG-065).
7. Registration step 1 UI requires a 12-digit Aadhaar while `validation.ts` accepts 4 or 12 digits; BR-69 speaks of `aadhaarLast4`. Confirm intended behaviour before automating FM-REG-013.
8. Unknown-number behaviour at OTP send is intentionally 404 for the farmer entry (BR-142.6), which differs from the no-enumeration wording used for password login (FM-AUTH-007 vs FM-AUTH-031).
9. Listing photos are a placeholder in Create Listing; no upload path to test (FM-LST-023).
10. Tamil catalogue is incomplete (278 keys) and several screens contain English literals (FM-I18N-005/006).
11. `docs/rules.md` has duplicated BR IDs: BR-40 and BR-41 (diary vs soil/workforce), BR-142 (three headings: calendar, certificate document, first sign-in OTP), BR-150 (twice). This document cites the intended one by topic; automated tests should cite file+topic until the IDs are fixed.
12. Not verifiable from code and left as "record actual behaviour": quantity-above-original on counter-offer (FM-LST-047), same-as-current password on change (FM-AUTH-100), second-device session behaviour (FM-AUTH-123), diary photo count limit, crop date-ordering rules (FM-CROP-007), screenshot privacy (FM-XCUT-012).
13. Excluded as instructed: withdraw funds, application-pending gate, farmer orders, receiving/QC view.
14. No E2E framework (Detox/Maestro) exists in the repo; kill/permission/background cases need one or must stay manual.

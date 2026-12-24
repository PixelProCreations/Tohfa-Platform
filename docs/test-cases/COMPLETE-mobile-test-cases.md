# TOHFA Mobile App: Complete Test Cases

Generated 2026-12-21 from the four role files below. Written from code, docs/rules.md, docs/rbac.json and docs/openapi.yaml. **None of these cases has been executed.**

| Part | File | Cases |
|---|---|---|
| 1. Farmer | mobile-farmer.md | 562 |
| 2. Customer: browse, cart | mobile-customer-browse.md | 267 |
| 3. Customer: orders, wallet, support | mobile-customer-orders.md | 416 |
| 4. Admin roles | mobile-admin.md | 308 |


---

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


---

# Customer mobile: test cases for sign-in, onboarding, browse, product, address and cart

Scope: completed CUSTOMER modules in `apps/mobile/src/roles/customer` (screens, components, api).
Basis: real screens/api code, `docs/rules.md` (BR IDs verified by grep), `docs/openapi.yaml`, error codes in
`packages/shared-types/src/errors.ts` and `apps/mobile/src/shell/errors/describeError.ts`.

Conventions
- Type: F = functional, N = negative, E = edge, S = security, I = i18n, O = offline.
- Priority: P0 = release blocker, P1 = important, P2 = nice to have.
- "EN/TA" means run in English and Tamil. Tamil strings are 30-60 percent longer; check wrap, no clipping, no overlap with icons.
- Error text always comes from `mapProblem()` (i18n catalogue), never raw `detail`.
- Cases marked **[GAP]** describe behaviour the code or spec does not clearly define; see "Ungrounded items" at the end.

Module index: AUTH (passwordless login/OTP), ONB (onboarding), CAT (browse, categories), SRCH (search), WISH (wishlist),
PDP (product detail), REV (reviews), ADDR (address and serviceability), CART (cart), ANON (cross-cutting BR-16 sweep).

---

## 1. AUTH: passwordless login and OTP (BR-153, BR-32)

Screens: `CustomerLoginScreen`, `CustomerOtpScreen`. API: `POST /auth/customer/otp/send`, `POST /auth/customer/otp/verify`
(`api/auth.ts`, `shell/auth/api.ts`). Mobile is normalised to `+91XXXXXXXXXX` (`^[6-9][0-9]{9}$`). OTP is 6 digits.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | BR / endpoint |
|---|---|---|---|---|---|---|---|
| CU-AUTH-001 | Registered customer signs in | Customer account exists, profile complete | Enter valid 10-digit mobile, tick agree, tap Continue, enter correct OTP | OTP screen opens with challenge; verify succeeds; verified modal; Continue lands on CustomerMain; tokens saved to secure store; query cache cleared | F | P0 | BR-153b; POST /auth/customer/otp/send, /verify |
| CU-AUTH-002 | Unknown number auto-registers | Number has no account | Complete send + verify | Response `isNewUser:true`; app routes to `CustomerProfileName` (onboarding), not CustomerMain | F | P0 | BR-153a, BR-190 |
| CU-AUTH-003 | Continue disabled until mobile valid and terms agreed | Login screen | Type 9 digits; type 10 digits starting with 5; tick/untick agree | Button disabled for <10 digits, for invalid-prefix number (hint `mobileHint` shown at 10 digits), and when agree unticked; enabled only when valid and agreed | N | P0 | BR-153 (client mirror of `^\+91[6-9][0-9]{9}$`) |
| CU-AUTH-004 | Mobile input normalisation | Login screen | Paste `+91 98765 43210`, `09876543210`, `919876543210`, text with letters | Digits only, `maxLength=10` after stripping; request body mobile is `+919876543210` | E | P1 | `toE164IndianMobile` |
| CU-AUTH-005 | Double-tap Continue sends one OTP | Valid form | Double/triple-tap Continue quickly | Exactly one POST /auth/customer/otp/send (inFlight guard); button shows busy | E | P0 | BR-32 (SMS cost) |
| CU-AUTH-006 | Resend before 60 s is blocked in UI | OTP screen just opened | Observe resend control | Timer shown from server `resendAvailableAt` (`customer-otp-timer`); resend link not tappable until it reaches zero | F | P0 | BR-32b, BR-153e |
| CU-AUTH-007 | Resend throttle from server (429) | Force resend inside 60 s (e.g. clock skew or API call) | Tap resend | 429 `OTP_RESEND_TOO_SOON`; message with seconds from `Retry-After`; countdown restarts from `retryAfterSeconds`; no new challenge | N | P0 | BR-32b, BR-153e; `OTP_RESEND_TOO_SOON` |
| CU-AUTH-008 | Resend after 60 s issues new challenge | Wait for timer to hit 0 | Tap resend | New challengeId/expiresAt/resendAvailableAt replace old; pin cleared; timer restarts; old challenge no longer verifiable | F | P0 | BR-32b |
| CU-AUTH-009 | Resend tapped twice | Timer at 0 | Tap resend twice fast | One send (resending guard; control disabled, label "Sending") | E | P1 | BR-32 |
| CU-AUTH-010 | Wrong OTP | Valid challenge | Enter wrong 6 digits, Verify | 401 `OTP_INVALID`; inline error; pin cleared; focus returns to first box; user may retry | N | P0 | BR-32, BR-153d |
| CU-AUTH-011 | Third wrong OTP locks | Challenge fresh | Enter 3 wrong codes | 3rd failure 429 `OTP_LOCKED`; `locked` state; inputs stop refocusing; CTA becomes "Request new code" | N | P0 | BR-32a, BR-153d |
| CU-AUTH-012 | Correct OTP after lockout still refused | Challenge locked (CU-AUTH-011) | Enter the correct code | Still `OTP_LOCKED`; no session; only a new send recovers | S | P0 | BR-153d, BR-32a |
| CU-AUTH-013 | Lock recovery via new challenge | Locked | Tap request new code (after resend window) then enter correct code | Sign-in succeeds; `locked` and error cleared | F | P1 | BR-32 |
| CU-AUTH-014 | Expired OTP | Wait beyond `expiresAt`, enter correct code | Verify | `OTP_EXPIRED` (action `resend_otp`) or 400 `OTP_INVALID`; UI sets needsResend, clears pin, offers "Request new code"; no sign-in | N | P0 | BR-153h; `OTP_EXPIRED`. TTL value is **[GAP]** |
| CU-AUTH-015 | OTP reuse (replay) | Sign in once, keep challengeId | Replay verify with same challengeId+code (proxy) | 400 `OTP_INVALID`; one account, one session | S | P0 | BR-153f |
| CU-AUTH-016 | Challenge for another mobile refused | Challenge issued for number A | Verify using number B (proxy) | 400 `OTP_INVALID`; UI treats as dead challenge | S | P1 | BR-153h |
| CU-AUTH-017 | Send response never reveals account existence | Registered, unregistered and farmer-only numbers | Send OTP for each | Same UI flow and same response key set for all; no "no account" message on customer entry | S | P0 | BR-153g |
| CU-AUTH-018 | Farmer/staff-only number refused at verify | Number belongs to FARMER-only or admin account | Complete verify | 403 `FORBIDDEN`; screen shows `customer.auth.otp.notCustomerAccount` (generic, names no role); no tokens saved | S | P0 | BR-153c |
| CU-AUTH-019 | Farmer+Customer account signs in as customer | Account holds FARMER and CUSTOMER | Sign in from customer entry | Token roles exactly `[CUSTOMER]`, no farmerId; entry role remembered as CUSTOMER; cold start reopens customer side | S | P1 | BR-153c, BR-135, BR-262 |
| CU-AUTH-020 | Disabled customer | Customer status DISABLED | Complete verify | 403; error message shown; no session | N | P1 | BR-153i |
| CU-AUTH-021 | OTP boxes: paste and autofill | OTP screen | Paste `123456`; paste `12 34-56`; SMS autofill | All six boxes fill, non-digits stripped, extra digits truncated to 6; Verify enabled | F | P1 | BR-32 (6 digits) |
| CU-AUTH-022 | Verify disabled for partial or non-numeric code | OTP screen | Enter 5 digits; enter letters | Verify disabled; letters rejected | N | P1 | `isValidCustomerOtp` |
| CU-AUTH-023 | Double-tap Verify | Correct code entered | Double-tap Verify | One POST /verify; no second request (would be 400 replay) | E | P0 | BR-153f |
| CU-AUTH-024 | Edit number | OTP screen | Tap Edit | Returns to login with number retained; old challenge abandoned; new send respects server throttle | F | P2 | BR-32 |
| CU-AUTH-025 | Offline at send | Airplane mode | Tap Continue | Error `error.NETWORK_OFFLINE` with Try again; no navigation; Try again works once online | O | P0 | describeError NETWORK |
| CU-AUTH-026 | Offline at verify keeps digits | Airplane mode after entering code | Tap Verify | Retry state (`canRetry`); digits kept; Try again resubmits same code; after reconnect single success | O | P0 | `action: retry` |
| CU-AUTH-027 | Server 5xx / SMS failure | Mock 502 on send | Tap Continue | `OTP_SMS_DELIVERY_FAILED` / `OTP_PROVIDER_UNAVAILABLE`: retry message and Try again; `OTP_PROVIDER_RATE_LIMITED`: wait countdown | N | P1 | describeError |
| CU-AUTH-028 | Rate limit on send (429 RATE_LIMITED) | Exceed per-IP/number rate limit | Send repeatedly | Message with seconds; wait action; button re-enabled after countdown | N | P1 | `RATE_LIMITED` |
| CU-AUTH-029 | Token saved and used | Successful verify | Open any authed screen | Authorization header present; secure store holds access+refresh; previous account's cache not shown | S | P0 | BR-153; session_cache_isolation |
| CU-AUTH-030 | Access token expiry refreshes silently | Valid session, access token expired | Open catalog/cart | 401 triggers single `POST /auth/refresh`; original request retried; user not signed out; several parallel 401s share one refresh | S | P0 | client refresh-on-401; BR-262 (role kept across refresh) |
| CU-AUTH-031 | Refresh token expired or revoked | Refresh token invalid | Trigger any authed call | `UNAUTHENTICATED` mapped to `error.SESSION_EXPIRED`, action `sign_in`; tokens cleared; login screen shown; no loop | S | P0 | describeError |
| CU-AUTH-032 | OTP failure never triggers refresh/sign-out | Signed-out user | Wrong OTP (401) | 401 on `/auth/customer/otp/*` is credential error, not session expiry; no refresh call | S | P1 | client no-refresh path list |
| CU-AUTH-033 | Logout clears local state | Signed in | Account, Log out | Tokens removed, cache cleared, login screen; back button cannot return to authed screens | S | P1 | BR-153 |
| CU-AUTH-034 | Account switch isolation | Sign in as A, sign out, sign in as B | Browse cart, wishlist, addresses | B never sees A's cart, wishlist, addresses or search history | S | P0 | session_cache_isolation test |
| CU-AUTH-035 | Tamil layout, login and OTP | Locale TA | Open login, OTP, error and verified states | No text clipping on title, hint, timer, resend link, error banner; six OTP boxes fit small width (320 dp) | I | P1 | i18n |
| CU-AUTH-036 | preferredLocale sent on verify | Switch locale to TA | Verify | Body carries `preferredLocale:'ta'` | I | P2 | BR-153 verify body |
| CU-AUTH-037 | Verified modal then Continue | Successful verify | Observe | Verified title/body shown; Continue routes per `resolveCustomerRouteAfterLogin`; hardware back does not return to OTP boxes | F | P2 | BR-190 |
| CU-AUTH-038 | Terms/privacy links | Login screen | Tap terms and privacy | Legal screens open and return without losing typed number | F | P2 | customer_legal_screens |

---

## 2. ONB: onboarding after first sign-in (BR-190)

Screens: `CustomerProfileNameScreen`, `CustomerProfileAgeGenderScreen`, `CustomerProfileHarvestPreferencesScreen`,
`CustomerLoadingMarketScreen`, `CustomerPermissionsScreen`. API: `PATCH /customers/me`, `GET /customers/me`, `GET /auth/me`.
Routing rule: `needsCustomerOnboarding` = `isNewUser === true || profileComplete === false`; absent signals do NOT trap a returning user.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | BR / endpoint |
|---|---|---|---|---|---|---|---|
| CU-ONB-001 | New user routed to onboarding | Brand-new number | Finish OTP | Lands on name screen with 3-segment progress and Skip | F | P0 | BR-153a, BR-190 |
| CU-ONB-002 | Returning user with `profileComplete:false` routed to onboarding | Existing account, name is placeholder `TOHFA Customer`, no age/gender/preferences | Sign in | Onboarding opens (not CustomerMain) | F | P0 | BR-190 |
| CU-ONB-003 | Returning complete user skips onboarding | `profileComplete:true` | Sign in | CustomerMain directly | F | P0 | BR-190 |
| CU-ONB-004 | Older server omits `profileComplete` | Verify response without the key, isNewUser false | Sign in | Goes to CustomerMain; never trapped in onboarding | E | P1 | BR-190 note in `customerOnboarding.ts` |
| CU-ONB-005 | Session restore routes by `profileComplete` | Kill app mid-onboarding, relaunch | Cold start | `/auth/me` returns `profileComplete:false` + `missingFields`; app resumes at onboarding | F | P1 | BR-205, BR-190 |
| CU-ONB-006 | Name saved | Name screen | Enter "Anitha R", Continue | PATCH `{fullName:'Anitha R'}` (trimmed); navigates to age/gender | F | P0 | BR-190 |
| CU-ONB-007 | Placeholder name not prefilled | Account named `TOHFA Customer` | Open name screen | Field empty (placeholder never shown as real name) | E | P1 | BR-190 |
| CU-ONB-008 | Existing real name prefilled | Real name saved | Open name screen | Field prefilled, editable | F | P2 | BR-190 |
| CU-ONB-009 | Blank / whitespace name | Name screen | Enter spaces only | Continue disabled; nothing sent | N | P0 | BR-190 |
| CU-ONB-010 | Name longer than 120 chars | Name screen | Paste 121 chars | Input capped at 120 or error `customer.account.setup.name.tooLong`; no request sent when over limit | N | P1 | `maxLength=120` |
| CU-ONB-011 | Name server validation error | Mock 422 `VALIDATION_FAILED` with `errors[fullName]` | Continue | Field error shown from `fieldErrors.fullName`; stays on screen | N | P1 | `VALIDATION_FAILED` |
| CU-ONB-012 | Double-tap Continue on name | Valid name | Double-tap | One PATCH (saving guard) | E | P1 | idempotent profile write |
| CU-ONB-013 | Skip works offline | Airplane mode | Tap Skip on name screen | Navigates to loading-market with no network call | O | P1 | skip sends nothing |
| CU-ONB-014 | Skip leaves profile incomplete | Skip all steps | Relaunch app | `profileComplete:false` still; onboarding is offered again on next sign-in per BR-190 (behaviour of repeat prompt) **[GAP]** | E | P1 | BR-190 |
| CU-ONB-015 | Age bounds 13..120 | Age screen | Enter 12, 13, 120, 121, `abc`, empty | 12 and 121 show age error and block; 13 and 120 accepted; empty valid (no age sent); non-digits stripped | N | P0 | `validateAge`; openapi age 13..120 |
| CU-ONB-016 | Age error text is localised | Locale TA, enter 5 | Continue | Error shown in Tamil. Code returns hard-coded English "Age must be between 13 and 120." in `validateAge` **[GAP, likely fail]** | I | P1 | CLAUDE.md 2.7 |
| CU-ONB-017 | Gender options incl. prefer-not-to-say | Age screen | Choose each of male, female, unspecified | Selection highlights; payload gender matches; unspecified maps to PREFER_NOT_TO_SAY | F | P1 | BR-190 |
| CU-ONB-018 | Age/gender 3-digit cap | Age screen | Type 4 digits | Field limited to 3 | E | P2 | `maxLength=3` |
| CU-ONB-019 | Harvest preferences saved as prefixed slugs | Preferences screen | Select eating styles and care items, continue | PATCH `harvestPreferences` array of `eat:<slug>` / `care:<slug>`, max 20 items, each 1..50 chars; no display labels sent | F | P1 | BR-190; `profile.ts` |
| CU-ONB-020 | More than 20 preferences impossible | Preferences screen | Try to select beyond limit | Selection capped or blocked with message; no request over 20 items | N | P2 | openapi harvestPreferences |
| CU-ONB-021 | Any one onboarding field satisfies completeness | Fill only gender, skip age/preferences | Finish | `profileComplete:true` once name real + any one of age/gender/harvestPreferences set | F | P0 | BR-190 |
| CU-ONB-022 | Name set but no onboarding field | Real name, nothing else | `GET /customers/me` | `profileComplete:false`, `missingFields` = age, gender, harvestPreferences | F | P1 | BR-190 |
| CU-ONB-023 | Network failure mid-onboarding keeps entered values | Offline on Continue of age screen | Continue | Error with retry; values kept; no navigation | O | P1 | describeError |
| CU-ONB-024 | Permissions screen denial is graceful | Deny location/notification permission | Proceed | App continues; address entry falls back to manual (see ADDR) | F | P1 | CustomerPermissionsScreen |
| CU-ONB-025 | Back navigation inside onboarding | Any step | Press back | Previous step with entered values retained; cannot return to OTP screen | E | P2 | route flow |
| CU-ONB-026 | Tamil layout, onboarding | Locale TA | Open all onboarding screens | Titles, chips (eating style / what matters), Skip and Continue do not clip or overflow; progress bar intact | I | P1 | i18n |

---

## 3. CAT: catalog browse, home, categories, product grid (BR-16, BR-181, BR-202, BR-261, BR-283)

Screens: `HomeScreen`, `CategoriesScreen`, `ProductGridScreen`, `ProductCard`. API: `GET /catalog/home`, `/catalog/categories`,
`/catalog/products` (cursor paged; the server query is `.strict()`: only `cursor, limit, categoryId, grade, warehouseId, sort`).

| ID | Title | Preconditions | Steps | Expected | Type | Pri | BR / endpoint |
|---|---|---|---|---|---|---|---|
| CU-CAT-001 | Home renders sections | Signed in, stock exists | Open Home | Hero banner, curated rails, "fresh finds", "for you" render from `/catalog/home`; skeleton during load | F | P0 | GET /catalog/home |
| CU-CAT-002 | Home empty state | No sellable crops | Open Home | `customer.home.empty` with refresh action; no crash | E | P1 | GET /catalog/home |
| CU-CAT-003 | Home load error and refresh | Mock 500 | Open Home, tap refresh | `customer.home.loadError`; refresh refetches; recovers | N | P1 | `INTERNAL` -> retry |
| CU-CAT-004 | Home offline | Airplane mode with cached home | Open Home / pull to refresh | Cached content or offline error with retry; no blank white screen | O | P1 | describeError NETWORK |
| CU-CAT-005 | Categories list | Categories exist | Open Categories | One row per category with name and `productCount` (`catalog.categories.count`); tap opens grid filtered by `categoryId` | F | P0 | GET /catalog/categories |
| CU-CAT-006 | Categories empty / error | Zero categories; then mock 500 | Open Categories | `catalog.categories.empty`; error state shows load error and Retry | E | P1 | GET /catalog/categories |
| CU-CAT-007 | Grid pagination | More than one page of products | Scroll to end repeatedly | Next page fetched with opaque `cursor`; no duplicate cards (key = productId+grade); stops when no `nextCursor`; footer spinner only while fetching | F | P0 | cursor paging |
| CU-CAT-008 | Pagination guard against double fetch | Fast scrolling at end | Trigger onEndReached repeatedly | One in-flight fetchNextPage at a time | E | P1 | `isFetchingNextPage` guard |
| CU-CAT-009 | Pagination failure mid-list | Page 2 returns 500 | Scroll to end | Existing items stay; error/retry for next page; no loss of earlier pages | N | P1 | cursor paging |
| CU-CAT-010 | Grade filter chips | Grid open | Tap GRADE_1, tap again, tap GRADE_2 | Request carries `grade` only for the active chip; second tap clears filter; list resets to page 1 | F | P1 | `grade` param |
| CU-CAT-011 | Sort options | Grid open | Choose PRICE_ASC, PRICE_DESC, NAME_ASC, NEWEST; entry via "just arrived" | Order matches; `just_arrived` heading `catalog.grid.justArrived`; only allowed sort values sent | F | P1 | `sort` param |
| CU-CAT-012 | Grid zero results | Category with no sellable crops / filter combo empty | Apply filters | `catalog.grid.empty` EmptyState; clearing filter restores list | E | P0 | GET /catalog/products |
| CU-CAT-013 | Only allow-listed query keys sent | Inspect traffic | Browse with all filters | No unknown params; server not returning 422 for the grid | S | P1 | strict query schema |
| CU-CAT-014 | Coming soon card | Crop active but no sellable stock (`availability:RESTOCKING_SOON`, grade/price null) | View grid and home | Greyed tile, neutral pill `catalog.card.restockingSoon`, dimmed photo, NO price shown, quick-add hidden/disabled; listed after in-stock items | F | P0 | BR-261 |
| CU-CAT-015 | Coming-tomorrow card | Product `comingTomorrow:true` | View grid | Green highlight card with `catalog.card.comingTomorrow` badge; not purchasable if unsalable | F | P1 | BR-181 / `productCardVisual` |
| CU-CAT-016 | Unsalable / coming-soon flags grey the card | `isUnsalable` or `isComingSoon` true | View card | Greyed, price shown, add disabled | F | P1 | `isPurchasable` |
| CU-CAT-017 | Unpriced crop is not listed | Crop+grade with no retail price and no fair-price ceiling | Browse grid, home, search | Crop absent from list and search; direct link returns 404 NOT_FOUND (detail error state) | S | P0 | BR-283 |
| CU-CAT-018 | Price shown is server price, no invented price | Crop with only fair-price ceiling | View card | Price = ceiling; never a hard-coded fallback such as 50.00 | F | P1 | BR-283 |
| CU-CAT-019 | Price/discount display | Product with `compareAtPrice` and `discountPercent` | View card | MRP struck through, discount badge matches `discountPercent`; money formatted as rupees from paise string (no float math) | F | P1 | CLAUDE.md 2.2 |
| CU-CAT-020 | Image failure fallback | Photo URL 404 / signed URL expired | View card | Placeholder image; layout stable | E | P2 | BR-263 |
| CU-CAT-021 | Quick add from card | In-stock product | Tap "+" on card | One POST /cart/items with `qtyKg` = `quickAddQty`; cart badge increments; notice on failure | F | P0 | POST /cart/items |
| CU-CAT-022 | Quick add double-tap | In-stock product | Double-tap "+" | One request only (pendingKey guard); quantity increases once | E | P0 | BR-22 (reservation) |
| CU-CAT-023 | Quick add out of stock (409) | Stock sold out since list loaded | Tap "+" | 409 `STOCK_UNAVAILABLE` or `INSUFFICIENT_ALLOCATION`: notice banner, list refreshed, no phantom cart line | N | P0 | BR-12, BR-100; `STOCK_UNAVAILABLE` |
| CU-CAT-024 | Quick add blocked key | Item already being added or blocked | Tap "+" again | Blocked while `blockedKeys` contains key; re-enabled after settle | E | P2 | `useCatalogAddToCart` |
| CU-CAT-025 | Anonymity: grid/home payload and UI | Capture `/catalog/home`, `/catalog/categories`, `/catalog/products` | Inspect JSON recursively and every card | No key from {farmerId, farmId, farmerName, farmName, village, lat, lng, gps, fmb, plot, batch}; `originRegion` generic (e.g. Nilgiris) only; images EXIF-stripped | S | P0 | BR-16a, BR-181 |
| CU-CAT-026 | Guessing ids does not leak | Use internal listing/batch id in `/catalog/products/{id}` | Call as customer | 404 NOT_FOUND, no farmer_id in body | S | P0 | BR-16c |
| CU-CAT-027 | Warehouse scoping | Different nearest warehouse | Change address / market | `warehouseId` passed on home/list; products reflect that warehouse; no crash when warehouse has no stock | E | P2 | `warehouseId` param |
| CU-CAT-028 | Tamil layout, cards | Locale TA | Open grid, categories, home | Long Tamil crop names, grade labels, "Restocking soon" pill, filter chips wrap/ellipsize without overlapping price or heart icon; two-column cards keep height | I | P1 | i18n |
| CU-CAT-029 | Pull-to-refresh | Grid or home | Pull down | Refetch from page 1; scroll position resets; no duplicate rows | F | P2 | cursor paging |
| CU-CAT-030 | Back navigation preserves filters | Grid with filters, open detail, back | Press back | Filters and approximate scroll position retained | E | P2 | UX |

---

## 4. SRCH: search (BR-16, BR-261)

Screen: `SearchScreen`. API: `GET /catalog/search?q&cursor&limit`, `/catalog/search/suggestions?q&limit`,
`GET|POST|DELETE /catalog/search/recent`, `GET /catalog/search/trending`. Query trimmed and capped at 80 chars; suggestions debounced 250 ms.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | BR / endpoint |
|---|---|---|---|---|---|---|---|
| CU-SRCH-001 | Discovery view on empty query | Signed in with history | Open Search | Categories, Recent searches, Trending queries and trending products shown | F | P1 | recent, trending endpoints |
| CU-SRCH-002 | Typing shows debounced suggestions | Search open | Type "tom" quickly | Only one suggestions request after 250 ms pause; PRODUCT row opens detail, CATEGORY row opens grid; stale responses never overwrite newer | F | P0 | GET /catalog/search/suggestions |
| CU-SRCH-003 | Submit search | Query "tomato" | Tap submit/IME search | Results list from `/catalog/search`; query recorded to recent (POST /catalog/search/recent) | F | P0 | GET /catalog/search |
| CU-SRCH-004 | Zero results | Query "zzzzqq" | Submit | `customer.search.noMatch` with the query; trending products offered ("try trending") when available; no crash | E | P0 | GET /catalog/search |
| CU-SRCH-005 | Empty / whitespace query | Search open | Submit empty and "   " | No request; discovery view stays; nothing recorded in recent | N | P0 | `normalizeSearchQuery` |
| CU-SRCH-006 | Over-length query | Search open | Paste 200 chars | Truncated to 80; request q length <= 80; no 422 | E | P1 | `SEARCH_MAX_LENGTH` |
| CU-SRCH-007 | Special characters | Search open | Search `% _ \ ' " <script> 😀 தக்காளி` | Safe encoding; no crash; Tamil query works; results or empty state | S | P1 | injection safety |
| CU-SRCH-008 | Search pagination | Query with >20 hits | Tap "Show more" / scroll | Next cursor page appended; label `customer.common.loading` while fetching; no duplicates; ends when no cursor | F | P0 | cursor paging |
| CU-SRCH-009 | Search error and retry | Mock 500 | Submit | `customer.search.error` + `tapRetry`; tap refetches | N | P1 | `INTERNAL` |
| CU-SRCH-010 | Search offline | Airplane mode | Submit | Offline error with retry; recent search not duplicated on retry | O | P1 | NETWORK |
| CU-SRCH-011 | Recent search remove one | Recent list has entries | Tap remove on one | DELETE `/catalog/search/recent?q=...`; only that row disappears | F | P2 | DELETE recent |
| CU-SRCH-012 | Recent search clear all | Recent list | Tap Clear all | DELETE without `q`; list hidden | F | P2 | DELETE recent |
| CU-SRCH-013 | Recent searches are per customer | Sign in as A, search, sign out, sign in as B | Open Search | B sees none of A's history | S | P0 | BR-36 (own data); session isolation |
| CU-SRCH-014 | Search by farm or farmer name finds nothing | Seed a farmer/farm name | Search the farm name, village name | No result and no suggestion reveals farm identity; suggestions payload has only type/id/name of PRODUCT/CATEGORY | S | P0 | BR-16 |
| CU-SRCH-015 | Search payload anonymity | Capture search, suggestions, trending | Inspect JSON | No farmer/farm/GPS keys; trending `queries[]` carries only query + searcher count (no customer ids) | S | P0 | BR-16a |
| CU-SRCH-016 | Coming-soon crops in search | Crop with no stock | Search its name | Appears greyed with `RESTOCKING_SOON` pill, no price, no add button; unpriced crops absent | F | P1 | BR-261, BR-283 |
| CU-SRCH-017 | Rapid typing cancels in-flight | Slow network | Type, delete, retype fast | Previous request aborted (AbortSignal); UI shows latest only | E | P1 | api signal |
| CU-SRCH-018 | Clear (x) button | Query typed | Tap clear | Input cleared, back to discovery, focus kept | F | P2 | `customer.search.clearA11y` |
| CU-SRCH-019 | Trending query tap | Trending present | Tap a trending query | Submits that query and shows results | F | P2 | GET /catalog/search/trending |
| CU-SRCH-020 | Record-recent failure is silent | POST recent fails | Submit a search | Results still show; no blocking error | N | P2 | `useRecordRecentSearch` |
| CU-SRCH-021 | Tamil layout, search | Locale TA | Open Search; empty-result state with long query | Placeholder, section titles, no-match sentence wrap; Tamil query echoed without clipping | I | P1 | i18n |
| CU-SRCH-022 | Token expiry during search | Expired access token | Type and submit | Silent refresh then results; if refresh fails, session-expired -> login | S | P1 | refresh-on-401 |

---

## 5. WISH: wishlist

Screen: `WishlistScreen`, heart toggles on card and detail. API: `GET /wishlist` (<=100, newest first), `POST /wishlist {productId, grade}`
(201 added / 200 already there), `DELETE /wishlist/{productId}?grade=` (204, idempotent). Rows are crop+grade. Mutations are optimistic with rollback.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | BR / endpoint |
|---|---|---|---|---|---|---|---|
| CU-WISH-001 | Add from card | Product not in wishlist | Tap heart | Heart fills immediately; POST /wishlist; item appears first in Wishlist | F | P0 | POST /wishlist |
| CU-WISH-002 | Remove from card | Item in wishlist | Tap heart | Heart empties at once; DELETE; item gone from Wishlist | F | P0 | DELETE /wishlist/{id}?grade |
| CU-WISH-003 | Add already-present item | Item already saved (other device) | Tap heart | 200 (not 201); no duplicate row; state consistent after refetch | E | P1 | POST /wishlist 200 |
| CU-WISH-004 | Remove twice is idempotent | Item already deleted elsewhere | Tap remove | 204; no error banner; list consistent | E | P1 | DELETE idempotent |
| CU-WISH-005 | Optimistic rollback on failure | Mock 500 on POST | Tap heart | Heart reverts, error surfaced, list equals server state after invalidate | N | P0 | `useToggleWishlist` onError |
| CU-WISH-006 | Grade-specific hearts | Product with GRADE_1 and GRADE_2 | Heart GRADE_1 only | Only GRADE_1 saved; selecting GRADE_2 on detail shows empty heart | F | P1 | grade key |
| CU-WISH-007 | Double-tap heart | Product not saved | Double-tap quickly | Ends in single consistent state (saved or unsaved), at most one POST per toggle, no duplicate row | E | P1 | optimistic toggle |
| CU-WISH-008 | Empty state | No saved items | Open Wishlist | `customer.wishlist.empty` + body, EmptyState | E | P0 | GET /wishlist |
| CU-WISH-009 | Load error state | Mock 500 | Open Wishlist | `wishlist-error` message with retry | N | P1 | GET /wishlist |
| CU-WISH-010 | Item no longer sellable | Saved crop delisted/unpriced (`product:null`, `available:false`) | Open Wishlist | Row greyed, remove-only, no add button, name still shown | F | P0 | BR-283, BR-261 |
| CU-WISH-011 | Move to cart via "+" | Sellable saved item | Tap "+" | POST /cart/items then item leaves wishlist; cart count +1; on 409 item stays and notice shown | F | P1 | POST /cart/items |
| CU-WISH-012 | Wishlist search filter | Several saved items | Type in wishlist search box | Client filter by name; no-match text `customer.wishlist.noMatch`; clear restores | F | P2 | UI |
| CU-WISH-013 | Cap of 100 items | 100 items saved | Add one more | Server response handled (error message, heart rolls back) **[GAP: error code for >100 not documented]** | E | P2 | `GET /wishlist` <=100 |
| CU-WISH-014 | Wishlist is per customer | A saves item, B signs in | Open Wishlist as B | B sees none of A's items; direct DELETE of A's row by B has no effect | S | P0 | BR-36 |
| CU-WISH-015 | Anonymity of wishlist payload | Capture `GET /wishlist` | Inspect JSON | Items contain only customer-safe Product fields; no farm keys | S | P0 | BR-16a |
| CU-WISH-016 | Offline toggle | Airplane mode | Tap heart | Optimistic flip then rollback with offline error; no stuck state | O | P1 | NETWORK |
| CU-WISH-017 | Hard-coded English fallback | Locale TA, catalogue key missing | Open Wishlist | All strings Tamil. `tr()` falls back to English literals for load error/empty text **[GAP: CLAUDE.md 2.7]** | I | P2 | CLAUDE.md 2.7 |
| CU-WISH-018 | Tamil layout, wishlist | Locale TA | Open Wishlist with long names | Names ellipsize; remove/add controls remain tappable | I | P2 | i18n |

---

## 6. PDP: product detail (BR-16, BR-202, BR-203, BR-261, BR-283, BR-22)

Screen: `ProductDetailScreen`. API: `GET /catalog/products/{id}` (top level = lowest sellable grade; `variants[]` = every grade with
`grade, pricePerKg, availableKg, compareAtPrice, discountPercent, flags{isComingSoon, comingTomorrow, isUnsalable}`), `POST /cart/items`,
wishlist endpoints. Quantity step 0.5 kg, min 0.5, max = selected variant `availableKg`; default qty 1.000.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | BR / endpoint |
|---|---|---|---|---|---|---|---|
| CU-PDP-001 | Detail renders | Sellable product | Open from card | Photos, name, rating (`ratingAverage`, `ratingCount`), price per kg, info rows (taste, shelf life, harvest season, origin region, farming type, pack), certification badges, available kg | F | P0 | BR-181, BR-202 |
| CU-PDP-002 | Grade selector from variants | Product with 3 variants | View chips; switch grade | One chip per sellable grade sorted by grade; price, available kg, discount and total update per variant; reviews list re-queries for that grade | F | P0 | BR-202 |
| CU-PDP-003 | Single grade hides selector | Product with 1 variant | View | No chip row (`variants.length>1` only) | E | P2 | BR-202 |
| CU-PDP-004 | Quantity stepper bounds | Variant available 3.000 kg | Press + until disabled, press - until disabled | Min 0.500 (minus disabled at min); max 3.000 (plus disabled); step 0.5; display via `formatKg` | E | P0 | `stepKg`, BR-100 |
| CU-PDP-005 | Quantity clamped on grade switch | Qty 2.5 on grade with 3 kg, switch to grade with 1 kg | Select other grade | Qty clamped to 1.000; never exceeds new `availableKg` | E | P0 | `clampKg` |
| CU-PDP-006 | Total price is integer-safe | Price 133.33 per kg | Qty 0.5, 1.5, 2.5 | Total computed via `multiplyMoney` (integer paise, rounding consistent with cart and checkout); no float artefacts like 66.66499 | E | P0 | CLAUDE.md 2.2 |
| CU-PDP-007 | Add to cart | In-stock grade | Tap Add to cart | POST /cart/items `{productId, grade, qtyKg}`; success message `customer.product.detail.added`; cart count updates | F | P0 | POST /cart/items; BR-22 |
| CU-PDP-008 | Add same item twice increments | Line exists at 1 kg | Add 1 kg again | Line becomes 2 kg (increment semantics), one line per product+grade | F | P1 | POST /cart/items |
| CU-PDP-009 | Add to cart double-tap | In-stock | Double-tap | busy state `add` blocks second call; exactly one POST | E | P0 | BR-22 |
| CU-PDP-010 | Buy now | In-stock | Tap Buy now | Adds then navigates to cart/checkout; if add fails, stays with message | F | P1 | POST /cart/items |
| CU-PDP-011 | Stock sold out between listing and tap | Another customer buys the last kg | Tap Add to cart | 409 `STOCK_UNAVAILABLE` message; refresh shows updated `availableKg` or unavailable state; no cart line | N | P0 | BR-12, BR-100 |
| CU-PDP-012 | Stock reduced below chosen qty | Page open with qty 3, stock now 1 | Tap Add | 409; after refetch qty clamps to new max | N | P0 | BR-100; `INSUFFICIENT_ALLOCATION` |
| CU-PDP-013 | Stock shows live after reopening | Item was added to cart and others reduced stock | Reopen detail | `availableKg` reflects shelf-capped pooled figure, never above shelf | E | P1 | BR-100, BR-203 |
| CU-PDP-014 | Product not found (404) | Delisted or unpriced crop id (deep link) | Open | `product-not-found` state with `customer.product.detail.gone`, no retry button | N | P0 | BR-283 (404 NOT_FOUND) |
| CU-PDP-015 | Add to cart returns 404 (PRICE_NOT_SET) | Price removed after page load | Tap Add | 404 `NOT_FOUND` (`meta.reason: PRICE_NOT_SET`); message shown; detail refetches and flips to not-found/removed | N | P0 | BR-283 |
| CU-PDP-016 | Restocking soon detail | `availability:RESTOCKING_SOON` | Open | `restockingSoonBody` shown, no price, qty stepper and Add/Buy hidden or disabled; cart API would refuse anyway | F | P0 | BR-261 |
| CU-PDP-017 | Unavailable variant | Variant `isUnsalable` or availableKg 0 | Select that grade | `customer.product.detail.unavailable`; actions disabled; other grades still selectable | F | P1 | BR-202 |
| CU-PDP-018 | Detail load error vs not found | Mock 500 | Open | `product-error` with Retry that refetches; distinct from not-found | N | P1 | `INTERNAL` |
| CU-PDP-019 | Detail offline | Airplane mode | Open uncached product | Offline error with Retry; no crash | O | P1 | NETWORK |
| CU-PDP-020 | Wishlist heart on detail | Grade selected | Tap heart | Toggles for that grade only; consistent with Wishlist screen | F | P1 | POST/DELETE /wishlist |
| CU-PDP-021 | Share | Detail open | Tap Share | OS share sheet with `shareMsg` (name) or `shareMsgOrigin` (name + generic origin region); dismiss is silent | F | P2 | BR-16 |
| CU-PDP-022 | Share text anonymity | Product has origin | Inspect shared text | Contains no farm, farmer, village or coordinates; no deep link exposing internal ids beyond product id | S | P0 | BR-16 |
| CU-PDP-023 | Detail payload anonymity | Capture `GET /catalog/products/{id}` | Inspect JSON recursively incl. `variants[]`, `photos`, `certificationBadges` | No farmer-identity denylist key anywhere; `originRegion` generic; photo URLs not carrying farm names in path | S | P0 | BR-16a, BR-202 |
| CU-PDP-024 | Photo EXIF | Download product image | Inspect metadata | No GPS or farm EXIF | S | P0 | BR-16 (CLAUDE.md 2.5) |
| CU-PDP-025 | Certification badges only | Product with PGS / NPOP / OTHER | View | Badges render certification type only, never certificate number, farmer name or certifying farm | S | P1 | BR-16 |
| CU-PDP-026 | Free-text fields cannot leak farm | tasteNotes/harvestSeason/packSize values authored in admin | Review rendered text | No farm/farmer naming (admin-managed, display-only) | S | P1 | BR-181 |
| CU-PDP-027 | Tamil layout, detail | Locale TA | Open detail with long name, long taste notes | Title wraps, info rows (label/value) don't collide, Add to cart / Buy now buttons keep tap size, grade chips scroll | I | P1 | i18n |
| CU-PDP-028 | Image gallery | Product with several photos / none | Swipe; open product with no photo | Gallery swipes; no photo shows placeholder | E | P2 | `photos[]` |
| CU-PDP-029 | Deep link while signed out | Signed out, product link | Open | Public detail read allowed or login redirect (per route guard), then returns to product **[GAP: public vs authed read not stated for mobile]** | E | P2 | route guard |

---

## 7. REV: reviews on product detail and order review submit (BR-16, BR-36)

Read: `GET /catalog/products/{id}/reviews?grade&page&limit` (page-number paged, limit <= 50; `summary{averageRating (string), ratingCount, distribution}`;
items `{id, rating, comment, createdAt}` only, no customer/order/line/farm ref).
Write: `POST /orders/{id}/review` (`ReviewFeedbackScreen`): rating, tags (FRESHNESS, QUALITY, PACKAGING, DELIVERY, VALUE_FOR_MONEY, TASTE, SERVICE),
comment <= 1000, per-line rating + comment <= 500; only for DELIVERED or PICKED_UP orders. `GET /orders/{id}/review` returns own review or 404.
The server refuses (422 `VALIDATION_FAILED`, per-field `errors`) a comment that names a farmer or farm.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | BR / endpoint |
|---|---|---|---|---|---|---|---|
| CU-REV-001 | Reviews summary and list | Product with reviews | Scroll to reviews | Average, total count, 1-5 star distribution bars; each card shows stars, date (`formatReviewDate`), verified tick, comment | F | P0 | GET /catalog/products/{id}/reviews |
| CU-REV-002 | No reviews empty state | Product with zero reviews | View | Zero count text (`reviewsTotal` zero variant), no distribution bars, no crash on null average | E | P0 | summary.averageRating null |
| CU-REV-003 | Review without comment | Review with `comment:null` | View | Card shows rating/date only; no empty bubble | E | P2 | items[].comment |
| CU-REV-004 | Star filter | Mixed ratings | Tap 5, 4 ... star filter, then All | List filters (client side on loaded pages) with count from distribution; All restores | F | P1 | UI filter |
| CU-REV-005 | Star filter vs unloaded pages | More pages exist | Filter 1 star while only page 1 loaded | Behaviour defined: either loads more pages or shows partial list with Load more; no false "no reviews" **[GAP]** | E | P2 | pagination |
| CU-REV-006 | Reviews pagination | >20 reviews | Tap "more" (`reviews-more`) | Page 2 appended with `page=2`, `limit=20`; button disappears when `page*limit >= total`; no duplicates | F | P1 | page/limit |
| CU-REV-007 | Reviews per grade | Select GRADE_2 chip | Observe | Request carries `grade=GRADE_2`; summary and list for that grade | F | P1 | `grade` param |
| CU-REV-008 | Reviews error and retry | Mock 500 | Open reviews | `reviewsError` tappable; refetch recovers; rest of detail unaffected | N | P1 | `INTERNAL` |
| CU-REV-009 | Reviews anonymity (payload) | Capture reviews response | Inspect JSON | Items have only id, rating, comment, createdAt; no customer name, userId, orderId, order line or farm reference | S | P0 | BR-16 |
| CU-REV-010 | Existing review text naming a farm is not shown to other customers | Stored review comment mentions a farm (legacy data) | Open reviews as another customer | Comment is redacted or review absent; no farm/farmer name visible in UI **[GAP: legacy-data handling not specified; new ones are refused at write]** | S | P0 | BR-16, BR-97 |
| CU-REV-011 | Submit overall review | Delivered order, no review | Open review, set 4 stars, tags, comment, submit | POST body has `rating`, deduped valid tags, trimmed comment (<=1000), items only with 1..5 rating; success modal (`ReviewSubmittedModal`) | F | P0 | POST /orders/{id}/review |
| CU-REV-012 | Rating required | Review screen | Submit with 0 stars | Blocked with `overallRequired`; no request | N | P0 | rating required |
| CU-REV-013 | Review comment names a farm (422) | Delivered order | Enter comment "bought from Sundar farm, Coonoor" (a farm/farmer/village name in `FarmerRedactor` lookup) and submit | 422 `VALIDATION_FAILED` with `errors.comment` ("Must not name a farmer, farm, village or location"); comment field error shown (`commentError`), nothing stored, user can edit and resubmit | S | P0 | BR-16, BR-97; POST /orders/{id}/review |
| CU-REV-014 | Per-line comment names a farm (422) | Order with lines | Put farm name in a line's comment | 422 with that line's field path; error shown; whole submit rejected, no partial save | S | P0 | BR-16, BR-97 |
| CU-REV-015 | Farm name variants | Locale TA | Comment with farm name in different case, spaced, in Tamil script, with punctuation | Server refuses matches case-insensitively as `redactor.matches` defines; list unmatched variants as defects **[GAP: matching rules not in rules.md for reviews]** | S | P1 | BR-16 |
| CU-REV-016 | Neutral comment accepted | Delivered order | Comment "Fresh and sweet" | Accepted 201 | F | P1 | BR-16 |
| CU-REV-017 | Comment length limits | Review screen | Type 1001 chars; line comment 501 chars | Input capped (maxLength 1000), body slices 1000 / 500; no 422 for length | E | P2 | openapi schema |
| CU-REV-018 | Duplicate review | Already reviewed | Submit again (second device) | 409 `CONFLICT`: message `alreadyReviewed`; existing review fetched and displayed read-only | N | P0 | BR-36; CONFLICT |
| CU-REV-019 | Ineligible order state | Order not DELIVERED/PICKED_UP | Open review / force submit | Not offered in UI (`isReviewEligible`); forced call gives `INVALID_STATE_TRANSITION` -> `notEligible` message | N | P0 | BR-36 |
| CU-REV-020 | Review another customer's order | Order id of customer B | Call GET and POST as A (proxy) | 404, never 403 | S | P0 | BR-36 |
| CU-REV-021 | Submit double-tap | Valid review | Double-tap Submit | One POST; second blocked or returns 409 handled | E | P0 | CONFLICT |
| CU-REV-022 | Review submit offline | Airplane mode | Submit | Offline retry state; entered text/stars kept | O | P1 | NETWORK |
| CU-REV-023 | Tags | Review screen | Select the same tag twice, select unknown tag via proxy | Tags deduped; unknown tags filtered client-side; server rejects unknown with 422 | E | P2 | `REVIEW_TAGS` |
| CU-REV-024 | Submitted review shows ratings read-only | Reviewed order | Reopen | Stars and tags locked from `existing`; no edit | F | P2 | GET /orders/{id}/review |
| CU-REV-025 | Review average updates | Submit a review | Open product detail | `ratingCount` and average reflect new review after cache invalidation; summary average displayed with one decimal | F | P1 | `catalogQueryKeys` invalidate |
| CU-REV-026 | Tamil layout, reviews | Locale TA | View reviews list and review form | Distribution rows, filter chips ("All reviews (n)"), tag chips and comment box wrap and stay readable; Tamil date format correct | I | P1 | i18n |

---

## 8. ADDR: addresses and serviceability (BR-160, BR-171, BR-36, BR-198)

Screens/components: `CustomerAddAddressScreen` (GPS permission, map pin, Mapbox search, live serviceability by lat/lng), `CustomerDeliveryAddressModal`
(form, save), `ServiceAreaRequestFlow`. API: `GET|POST /customers/me/addresses`, `PATCH|DELETE /customers/me/addresses/{id}`, `POST .../{id}/default`,
`GET /serviceability?pincode&lat&lng` (public; returns `serviceable`, `deliveryAvailable`, `nearestPickupPointId`), `GET /pickup-points`,
`POST /service-area-requests` (idempotent per requester+area, rate limited), `GET /service-area-requests/me`.
Form rules: pincode `^[1-9][0-9]{5}$`, city, flat/door required, phone valid; line1/line2 max 200; first address becomes default; exactly one default.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | BR / endpoint |
|---|---|---|---|---|---|---|---|
| CU-ADDR-001 | First address becomes default | No addresses | Save a valid in-area address | 201; address flagged default; `customers.default_address_id` in step; shown on Home/Cart | F | P0 | BR-160; POST /customers/me/addresses |
| CU-ADDR-002 | Add second address, default unchanged | One default exists | Add another without "default" | Still exactly one default | F | P1 | BR-160 |
| CU-ADDR-003 | Change default | Two addresses | Set the second default | POST .../default; old default cleared in same transaction; exactly one default in list | F | P0 | BR-160 |
| CU-ADDR-004 | Edit address | Existing address | Change flat, label Home/Office/Other | PATCH; list and summary lines (`formatAddressLine`) update; label maps HOME/OFFICE/OTHER | F | P1 | PATCH /customers/me/addresses/{id} |
| CU-ADDR-005 | Delete address | Non-default address | Delete | Removed (soft delete); not in list | F | P1 | DELETE |
| CU-ADDR-006 | Delete the default | Default address, others exist | Delete default | Deleted; no default remains until user picks one; cart/checkout asks for an address instead of using a deleted id | E | P0 | BR-160 |
| CU-ADDR-007 | Cart address removed while checkout draft open | Draft references deleted address | Return to cart | Draft cleared of address; "add address" prompt; checkout disabled until chosen | E | P1 | `checkoutDraft` |
| CU-ADDR-008 | Required field validation | Form | Submit blank flat; blank city; pincode `012345`, `12345`, `1234567`, `abcdef`; bad phone | Field errors per field (`address.form.error.flat`, `serviceArea.error.city`, `serviceArea.error.pincode`, `address.form.error.phone`); no request sent | N | P0 | `validateAddressForm`, `isValidPincode` |
| CU-ADDR-009 | Pincode maxLength | Form | Type 8 digits | Capped at 6 | E | P2 | UI |
| CU-ADDR-010 | Serviceable pincode | Pincode in served list | Save | Pre-save check `GET /serviceability?pincode=` returns serviceable true; success modal; nearest market prefilled from `nearestPickupPointId` | F | P0 | BR-171 |
| CU-ADDR-011 | Out-of-area address | Pincode not served | Save | Address is still saved; `serviceable:false` routes to the service-area request modal (not the success modal); home delivery not offered for it; checkout cannot select it for delivery | N | P0 | BR-171; GET /serviceability |
| CU-ADDR-012 | Pin in area but pincode not served (or reverse) | lat/lng within pickup radius, pincode outside | Save | Verdict follows server (`serviceable`, `deliveryAvailable`); `deliveryAvailable:false` hides home delivery but pickup remains | E | P1 | BR-171, BR-161 |
| CU-ADDR-013 | Serviceability call fails on save | Mock 500 on /serviceability | Save | Address still saved (`serviceable: null`, unknown); no blocking error | N | P1 | modal catch path |
| CU-ADDR-014 | Live check on map screen | Location permission granted | Move pin | States: checking -> served / unserved / checkError (`address.add.status.*`); stale responses ignored; debounce, no request flood | F | P1 | GET /serviceability lat/lng |
| CU-ADDR-015 | Location permission denied | Deny OS permission | Open Add address | Graceful fallback to manual entry/search; no crash; message explains | N | P0 | CustomerAddAddressScreen |
| CU-ADDR-016 | GPS timeout / disabled | GPS off | Tap use my location | Error message, manual pin still usable, default map centre (Coimbatore 11.0168, 76.9558) | E | P2 | deviceLocation |
| CU-ADDR-017 | Mapbox search results | Type place name | Select a result | Pin moves, lat/lng set; features without valid `[lng,lat]` ignored | E | P2 | Mapbox geocoding |
| CU-ADDR-018 | lat/lng always sent together | Pin present | Inspect save body | `lat` and `lng` both present or both null | E | P1 | `toApiAddress` |
| CU-ADDR-019 | Service-area request submit | Unserved address | Fill area, locality, city (pincode, contact optional), submit | POST /service-area-requests; confirmation; request listed in `/service-area-requests/me` with status NEW | F | P0 | BR-171, BR-198 |
| CU-ADDR-020 | Service-area form limits | Request form | Area 1 char, 121 chars; city 81; contact 4 and 121; bad pincode | Field errors from `validateServiceAreaRequest`; no request | N | P1 | openapi min/max |
| CU-ADDR-021 | Request is idempotent | Same area requested twice | Submit twice (double-tap and later) | Second returns the original request with 200; one row; UI shows existing status via `findAreaRequest` | E | P0 | BR-171 |
| CU-ADDR-022 | Request rate limit | Exceed `area_request_rate_per_hour` | Submit repeatedly from one IP | 429 `RATE_LIMITED` with wait message | N | P1 | BR-171 |
| CU-ADDR-023 | Request statuses | Requests REVIEWED / SERVED / DECLINED | Open list | Each status labelled; SERVED invites to re-save address | F | P2 | BR-198 |
| CU-ADDR-024 | Addresses are own-data | Address id of customer B | PATCH/DELETE/default as A (proxy) | 404, never 403 | S | P0 | BR-36, BR-160 |
| CU-ADDR-025 | Address save double-tap | Valid form | Double-tap Save | One POST (`saving` guard); one address created | E | P0 | BR-160 |
| CU-ADDR-026 | Server field errors mapped | Mock 422 with `errors[].field` | Save | Mapped to form fields (`mapAddressFieldErrors`), banner `address-form-error` | N | P1 | `VALIDATION_FAILED` |
| CU-ADDR-027 | Address offline | Airplane mode | Save; open address list | Offline error with retry; form data kept; list shows cached addresses | O | P1 | NETWORK |
| CU-ADDR-028 | Address payload and UI carry no farm data | Capture address and pickup-point responses | Inspect | Pickup points show market name/address/hours only; no farmer or farm location; nearest market never a farm | S | P0 | BR-16 |
| CU-ADDR-029 | Pickup points | Address with coordinates | Open market chooser | List sorted by distance, `isNearest` flagged, `isOpenNow` badge, phone; closed markets labelled | F | P1 | GET /pickup-points |
| CU-ADDR-030 | State default | New address | Observe | State defaults to Tamil Nadu; user cannot create state-less address | E | P2 | `toApiAddress` |
| CU-ADDR-031 | Contact phone normalisation | Enter `98765 43210` | Save | Stored `+919876543210` (`normalizeContactPhone`); invalid numbers rejected | E | P2 | BR-160 |
| CU-ADDR-032 | Tamil layout, address | Locale TA | Open form, status banner, service-area modal | Long placeholders, error texts and status ("unserved") wrap; Save stays visible above keyboard | I | P1 | i18n |

---

## 9. CART: cart (BR-22, BR-203, BR-100, BR-12, BR-283)

Screen: `CartScreen`. API: `GET /cart`, `POST /cart/items`, `PUT /cart` (replace whole cart, optimistic, debounced `PUT_DEBOUNCE_MS`), `DELETE /cart`.
Lines: `qtyKg`, `unitPrice`, `lineTotal`, `availability` (OK / LOW_STOCK / UNAVAILABLE), `availableKg`. Cart status ACTIVE / LOCKED / CONVERTED / EXPIRED;
`lockExpiresAt` = lock + 24 h with a live countdown. Stepper step 0.5 kg, min 0.5, max = line `availableKg`; stepping below min removes the line.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | BR / endpoint |
|---|---|---|---|---|---|---|---|
| CU-CART-001 | Empty cart | No lines | Open Cart | `cart-empty` EmptyState (`customer.cart.screen.empty`); checkout disabled | E | P0 | GET /cart |
| CU-CART-002 | Cart with items | Lines added | Open Cart | Lines with name, grade, image (signed, null-safe), qty, unit price, line total; bill (items, handling, delivery, GST, grand total) from quote | F | P0 | GET /cart; BR-161 |
| CU-CART-003 | Plus stepper | Line qty 1 kg, available 5 | Tap + | Qty 1.5 shown immediately (optimistic), one debounced PUT /cart | F | P0 | PUT /cart |
| CU-CART-004 | Plus disabled at stock cap | Line at `availableKg` | Observe + | Disabled; `onlyLeft` text shows remaining kg | E | P0 | BR-203 |
| CU-CART-005 | Minus at minimum removes line | Line at 0.5 kg | Tap - | Line removed (qty `0.000` sent); cart shows empty state if last | E | P0 | PUT /cart |
| CU-CART-006 | Rapid taps debounced | Line qty 1 | Tap + five times in <300 ms | Display 3.5; exactly one PUT with 3.5; final server qty matches | E | P0 | `PUT_DEBOUNCE_MS` |
| CU-CART-007 | Stepper fraction accuracy | qty 0.5 | + then - repeatedly 50 times | No drift (0.500 returns to 0.500); `qtyKg` always 3 decimals | E | P1 | `stepKg` |
| CU-CART-008 | Qty above stock via API (409) | Race: stock fell | Tap + | 409 `STOCK_UNAVAILABLE` / `INSUFFICIENT_ALLOCATION`: banner via `mapProblem`; cart invalidated and refetched (`refresh_cart`); qty reflects server | N | P0 | BR-12, BR-100 |
| CU-CART-009 | Stock changes between add and view | Add item; admin/other customer drains stock | Reopen Cart | `GET /cart` line becomes `UNAVAILABLE` (batch not on shelf) with `noStock` text; checkout disabled; user can remove line | F | P0 | BR-203 |
| CU-CART-010 | Low stock flag | Remaining further stock below `cart_low_stock_threshold_kg` | View | LOW_STOCK hint shown, checkout still allowed | F | P1 | BR-203 |
| CU-CART-011 | Unavailable line blocks checkout | Any line UNAVAILABLE | Tap Pay & checkout | Button disabled; if pressed, alert `oos.title/body`; no order created | N | P0 | BR-203 |
| CU-CART-012 | Restocking-soon crop in cart | Crop became unsalable after add | View | Line flagged; add elsewhere refused by API (BR-12c/BR-100b); UI offers remove | N | P1 | BR-261 |
| CU-CART-013 | Price changed since add | Retail price updated | Reopen Cart | Cart shows live `unitPrice`/totals from server; quote consistent; no stale price used at checkout | E | P1 | BR-283 |
| CU-CART-014 | Price removed since add (PRICE_NOT_SET) | Crop+grade lost its price | Stepper PUT | 404 `NOT_FOUND` meta PRICE_NOT_SET; banner; line removable; nothing reserved | N | P0 | BR-283 |
| CU-CART-015 | Reservation countdown | Cart locked | Observe | Countdown from `lockExpiresAt` (24 h) ticks each second; formatted per locale | F | P0 | BR-22 |
| CU-CART-016 | Lock expired | `lockExpiresAt` in the past | Open Cart | `expired` notice and Re-reserve action; checkout re-reserves first; stock released to bucket by job | F | P0 | BR-22b; `CART_LOCK_EXPIRED` |
| CU-CART-017 | Re-reserve succeeds | Expired lock, stock available | Tap Re-reserve | `PUT /cart` with same lines; fresh `lockExpiresAt`; banner cleared | F | P0 | BR-22 |
| CU-CART-018 | Re-reserve with reduced stock | Expired lock, part of stock gone | Tap Re-reserve | 409 `STOCK_UNAVAILABLE`: banner; lines adjusted/unavailable flagged; no silent qty change | N | P0 | BR-22, BR-100 |
| CU-CART-019 | Checkout rejected with CART_LOCK_EXPIRED | Lock expired at pay time | Tap Pay | Error action `re_reserve`; user guided to re-reserve; wallet not debited | N | P0 | BR-22; `CART_LOCK_EXPIRED` |
| CU-CART-020 | Remove line | Several lines | Remove one | Optimistic removal, PUT; totals recalc; undo not required | F | P1 | PUT /cart |
| CU-CART-021 | Clear cart | Lines present | Clear cart | DELETE /cart 204; reservations released; empty state | F | P1 | DELETE /cart |
| CU-CART-022 | Optimistic failure rolls back | Mock 500 on PUT | Tap + | Qty reverts to server cart; banner shows retry message | N | P0 | `useReplaceCart` |
| CU-CART-023 | Pending edit blocks quote and pay | Edit pending (debounce window) | Tap Pay immediately | Button disabled while `replaceCartM.isPending`; quote only requested when no pending edit; no stale quote charged | E | P0 | BR-200 |
| CU-CART-024 | Pay & checkout double-tap | Valid cart | Double-tap Pay | One order attempt (Idempotency-Key per attempt); no double debit | E | P0 | CLAUDE.md 2.4 |
| CU-CART-025 | Fulfilment mode switch | Cart with items | Toggle pickup vs home delivery | Pickup needs market; home needs address + slot (Pay disabled until set, label `pickSlot`); switching warehouse re-PUTs cart so reservation moves | F | P0 | BR-161, BR-22 |
| CU-CART-026 | Home delivery without serviceable address | Only out-of-area address | Choose home | Delivery not selectable or Pay disabled with add-address prompt; pickup path still works | N | P0 | BR-171 |
| CU-CART-027 | Market closed | Selected market closed now | View | `market.closed` label, slot/pickup restrictions per market state | E | P1 | BR-296 |
| CU-CART-028 | Wallet-first note | Wallet balance short | Tap Pay | `WALLET_INSUFFICIENT` -> topup action with shortfall message (covered in checkout suite; verify entry from Cart) | N | P1 | BR-17 |
| CU-CART-029 | Cart persists across sessions and devices | Add items, kill app, relaunch / other device | Open Cart | Same server cart; lines and countdown restored | F | P1 | GET /cart |
| CU-CART-030 | Cart isolation | A has cart, sign out, B signs in | Open Cart | B sees only own cart; A's lines never flash from cache | S | P0 | BR-36; session_cache_isolation |
| CU-CART-031 | Cart payload and UI anonymity | Capture GET/PUT /cart, POST /cart/items | Inspect JSON and each line | Lines carry only product/grade/price/qty/image/availability; no farmer/farm/batch/GPS fields; `warehouseId` allowed but not farm identity | S | P0 | BR-16a |
| CU-CART-032 | Cart offline | Airplane mode | Open Cart; tap + | Cached cart or `cart-error` with retry; stepper edit rolls back with offline message; no queue-and-replay of a stale cart | O | P0 | NETWORK |
| CU-CART-033 | Token expiry during cart edit | Expired access token | Tap + | Silent refresh then PUT succeeds; on refresh failure `SESSION_EXPIRED` -> login and cart retained server-side | S | P1 | refresh-on-401 |
| CU-CART-034 | Cart load error | Mock 500 on GET /cart | Open Cart | `cart-error` message from `mapProblem`; retry works | N | P1 | `INTERNAL` |
| CU-CART-035 | Large qty and many lines | Cart with 30 lines, qty 99.5 kg line | Scroll, edit | Performance acceptable; totals via integer money; no overflow in line total column | E | P2 | CLAUDE.md 2.2 |
| CU-CART-036 | Cart badge count | Add and remove lines from detail, grid, wishlist | Observe badge | `cartLineCount` matches distinct lines; zero hides badge | F | P2 | `cartLineCount` |
| CU-CART-037 | Notice handed back from Checkout | Checkout returns 409 STOCK_UNAVAILABLE | Return to Cart | One-shot banner shown once then cleared; cart refetched | F | P1 | `checkoutDraftStore.notice` |
| CU-CART-038 | Tamil layout, cart | Locale TA | Open cart with long product names, bill block, policy text, countdown, error banner | No clipping in stepper row, bill rows, "Pay & checkout" button, countdown; line total stays right-aligned; Tamil numerals/units consistent | I | P0 | i18n |
| CU-CART-039 | Delivery policy links | Cart | Tap policy read | Alert/policy screen opens with `policy.alertTitle/body` and returns to cart intact | F | P2 | UI |

---

## 10. ANON: cross-cutting BR-16 farm-anonymity sweep (run once per release)

Denylist for recursive key and value scan: `farmerId, farmer, farmerName, farmId, farmName, farm, village, taluk, plot, batch, batchCode, lat/lng of farm, gps, fmb, polygon, farmerPhoto`.
(`originRegion` generic region text, pickup-point/warehouse coordinates and the customer's own address lat/lng are allowed.)

| ID | Title | Preconditions | Steps | Expected | Type | Pri | BR / endpoint |
|---|---|---|---|---|---|---|---|
| CU-ANON-001 | Automated denylist scan of every browse response | Proxy or contract test with seeded farm "Test Farm", farmer "Test Farmer", village | Hit home, categories, products, product detail + variants, search, suggestions, trending, wishlist, cart, reviews | No denylist key and no seeded farm/farmer/village string anywhere in any JSON | S | P0 | BR-16a |
| CU-ANON-002 | UI text scan | Same seed | Walk Home, grid, detail, reviews, cart, wishlist, search in EN and TA | No farm/farmer/village text visible, including a11y labels and share text | S | P0 | BR-16 |
| CU-ANON-003 | Image EXIF and filename scan | Product photos from farm uploads | Download all photo URLs | No GPS/EXIF; no farm identity in filename or URL path; signed URLs expire | S | P0 | BR-16, BR-263 |
| CU-ANON-004 | Error payloads | Trigger 404/409/422 on each endpoint | Inspect problem+json | No farm identity in `detail`, `errors`, `meta` | S | P1 | BR-16 |
| CU-ANON-005 | Review/comment write path | Comment containing farm or farmer name | Submit | 422 `VALIDATION_FAILED` (see CU-REV-013/014) | S | P0 | BR-16, BR-97 |
| CU-ANON-006 | Local storage and logs | Run a session | Inspect AsyncStorage, secure store, crash/log output | No farm identity persisted | S | P1 | BR-16 |
| CU-ANON-007 | Query-by-id guessing | Use batch/listing/farmer ids on customer endpoints | Call detail/search/cart | 404; no `farmer_id` | S | P0 | BR-16c |

---

## Counts


| Section | Cases |
|---|---|
| 1. AUTH: passwordless login and OTP (BR-153, BR-32) | 38 |
| 2. ONB: onboarding after first sign-in (BR-190) | 26 |
| 3. CAT: catalog browse, home, categories, product grid (BR-16, BR-181, BR-202, BR-261, BR-283) | 30 |
| 4. SRCH: search (BR-16, BR-261) | 22 |
| 5. WISH: wishlist | 18 |
| 6. PDP: product detail (BR-16, BR-202, BR-203, BR-261, BR-283, BR-22) | 29 |
| 7. REV: reviews on product detail and order review submit (BR-16, BR-36) | 26 |
| 8. ADDR: addresses and serviceability (BR-160, BR-171, BR-36, BR-198) | 32 |
| 9. CART: cart (BR-22, BR-203, BR-100, BR-12, BR-283) | 39 |
| 10. ANON: cross-cutting BR-16 farm-anonymity sweep (run once per release) | 7 |
| **Total** | **267** |


---

# TOHFA Mobile - Customer Role: Orders, Payments, Wallet, Support Test Case Document

Scope: completed Customer modules of `apps/mobile/src/roles/customer` (screens, `api/*`, `state/*`, `utils/*`): checkout, payments,
order history/tracking/reorder/cancel, returns, wallet (balance, history, top-up), send money, support/help, invoices and legal,
notifications screen (in-app list only; real push delivery is out of scope). Cases are derived from the real code, `docs/rules.md`
and `docs/openapi.yaml`, and are written to be run manually first and then automated.

## 1. Conventions

| Item | Meaning |
|---|---|
| ID | `CU-<MODULE>-NNN`. Stable; never renumber. Modules: CHK, PAY, ORD, RET, WAL, SND, SUP, INV, NTF. |
| Type | `Func` functional, `Neg` negative, `Edge` boundary/edge, `Sec` security/privacy, `i18n` language/layout, `Off` offline/slow/lifecycle |
| Priority | P0 release blocker (money, auth, data loss, privacy), P1 core flow, P2 polish/rare |
| Ref | Business rule (`BR-xx`, only IDs that exist as headings in `docs/rules.md`), endpoint, or source file |
| Test users | `C-NEW` customer, wallet Rs 0; `C-OK` customer, wallet Rs 5,000, address saved, one past DELIVERED order; `C-LOW` wallet Rs 200; `C-FROZEN` wallet status not ACTIVE; `C-OTHER` second customer (cross-scope, transfer recipient); `C-DUAL` FARMER+CUSTOMER account |
| Device matrix | Android low-end (2 GB), Android current, iOS current. Locale `en` unless stated; `ta` cases are labelled. |
| Network profiles | ONLINE, SLOW (3G, 1.5 s latency), OFFLINE (airplane), FLAKY (drops mid-request). Default client deadline 5 s; checkout/verify/cancel use 20 s; transfer create 15 s; ticket create 15 s. |

Shared failure rendering (not repeated per case): RFC 9457 problem -> `mapProblem(err)` (`api/problem.ts` -> `shell/errors/describeError.ts`),
which branches on `problem.code` only. Offline/timeout -> `NetworkError` ("offline / timed out, retry", action `retry`). A 401 on a non-auth
path triggers one silent `POST /auth/refresh` (concurrent 401s collapse to a single refresh) then one replay; a failed refresh clears tokens
and routes to sign-in. Error-code to action map: `WALLET_INSUFFICIENT`->topup, `STOCK_UNAVAILABLE`/`INSUFFICIENT_ALLOCATION`->refresh_cart,
`CART_LOCK_EXPIRED`->re_reserve, `SLOT_FULL`->choose_slot, `RATE_LIMITED`->wait (Retry-After), `OTP_EXPIRED`/`OTP_LOCKED`->resend_otp.

## 2. Thresholds and where they live (verified)

The mobile app holds NO business thresholds (apps/mobile/CLAUDE.md). Values below are server `system_config` defaults per `docs/rules.md`;
test cases must read the live value (or seed it) instead of hard-coding it.

| Threshold | Value / default | Source |
|---|---|---|
| Digital top-up min / max | `topup_min_amount` 100.00 / `topup_max_amount` 50000.00 (defaults when unset, malformed, or min > max); exposed as `GET /wallets/me` `topupLimits` | BR-193 |
| Cash top-up cap (warehouse counter, NOT in the customer app) | `cash_topup_cap` Rs 10,000.00 per transaction, exact paise compare, fails closed (500) if missing | BR-19 |
| Transfer min / max per txn | `wallet_transfer.min_amount` 10.00 / `wallet_transfer.max_per_txn` 2000.00 (served by `GET /wallets/me/transfers/config`) | BR-150, BR-316 |
| Transfer daily amount / daily count / monthly amount | `max_daily` 5000.00 / `max_daily_count` 10 / `max_per_month` 20000.00, day and month boundaries in Asia/Kolkata; breach = 422 `WALLET_TRANSFER_LIMIT_EXCEEDED`. Not exposed by the config endpoint, so the app cannot pre-check them | BR-150 |
| Transfer fee, OTP requirement, note length | `wallet_transfer.fee` (>= 0.00, default 0.00), `wallet.transfer_otp_required` (missing = required), `noteMaxLength` (BR-150 text: 100) | BR-150, BR-316 |
| Recipient lookup rate limits | 10 per hour per customer, 30 per hour per IP (`wallet_transfer.lookup_per_hour`, `lookup_ip_per_hour`); OTP request shares the buckets | BR-150, BR-316 |
| OTP | 6-digit, 60 s resend, 3-attempt lockout | BR-32 |
| Cart lock ("24-hour window") | cart reservation held 24 h, then released; quote reports `lockExpiresAt` / `lockExpired` | BR-22, BR-200 |
| Idempotency key retention | 24 h on the server; replay inside that window returns the first result | BR-128 and per-endpoint rules (BR-150 item 3, BR-212) |
| Delivery slot cutoff | `delivery_slot_cutoff_minutes` default 120 before slot start; windows 08-12, 12-16, 16-20 IST | BR-201 |
| Gateway payment window | `checkout.gateway_payment_window_minutes` (missing or non-positive = 503 `PAYMENT_GATEWAY_UNAVAILABLE`); client fallback when `expiresAt` absent: 30 min | BR-304, BR-306, `state/pendingOrderPayment.ts` |
| Delivery fee / free threshold / handling fee / GST | `delivery_fee`, `free_delivery_threshold`, `handling_fee` (default 0.00), `retail_gst_rate_percent` | BR-161, BR-200 |
| Support ticket limits | subject 250, description 2000, message 2000, photos 5 | `api/supportModel.ts`, BR-199 |

Not in the specification (see section 12): a customer-facing return window, and a customer "cancel a CONFIRMED order" action in the mobile UI.

---

## 3. CHK - Checkout (quote, slots, pickup, place order)

Source: `screens/CartScreen.tsx` (fulfilment, address, date, slot picker), `screens/CheckoutScreen.tsx`, `state/checkoutDraft.ts`, `api/orders.ts`,
`api/orderPayment.ts`. Endpoints: `POST /orders/quote`, `GET /delivery-slots`, `GET /pickup-points`, `POST /orders`. The quote is the only source of
totals (the draft holds no money). Payment-method specifics are in section 4.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| CU-CHK-001 | Wallet checkout, pickup, happy path | C-OK, cart with 2 lines, pickup point selected, wallet >= total | Cart -> Checkout; choose Wallet; Proceed; confirm in wallet modal | `POST /orders` sent with `Idempotency-Key` and body containing only `fulfillmentType`, `warehouseId`, `paymentMethod` (no address/date/slot for pickup); order CONFIRMED; success modal shown; cart emptied; wallet balance and orders list refetched | Func | P0 | BR-17, BR-161, `toCheckoutBody` |
| CU-CHK-002 | Home-delivery checkout, wallet | C-OK, saved address, slot bookable | Choose Home delivery, address, date, slot; Checkout; pay by wallet | Body includes `deliveryAddressId`, `deliveryDate` (YYYY-MM-DD), `deliverySlot`; order total equals the last quote `totalAmount` | Func | P0 | BR-161, BR-200 |
| CU-CHK-003 | Quote total equals placed order total | Cart priced with delivery fee, handling fee, GST > 0 | Read quote total; place order | `order.totalAmount === quote.totalAmount`; quote = subtotal + deliveryFee + handlingFee + gstAmount - discount, all strings with 2 decimals | Func | P0 | BR-200 |
| CU-CHK-004 | Quote has no side effects | C-OK, wallet and stock noted | Open Checkout, change method/slot 5 times, leave screen | Wallet balance, cart lock, slot `booked`, stock unchanged; no order row; quote request carries no Idempotency-Key | Sec | P0 | BR-200 |
| CU-CHK-005 | Money never a float | Cart with lines priced 0.1 and 0.2 kg-price combos, quantity 1.5 kg and 0.25 kg | Compare line totals, subtotal, GST, total on screen and in request/response | Values are decimal strings; sum computed in integer paise (0.10 + 0.20 shows 0.30); no `0.30000000000000004` or `NaN`; Rs shown with Indian grouping (Rs 1,250.00) | Edge | P0 | CLAUDE.md 2.2, `utils/money.ts` |
| CU-CHK-006 | GST rounding at paisa boundary | `retail_gst_rate_percent` set so GST on subtotal has a half-paisa remainder | Quote and place | Quote GST equals the order and invoice GST to the paisa (server rounding is the only rounding); no client re-computation visible | Edge | P1 | BR-98, BR-200, BR-251 |
| CU-CHK-007 | Free-delivery threshold boundary | `free_delivery_threshold` = T; carts at T-0.01, T, T+0.01 | Quote each (home delivery) | Delivery fee charged only below T (verify exact boundary rule against BR-161: fee only "below the free threshold"); pickup never charged a delivery fee | Edge | P1 | BR-161 |
| CU-CHK-008 | Quote vs place price change | C-OK; quote shown Rs X; admin changes retail price before tap | Tap Proceed after the price change | `POST /orders` prices again server-side; either the order total differs from the earlier on-screen quote and the UI shows the placed order total (not the stale quote), or the server refuses; the customer is never charged the stale quote while seeing a different number. Record observed behaviour | Edge | P0 | BR-200, BR-89 |
| CU-CHK-009 | Stock gone at checkout | Cart line 5 kg; another buyer takes stock | Tap Proceed | 409 `STOCK_UNAVAILABLE` or `INSUFFICIENT_ALLOCATION`; wallet modal closes; user returned to Cart with the server message as a notice; cart refetched; no debit | Neg | P0 | BR-203, BR-17 |
| CU-CHK-010 | Cart lock expired (24 h) at quote | Cart idle past the lock | Open Checkout | Quote returns `lockExpired = true`; Proceed disabled; app re-reserves via PUT cart then re-quotes automatically; if re-reserve fails the problem text is shown | Edge | P0 | BR-22, BR-200 |
| CU-CHK-011 | Cart lock expires between quote and place | Lock expires while on Checkout | Tap Proceed | 409 `CART_LOCK_EXPIRED`; app re-reserves, re-quotes, shows "renewed" text; the user taps Proceed again; one order only | Edge | P0 | BR-22 |
| CU-CHK-012 | Lock about to expire boundary | `lockExpiresAt` = now + 5 s | Tap Proceed at T-1 s, T+1 s | Never an order created from an expired lock without re-reservation; server decides | Edge | P1 | BR-22 |
| CU-CHK-013 | Insufficient wallet, WALLET method | C-LOW (Rs 200), cart Rs 500 | Choose Wallet; Proceed | Quote shows `walletSufficient=false`, `shortfall=300.00`; Wallet row preselected with shortfall message; Proceed disabled until the user explicitly taps Wallet (`userTappedWallet`); on forced 402 the problem shows shortfall from top-level `shortfall`, no order created | Neg | P0 | BR-17a, BR-192 |
| CU-CHK-014 | Top-up from checkout, then continue | As CU-CHK-013 | Tap Add money; top-up Rs 300 (prefilled, rounded up to whole rupees); return | Amount prefill = `ceil(shortfall)` rupees (shortfall 299.01 -> 300); after top-up the balance re-reads and checkout can proceed; same Idempotency-Key replayed if the payload is unchanged | Func | P0 | BR-192, BR-193 |
| CU-CHK-015 | Top-up prefill below topup minimum | Shortfall Rs 40, `topup_min_amount` 100.00 | Add money from checkout | Prefilled 40 fails the min check with a visible limit message (`topupLimits.min`); the user must raise the amount; no request sent | Edge | P1 | BR-193 |
| CU-CHK-016 | Idempotency: double tap Proceed | C-OK | Double-tap Proceed / confirm very fast | One `POST /orders` (button disabled while `busy`/`isPending`); exactly one order and one wallet debit | Edge | P0 | BR-17b, CLAUDE.md 2.4 |
| CU-CHK-017 | Idempotency: retry after timeout, order was created | FLAKY: drop the response after the server commits | Tap Proceed; get timeout error; tap Retry | Same `Idempotency-Key` header on both requests (key cached by payload fingerprint); second call returns the original order (201 replay); wallet debited once; no second invoice | Off | P0 | BR-17b, BR-251 |
| CU-CHK-018 | Idempotency: payload changed after a timeout | As CU-CHK-017 but user switches slot before retrying | Retry | New key generated because fingerprint changed; if the first order was in fact created the server may create a second: verify and document; same key with different body must give 409 `IDEMPOTENCY_KEY_REUSED` and the app resets the key and allows a fresh attempt | Edge | P1 | BR-150 item 3 pattern, `orderIdempotencyKeys` |
| CU-CHK-019 | Key released after success | CU-CHK-001 done | Immediately place a second identical order from a refilled cart | New `Idempotency-Key` (cache reset after order exists) - not a replay of the first order | Edge | P0 | `startOrderPayment` |
| CU-CHK-020 | Method switch changes the key | PENDING_PAYMENT not yet created | Place with UPI, fail on network, switch to Wallet, place | Fingerprint includes method, so a new key is used; no cross-method replay | Edge | P1 | `checkoutFingerprint` |
| CU-CHK-021 | CASH not offered / refused | Any | Try to select cash on delivery | COD tile not actionable (`isProceedActive` excludes `cod`); forced call returns 422 `PAYMENT_METHOD_DISABLED`; UI clears the method and shows "method disabled" text; never a 501 "no home delivery" message | Neg | P0 | BR-307 |
| CU-CHK-022 | Home delivery disabled server-side | `home_delivery_enabled=false` | Place a delivery order | 501 -> `homeDeliveryDisabled` flag set, user sent back to cart with "no home delivery" notice, pickup only offered | Neg | P1 | BR-161 |
| CU-CHK-023 | Foreign or deleted address | Address deleted on another device | Quote/place | 404 -> back to cart with "choose an address" notice (not shown for pickup); another customer's address id returns the same 404 | Sec | P0 | BR-161, BR-36 |
| CU-CHK-024 | Delivery date in the past | Device clock set to tomorrow, draft date today | Quote | 422; user told to pick a date; draft not silently corrected to a different day | Neg | P1 | BR-161, BR-201 |
| CU-CHK-025 | Date uses Asia/Kolkata, not device zone | Device zone UTC-8 near midnight IST | Choose "today" delivery | `deliveryDate` is the IST calendar date (`istDate`), slot availability fetched for that date | Edge | P1 | BR-161, BR-201 |
| CU-CHK-026 | Slot list for the day | Home delivery, warehouse W | Open slot picker | `GET /delivery-slots?warehouseId=&date=` returns 3 slots in enum order with IST labels 08-12, 12-16, 16-20; full or inactive slots shown disabled (`!bookable`) | Func | P1 | BR-201 |
| CU-CHK-027 | Slot becomes full before place | Slot capacity 1, another customer books it | Tap Proceed | 409 `SLOT_FULL`; draft `deliverySlot` cleared; back to cart with message; user picks another slot; nothing debited | Neg | P0 | BR-201 |
| CU-CHK-028 | Slot cutoff passed (slot expiry) | Slot 08-12, time 06:30 IST with cutoff 120 min | Open slot picker, then try to book | Slot shows `cutoffPassed` and is not selectable; if picked from a stale list, quote/checkout is refused (409 `SLOT_FULL`) and the draft slot is cleared. Verify cutoff = start - `delivery_slot_cutoff_minutes` | Edge | P0 | BR-201 (cutoff rule cites BR-210, which has no heading, see section 12) |
| CU-CHK-029 | Slot at exact cutoff instant | Server time = cutoff, cutoff+1 s | Quote at each | At the cutoff instant behaviour matches the server `cutoffPassed` flag; the UI never shows bookable when server says not | Edge | P1 | BR-201 |
| CU-CHK-030 | Uncapped slot | Day/slot has no `delivery_slots` row | Open picker | `capacity` null, shown as bookable; checkout succeeds | Edge | P2 | BR-201 |
| CU-CHK-031 | Slot refetch on date or warehouse change | Home delivery | Change date | Slot selection cleared (`setSlot(null)`), slots refetched for the new date | Func | P2 | `CartScreen` |
| CU-CHK-032 | Pickup points list and nearest | Location permission granted | Choose pickup | `GET /pickup-points?lat&lng` returns allow-listed fields only; nearest flagged; open-now shown from IST hours; no internal warehouse fields | Sec | P1 | BR-170, BR-27 |
| CU-CHK-033 | Pickup points: location denied | Permission denied | Choose pickup | List still loads without lat/lng; no crash; no distance shown | Edge | P2 | BR-170 |
| CU-CHK-034 | Pickup points empty list not cached 5 min | Points not yet public | Open, wait, reopen | Empty list is refetched rather than trusted for 5 minutes | Edge | P2 | `api/pickup.ts` |
| CU-CHK-035 | Pickup order carries code and QR, no OTP | Pickup order CONFIRMED | Open order detail | `pickupCode` = `PICKUP-` + last four digits; QR payload only order number, pickup code, signature; handover OTP never present | Sec | P0 | BR-182, BR-194, BR-20 |
| CU-CHK-036 | Notes field cap | Checkout | Enter 301 characters in notes | Request body `notes` trimmed and capped at 300; blank notes omitted | Edge | P2 | `toCheckoutBody` |
| CU-CHK-037 | Empty or deleted cart | Cart emptied in another session | Open Checkout | 404 on quote handled with a clear message and path back to Cart; no blank screen | Neg | P1 | BR-200 |
| CU-CHK-038 | Checkout reached with no draft | Deep link / restored process, draft lost | Open Checkout | "Nothing to check out" state with route back to Cart, no crash, no request | Edge | P1 | `CheckoutScreen` |
| CU-CHK-039 | Token expiry mid-checkout | Access token expired; refresh token valid | Tap Proceed | 401 -> single `/auth/refresh` -> replay of `POST /orders` with the SAME Idempotency-Key; exactly one order | Sec | P0 | `shell/api/client.ts`, BR-17b |
| CU-CHK-040 | Refresh token also expired | Both tokens invalid | Tap Proceed | Tokens cleared, routed to sign-in, no order created, no raw 401 text; after re-login the cart is intact and checkout can be redone | Sec | P0 | `shell/api/client.ts` |
| CU-CHK-041 | Offline at Checkout | Airplane mode | Open Checkout; tap Proceed | Quote error shown with retry; on place, NetworkError -> "network" text and retry button; key kept for replay; no success state | Off | P0 | `handleError` |
| CU-CHK-042 | Offline then online replay | CU-CHK-041, then network returns | Tap retry | Same key replayed, a single order exists | Off | P0 | BR-17b |
| CU-CHK-043 | App backgrounded during place | Place order, immediately background 30 s | Return | Result either shown or recoverable from Orders; no duplicate order after tapping again (same key) | Off | P1 | BR-17b |
| CU-CHK-044 | Customer view is farm-anonymous | Order with items from a named farm | Inspect quote, order, request/response logs | No `farmerId`, farm name, village, GPS, FMB in quote lines or order lines; lines show only name, grade, qty, price | Sec | P0 | BR-16, BR-16a |
| CU-CHK-045 | Guessing another customer's order id | Know order id of C-OTHER | `GET /orders/{id}` and pay/verify/cancel with it | 404 (never 403) on every path | Sec | P0 | BR-36 |
| CU-CHK-046 | Customer without a customer id in scope | Account with no customer profile | Quote/place | Refused (403/404) with a message; nothing narrowed to another customer | Sec | P1 | BR-187 |
| CU-CHK-047 | Tamil layout of checkout | Locale `ta`, 130% font | Walk Checkout, wallet modal, error banners | No clipped buttons or overlapping amounts; Rs amounts and order numbers not translated; long Tamil error text wraps | i18n | P1 | CLAUDE.md 2.7 |
| CU-CHK-048 | No hard-coded strings or colours | Review | Search Checkout and Cart for literals | Every visible string uses `t('customer.checkout...')`; colours from theme tokens | i18n | P2 | CLAUDE.md 2.7 |
| CU-CHK-049 | Wallet frozen at checkout | C-FROZEN | Pay by wallet | Server refusal surfaced with a readable message; no order; user can choose another method | Neg | P1 | BR-17 |
| CU-CHK-050 | Success modal only for server CONFIRMED | Mock a response with status PENDING_PAYMENT or PACKED | Place | Success modal opens only when `order.status === 'CONFIRMED'`; any other status never shows "Order placed" | Sec | P0 | BR-308 |
| CU-CHK-051 | Success state after wallet pay | CU-CHK-001 | Inspect UI | Order number, total, payment label (Wallet), pickup or delivery summary, view-order action; back navigation does not return to a payable checkout | Func | P1 | BR-182 |
| CU-CHK-052 | Post-place cache refresh | CU-CHK-001 | Navigate to Orders, Wallet, Invoices | Order appears first in list, wallet balance reduced by exactly the total, invoice present | Func | P1 | `usePlaceOrder`, BR-251 |

## 4. PAY - Payments (Razorpay, verify, pending-payment recovery, dev-only mock path)

Source: `api/orderPayment.ts`, `api/orders.ts` (`verifyOrderPayment`, `cancelPendingOrder`), `state/pendingOrderPayment.ts`, `shell/payments/razorpay`,
`CheckoutScreen.tsx` (`applyOutcome`, retry, cancel, check status). Endpoints: `POST /orders` (UPI/CARD/NETBANKING), `POST /orders/{id}/payment/verify`,
`POST /orders/{id}/cancel`, `GET /orders/{id}`, Razorpay `payment.captured` webhook (server side). Poll: 2 s interval, 60 s window; recovery poll starts at 3 s,
backs off x1.5 to 30 s, stops at `expiresAt` + 3 min (or created + 30 min). Top-up payments are in section 7 (WAL).

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| CU-PAY-001 | UPI payment success | C-OK, gateway configured | Choose UPI; Proceed; pay in Razorpay sheet | `POST /orders` returns PENDING_PAYMENT with `payment` block; pending record saved BEFORE the sheet opens; sheet opened with `keyId`, `gatewayOrderId`, `amountPaise`, method hint `upi`; verify called with handler response; order CONFIRMED -> success modal; pending record cleared | Func | P0 | BR-304, BR-305, BR-308 |
| CU-PAY-002 | Card and net banking hints | C-OK | Repeat CU-PAY-001 with CARD and NETBANKING | Sheet preselects `card` / `netbanking`; card or bank details never typed in-app (collected by Razorpay only) | Func | P1 | BR-304 |
| CU-PAY-003 | Amount to Razorpay is integer paise | Order total Rs 1,234.56 and Rs 0.10 | Inspect `amountPaise` passed to SDK | 123456 and 10 exactly (derived from the Money string via `toPaise`), never `1234.56*100` float; client never sends an amount to the server | Edge | P0 | CLAUDE.md 2.2, BR-304 |
| CU-PAY-004 | SDK success alone is not success | SDK returns success but verify returns 202 | Pay | UI shows "pending / confirming" notice, not success; success only when `GET /orders/{id}` shows CONFIRMED | Sec | P0 | BR-308 |
| CU-PAY-005 | Verify returns 202 PAYMENT_PENDING (authorized only) | Provider returns `authorized` | Pay | Body is not an Order -> app polls GET order every 2 s up to 60 s; once webhook captures, order shows CONFIRMED; otherwise "still processing" notice with a Check status action | Edge | P0 | BR-305.2 |
| CU-PAY-006 | Webhook delay beyond poll window | Webhook delayed 3 min | Pay; wait | After 60 s notice is `pending` with order summary and Check status; pending record kept; background recovery keeps polling; when order turns CONFIRMED a one-shot "resolved" notice appears and wallet/orders/invoices refresh | Off | P0 | BR-305.4 |
| CU-PAY-007 | Payment success but app killed inside Razorpay | Force-kill app while sheet open after paying | Relaunch app | `loadPendingOrderPayment` restores record; `resumePendingOrderPayment` polls; when server confirms (via webhook) a resolved notice shows CONFIRMED; no duplicate order; never confirmed client-side | Off | P0 | BR-305.4, BR-308 |
| CU-PAY-008 | App killed, payment never made | Kill app on the sheet, do not pay | Relaunch within window | Recovery polls; order stays PENDING_PAYMENT until `expiresAt`; user sees pending-payment state with Retry payment and Cancel order; after expiry sweep the order is CANCELLED and notice says expired | Off | P0 | BR-306 |
| CU-PAY-009 | Recovery record stale past window | Record older than `expiresAt` + 3 min | Relaunch | Record cleared silently (`loadPendingOrderPayment` deadline check), polling not started | Edge | P1 | `state/pendingOrderPayment.ts` |
| CU-PAY-010 | Recovery with missing `expiresAt` | Stored record without `expiresAt` | Relaunch at created+29 min and +31 min | Polls until created + 30 min then clears | Edge | P2 | `PENDING_ORDER_PAYMENT_TTL_MS` |
| CU-PAY-011 | Recovery: corrupt storage | Hand-edit storage to invalid JSON or missing orderId | Relaunch | Parsed as null; no crash | Edge | P2 | `parse()` |
| CU-PAY-012 | Recovery: order not visible (404/403) | Logged in as another customer than the record owner | Relaunch | Record cleared, nothing shown, no leak of the other order | Sec | P0 | BR-36 |
| CU-PAY-013 | Recovery: 401 | Session expired while recovering | Relaunch with expired tokens | Polling stops, record KEPT; after re-login recovery resumes | Edge | P1 | `resumePendingOrderPayment` |
| CU-PAY-014 | Recovery: offline and 5xx | Network off during recovery | Toggle network | Polling continues with backoff, never throws; resumes on reconnect within the window | Off | P1 | same |
| CU-PAY-015 | Recovery: concurrent callers share one loop | Foreground + checkout screen both call resume | Observe network | Single poll loop (one request per interval), not two | Edge | P2 | `inFlight` |
| CU-PAY-016 | Logout clears pending record | Pending record exists | Log out, log in as C-OTHER | Record and resolved notice gone; no cross-user notice | Sec | P0 | `clearPendingOrderPaymentForLogout` |
| CU-PAY-017 | Customer closes the sheet (cancelled) | Pay | Dismiss the Razorpay sheet | Outcome `cancelled`: order stays PENDING_PAYMENT, "payment cancelled" notice with Retry payment and Cancel order; record retained; stock still held | Func | P0 | BR-304.3, BR-306 |
| CU-PAY-018 | Retry payment reuses the same gateway order | After CU-PAY-017 | Tap Retry payment | Sheet reopens with the SAME `gatewayOrderId`; no new `POST /orders`; on success CONFIRMED | Func | P0 | BR-304.4 |
| CU-PAY-019 | Payment failed in gateway | Use failing test card | Pay | Outcome `failed`/`gateway`: retryable notice "payment failed"; order still PENDING_PAYMENT; Retry works; wallet untouched | Neg | P0 | BR-305 |
| CU-PAY-020 | Signature invalid | Tamper `razorpaySignature` (proxy) | Pay | 422 `PAYMENT_SIGNATURE_INVALID` -> `failed`/`verification` notice; order NOT confirmed; no stock sale rows | Sec | P0 | BR-305.1 |
| CU-PAY-021 | Wrong gateway order id in verify | Send another order's `razorpayOrderId` | Verify | 422 `PAYMENT_SIGNATURE_INVALID`; nothing changes | Sec | P0 | BR-305.2 |
| CU-PAY-022 | Amount mismatch | Provider captured an amount other than the server total | Verify | 409 `PAYMENT_AMOUNT_MISMATCH` -> failed/verification; order not confirmed; support path offered | Sec | P0 | BR-305.2 |
| CU-PAY-023 | Verify after the order expired | Pay after `expiresAt` and sweep ran | Verify | 409 `ORDER_PAYMENT_EXPIRED` -> outcome `expired` "payment window closed, refund will be processed" text; payment marked REFUND_DUE server-side; record cleared; no stock sale | Neg | P0 | BR-305.5, BR-306 |
| CU-PAY-024 | Capture arrives past expiry but before sweep | Pay at expiresAt + 20 s, sweep not yet run | Verify | Order confirms (hold was never released) | Edge | P1 | BR-306.5 |
| CU-PAY-025 | Held stock gone when capture arrives | Hold lost (rare) | Verify | Order CANCELLED and payment REFUND_DUE; app shows expired/cancelled, never confirmed | Edge | P1 | BR-305.5 |
| CU-PAY-026 | Verify replay / duplicate webhook | Verify twice, webhook after | Observe | Second verify returns 200 Order, no second invoice, no second stock movement | Edge | P0 | BR-305.3 |
| CU-PAY-027 | Idempotency: POST /orders replay returns same gateway order | Lose response of `POST /orders` (FLAKY) | Tap Proceed again | Same key -> same order and same `gatewayOrderId`; exactly one Razorpay order and one `payments` row | Off | P0 | BR-304.4 |
| CU-PAY-028 | Idempotency: double tap on Proceed or Retry payment | Pay | Double-tap | One request; sheet opens once; `busy` guards both handlers | Edge | P0 | `handleRetryPayment` |
| CU-PAY-029 | Cancel unpaid order | Order PENDING_PAYMENT | Tap Cancel order | `POST /orders/{id}/cancel` with Idempotency-Key; order CANCELLED; hold and booked slot released once; cart not auto-restored (verify); no money moved; pending record cleared | Func | P0 | BR-306.2 |
| CU-PAY-030 | Cancel idempotency | Cancel tap, response lost | Tap Cancel again | Same key (`cancel:<orderId>`) replays; no double release of stock | Off | P0 | BR-306.2 |
| CU-PAY-031 | Cancel but payment was captured | Pay completes in background while user taps Cancel | Cancel | 409 `ORDER_NOT_AWAITING_PAYMENT` -> app re-reads order (`handleCheckStatus`) and shows CONFIRMED success, not "cancelled" | Edge | P0 | BR-306.3 |
| CU-PAY-032 | Cancel on WALLET order via this path | Wallet order CONFIRMED | Call cancel | 409 `ORDER_NOT_AWAITING_PAYMENT`; wallet cancellation follows its own rule | Neg | P1 | BR-306.3 |
| CU-PAY-033 | Gateway unavailable | Gateway key not configured or window config invalid | Proceed with UPI | 503 `PAYMENT_GATEWAY_UNAVAILABLE`; "online payment unavailable" text; wallet modal closed; nothing written; wallet still usable | Neg | P0 | BR-304.5 |
| CU-PAY-034 | Order has no `razorpayKeyId` | Response block missing key | Proceed | Outcome `failed`/`unavailable`; no sheet; order left PENDING_PAYMENT with retry/cancel | Neg | P1 | `payPendingOrder` |
| CU-PAY-035 | Dev-only mock path: dev build | `__DEV__` true, API `PAYMENT_PROVIDER=mock` (key id `rzp_test_mock_publishable_key`) | Pay by UPI | Sheet skipped; verify called with the stand-in signature; order CONFIRMED via real verify code | Func | P1 | BR-304.5, `orderPayment.ts` |
| CU-PAY-036 | Dev-only mock path never in release | Release build pointed at a mock-configured API | Pay | Real Razorpay sheet is attempted (mock key rejected by Razorpay) - the mock bypass must NOT run; verify by building release and inspecting that `__DEV__` is false | Sec | P0 | `isDevBuild()` |
| CU-PAY-037 | Mock key with real build flag combos | Dev build, real `rzp_live_` key | Pay | Real sheet opens (bypass only for the exact mock key id) | Edge | P1 | `payPendingOrder` |
| CU-PAY-038 | Razorpay key id is public only | Inspect responses | Pay | Only public key id returned; no key secret anywhere in app, logs or responses | Sec | P0 | BR-304.2 |
| CU-PAY-039 | Response carries no farm identity or OTP | Inspect order payload | Pay | Allow-list serializer: no farm fields, no handover OTP or hash | Sec | P0 | BR-16, BR-304.6 |
| CU-PAY-040 | Verify retried after 5xx or timeout | Verify call fails with 500 | Pay | Falls through to polling (webhook may still confirm); no failure notice unless poll window ends | Off | P1 | `payPendingOrder` |
| CU-PAY-041 | Poll errors tolerated | GET order fails twice during poll | Pay | Poll continues until deadline; outcome pending not failed | Off | P1 | `pollOrderPayment` |
| CU-PAY-042 | Order already past CONFIRMED on replay | Replay returns PACKED order | Place | Not shown as fresh success; outcome `pending` with link to the order | Edge | P2 | `outcomeForOrder` |
| CU-PAY-043 | Token expiry during sheet | Access token expires while sheet open | Complete payment | Verify 401 -> refresh -> replay verify; if refresh fails, user signs in again and recovery poll confirms later; no duplicate verify side effects | Sec | P0 | `shell/api/client.ts` |
| CU-PAY-044 | Offline right after paying | Pay, then airplane mode before verify | Observe, reconnect | Verify fails as network error -> polling; pending notice offline-friendly; on reconnect polling confirms | Off | P0 | BR-305.4 |
| CU-PAY-045 | Checkout unmounted during payment | Navigate away while polling | Observe | Mutation completes; cache invalidated; recovery covers the rest; no setState-after-unmount crash | Edge | P2 | `useOrderPayment` |
| CU-PAY-046 | Wallet and orders refresh after any outcome | Any outcome | Check Wallet, Orders | `onSettled` invalidates cart, orders, wallet, invoices regardless of outcome | Func | P2 | `useInvalidateAfterPayment` |
| CU-PAY-047 | PENDING_PAYMENT not counted as a purchase | Order unpaid | Check order history labels, stats, catalog signals | Row labelled pending payment, not delivered/placed; excluded from purchase stats | Func | P1 | BR-308 |
| CU-PAY-048 | Tamil copy of payment notices | Locale `ta` | Trigger cancelled, failed, expired, pending notices | All five notices translated and fit their containers (no overflow on buttons) | i18n | P1 | CLAUDE.md 2.7 |

## 5. ORD - Order history, tracking, reorder, cancel

Source: `screens/OrderHistoryScreen.tsx`, `screens/OrderTrackingScreen.tsx`, `utils/orderFormat.ts`, `api/orders.ts`, `api/invoices.ts` (invoice part is in section 9).
Endpoints: `GET /orders` (cursor), `GET /orders/{id}`, `GET /orders/{id}/tracking`, SSE `GET /orders/{id}/events`, `POST /orders/{id}/reorder`,
`POST /orders/{id}/cancel`. Statuses: PENDING_PAYMENT, CONFIRMED, PACKED, DISPATCHED, READY_FOR_PICKUP, OUT_FOR_DELIVERY, DELIVERED, PICKED_UP, CANCELLED, RETURNED.
Tracking poll backoff while active: 5 s, 10 s, 20 s, then every 30 s, reset on status change; stops at a terminal status; SSE is preferred when open.

Cancel scope in the shipped UI: the only customer cancel action is "Cancel order" for an unpaid gateway order (PENDING_PAYMENT) on the Checkout payment notice
(cases CU-PAY-029..032). There is no cancel control for a CONFIRMED order on the tracking screen (grep of `OrderTrackingScreen.tsx` finds none); the server
supports customer cancel of a CONFIRMED wallet order (BR-249 item 1), so cases below assert both the absence in the UI and the server behaviour.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| CU-ORD-001 | Orders list, newest first, grouped | C-OK with 5 orders over 3 days | Open My Orders | Cursor-paged list; "upcoming" (active statuses) and "past" sections; consecutive orders on the same IST day share one date header; each row shows first product name, "+N more", order number, total | Func | P1 | BR-195 |
| CU-ORD-002 | Pagination | 45 orders | Scroll, tap "more" | `GET /orders?cursor&limit=20` next page appended, no duplicates; button disappears when `hasMore=false` | Func | P1 | BR-195 |
| CU-ORD-003 | Empty state | C-NEW | Open My Orders | Empty state (no blank list), action to start shopping | Func | P2 | `OrderHistoryScreen` |
| CU-ORD-004 | List load error and retry | Offline | Open, tap retry | Problem text with retry; after reconnect list loads; pull-to-refresh works | Off | P1 | `mapProblem` |
| CU-ORD-005 | Thumbnails: own image or empty tile | Order whose crop has no uploaded image | Open list | Empty tile shown; no invented/default picture; images from signed URLs | Func | P1 | BR-313, BR-195 |
| CU-ORD-006 | Search is client-side on loaded pages | 45 orders, order #40 on page 3 not yet loaded | Search its number | Documented limitation: only loaded pages searched; after loading more pages it matches. Raise as a defect if product expects server search | Edge | P2 | `OrderHistoryScreen` |
| CU-ORD-007 | Search matches number and product, case-insensitive | Orders "Tomato", "Carrot" | Search `tom`, `TOH-`, trailing spaces | Matches product name or order number; trimmed; empty query shows all | Func | P2 | same |
| CU-ORD-008 | Money display in list | Order Rs 1,05,000.50 | View row | Indian grouping, 2 decimals, no float artefacts | Edge | P1 | CLAUDE.md 2.2 |
| CU-ORD-009 | Order detail fields | CONFIRMED delivery order | Open row | Order number, status, items (name, grade, qty kg, unit price, line total), subtotal, delivery fee, handling fee, GST, total, payment method label, delivery date and IST slot label, address line with contact phone | Func | P0 | BR-182, BR-161 |
| CU-ORD-010 | Order totals reconcile | Any order | Add subtotal + delivery + handling + GST - discount | Equals total to the paisa; matches invoice total | Edge | P0 | BR-200, BR-251 |
| CU-ORD-011 | Order tracking must not leak farm data | Order with farm-sourced items; inspect UI, share text, API responses of `/orders`, `/tracking`, SSE frames, notes in status history | Open tracking, share, invoice | No farmer name/id, farm name, village/taluk, GPS or FMB anywhere; status event `note` text shows no farm identity; share message contains only order number, status, count, total | Sec | P0 | BR-16, BR-16c |
| CU-ORD-012 | Pickup order: code and QR | PICKUP order | Open detail, tap View QR | Pickup code shown as quotable reference; QR rendered from `pickupQr.payload` only; delivery orders show neither | Func | P1 | BR-182, BR-194 |
| CU-ORD-013 | Handover OTP is not shown as a number | Out for delivery, `otpRequired` | Open detail | Row shows an instruction that an OTP is used at handover; the OTP value/hash is never in the payload or UI | Sec | P0 | BR-20, BR-194 |
| CU-ORD-014 | Timeline for delivery vs pickup | Two orders | Compare timelines | Delivery: CONFIRMED, PACKED, DISPATCHED, (OUT_FOR_DELIVERY if reached), DELIVERED. Pickup: CONFIRMED, PACKED, READY_FOR_PICKUP, PICKED_UP. Each step shows IST time from history | Func | P1 | BR-21 |
| CU-ORD-015 | Cancelled and returned timelines | Cancelled order | Open detail | Cancelled step styled as cancelled, reason shown when `cancellationReason` present, no future steps drawn as active | Func | P1 | `buildTimeline` |
| CU-ORD-016 | Live status via SSE | Order PACKED; admin dispatches | Keep screen open | Status updates without refresh; connect frame with unchanged status changes nothing; changed status triggers a tracking re-read for history ids | Func | P1 | BR-36 note in `useOrderEventStream` |
| CU-ORD-017 | SSE drops, polling takes over | Kill stream | Observe | `onLive(false)` -> polling at 5 s, 10 s, 20 s, 30 s steps; resets to 5 s after a status change; stops at DELIVERED/PICKED_UP/CANCELLED/RETURNED | Off | P1 | `trackingInterval` |
| CU-ORD-018 | Polling stops when screen closed | Leave tracking | Observe network | No polling or open SSE after unmount | Edge | P2 | `useOrderEventStream` |
| CU-ORD-019 | Another customer's order | Open deep link with C-OTHER's order id | Open | "Order not found" state (404/403 mapped identically); no data leak; no retry button | Sec | P0 | BR-36 |
| CU-ORD-020 | Order id missing | Navigate without `orderId` | Open | Not-found state, no crash | Neg | P2 | `OrderTrackingScreen` |
| CU-ORD-021 | Order detail load error | Offline | Open | Error text + retry; retry works | Off | P1 | same |
| CU-ORD-022 | Estimated arrival | Delivery order with `estimatedArrival` and fallback `deliveryDate` | Open | Date formatted in IST with slot label (08-12 etc.); falls back to `deliveryDate` | Edge | P2 | `OrderTrackingScreen` |
| CU-ORD-023 | Reorder, everything available | DELIVERED order | Tap Reorder | `POST /orders/{id}/reorder` with Idempotency-Key; lines added at TODAY's retail price (not the old price) to the order's warehouse; navigates to Cart | Func | P1 | BR-162 |
| CU-ORD-024 | Reorder, partly unavailable | One line out of stock, one delisted, one over allocation | Tap Reorder | Modal lists each unavailable line with reason text (`OUT_OF_STOCK`, `DELISTED`, `INSUFFICIENT_ALLOCATION`), remaining lines added, "go to cart" offered | Edge | P1 | BR-162 |
| CU-ORD-025 | Reorder, nothing available | All lines unavailable | Tap Reorder | "Nothing added" modal, no empty-cart navigation | Edge | P1 | BR-162 |
| CU-ORD-026 | Reorder idempotency / double tap | DELIVERED order | Double tap Reorder; retry after timeout | Button disabled while pending; replay never doubles quantities (only what the cart is missing is added) | Edge | P0 | BR-162, CLAUDE.md 2.4 |
| CU-ORD-027 | Reorder reserves stock | Reorder 5 kg | Check availability | Cart lock (24 h) and ONLINE bucket reservation applied through the normal cart path | Func | P1 | BR-22, BR-162 |
| CU-ORD-028 | Reorder another customer's order | Call API with foreign order id | Request | 404 | Sec | P0 | BR-162 |
| CU-ORD-029 | Reorder price change | Retail price changed since original order | Reorder | Cart shows new price; original order unchanged | Edge | P2 | BR-162, BR-283 |
| CU-ORD-030 | Cancel PENDING_PAYMENT order from history | Unpaid UPI order in list | Open it, use pending-payment actions | Retry payment and Cancel available only while PENDING_PAYMENT; after cancel the row is CANCELLED | Func | P1 | BR-306 |
| CU-ORD-031 | No cancel on CONFIRMED order in UI | CONFIRMED order | Open tracking | No Cancel control exists (record as product gap if owner expects one; see section 12) | Func | P1 | `OrderTrackingScreen` |
| CU-ORD-032 | Cancel after dispatch (API) | Order DISPATCHED or OUT_FOR_DELIVERY, call customer cancel via API | `POST /orders/{id}/cancel` | Refused (409); no refund, no restock; status unchanged. Same for PACKED, DELIVERED, PICKED_UP | Neg | P0 | BR-249 item 4 (cancel guarded by CONFIRMED), BR-306.3 |
| CU-ORD-033 | Cancel CONFIRMED wallet order (API) | Wallet order CONFIRMED | Cancel via API | Order CANCELLED, wallet credited exactly total (one `ORDER_REFUND`), stock restocked once via ledger, credit-note invoice issued; replay does not refund twice | Func | P0 | BR-249, BR-252 |
| CU-ORD-034 | Cancel idempotency / replay | CU-ORD-033 | Replay with same and new key | Second call 409 via CONFIRMED guard; no second refund or restock | Edge | P0 | BR-249 item 4 |
| CU-ORD-035 | Status labels i18n | Every one of the 10 statuses, `en` and `ta` | Open rows and detail | Each status has a translated label (no raw enum shown); unknown status falls back safely | i18n | P1 | `orderStatusLabel` |
| CU-ORD-036 | Share order | Any order | Tap share; share sheet | Message built from translated template: order number, status, item count, total; no farm data; dismissing the sheet does not crash | Func | P2 | `handleSystemShare` |
| CU-ORD-037 | Review entry point | DELIVERED / PICKED_UP order | Open | Review action offered only for those two statuses; other statuses do not offer it | Func | P2 | `isReviewEligible` |
| CU-ORD-038 | Pull to refresh and cache after actions | Any | Pull to refresh; place order; cancel; return | Lists reflect latest; no stale "upcoming" for terminal orders | Func | P2 | `orderQueryKeys` |
| CU-ORD-039 | Token expiry on tracking | Expired access token | Open tracking | Silent refresh then data loads; SSE reconnects with the new token; refresh failure routes to sign-in | Sec | P0 | `shell/api/client.ts`, `openEventStream` |
| CU-ORD-040 | Tamil long product names | `ta`, product name 60+ chars, 6 lines in order | Open list, detail | `numberOfLines` truncation in list; detail wraps; amounts right-aligned and unclipped | i18n | P1 | CLAUDE.md 2.7 |
| CU-ORD-041 | Large order | 60 line items | Open detail | Scrolls smoothly; invoice mini shows first 3 lines only; no layout break | Edge | P2 | `OrderTrackingScreen` |
| CU-ORD-042 | FARMER+CUSTOMER account | C-DUAL signed in as customer | Open orders | Only the customer's own orders; session keeps the role it was issued for | Sec | P1 | BR-262 |

## 6. RET - Returns

Source: `screens/ReturnOrderScreen.tsx`, `api/returns.ts`, `api/support.ts` (`uploadIssuePhoto`), `components/ReturnSubmittedModal.tsx`. Endpoints:
`POST /orders/{orderId}/returns` {reason (1..300), items[{orderItemId, qty}], note (<=500), photoUploadIds (<=5)}, `GET /returns/me`, `GET /returns/me/{id}`.
Eligibility on the client: orders whose status is DELIVERED or PICKED_UP. Return statuses: PENDING, INSPECTED, APPROVED, REJECTED, REFUND_PENDING_BANK, REFUNDED.
There is no `Idempotency-Key` on the return create (the client does not send one); duplicate protection is the pending-state button guard only (see CU-RET-016).
No customer-facing return window is specified (see section 12); boundary cases below must be run against the owner's confirmed window.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| CU-RET-001 | Return a full order | C-OK DELIVERED order, 2 lines | Open Return; keep defaults; choose reason; Submit | Every line preselected at full qty; `POST /orders/{id}/returns` 201 PENDING; submitted modal shows short return id + status; returns list and order detail invalidated | Func | P0 | BR-155a |
| CU-RET-002 | Partial quantity | Line 5.000 kg | Step quantity down to 2.000 kg | Quantity stepper respects step and max (cannot exceed ordered qty), min above zero; body carries chosen qty as a decimal string | Func | P1 | BR-155e |
| CU-RET-003 | Quantity precision (grams) | Line 1.250 kg | Step through values; submit 0.250 | Compared server-side in integer grams; no float drift (e.g. 0.1+0.2); exactly the remainder is accepted | Edge | P0 | BR-155e |
| CU-RET-004 | Over remaining quantity | 5 kg ordered, 3 kg already on a PENDING return | Request 3 kg | 422 with field error `body.items.N.qty` shown under that line; nothing created. Exactly the remaining 2 kg is accepted | Neg | P0 | BR-155e |
| CU-RET-005 | Rejected return frees quantity | Earlier return REJECTED | Request the full qty | Accepted (REJECTED returns are not counted) | Edge | P1 | BR-155 |
| CU-RET-006 | Duplicate or foreign order item | Craft request with same `orderItemId` twice / another order's item | Submit via API | 422, nothing written | Sec | P0 | BR-155d |
| CU-RET-007 | Non-eligible status | PACKED, CONFIRMED, CANCELLED order | Attempt via API | 409 `INVALID_STATE_TRANSITION`; UI maps to "not eligible" text; order picker lists only DELIVERED/PICKED_UP | Neg | P0 | BR-155c |
| CU-RET-008 | Another customer's order | Foreign id | POST returns | 404 same as unknown order | Sec | P0 | BR-155b |
| CU-RET-009 | Return window boundary | Order delivered N days ago, N = window-1, window, window+1 (window per owner; admin queue flags `returnWindowEligible` at 7 days from placement/completion) | Submit at each boundary | Behaviour at the exact boundary matches the confirmed rule and is time-zone safe (IST); an out-of-window return produces a clear message, not a generic error. Mark BLOCKED until the customer window is specified | Edge | P0 | BR-154 (admin flag only), section 12 |
| CU-RET-010 | Nothing selected | Deselect all lines | Submit | Alert "select a product"; no request | Neg | P1 | `handleSubmit` |
| CU-RET-011 | No returnable orders | C-NEW | Open Return | Empty picker text "no returnable orders"; Submit disabled (`!order`) | Edge | P2 | `ReturnOrderScreen` |
| CU-RET-012 | Reason mapping | Each of 7 reasons | Submit each | `reason` = translated label trimmed to <= 300; note <= 500 (maxLength 500 on input); note omitted when blank | Func | P2 | `toReturnBody` |
| CU-RET-013 | Photos: up to 5, signed uploads | 6 images on device | Add photos | Add control hidden at 5; picking beyond limit shows limit alert; each photo uploaded as `ISSUE_PHOTO`; Submit disabled while any photo is uploading; failed photo shows "!" and is excluded from `photoUploadIds` | Func | P1 | BR-204, BR-199 |
| CU-RET-014 | Photo EXIF/GPS stripped | Photo carrying GPS EXIF | Upload and open returned `photos` URLs | EXIF stripped at upload; response `photos` are short-lived signed URLs, never storage keys | Sec | P0 | BR-204, BR-16 |
| CU-RET-015 | Foreign upload id | Send another user's upload id | POST | 422, nothing written | Sec | P1 | BR-204 |
| CU-RET-016 | Double tap Submit | Valid form | Double-tap Submit | Button disabled while `createReturn.isPending`; exactly one return. Because no Idempotency-Key is sent, also test a timeout-then-retry: a second submit may create a duplicate unless the server rejects it with the remaining-quantity rule 422 - record outcome | Edge | P0 | BR-155e |
| CU-RET-017 | Offline submit | Airplane mode | Submit | Network error text, form and photos retained, retry works | Off | P1 | `handleSubmit` |
| CU-RET-018 | Token expiry during upload | Expired token mid-photo upload | Upload then submit | Refresh then retry; failed photo can be removed and re-added | Sec | P1 | `shell/api/client.ts` |
| CU-RET-019 | Return list and detail | One return in each status | Open returns list/detail | Status, reason, note, items (requested vs accepted qty), signed photos; another customer's return id is 404 | Func | P1 | BR-155f/g/h |
| CU-RET-020 | Refund appears in wallet | Return moved to REFUNDED by staff | Check Wallet | One `ORDER_REFUND` credit row for the refund amount, "Order Refund" label, balance increased exactly; stock restocked server-side only for GOOD lines | Func | P1 | BR-61, BR-249 |
| CU-RET-021 | Return response allow-list | Inspect responses | Submit and read | Only customer fields; no farm identity, no internal inspector notes | Sec | P0 | BR-155f, BR-16 |
| CU-RET-022 | Tamil layout | `ta` | Walk screen, pickers, modal | Reason picker labels and quantity steppers do not overflow; long reasons wrap | i18n | P1 | CLAUDE.md 2.7 |
| CU-RET-023 | Order picker shows only eligible orders | Mixed orders | Open picker | Only DELIVERED / PICKED_UP (only the first 20 loaded; load more if the target is older - verify) | Edge | P2 | `ReturnOrderScreen` |

## 7. WAL - Wallet: balance, history, top-up

Source: `screens/CustomerWalletScreen.tsx`, `screens/TopupScreen.tsx`, `api/wallet.ts`, `api/walletMoney.ts`, `api/topup.ts`, `state/pendingTopup.ts`.
Endpoints: `GET /wallets/me` (balance, status, `walletCode`, `topupLimits`), `GET /wallets/me/transactions` (tab, type, from, to, cursor), `POST /wallets/me/topups`
{amount, mode UPI/CARD/NETBANKING} with Idempotency-Key, `GET /wallets/me/topups/{topupId}`. The wallet is credited only by the server `payment.captured` webhook;
there is no client verify endpoint. Amount input: digits with at most 2 decimals, at most 9 integer digits, strictly positive, parsed to integer paise
(`parseAmountInput`). Quick-amount chips (500, 1000, 2000, 5000 rupees) are filtered to the server `topupLimits`. Poll: 2 s, 60 s window, then background resume up to 30 min.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| CU-WAL-001 | Balance display | C-OK Rs 5,000 | Open Wallet | Balance `Rs 5,000.00` with Indian grouping; spinner while loading; `-` placeholder if unknown | Func | P0 | BR-183 |
| CU-WAL-002 | Balance equals ledger | After mixed credits/debits | Compare balance to server ledger sum | Equal to the paisa; balance never computed on device | Edge | P0 | CLAUDE.md 2.3 |
| CU-WAL-003 | Balance error and retry | Offline | Open Wallet | Banner with problem text + Retry; retry loads | Off | P1 | `CustomerWalletScreen` |
| CU-WAL-004 | Wallet ID shown and shareable | C-OK | Open Wallet; copy; share | Own `TOHFA` + 9-digit ID displayed selectable; share sheet carries just the ID; dismissing share does not crash | Func | P1 | BR-316 |
| CU-WAL-005 | Frozen wallet | C-FROZEN | Open Wallet | Frozen banner; Add money and Send money disabled; Pay disabled | Neg | P0 | BR-150 item 9 |
| CU-WAL-006 | History rows and labels | One row per type | Open history | Titles: Added to Wallet (TOPUP_*), Order Payment, Order Refund, Money Sent, Money Received, Payout, Sale Credit, Adjustment; credit `+`, debit `-` with exact amount; unknown type falls back to "Wallet Transaction" | Func | P1 | BR-183 |
| CU-WAL-007 | Transfer rows name the other party | TRANSFER_IN and TRANSFER_OUT rows | View | "From <name>" / "To <name>" by display name only; no mobile number or id; row without a name shows no second line | Sec | P0 | BR-315 |
| CU-WAL-008 | Txn code | Any row | View/copy | `TXN-` + first ten hex chars of id upper-case, same as server `txnCode` | Func | P2 | BR-197 |
| CU-WAL-009 | Tabs and type filters | Mixed ledger | Select Credits, Debits, Refunds; each type filter | Server-side filtering via `tab` and `type`; filter count badge; clear filters restores; empty-filtered state with Clear action | Func | P1 | BR-183 |
| CU-WAL-010 | Date range filters in IST | Rows at 23:30 IST and 00:30 IST on boundary days | 7 days, 30 days, this month | `from`/`to` are IST day boundaries expressed in UTC; 7d = today and previous 6 days; month starts on the 1st IST; end = end of today IST minus 1 ms | Edge | P1 | `buildTransactionQuery` |
| CU-WAL-011 | Pagination | 70 rows | Load more | 20 per page, cursor, no duplicates; button hidden at end | Func | P1 | BR-183 |
| CU-WAL-012 | Own-only history | Guess another wallet's ids | API | Own rows only | Sec | P0 | BR-183, BR-36 |
| CU-WAL-013 | Top-up happy path (UPI) | C-OK; limits 100..50000 | Add money; enter 500; pay in sheet | `POST /wallets/me/topups` with Idempotency-Key; pending record saved BEFORE sheet; after SDK success poll receipt until SUCCESS; success modal; balance +500.00 exactly; history shows Added to Wallet | Func | P0 | BR-193, BR-163 |
| CU-WAL-014 | Top-up min boundary | `topupLimits.min` 100.00 | Enter 99.99, 100, 100.00 | 99.99 rejected inline with limit text and Pay disabled; 100 accepted; no request below min | Edge | P0 | BR-193 |
| CU-WAL-015 | Top-up max boundary | `topupLimits.max` 50000.00 | Enter 50000, 50000.01 | 50000 accepted; 50000.01 rejected inline; server also 422 `VALIDATION_FAILED` with `meta.topupLimits` if forced | Edge | P0 | BR-193 |
| CU-WAL-016 | Limits come from server, not constants | Change `topup_min_amount` to 200 and max to 20000 | Reopen Wallet | Chips and validation follow the new limits; chip values outside [min,max] hidden; no cached 100/50000 | Edge | P0 | BR-193, apps/mobile/CLAUDE.md |
| CU-WAL-017 | Limits missing or malformed | Server falls back to defaults 100.00 / 50000.00 (also when min > max) | Open | Defaults applied server-side; app does not crash if `topupLimits` absent (no client limit, server authoritative) | Edge | P1 | BR-193 |
| CU-WAL-018 | Cash top-up cap not applicable in app | Customer app | Search for a cash top-up entry | None: cash top-up (Rs 10,000 cap, 422 `CASH_LIMIT_EXCEEDED`) is a warehouse-counter flow; digital limits apply here | Func | P2 | BR-19, BR-18 |
| CU-WAL-019 | Amount input sanitising | Amount field | Type `12a.5.5`, `1e5`, `-10`, `0`, `0.001`, `1234567890`, paste `1,000` | Only digits and one dot kept; 2 decimals max; 9 integer digits max; zero/negative/empty invalid; no `NaN`; `1,000` becomes 1000 | Neg | P1 | `sanitizeAmountText` |
| CU-WAL-020 | Paise precision | Enter 100.10, 100.01, 999999999.99 | Pay path | `amountPaise` sent to Razorpay equals 10010, 10001, 99999999999 exactly (no `*100` float error); server amount string identical to what user typed | Edge | P0 | CLAUDE.md 2.2 |
| CU-WAL-021 | Shortfall prefill rounding | From checkout shortfall 299.01 and 300.00 | Open Add money | 300 and 300 (ceil to whole rupees, never below shortfall); empty when shortfall zero | Edge | P1 | `shortfallToTopupText` |
| CU-WAL-022 | Idempotency: double tap Pay | Valid amount | Double-tap Pay | `canPay` false while pending; one `POST /topups`; one intent | Edge | P0 | `useWalletTopup` |
| CU-WAL-023 | Idempotency: retry after timeout | FLAKY: response of `POST /topups` lost | Tap Pay again, same amount and mode | Same key replayed (fingerprint amount\|mode) -> same intent, one Razorpay order; if the server had already captured, no double credit | Off | P0 | CLAUDE.md 2.4 |
| CU-WAL-024 | Key released once intent exists | Intent created, user cancels sheet | Tap Pay again | New key (a new top-up), previous intent left unpaid; documented design | Edge | P1 | `startWalletTopup` |
| CU-WAL-025 | Changed amount gets a new key | Timeout at 500, user changes to 600 | Retry | New key; no `IDEMPOTENCY_KEY_REUSED` | Edge | P1 | `topupIdempotencyKeys` |
| CU-WAL-026 | Sheet cancelled | Dismiss Razorpay | - | Outcome cancelled: "top-up cancelled" message, pending record cleared, balance unchanged | Func | P0 | `startWalletTopup` |
| CU-WAL-027 | Gateway failure | Failing test card | Pay | Outcome failed (gateway), record cleared, retry possible, balance unchanged | Neg | P0 | `startWalletTopup` |
| CU-WAL-028 | Server marks FAILED | Webhook says failed | Pay | After SDK success poll returns FAILED -> failed (server) message; balance unchanged | Neg | P0 | `pollTopupReceipt` |
| CU-WAL-029 | Webhook delay | Delay `payment.captured` by 2 min | Pay and wait | After 60 s outcome `pending`, "we are confirming" modal with Check again; record kept; background resume polls up to 30 min; when SUCCESS the wallet refetches and balance shows the credit exactly once | Off | P0 | BR-163 |
| CU-WAL-030 | Check again | Pending modal | Tap Check again repeatedly | Calls receipt each time; chooses SUCCESS / FAILED / pending; offline tap keeps pending without error flash | Off | P1 | `handleCheckAgain` |
| CU-WAL-031 | Payment success but app killed | Pay, kill app inside sheet | Relaunch | `resumePendingTopup` polls the persisted topup; on SUCCESS wallet refreshed; credit exactly once; record cleared; after 30 min unresolved record is dropped | Off | P0 | `state/pendingTopup.ts` |
| CU-WAL-032 | Pending record cleared on logout | Pending top-up | Logout/login as other user | No pending state visible to the new user | Sec | P0 | `pendingTopup.ts` |
| CU-WAL-033 | Intent already SUCCESS on replay | Replay returns status SUCCESS | Pay | No sheet opened; receipt read; success modal | Edge | P1 | `startWalletTopup` |
| CU-WAL-034 | Gateway not configured | API returns no `razorpayKeyId` | Pay | "online payment unavailable" message; no sheet; no pending record left | Neg | P1 | `unavailable` outcome |
| CU-WAL-035 | Rate limited | Server returns 429 with Retry-After | Pay repeatedly | Message + countdown; Pay disabled until zero; countdown timer clears on unmount | Neg | P2 | `waitSeconds` |
| CU-WAL-036 | Receipt is own-only | Foreign topupId | `GET /wallets/me/topups/{id}` | 404 | Sec | P0 | BR-183 |
| CU-WAL-037 | After success returns to caller | Top-up opened from Checkout | Complete success | `onTopupComplete` -> back to Checkout, balance re-read, shortfall recomputed | Func | P1 | `TopupScreen` |
| CU-WAL-038 | Token expiry during top-up | Access token expires after intent | Poll receipt | Silent refresh; polling continues; refresh failure routes to sign-in and the pending record survives | Sec | P0 | `shell/api/client.ts` |
| CU-WAL-039 | Offline during top-up | Offline after sheet success | Observe | Poll errors tolerated, outcome pending; reconnect and Check again works | Off | P0 | `pollTopupReceipt` |
| CU-WAL-040 | Server notification after credit | Top-up SUCCESS | Check notifications | `wallet.credited` notification with new balance, once, never on replay | Func | P2 | BR-163 |
| CU-WAL-041 | Tamil layout | `ta` | Walk Wallet, filters, Add money, outcome modals | Filter chips wrap; balance and amounts never translated or clipped | i18n | P1 | CLAUDE.md 2.7 |
| CU-WAL-042 | Lifecycle safety | Rotate, background during Pay | Observe | No double mutation; waitSeconds interval cleaned up | Edge | P2 | `CustomerWalletScreen` |

## 8. SND - Send money (wallet-to-wallet, OTP confirmed)

Source: `screens/CustomerSendMoneyScreen.tsx`, `api/transfers.ts`, `utils/sendMoney.ts`, `api/walletMoney.ts`. Endpoints: `GET /wallets/me/transfers/config`,
`POST /wallets/me/transfers/lookup`, `POST /wallets/me/transfers/otp`, `POST /wallets/me/transfers`, `GET /wallets/me/transfers`, `GET /wallets/me/transfers/recipients`.
Flow: lookup (debounced) -> OTP request returns server quote amount/fee/total and sends an OTP to the SENDER's own mobile bound to recipient and amount -> confirm with
`otp {challengeId, code}`. Limits, fee and OTP requirement come from `GET /wallets/me/transfers/config` (never constants). Idempotency fingerprint: recipient, amount, trimmed note
(OTP excluded, so a replay needs no OTP). `TRANSFER_OUT` debits amount + fee; `TRANSFER_IN` credits amount.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| CU-SND-001 | Send by mobile, happy path | C-OK (Rs 5,000), C-OTHER active; config min 10, max 2000, fee 0 | Enter mobile, wait for lookup, amount 500, Send, enter OTP, Confirm | Lookup shows full name + masked mobile; OTP quote shows amount/fee/total; transfer 201; success shows "Rs 500.00 sent to <name> (<typed number>)"; sender -500, recipient +500; history rows both sides | Func | P0 | BR-316, BR-150 |
| CU-SND-002 | Send by wallet ID | C-OTHER `walletCode` | Switch to Wallet ID, enter code | Input normalised (upper-case, separators stripped, max 14); lookup only fires for a Luhn-valid `TOHFA`+9 digits; success shows the wallet code as contact | Func | P0 | BR-316 |
| CU-SND-003 | Invalid wallet ID | Wrong check digit / 13 chars | Enter | No lookup request made; no error spam; Send disabled | Neg | P1 | `isValidWalletCode` |
| CU-SND-004 | Mobile normalisation | `98765 43210`, `+91 98765 43210`, `091 9876543210`, `5876543210`, `+1415...` | Enter each | First three become E.164 `+919876543210`; numbers not starting 6-9 or foreign rejected without lookup | Neg | P1 | `normalizeIndianMobile` |
| CU-SND-005 | Unknown / disabled / frozen recipient | Unregistered mobile, disabled customer, frozen-wallet customer | Lookup | Identical 404 -> same "no account" text for all (no probing of reason); wallet mode shows "no wallet" text | Sec | P0 | BR-150f, BR-150g |
| CU-SND-006 | Send to self | Own mobile / own wallet ID | Lookup/send | 422 `WALLET_TRANSFER_SELF` with translated message; nothing sent | Neg | P1 | BR-150, BR-316 |
| CU-SND-007 | Lookup privacy | Inspect responses | Lookup | Only name + masked mobile; never recipient id or full mobile; app displays the number the user typed or picked | Sec | P0 | BR-316 |
| CU-SND-008 | Lookup rate limit | Perform 11 lookups in an hour | Lookup | 429 `RATE_LIMITED` with Retry-After; countdown shown; lookups paused during countdown; resumes at zero | Neg | P1 | BR-150 item 6 |
| CU-SND-009 | Stale lookup answers ignored | Type number A, change to B quickly | Observe | Only the answer for the latest identifier applies (`lookupFor` guard); recipient card never shows A's name for B | Edge | P1 | `CustomerSendMoneyScreen` |
| CU-SND-010 | Amount below min | min 10.00 | Enter 9.99 | Inline "below minimum" with value from config; Send disabled | Edge | P0 | BR-150 |
| CU-SND-011 | Amount at min and max | min 10.00, max 2000.00 | Enter 10.00, 2000.00, 2000.01 | 10.00 and 2000.00 accepted; 2000.01 inline "above max" | Edge | P0 | BR-150 |
| CU-SND-012 | Limits from config, not constants | Change min/max/fee in `system_config` | Reopen screen | New bounds applied without app update; config load failure -> `no_config` state, Send disabled (no hard-coded fallback) | Edge | P0 | BR-316, apps/mobile/CLAUDE.md |
| CU-SND-013 | Fee included in balance check | Balance Rs 505.00, fee 10.00 | Enter 500, then 495 | 500 -> `exceeds_balance` (500+10 > 505); 495 accepted; total computed with integer paise (`add`) | Edge | P0 | `checkSendAmount` |
| CU-SND-014 | Money precision | Fee 0.10, amount 0.20 over min test config / amount 100.10 | Check total | Total exactly 100.20 etc.; sender ledger debit equals `total`, recipient credit equals `amount` | Edge | P0 | CLAUDE.md 2.2, BR-316 item 7 |
| CU-SND-015 | Insufficient wallet (server 402) | Balance drops between check and send | Confirm | 402 `WALLET_INSUFFICIENT` with top-level shortfall/balance/required; sheet stays open with Add money offer using shortfall; nothing moved | Neg | P0 | BR-192, BR-150c |
| CU-SND-016 | Daily amount limit | Sent 4,500 today (IST), config daily 5,000 | Send 600 | 422 `WALLET_TRANSFER_LIMIT_EXCEEDED`; server `detail` text shown; sheet closed; an amount of exactly 500 (to reach 5,000) succeeds | Edge | P0 | BR-150 item 4 |
| CU-SND-017 | Daily count limit | 10 transfers already today | Send 11th | 422 limit exceeded; counts reset at 00:00 IST (test just before/after midnight IST) | Edge | P1 | BR-150 |
| CU-SND-018 | Monthly limit | Sent 19,900 this IST month | Send 200 | 422; resets on the 1st IST | Edge | P1 | BR-150 |
| CU-SND-019 | Daily/monthly limits not pre-checked | Same as CU-SND-016 | Observe UI before confirm | App cannot pre-validate (config endpoint omits them); the first signal is the server refusal - user text is clear and says which limit | Func | P2 | BR-316 item 7 |
| CU-SND-020 | OTP required prompt | `otpRequired=true` | Send, leave OTP empty, Confirm | "OTP required" inline error, no request | Neg | P0 | BR-316 item 5 |
| CU-SND-021 | OTP wrong | Enter wrong 6-digit | Confirm | 422 `OTP_INVALID` (counted); message shown; sheet stays open; retry allowed; no debit | Neg | P0 | BR-316 item 5, BR-32 |
| CU-SND-022 | OTP lockout after 3 wrong | Enter wrong code 3 times | Confirm | Third wrong -> `OTP_LOCKED` (429); field cleared; user must request a new OTP; app does NOT sign the user out (error is not 401) | Neg | P0 | BR-32, BR-316 |
| CU-SND-023 | OTP expired | Wait past `expiresAt` (or seed short expiry) | Tap Send again / Confirm | Expired quote auto-requests a new OTP before opening the sheet; if confirm hits `OTP_EXPIRED` the code field clears and the user is told to resend | Edge | P0 | BR-316 item 5 |
| CU-SND-024 | OTP resend cooldown | After first OTP | Observe resend control | Disabled until `resendAvailableAt` (60 s), countdown updates each second; early resend refused 429/`OTP_RESEND_TOO_SOON` handled with wait | Edge | P1 | BR-32 |
| CU-SND-025 | OTP bound to recipient and amount | OTP obtained for B, 500 | Change amount to 600 or recipient, reuse challenge | App detects fingerprint change and requests a fresh quote; forcing the old challenge via API -> `OTP_INVALID` (checked before recipient resolution) | Sec | P0 | BR-316 item 5 |
| CU-SND-026 | OTP is single use | Successful transfer | Replay create with the same OTP and a NEW idempotency key | Refused (consumed); only a replay with the SAME key returns the first 201 without an OTP | Sec | P0 | BR-316 items 5, 6 |
| CU-SND-027 | Another user's challenge | Use C-OTHER's challengeId | Confirm via API | `OTP_INVALID` identical to unknown challenge | Sec | P0 | BR-316 item 5 |
| CU-SND-028 | OTP delivered to sender only | Observe | Request OTP | SMS goes to the CALLER's registered mobile, never the recipient's; `_mockCode` prefilled only under the dev mock transport and only if 4-8 digits | Sec | P0 | BR-316 |
| CU-SND-029 | OTP not required | `wallet.transfer_otp_required=false` | Send | No OTP field; request sent without `otp`; quote still shows fee/total | Func | P1 | BR-316 item 5 |
| CU-SND-030 | OTP visibility toggle | Confirm sheet | Tap eye icon | Code masked by default; toggles; not logged | Sec | P2 | `toggleOtpVisibility` |
| CU-SND-031 | Idempotency: double tap Confirm | Valid | Double-tap Confirm | One `POST /transfers`; `busy` disables; one debit, one credit, one `wallet_transfers` row | Edge | P0 | BR-150d, CLAUDE.md 2.4 |
| CU-SND-032 | Idempotency: retry after timeout | FLAKY: transfer committed, response lost (15 s timeout) | Tap Confirm again | Same key (fingerprint recipient\|amount\|note, OTP excluded); server returns original 201 with no OTP check; funds moved once; success screen shown | Off | P0 | BR-150d, BR-316 item 6 |
| CU-SND-033 | Same key different body | Force key reuse with changed amount | Send | 409 `IDEMPOTENCY_KEY_REUSED`; client edit resets key; user can re-confirm | Edge | P1 | BR-150d |
| CU-SND-034 | Key reset after success | Success | Send same amount to same person again | New key, new OTP, a second distinct transfer | Edge | P1 | `useSendTransfer` |
| CU-SND-035 | Note handling | Note with `<b>`, emoji, bidi override, 200 chars, whitespace only | Send | Note trimmed; blank omitted from body; server strips `<>`/control/zero-width/bidi, collapses whitespace; max length per config (BR-150 says 100) enforced; history shows sanitised note | Edge | P1 | BR-150k, BR-316 |
| CU-SND-036 | Recent recipients and search | Past transfers | Open Search person | Distinct recipients of own SENT transfers only, newest first, max 50; fields name/mobile/walletCode only; those who only sent TO me never listed; client filter by text works; picking one resolves without lookup | Sec | P1 | BR-316 item 4 |
| CU-SND-037 | Transfer history | Sent and received | Open history | Both directions with masked counterparty (`B*** K***`) and `COMPLETED`; keyset-paged | Func | P1 | BR-150 item 8, BR-315 |
| CU-SND-038 | Receipt side effects | Success | Check notifications and ledger | Recipient gets `wallet.credited`, sender `wallet.debited`, once, only after commit and never on replay; ledger rows append-only | Func | P2 | BR-150h, BR-163 |
| CU-SND-039 | Transfers disabled | `wallet_transfer.enabled=false` | Open Send money / lookup | 403 `WALLET_TRANSFER_DISABLED` shown as a clear message; nothing moves | Neg | P1 | BR-150a |
| CU-SND-040 | Sender not eligible | Frozen wallet or unverified user | Lookup/send | 403 `FORBIDDEN`; Send money entry disabled on Wallet screen when frozen | Neg | P1 | BR-150j |
| CU-SND-041 | Token expiry mid-flow | Access token expires while OTP sheet is open | Confirm | 401 -> single refresh -> replay with the same key; OTP errors are never 401 so they do not trigger sign-out | Sec | P0 | BR-316 item 5, `shell/api/client.ts` |
| CU-SND-042 | Offline | Offline at lookup, OTP request, confirm | Each step | Lookup error text; OTP request error leaves sheet closed; confirm failure keeps sheet and key for replay; no success state | Off | P0 | `describeProblem` |
| CU-SND-043 | Concurrency safety | Two devices send simultaneously from same wallet | Both confirm | Rows locked; neither overdraws; caps counted against both; balance never negative | Edge | P1 | BR-150 item 4 |
| CU-SND-044 | Tamil layout and name overflow | `ta`; recipient name 40 chars | Walk flow | Recipient card, sheet, success message wrap; initials avatar correct for multi-part names; amounts unclipped | i18n | P1 | CLAUDE.md 2.7 |
| CU-SND-045 | Success screen closes cleanly | Success | Tap close | Returns to Wallet; balance refetched (`invalidate wallet` prefix covers ledger, transfers, recipients) | Func | P1 | `useSendTransfer` |


---

## 9. SUP - Support tickets, help centre, contact, track request

Source: `screens/CustomerHelpScreen.tsx` (`GET /help/articles?locale`), `screens/ContactSupportScreen.tsx` (create), `components/SupportSubmittedModal.tsx`,
`screens/CustomerSupportScreen.tsx` (my requests, tabs), `screens/TrackSupportRequestScreen.tsx` (detail, reply, cancel), `api/support.ts`, `api/supportModel.ts`,
`api/help.ts`. Endpoints: `GET/POST /support/tickets`, `GET /support/tickets/{id}`, `POST /support/tickets/{id}/cancel`, `POST /support/tickets/{id}/messages`,
`POST /uploads/sign` (purpose ISSUE_PHOTO). Limits (client mirrors of API): subject 250, description 2000, message 2000, photos 5 (BR-199). The create call carries an
`Idempotency-Key` (BR-212). The app has no ticket-events endpoint: the status timeline is derived from `status`, `createdAt`, `updatedAt`, `resolvedAt` and the first SUPPORT message.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| CU-SUP-001 | Help centre loads and groups articles | C-OK, articles in 3 categories | Account -> Help | Articles grouped by the API `categories` order first, unseen categories appended, articles sorted by `sortOrder`; empty groups are not rendered | Func | P1 | `groupHelpArticles` |
| CU-SUP-002 | Help request is locale aware | Locale `ta`, then `en` | Open Help in each | Request carries `locale=ta` / `locale=en`; cache key differs per locale so switching shows the right language without a stale list | i18n | P1 | `useHelpArticles` |
| CU-SUP-003 | Help search matches title, body and category | Articles seeded | Type a title word, a body word, a category name, mixed case | Case-insensitive; a category match keeps all that category's articles; a title/body match keeps only matching articles | Func | P1 | `searchHelpGroups` |
| CU-SUP-004 | Help search with no match | Articles seeded | Type `zzzz` | "No match" empty state (search icon); clearing the box restores the full list | Edge | P2 | `CustomerHelpScreen` |
| CU-SUP-005 | Help search whitespace only | Articles seeded | Type 3 spaces | Treated as empty query: full list shown | Edge | P2 | `searchHelpGroups` |
| CU-SUP-006 | Help has no articles | API returns `items: []` | Open Help | "No articles" empty state; the "Still need help" block and Contact support link still reachable | Edge | P1 | `CustomerHelpScreen` |
| CU-SUP-007 | Help contact block hides missing channels | `contact.phone` null, email set; then both null | Open Help | Only configured channels render ("Call" / "Email" lines); no empty label or `null` text; Contact support button always present | Edge | P1 | `CustomerHelpScreen` |
| CU-SUP-008 | Help load failure and retry | OFFLINE then ONLINE | Open Help; tap Retry | Error text with Retry; Retry refetches; list appears; no crash. Help is cached 10 min (`staleTime`), so reopening within that window does not refetch | Off | P1 | `useHelpArticles` |
| CU-SUP-009 | Help is public | Signed-out or expired token | Request `/help/articles` | Succeeds without a bearer token; a 401 is not produced | Sec | P2 | `api/help.ts` |
| CU-SUP-010 | Contact form: order-related happy path | C-OK with orders | Contact support -> Related to Order; pick order and issue "Damaged item"; description 20 chars; Send | `POST /support/tickets` with `category` DAMAGED, `subject` "<issue label> - <orderNumber>", `description`, `orderId`; no `photoUploadIds` key when none; submitted modal shows ticket number and status Open | Func | P0 | BR-212, `issueToCategory` |
| CU-SUP-011 | Contact form: product-related folds product into description | C-OK, order with 2 products | Related to Product; select order and product; submit | API has no product field: description first line is `Product: <name>`, remaining text follows; the submitted modal shows the product parsed back from that line | Func | P1 | `buildTicketDescription`, `productFromDescription` |
| CU-SUP-012 | Contact form: Other needs no order | C-OK | Related to Other; issue "Account and profile"; description; Submit | Body has no `orderId`; photos section is hidden and any picked photos were cleared on tab switch; category OTHER | Func | P1 | `handleSelectRelated` |
| CU-SUP-013 | Issue type to category mapping | Each of the 18 issue types | Submit one per type | quality->QUALITY, weight_quantity->QUANTITY, missing_item->MISSING, wrong_item->WRONG_ITEM, damaged_item->DAMAGED, pickup_delivery and order_status->LATE, payment_refund and payments_wallet->PAYMENT, all other types->OTHER | Func | P1 | `CATEGORY_BY_ISSUE` |
| CU-SUP-014 | Related-to tab resets issue selection | Form open | Switch Order -> Product -> Other | Default issue becomes product_support / quality_issue / account_profile per tab; any submit error is cleared; banner title/subtitle changes per tab | Func | P2 | `handleSelectRelated` |
| CU-SUP-015 | Description required | Valid order | Leave description empty or spaces; look at Send | Send disabled (nothing is sent on tap); no hint text beyond the disabled state | Neg | P0 | `validateTicketDraft` |
| CU-SUP-016 | Description length boundary | Valid order | Enter exactly 2000 chars; then 2001 | 2000 accepted and sent in full; above the limit the draft is invalid (`description_too_long`) and nothing is sent; 2000-char limit also caps product-prefixed text via `slice` | Edge | P1 | `DESCRIPTION_MAX` |
| CU-SUP-017 | Subject length boundary | Order with long number, label near 250 | Submit | Subject truncated to exactly 250 chars, never rejected by the API with 400/422 | Edge | P2 | `buildTicketSubject` |
| CU-SUP-018 | Order required for order and product tabs | C-NEW (no orders) | Related to Order | "No orders" text instead of picker; Send disabled with the order-required hint; switching to Other enables the form | Neg | P1 | `order_required` |
| CU-SUP-019 | Order picker states | C-OK | Open picker; kill network; reopen | Loading spinner, list newest first (limit 50), error row with Retry that refetches; first order preselected when none chosen; picking another updates date and item count | Func | P1 | `useSupportOrders` |
| CU-SUP-020 | Order picker handles both response shapes | API returns `{items}` or a bare array | Open picker | Both render; `thumbnails` absent gives empty product list and no crash; `itemCount` absent hides the count | Edge | P2 | `useSupportOrders` |
| CU-SUP-021 | Attach photos happy path | Gallery has 3 JPGs | Add photos | Each shows uploading progress, then done; ticket body carries `photoUploadIds` only for finished uploads; uses `POST /uploads/sign` purpose ISSUE_PHOTO with contentType and byte size | Func | P1 | `uploadIssuePhoto`, BR-199 |
| CU-SUP-022 | Photo count cap | 5 photos already attached | Tap Add photo | Alert "photo limit" with max 5; picker not opened; if the picker returns more than free slots the surplus is dropped | Edge | P1 | BR-199, `capPhotos` |
| CU-SUP-023 | Photo type filter | Gallery has PNG, JPG, HEIC, GIF | Select all | Only JPEG/PNG kept (`image/jpg` normalised to `image/jpeg`); others dropped with a notice; assets without base64 or uri also dropped | Neg | P1 | `isAllowedPhotoType`, `pickIssuePhotos` |
| CU-SUP-024 | Photo upload failure and retry | One upload fails (FLAKY) | Observe, tap the retry badge | Failed thumbnail shows Retry; Send is blocked while any photo is in error state; retry re-uploads that photo only; removing the failed photo unblocks Send | Off | P1 | `hasFailedPhoto` |
| CU-SUP-025 | Send blocked while uploading | Upload in progress | Tap Send | Disabled with the "photos uploading" hint; enables when all finish | Edge | P1 | `photos_uploading` |
| CU-SUP-026 | Remove photo | 2 photos attached | Remove the first | Thumbnail removed; slots increase; the removed upload id is not in the submitted body | Func | P2 | `handleRemovePhoto` |
| CU-SUP-027 | Photo picker error | Picker throws | Add photo | Notice "could not open photos"; form stays usable; nothing attached | Neg | P2 | `photoOpenError` |
| CU-SUP-028 | Photo privacy: EXIF and farm data | Photo with GPS EXIF | Attach and submit; view the thread | Image is downscaled to 1600 px, quality 0.7; server stores it without location metadata; the thread never exposes a farm name or location | Sec | P1 | BR-16, CLAUDE.md 2.5 |
| CU-SUP-029 | Double tap Send | Valid form | Double-tap Send | One request while pending (button disabled); one ticket; a single submitted modal | Edge | P0 | `createTicket.isPending` |
| CU-SUP-030 | Retry after lost response reuses key | FLAKY: ticket created, response lost | Tap Send again, form unchanged | Message "might have been sent" with the network reason; second submit reuses the same `Idempotency-Key`, server replays the original ticket (same id); Tracking shows exactly one ticket | Off | P0 | BR-212 |
| CU-SUP-031 | Edited body gets a fresh key | First attempt failed with a network error | Edit description; Send | New key (fingerprint changed); a new ticket is created; no `IDEMPOTENCY_KEY_REUSED` | Edge | P1 | `supportTicketFingerprint` |
| CU-SUP-032 | Key reuse conflict recovers | Force 409 `IDEMPOTENCY_KEY_REUSED` | Send, then Send again | Error shown; key cache reset on this error so the next Send uses a fresh key and succeeds | Neg | P1 | BR-212, `useCreateSupportTicket` |
| CU-SUP-033 | Key dropped after success | Ticket created | Create a second, identical ticket | New key, second distinct ticket (intentional duplicates are allowed after success) | Edge | P1 | `supportTicketIdempotencyKeys.reset` |
| CU-SUP-034 | Sixth photo rejected server side | Bypass client cap (API call with 6 ids) | `POST /support/tickets` | 422; client cap prevents it in the UI | Sec | P1 | BR-199 |
| CU-SUP-035 | Another customer's order id | C-OTHER order id in body | `POST /support/tickets` as C-OK | Rejected or empty result, never attaches another customer's order; error shown without revealing the row | Sec | P0 | BR-16, CLAUDE.md 2.1 |
| CU-SUP-036 | Submitted modal content and navigation | Ticket created | Read modal; tap Track request; repeat and tap Continue shopping; tap close | Shows ticket number, Open badge, order number or "N/A", product or "N/A", issue type, submitted date; Track opens TrackSupportRequest with that ticket id; Continue returns to browse; close dismisses; ticket already present in My requests | Func | P1 | `SupportSubmittedModal` |
| CU-SUP-037 | Network failure message does not lose input | OFFLINE | Fill form with photos; Send | Error banner (role alert) with retry hint; description, order, issue and uploaded photos retained | Off | P0 | `handleSubmit` |
| CU-SUP-038 | My requests: tab filters | Tickets in every status | Walk tabs All, Open, In review, Resolved, Cancelled | All has no status filter; Open = OPEN; In review = IN_PROGRESS; Resolved = RESOLVED plus CLOSED merged newest first and deduped; Cancelled = CANCELLED | Func | P1 | `statusesForTab`, `mergeTicketPages` |
| CU-SUP-039 | My requests: empty state | C-NEW | Open My requests | Empty message with "New request" call to action leading to Contact support | Func | P1 | `CustomerSupportScreen` |
| CU-SUP-040 | My requests: pagination | 45 tickets | Scroll and tap Load more | Page size 20; Load more shown only while some status list has more (`page*limit < total`); no duplicate rows; button disappears at the end | Edge | P1 | `fetchSupportTicketsPage` |
| CU-SUP-041 | My requests: error and retry | OFFLINE | Open list; Retry online | Error text with Retry; Retry refetches; stale data from a previous visit is not shown as current | Off | P1 | `CustomerSupportScreen` |
| CU-SUP-042 | My requests: row rendering | Long subject, long order number | Open list | Subject on one line with ellipsis; date `D Mon YYYY, h:mm AM`; Open badge highlighted, other statuses in neutral style; accessibility label includes ticket number | i18n | P2 | `formatSupportDateTime` |
| CU-SUP-043 | My requests: scope | C-OK and C-OTHER both have tickets | Open list as C-OK | Only own tickets; a direct `GET /support/tickets/{C-OTHER id}` returns an empty/404 outcome, not 403 | Sec | P0 | CLAUDE.md 2.1 |
| CU-SUP-044 | Track: detail summary | Ticket with order and product | Open Track | Support id, order number or N/A, product from description, issue label parsed from subject (`issueLabelFromSubject`), submitted date | Func | P1 | `TrackSupportRequestScreen` |
| CU-SUP-045 | Track: timeline per status | Tickets in OPEN, IN_PROGRESS, RESOLVED, CLOSED, CANCELLED | Open each | OPEN: received done, review current, resolution pending; IN_PROGRESS: review time = first SUPPORT message else `updatedAt`; RESOLVED/CLOSED: resolution at `resolvedAt` else `updatedAt`; CANCELLED: received then cancelled at `updatedAt` | Func | P1 | `deriveTimeline` |
| CU-SUP-046 | Track: message thread | Ticket with 4 messages | Open | Newest first; sender labelled Support team or You; a `redacted` message shows the redacted placeholder, never the text; attachment-only message does not crash; empty thread shows "no updates" | Func | P1 | `sortMessagesNewestFirst` |
| CU-SUP-047 | Track: reply happy path | IN_PROGRESS ticket | Type reply; Send | `POST /support/tickets/{id}/messages` with `{message}`; message appears immediately; count increments; box clears; list refetched | Func | P1 | `useReplySupportTicket` |
| CU-SUP-048 | Track: reply boundaries | OPEN ticket | Send empty, spaces, 2000 chars, 2001 chars | Empty/spaces do nothing; 2000 accepted; 2001 is rejected (client or 422) with a readable message; trimmed text sent | Edge | P1 | `MESSAGE_MAX` |
| CU-SUP-049 | Track: reply to closed ticket | Ticket closed by staff while screen open | Send reply | 409 shown as the "cannot reply" message; composer hidden after refetch; typed text not silently dropped | Neg | P1 | `canReply`, `replyConflict` |
| CU-SUP-050 | Track: composer hidden for CLOSED and CANCELLED | Such tickets | Open | No composer; RESOLVED still allows reply | Func | P2 | `canReply` |
| CU-SUP-051 | Track: cancel happy path | OPEN ticket | Cancel request -> confirm | Confirm alert (Keep / Cancel request); `POST .../cancel`; status becomes CANCELLED, "Request cancelled" label, composer hidden, lists refreshed | Func | P1 | `useCancelSupportTicket` |
| CU-SUP-052 | Track: cancel when status moved on | Staff moved ticket to IN_PROGRESS | Cancel | 409 `TICKET_NOT_OPEN` shown as the cancel conflict message; detail refetched to the real status; Cancel button disappears (only OPEN is cancellable) | Neg | P1 | `canCancel`, `cancelConflict` |
| CU-SUP-053 | Track: Keep request | Confirm alert open | Tap Keep request | No API call; status unchanged | Func | P2 | `handleCancelRequest` |
| CU-SUP-054 | Track: polling | OPEN ticket on screen | Staff replies; wait 30 s | Detail refetches every 30 s only while OPEN or IN_PROGRESS; polling stops for RESOLVED/CLOSED/CANCELLED; paused when screen unmounts | Func | P2 | `TICKET_POLL_MS`, `shouldPoll` |
| CU-SUP-055 | Track: not found and no id | Open with a deleted or foreign id; open with no ticket id | Observe | 404 shows "not found" without retry loop (404 is not retried); missing id shows "none selected" | Neg | P1 | `useSupportTicket` |
| CU-SUP-056 | Track: staff content is farm-anonymous | Support reply mentions a farm | Open thread | Server redacts (`redacted: true`); no farm name, village or farmer id appears in any ticket field | Sec | P0 | BR-16 |
| CU-SUP-057 | Support strings in Tamil | `ta` | Walk Help, Contact, My requests, Track | All labels translated from `customer.support.ta.json`; long Tamil labels wrap in pills, tabs scroll, buttons not clipped; issue type labels follow locale lazily | i18n | P1 | `withLabel` |

---

## 10. INV and LEG - Invoices, and legal documents (privacy policy, terms)

Source: invoices are reached only from `screens/OrderTrackingScreen.tsx` (Download invoice card, mini preview modal, full invoice modal, in-app viewer) via
`api/invoices.ts` (`GET /invoices/{id}`, `GET /invoices/{id}/download?redirect=true`), `utils/documentPreview.ts`. There is NO customer invoice list screen:
`useInvoices` (`GET /invoices`) exists in `api/invoices.ts` but no customer screen uses it (verified by grep), so list cases below test the API/hook only.
Legal: `screens/CustomerPrivacyPolicyScreen.tsx`, `screens/CustomerTermsScreen.tsx`, `components/LegalMarkdown.tsx`, `api/legal.ts`
(`GET /legal/privacy-policy|terms?language`, public, BR-172). Both use the `CU-INV-` ID prefix for invoices and `CU-LEG-` for legal.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| CU-INV-001 | Invoice card enabled only with an invoice | DELIVERED order with `invoiceId`; order without one | Open tracking for each | With id: "Download invoice" enabled; without: card dimmed (opacity 0.5), disabled, labelled "Invoice not ready"; tapping does nothing | Func | P1 | `OrderTrackingScreen` |
| CU-INV-002 | Mini invoice preview content | Invoice with 5 lines | Tap Download invoice | Modal shows seller legal name, buyer name when present, "Tax invoice" or "Invoice" title by `gstApplicable`, invoice number, status, first 3 lines only with quantity and amount | Func | P1 | `invoice-modal` |
| CU-INV-003 | Seller is TOHFA, never the farmer | Any customer invoice | View full invoice and download the PDF | Seller block shows `seller.legalName`, GSTIN, address, state code from `invoice_seller_*` config; no farmer or farm name anywhere on screen or PDF | Sec | P0 | BR-16b, invoices.ts (config keys) |
| CU-INV-004 | Seller config not yet set | `invoice_seller_*` all empty strings | View invoice | Falls back to the localised fallback seller name; GSTIN and state code lines omitted (no "GSTIN:" with empty value, no `undefined`) | Edge | P1 | invoices.ts, `sellerFallbackName` |
| CU-INV-005 | Retail invoice has no GST | Retail order, `gstApplicable=false` | Open full invoice | Title "Invoice" (not "Tax invoice"); tax row shows "GST not applicable"; grand total equals taxable amount plus delivery as shown by server; buyer GSTIN line absent | Func | P0 | BR-15, `gst-not-applicable` |
| CU-INV-006 | GST invoice totals | Invoice with `gstApplicable=true`, cgst/sgst or igst set | Open full invoice | Tax row = sum of cgst + sgst + igst computed with `sumMoney` in paise (no float); title "Tax invoice"; place of supply and buyer GSTIN shown when present | Func | P1 | BR-98, CLAUDE.md 2.2 |
| CU-INV-007 | Missing optional GST fields | `cgst/sgst/igst` absent, `gstApplicable=true` | Open | Absent components treated as 0; no NaN or `undefined`; page renders | Edge | P2 | `invoice-gst` |
| CU-INV-008 | Buyer block | Invoice with `buyerName` and `buyerGstin`; walk-in with null GSTIN | Open | Bill to shows buyer name; GSTIN row only when non-empty; pickup orders label the second block "Pickup point", delivery orders "Delivery address" | Func | P1 | BR-128 |
| CU-INV-009 | Invoice line formatting | Line qty `0.250`, `12`, `1000.500`; Rs 0.10 + Rs 0.20 lines | Open | Quantity formatted by `formatKg` without trailing noise, amounts via `formatRupees` from integer paise; line sum equals subtotal exactly | Edge | P1 | `invoice_line_qty.test.ts` |
| CU-INV-010 | Invoice loading, error and not found | OFFLINE; then 404 | Open the modal | Spinner while loading; 404 shows "invoice unavailable"; other errors show the mapped message; neither blocks closing the modal | Off | P1 | `invoice-error` |
| CU-INV-011 | Invoice is fetched lazily | Order with invoice | Open tracking, do not open modal | No `GET /invoices/{id}` until a modal opens (query enabled only when a modal is visible) | Func | P2 | `useInvoice` |
| CU-INV-012 | Download PDF happy path | Invoice issued | Tap Download PDF | Spinner on the button; `GET .../download?redirect=true` with bearer token and `Accept: application/pdf`; final signed URL (not the API URL) opens in the in-app viewer; both modals close first | Func | P0 | `getInvoiceDownloadDocument` |
| CU-INV-013 | Signed URL freshness | Open viewer, wait over 5 minutes, reopen | Tap Download PDF again | Each tap mints a new link; an expired link is never cached or reused; the URL is not shown to the user or logged | Sec | P1 | `getUrl` per tap |
| CU-INV-014 | Download not ready or removed | Invoice still DRAFT or deleted | Tap Download PDF | 404 mapped to the notice "invoice unavailable" under the buttons; no blank viewer, no crash | Neg | P1 | `onNoDocument` |
| CU-INV-015 | Download double tap | Invoice ready | Double-tap Download PDF | Button disabled while `openingKey === invoiceId`; one viewer opens | Edge | P2 | `preview.openingKey` |
| CU-INV-016 | Content type handling | Server returns PDF; then an image | Download | PDF rendered by the viewer, page counter "Page x of y"; non-PDF types routed per `readDocumentContentType`; missing header defaults to `application/pdf` | Edge | P2 | `readDocumentContentType` |
| CU-INV-017 | Viewer failure and open elsewhere | Signed URL returns 403 or the file is corrupt | Open | Viewer shows load-failed with Retry and "Open in another app"; Retry mints a fresh link | Neg | P1 | `customerDocumentViewerLabels` |
| CU-INV-018 | Download auth failures | Expired token; wrong user's invoice id | Download | Expired token: one silent refresh, then success; foreign invoice: not-found style outcome, never a 403 that leaks existence; no invoice data shown | Sec | P0 | CLAUDE.md 2.1 |
| CU-INV-019 | Download offline | OFFLINE | Tap Download PDF | Network error notice with retry; app stays responsive; no partial file saved | Off | P1 | `describeProblem` |
| CU-INV-020 | Share order summary | Order open | Tap Share; confirm | System share sheet with order number, status label, item count and rupee total; no farm, address or phone data in the text; dismissing the sheet closes the modal without error | Func | P2 | `handleSystemShare` |
| CU-INV-021 | Cancelled or credit-noted invoice | Invoice status CANCELLED or CREDIT_NOTED | Open | Status line shows the real status; download still available; no "paid in full" claim | Edge | P2 | `InvoiceStatus` |
| CU-INV-022 | Invoice list API (hook only) | Customer with 25 SALE invoices | `GET /invoices?limit=20` then next cursor; filter `fromDate/toDate/type` | Own SALE invoices only; cursor paging without repeats; farmer purchase or payout invoices never returned; the UI has no list screen (gap recorded in section 13) | Sec | P1 | `useInvoices`, openapi Payouts and Invoices |
| CU-INV-023 | Invoice in Tamil | `ta` | Open full invoice | Headings and labels translated; amounts still `Rs` with two decimals; long product names wrap; table columns not clipped | i18n | P2 | `customer.orders.ta.json` |
| CU-LEG-001 | Privacy policy loads | Online | Account settings -> Privacy Policy | Title from server, "TOHFA Market" brand row, last-updated `DD/MM/YYYY` (UTC fields), body rendered | Func | P1 | BR-172 |
| CU-LEG-002 | Terms loads | Online | Account settings -> Terms | Same layout for `terms`; server title used, falls back to localised title when empty | Func | P1 | BR-172 |
| CU-LEG-003 | Markdown subset rendering | Body with `#`, `##`, `###`, `-`, `*`, `1.` lists, bold, links, code, CRLF line endings | Open | Headings levels clamp to 3; bullets and numbered items render with prefix; inline markers stripped, link text kept, URL dropped; CRLF handled | Func | P1 | `parseMarkdown` |
| CU-LEG-004 | Hostile or malformed Markdown | Body with raw HTML, `<script>`, 10,000 lines, empty string | Open | HTML shown as plain text (never executed); large body scrolls without freezing; empty body renders only the title row | Sec | P2 | `LegalMarkdown` |
| CU-LEG-005 | Language fallback | `ta` with no published Tamil terms | Open Terms | 404 on `language=ta` triggers one retry with `language=en`; English shown; a 404 on English is an error state | Edge | P1 | `fetchLegal` |
| CU-LEG-006 | Version and date | Version 3 published | Open, then admin publishes version 4, reopen after cache window | Highest version served; app caches 1 hour (`staleTime`) so a fresh publish may take up to 1 hour or a restart to appear; invalid `lastUpdated` hides the date, no "NaN" | Edge | P2 | BR-172 |
| CU-LEG-007 | Placeholder terms | Seeded TERMS placeholder text | Open Terms | Renders; flagged for release: the placeholder must be replaced by the client's real terms before store submission | Func | P0 | BR-172 status note |
| CU-LEG-008 | Legal loading, error, retry | OFFLINE then ONLINE | Open each | Loading spinner (with a11y label); error text with Retry; one automatic retry (`retry: 1`); Retry succeeds | Off | P1 | `LegalError` |
| CU-LEG-009 | Legal is public and works signed out | Signed out (login screen link, if present) or expired token | Open | No bearer required; no sign-out triggered by a failure | Sec | P1 | BR-172 |
| CU-LEG-010 | Legal offline after one successful visit | Opened once, then OFFLINE, same session | Reopen | Cached content shown within the hour; after app kill (no persisted cache) the error state appears | Off | P2 | `useLegal` |
| CU-LEG-011 | Back navigation | From settings | Tap back; Android hardware back | Returns to Account settings; no stacked duplicates | Func | P2 | `onBack` |
| CU-LEG-012 | Legal in Tamil and large font | `ta`, font scale 1.5 | Open both | Wraps, no truncation of headings, scrolls to the end with bottom padding | i18n | P2 | `LegalMarkdown` |

---

## 11. NTF - Notifications screen (in-app list)

Source: `screens/CustomerNotificationsScreen.tsx`, `components/NotificationBell.tsx`, `api/notifications.ts`, `shell/notifications/api.ts`. Endpoints:
`GET /notifications?cursor&limit&unreadOnly` (`items`, `page.nextCursor`, `page.hasMore`, `unreadCount`), `POST /notifications/{id}/read`, `POST /notifications/read-all`.
Page size 20; bell badge polls every 60 s. Day buckets are IST (UTC+05:30).

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| CU-NTF-001 | List renders grouped by IST day | Items today, yesterday, 5 days ago | Open Notifications | Sections Today / Yesterday / Earlier in that order; empty sections omitted; inside a section newest first even though API lists unread first | Func | P1 | `groupByIstDay` |
| CU-NTF-002 | IST day boundary | Item at 23:50 IST and one at 00:10 IST, device in UTC and in US timezone | Open | Bucket follows IST calendar day, not device timezone; item at 18:40 UTC (00:10 IST) is Today when "now" is after midnight IST | Edge | P1 | `istDayNumber` |
| CU-NTF-003 | Time label format | Item today 09:05, yesterday 21:00, 31 Oct 2026 | Open | `09:05 AM`, `09:00 PM`, `31 Oct 2026`; unparseable date shows empty string and lands in Earlier | Edge | P2 | `formatNotificationTime` |
| CU-NTF-004 | Unread styling and a11y | 2 unread, 3 read | Open | Unread rows show a dot and accessibility label "<title>, unread"; read rows label is the title only | Func | P1 | `NotificationRow` |
| CU-NTF-005 | Title and body fallback | Item with `title: null`, and with title set | Open | Null title: body shown as the single line, no second line; set title: title line plus body (max 2 lines) | Edge | P2 | `NotificationRow` |
| CU-NTF-006 | Tap marks read and navigates | Unread order.confirmed with `orderId` | Tap row | Row turns read immediately (optimistic), badge decrements by 1 never below 0, `POST /notifications/{id}/read` sent, OrderTracking opens with `orderId` | Func | P1 | `markReadMutationOptions` |
| CU-NTF-007 | Tapping an already-read row | Read row | Tap | No read call; navigation still happens | Func | P2 | `onRowPress` |
| CU-NTF-008 | Mark read failure rolls back | Read call fails (500 or OFFLINE) | Tap unread row | Row and badge revert to the snapshot, then lists refetch; no stuck optimistic state | Off | P1 | `restore` |
| CU-NTF-009 | Mark all read | 7 unread | Tap Mark all read | Button visible only when unread exist; all rows read, badge 0 immediately; `POST /notifications/read-all`; button disabled while pending; hidden afterwards | Func | P1 | `markAllReadMutationOptions` |
| CU-NTF-010 | Mark all read failure | OFFLINE | Tap Mark all read | Rolls back list and badge to the snapshot | Off | P1 | `markAllReadMutationOptions` |
| CU-NTF-011 | Mark read is idempotent | Two devices mark the same item | Mark on both | Both succeed; counts converge after settle refetch | Edge | P2 | openapi `/notifications/{id}/read` |
| CU-NTF-012 | Empty state | C-NEW | Open | Empty illustration, title and body; no Mark all button; pull to refresh still works | Func | P1 | `notifications-empty` |
| CU-NTF-013 | Loading skeleton | SLOW | Open | Skeleton rows while the first page is pending; replaced by list or error; no flash of the empty state | Off | P2 | `SkeletonRows` |
| CU-NTF-014 | Error state and retry | First page fails | Open; Retry | Error title with mapped message and Retry; retry refetches; if items are already loaded a refetch error does not replace the list | Off | P1 | `showError` |
| CU-NTF-015 | Pagination by scroll | 45 notifications | Scroll near the end | Next page requested with `nextCursor` when within the threshold of the bottom; footer spinner; stops when `hasMore` false; no duplicate ids across pages; no request while one is in flight | Edge | P1 | `flattenNotificationPages`, `loadMore` |
| CU-NTF-016 | Pull to refresh | List open | Pull down | Refetches the list, spinner clears even on failure | Func | P2 | `onRefresh` |
| CU-NTF-017 | Bell badge | 3 unread, then 120 unread | Observe bell | Count from `unreadCount` (limit=1, unreadOnly); large counts do not break layout; refetches on reconnect, focus and every 60 s; reads 0 after Mark all | Func | P1 | `useUnreadCount` |
| CU-NTF-018 | Deep link target per kind | `data` for order.confirmed, order.dispatched, wallet.credited, wallet.debited, ticketId, returnId, unknown | Tap each | Order kinds -> OrderTracking (or OrderHistory without orderId); wallet -> CustomerWallet; ticket -> TrackSupportRequest with `ticketId`; return -> OrderHistory; unknown or empty `data` -> stays put | Func | P1 | `notificationTarget` |
| CU-NTF-019 | Credited vs debited not distinguishable | Real API payload without an event key | Open wallet notification | Icon is the generic wallet one (the server writes no event name); the screen must not claim "credited" or "debited" from data alone | Edge | P2 | file docblock |
| CU-NTF-020 | Payload privacy | Items for orders and wallet | Inspect rows and `data` | No farmer, farm or location text; transfer notifications show no counterparty beyond what the server wrote | Sec | P0 | BR-16, BR-315 |
| CU-NTF-021 | Cross-user isolation | Two customers on one device (logout and login) | Switch accounts | Previous user's notifications are never shown; caches cleared on session change | Sec | P0 | `session_cache_isolation.test.ts` |
| CU-NTF-022 | Notification for a deleted order | Tap order notification whose order no longer resolves | Tap | Tracking screen shows its not-found state, app does not crash; the row is already marked read | Neg | P2 | `OrderTrackingScreen` |
| CU-NTF-023 | Push delivery is out of scope | Firebase not configured (stubbed) | Sign in on a device | Push registration is skipped with reason `firebase-not-configured` and no API call; no crash; this suite does NOT cover real push delivery, background taps or notification permissions. Re-test when Firebase is wired | Func | P1 | `shell/notifications/push.test.ts` |
| CU-NTF-024 | Notifications in Tamil | `ta` | Open | Section titles, Mark all read, empty and error states translated; server-written title and body are shown as the server wrote them (not translated client side) | i18n | P2 | `customer.notifications.*` |

---

## 12. XCUT - Cross-cutting behaviour (session, network, lifecycle, language, accessibility, privacy sweep)

Source: `shell/api/client.ts` (401 -> single collapsed `POST /auth/refresh` -> one replay; `AUTH_SKIP_REFRESH_PATHS` never refresh), `roles/customer/api/auth.ts`
(logout clears the query cache), `storage/tokenStorage.ts`, `state/pendingOrderPayment.ts`, `state/pendingTopup.ts`, `i18n/customer.ts` (en and ta catalogues),
`tests/session_cache_isolation.test.ts`, `tests/br-16.test.ts`. Verified by grep: there is NO `Linking`/deep-link configuration, NO `AppState` listener, NO NetInfo/`onlineManager`
and NO `allowFontScaling`/`maxFontSizeMultiplier` handling in `roles/customer` or `shell` (the farmer role has AppState use only). Cases that depend on these are written as
"observe and record"; unmet expectations are gaps, not test errors.

| ID | Title | Preconditions | Steps | Expected | Type | Pri | Ref |
|---|---|---|---|---|---|---|---|
| CU-XCUT-001 | Access token expires between screens | Valid refresh token; expire access token server side | Navigate Orders -> Wallet | First 401 triggers exactly one `POST /auth/refresh`; original request replayed once with the new token; user sees no error or flicker | Func | P0 | `client.ts` |
| CU-XCUT-002 | Concurrent 401s collapse | Expire token; screen fires 4 requests at once (Wallet) | Open screen | One refresh call only (`refreshPromise` shared); all four replay and succeed | Edge | P0 | `refreshAuthTokens` |
| CU-XCUT-003 | Refresh token rejected | Refresh token revoked or expired | Trigger any call | Refresh fails -> tokens cleared -> routed to sign-in; draft cart or typed forms may be lost but no crash; no refresh loop (one attempt) | Sec | P0 | `client.ts` |
| CU-XCUT-004 | Replay is limited to one | Replayed request returns 401 again | Trigger | `_isRetry` stops a second refresh; error surfaces as sign-in flow, not an infinite loop | Edge | P0 | `client.ts` |
| CU-XCUT-005 | 401 on auth endpoints never refreshes | Wrong OTP; wrong current password | Submit | 401 shown as the normal OTP/credential error; no refresh call; no sign-out | Neg | P0 | `AUTH_SKIP_REFRESH_PATHS` |
| CU-XCUT-006 | Token expiry mid money flow | Token expires on wallet pay, top-up verify, transfer confirm, ticket create | Confirm each | Refresh then replay with the SAME `Idempotency-Key`; money moves once; no duplicate ticket | Sec | P0 | BR-128, BR-212, CLAUDE.md 2.4 |
| CU-XCUT-007 | Logout on another device | C-OK signed in on devices A and B; sign out on B (refresh token revoked server side) | Use A until the access token expires | A is signed out at the next refresh, tokens cleared, sign-in screen; no data of the user remains visible | Sec | P1 | `refreshAuthTokens` |
| CU-XCUT-008 | Logout clears caches | Signed in with orders, wallet, tickets cached | Log out, log in as C-OTHER | Query cache cleared; none of C-OK's orders, wallet, notifications, tickets or recipients visible even briefly; secure storage emptied | Sec | P0 | `auth.ts` `queryClient.clear`, `session_cache_isolation.test.ts` |
| CU-XCUT-009 | Pending payment survives logout correctly | Pending gateway order stored on device | Log out and in as C-OTHER | C-OTHER never sees or resumes C-OK's pending payment banner | Sec | P0 | `pendingOrderPayment.ts` |
| CU-XCUT-010 | Airplane mode toggled during a read | Orders list loading | Enable airplane mode, then disable | Error with Retry while offline; Retry succeeds when online; data not duplicated | Off | P1 | `NetworkError` |
| CU-XCUT-011 | Airplane mode during a write | Placing order, top-up, transfer, ticket | Go offline after tapping | Timeout (20 s checkout, 15 s transfer and ticket) then "offline / timed out, retry"; user is told the outcome may be unknown for money flows; retry reuses the key and never double-charges | Off | P0 | BR-150, BR-212 |
| CU-XCUT-012 | No auto-resume on reconnect | Offline error shown, then online | Wait | App does not silently replay a failed money write; user must tap retry (reads may refetch on reconnect only for notifications) | Off | P1 | `useUnreadCount` |
| CU-XCUT-013 | Slow network (3G, 1.5 s latency) | SLOW profile | Walk Home, Product, Cart, Checkout | Skeleton/spinners within 300 ms; no double submit; buttons disabled while pending; default 5 s deadline not hit by healthy requests, longer 15-20 s deadlines used for writes | Off | P1 | Conventions |
| CU-XCUT-014 | Request timeout rendering | Server hangs | Wait for deadline | `NetworkError` rendered with retry; the request is aborted (no late success overwriting newer state) | Off | P1 | `client.ts` |
| CU-XCUT-015 | App killed during checkout | Order placed, gateway sheet open | Force-kill; relaunch | Pending payment is rehydrated from storage within its payment window (fallback 30 min when `expiresAt` absent); user can resume or cancel; no second order created | Off | P0 | BR-304, BR-306, `pendingOrderPayment.ts` |
| CU-XCUT-016 | App killed during top-up | Gateway opened | Kill; relaunch; complete payment elsewhere | Pending top-up recovered; wallet credited exactly once, balance refetched | Off | P0 | `pendingTopup.ts`, BR-193 |
| CU-XCUT-017 | App killed during ticket create | Photos uploaded, not yet sent | Kill; relaunch | Draft is not persisted (in-memory form state): user restarts; uploaded orphans are server-side only; no half ticket exists | Off | P2 | `ContactSupportScreen` |
| CU-XCUT-018 | Background and resume with no AppState handling | Open Orders, background 30 min, return | Resume | No crash; data may be stale until the next focus/refetch (no `AppState` listener exists); expired token handled by CU-XCUT-001; record staleness as a gap | Off | P1 | grep result |
| CU-XCUT-019 | Low-memory kill and restore | Android 2 GB, many apps open | Background app, trigger memory pressure, reopen | Cold start restores session from secure storage and lands on Home; no white screen; cart restored from the server; unsaved checkout draft lost gracefully | Off | P1 | `tokenStorage.ts`, `performance_device_matrix.test.ts` |
| CU-XCUT-020 | Large lists on low-end device | 300 orders, 100 notifications, 100 tickets | Scroll quickly | No ANR; paged loading; memory stays under budget in the device matrix test; images lazy loaded | Off | P2 | `performance_device_matrix.test.ts` |
| CU-XCUT-021 | Language switch persists | `en` -> `ta` in settings | Switch; navigate every module; kill and relaunch | All visible strings change without restart where supported; choice persisted; server errors still render per code (`errors.ta.json`); money format unchanged | i18n | P1 | `i18n/customer.ts` |
| CU-XCUT-022 | Missing Tamil key fallback | A key absent from `ta` | Open that screen in `ta` | Falls back to English text, never a raw key such as `customer.xxx.yyy` | i18n | P1 | `createI18n` |
| CU-XCUT-023 | Layout with Tamil text | `ta`, Galaxy small screen | Walk Cart, Checkout, Wallet, Send money, Orders, Support, Notifications | No overlap or clipped buttons; two-line labels allowed; numerals and currency symbol consistent | i18n | P1 | CLAUDE.md 2.7 |
| CU-XCUT-024 | Server-written text locale | `ta` | View help articles, legal, notifications | Help and legal request the `ta` variant; notification text and ticket replies are shown as written (no client translation) | i18n | P2 | `useHelpArticles`, `fetchLegal` |
| CU-XCUT-025 | Locale change with data in flight | `en` -> `ta` while Help loading | Switch | Query keyed by locale; no mixed-language list | i18n | P2 | `helpQueryKeys` |
| CU-XCUT-026 | Screen reader labels on actions | TalkBack and VoiceOver | Traverse Cart, Checkout, Wallet, Orders, Support, Notifications | Every icon-only button has an `accessibilityLabel` (back, close, retry, remove photo, notification rows, tabs); no unlabeled "button" announcements | i18n | P1 | grep `accessibilityLabel` |
| CU-XCUT-027 | Screen reader status and errors | TalkBack | Trigger a form error on Contact support | Error banner has `accessibilityRole="alert"` and is announced; disabled Send is announced as disabled; loading spinners carry labels | i18n | P1 | `ContactSupportScreen` |
| CU-XCUT-028 | Font scaling 200 percent | OS font scale 2.0 | Walk checkout, wallet, orders, invoice | Record result: no `allowFontScaling` or cap is set, so text scales with the OS; verify no clipped totals, buttons stay tappable; raise gaps for fixed-height rows | i18n | P1 | grep result |
| CU-XCUT-029 | Touch target size and contrast | Default theme | Inspect icon buttons (36 px circles), tab pills, badges | Targets at least 44 pt effective (hitSlop allowed); text contrast from design tokens meets AA; unread dot not the only unread cue | i18n | P2 | `customerColors` |
| CU-XCUT-030 | Android hardware back | Each modal and screen | Press back | Modals close first (`onRequestClose`), then screen pops; checkout success modal back returns home, not into a paid checkout; no exit from a mid-payment state without confirmation | Func | P1 | `Modal onRequestClose` |
| CU-XCUT-031 | Back from deep stack | Home -> Product -> Cart -> Checkout -> Orders -> Track | Back repeatedly | Predictable stack; no loop between success screen and checkout; cart reflects the placed order | Func | P1 | `CustomerMainApp.tsx` |
| CU-XCUT-032 | Rotation and keyboard | Contact support, Send money | Rotate; open keyboard | Form keeps state; focused input visible (`keyboardShouldPersistTaps="handled"`); no state loss on rotation | Func | P2 | `ContactSupportScreen` |
| CU-XCUT-033 | Deep links not configured | Open `tohfa://orders/<id>` and an https link | Launch | Record result: no Linking config exists in the customer role, so links are ignored (app opens home or not at all); this is a gap, not a pass. In-app notification tap navigation (`notificationTarget`) is the only routing | Func | P1 | grep result |
| CU-XCUT-034 | Notification-target routing for unknown screen | `data` naming a screen the app lacks | Tap | Stays put; no navigation error | Neg | P2 | `notificationTarget` |
| CU-XCUT-035 | Error code to action map | Trigger WALLET_INSUFFICIENT, STOCK_UNAVAILABLE, CART_LOCK_EXPIRED, SLOT_FULL, RATE_LIMITED, OTP_EXPIRED, OTP_LOCKED | Each | Branches on `problem.code` only (never message text): topup, refresh cart, re-reserve, choose slot, wait with Retry-After, resend OTP | Func | P1 | `mapProblem` |
| CU-XCUT-036 | Correlation id on failures | Any 4xx/5xx | Inspect | Problem body has a correlation id and the request sent `x-correlation-id`; shown error does not leak stack traces or SQL | Sec | P2 | `client.ts`, CLAUDE.md 5 |
| CU-XCUT-037 | BR-16 sweep: orders list and detail | Orders from multiple farms | Capture `GET /orders` and `GET /orders/{id}` (also items, thumbnails) | No `farmerId`, farm name, village, GPS, FMB, farm photo at any depth; product shown by grade, badges and TOHFA branding | Sec | P0 | BR-16, `br-16.test.ts` |
| CU-XCUT-038 | BR-16 sweep: tracking | Tracking events for dispatch/delivery | Capture `GET /orders/{id}/tracking` | Events show warehouse or pickup point and status only; no farm location or driver-to-farm leg | Sec | P0 | BR-16 |
| CU-XCUT-039 | BR-16 sweep: invoice | Invoice detail and PDF | Capture `GET /invoices/{id}` and the PDF text | Seller TOHFA; `lines[].description` has no farm names; buyer is the customer only | Sec | P0 | BR-16, BR-16b |
| CU-XCUT-040 | BR-16 sweep: returns | Return created and listed | Capture return payloads and screens | No farm identity in reasons, photos metadata, status history or replies | Sec | P0 | BR-16 |
| CU-XCUT-041 | BR-16 sweep: support threads | Ticket with staff replies | Capture ticket detail | No farm identity; redacted messages arrive as `redacted: true` with text withheld | Sec | P0 | BR-16 |
| CU-XCUT-042 | BR-16 sweep: wallet and transfers | Ledger and transfer history | Capture `GET /wallets/me` ledger and transfers | Only masked counterparty display names; no farm data; no other customer's mobile number | Sec | P0 | BR-315, BR-16 |
| CU-XCUT-043 | BR-16 sweep: uploaded images | Support or return photo with GPS EXIF | Download the stored image and open metadata | EXIF/GPS stripped server side; app also downscales before upload | Sec | P0 | BR-16, CLAUDE.md 2.5 |
| CU-XCUT-044 | BR-16 sweep: logs and analytics | Run a full flow with logging on | Inspect device logs | No tokens, OTPs, signed URLs, phone numbers or farm data in logs | Sec | P1 | CLAUDE.md 2.5 |
| CU-XCUT-045 | Money formatting everywhere | Amounts Rs 0.10, 1,00,000.00, 0.00 | View in cart, checkout, wallet, invoices, tickets | Integer-paise based, two decimals, no float artefacts (0.30 not 0.30000000000000004); Indian grouping consistent across screens | Edge | P1 | CLAUDE.md 2.2, `utils/money.ts` |
| CU-XCUT-046 | Timezone handling | Device in UTC and in New York | View order times, slots, notifications, tickets | Business times (slots, notification day buckets, transfer limits) follow Asia/Kolkata; ticket times show device zone (documented difference) | Edge | P2 | `formatSupportDateTime`, `groupByIstDay` |
| CU-XCUT-047 | Rate limit handling | Trigger 429 on OTP, lookup, tickets | Repeat quickly | `RATE_LIMITED` shows wait guidance using Retry-After; no automatic hammering retries | Neg | P1 | `mapProblem` |
| CU-XCUT-048 | Clock skew | Device clock 1 day ahead | Open Orders, Notifications, Wallet | Expiry logic uses server `expiresAt`; day buckets may be off but no crash and no incorrect payment-window expiry | Edge | P2 | `pendingOrderPayment.ts` |

---

## 13. Gaps found while grounding sections 9 to 12

| Gap | Evidence | Effect on tests |
|---|---|---|
| No customer invoice list screen | `useInvoices` unused by any customer screen | CU-INV-022 tests the API only |
| No deep-link or Linking config in customer role | grep over `roles/customer` and `shell` | CU-XCUT-033 records the behaviour |
| No `AppState` handling | grep | CU-XCUT-018 records staleness on resume |
| No font-scale control | grep for `allowFontScaling` | CU-XCUT-028 is exploratory |
| Push notifications stubbed | `shell/notifications/push.test.ts` (`firebase-not-configured`) | CU-NTF-023 only; real push untested |
| Seller invoice fields default empty until configured | `invoices.ts` docblock (`invoice_seller_*`) | CU-INV-004; confirm config before release |
| Terms text is a seeded placeholder | BR-172 status | CU-LEG-007 release blocker |
| BR-211 is cited in code comments but has no heading in `docs/rules.md` | grep | Not cited as a BR ID in this document |

---

## 14. Counts (counted by grep of table rows)

| Section | Cases |
|---|---|
| 3. CHK - Checkout (quote, slots, pickup, place order) | 52 |
| 4. PAY - Payments (Razorpay, verify, pending-payment recovery, dev-only mock path) | 48 |
| 5. ORD - Order history, tracking, reorder, cancel | 42 |
| 6. RET - Returns | 23 |
| 7. WAL - Wallet: balance, history, top-up | 42 |
| 8. SND - Send money (wallet-to-wallet, OTP confirmed) | 45 |
| 9. SUP - Support tickets, help centre, contact, track request | 57 |
| 10. INV and LEG - Invoices, and legal documents (privacy policy, terms) | 35 |
| 11. NTF - Notifications screen (in-app list) | 24 |
| 12. XCUT - Cross-cutting behaviour (session, network, lifecycle, language, accessibility, privacy sweep) | 48 |
| **Total** | **416** |


---

# TOHFA Mobile App - Admin Roles Test Cases

Scope: the five admin shells inside `apps/mobile` (`src/roles/admin`, routed from `src/roles/farmer/App.tsx` via `adminShellForRole`, which is fail-closed: only the five exact role codes open a shell).

Roles: **SA** SUPER_ADMIN, **TA** TOHFA_ADMIN, **FA** FARMER_ADMIN, **MWA** MAIN_WH_ADMIN, **SWA** SUB_WH_ADMIN.

Ground truth: `docs/rbac.json`, `docs/rules.md` (BR ids cited only where they exist there), `docs/openapi.yaml`. Authorization is server-side (CLAUDE.md 2.1): every "hidden in UI" case is paired with a direct-API case. Cross-scope reads return an empty set (or the same 404 as an unknown id), never 403.

Method of classification: screens were opened in source and classified by whether they call an `api/*` module / hook (REAL), draw the design but disable or no-op the control because no endpoint backs it (NOT TESTABLE), or mix both (PARTIAL: only the wired parts have cases). Evidence is quoted from file docblocks and code.

---

## 1. Screen classification

### 1.1 REAL (API-wired) - full cases below

| Module | Evidence (screen -> api module) |
|---|---|
| Farmer applications: list, detail, approve, reject, request info | `screens/registration/Admin*Application*.tsx` -> `api/farmerApplications.ts` (`/admin/farmer-applications*`); tests `applications_*.test.tsx` |
| Certification verification | `screens/certifications/AdminCertVerificationScreen.tsx` -> `verifyCertification`, `useCertificationList`, `useAdminMutation` |
| Audits: schedule, bulk reschedule, inspect (start/score/findings/complete/red-flag), report (server PDF), tier thresholds | `screens/audits/*` -> `api/audits.ts` (`/admin/audits*`, `/admin/audit-tier-thresholds`); `GenerateAuditReportScreen` opens `GET /admin/audits/{id}/report` |
| Listing approval queue + approve/reject/counter-offer | `screens/listings/ListingApprovalQueueScreen.tsx` ("Live, not fixtures") -> `api/listings.ts`, `listingsHooks.ts` |
| Pricing: fair price view/history/set/bulk; retail price view | `screens/pricing/ceiling/*`, `history/*`, `dashboard/BulkPriceUpdateScreen`, `UpdateFairPriceScreen` -> `api/pricing.ts` |
| Purchase orders: list, detail, close-short, PO payout link | `screens/sales/PurchaseOrder*Screen`, `PurchaseSalesOrdersScreen` -> `api/purchaseOrders*`, `receiving.ts` |
| Goods receiving + QC + counter-offer | `warehouse/receiving-qc/*` -> `api/receiving.ts` (`/admin/goods-receipts*`) |
| Inventory: batches, stock ledger, allocations, low stock | `warehouse/inventory/*` -> `api/inventory.ts` |
| Stock verification (count), stock adjustments (create/approve/reject) | `warehouse/inventory/StockVerification*`, `PhysicalCount`, `VarianceReview`, `StockAdjustmentRequest`, `AdjustmentDetail` -> `api/stockVerifications.ts`, `stockAdjustments.ts` |
| Inter-warehouse transfers: list, initiate, approve, receive, cancel | `warehouse/transfers/*` -> `api/transfers.ts` (`/warehouse-transfers*`) |
| Warehouse sales (direct): quote, create, UPI confirm, cancel, history, market day, horeca/b2b read-only | `warehouse/sales-direct/*` -> `api/sales.ts` |
| Fulfilment: order list/detail, stock check, pack, ready-for-pickup (dispatch route), pickup OTP, cancel, issues | `warehouse/orders/*` -> `api/orders.ts` |
| Returns / RMA: list, inspect, approve, reject, wallet refund | `warehouse/returns-rma/*`, `finance/ReturnsRma*`, `sales/SalesReturnsRefundsScreen` -> `api/returns.ts` |
| Invoices: list, summary, detail, download | `warehouse/billing-invoices/*`, `finance/InvoicesGstBillingScreen` -> `api/invoices.ts` |
| Cash top-up: customer lookup, create top-up, fiscal tag, cap check | `warehouse/wallet-cashtopup/CashTopUp*`, `CustomerLookup*`, `Confirm*` -> `api/wallet.ts` |
| Wallet admin reads: transactions, flagged, summary | `TopUpHistoryScreen`, `WalletAttentionScreen` -> `api/walletAdmin.ts` |
| Payouts: dues, bulk create, approve (>10k), reject, intimate, batches list/detail | `finance/FarmerPayoutDues`, `PurchaseDuesPayouts`, `PayoutProcessing`, `PayoutBatchList`, `PayoutTransactionsList` -> `api/payoutDues.ts`, `payouts.ts`, `payoutBatches.ts` |
| Finance: expenses (list/add/detail/voucher), revenue, daily summary + cash close, P&L (derived from revenue + expense reports), financial dashboard, ledger view | `finance/Expenses*`, `AddExpense`, `SalesIncomeRevenue`, `ProfitLoss`, `PLStatement`, `FinancialDashboard`, `BasicAccountingLedger`, `warehouse/finance-expenses/*` -> `api/finance.ts` |
| GST filing report (read-only B2B invoice list) | `finance/GSTFilingReportDetailScreen` -> `GET /invoices?type=SALE_B2B` |
| Staff roster + attendance | `warehouse/staff-attendance/*` -> `api/staff.ts`, `attendance.ts` |
| Zones: list, detail, edit zone, transfer farmers | `zones/AdminZoneManagementScreen.tsx` -> `zonesHooks`, `zoneWritesHooks` (only edit + transfer-farmers reach the server) |
| Settings: profile hub, session/security, notification settings; audit-log list | `settings/TohfaAdminSettingsScreen` -> `api/profile.ts`; `system-settings/AuditLogListScreen` -> `GET /admin/audit-log` |
| Approvals inbox (aggregated read) | `dashboard/ApprovalsInboxScreen` -> farmerApplications, listings, stockAdjustments, transfers, promotions |

### 1.2 NOT TESTABLE - mock / placeholder / no endpoint

| Item | Evidence |
|---|---|
| Retail price Save (edit drawer) | `pricing/retail/RetailEditDrawer.tsx`: "Save is not wired: POST /retail-prices requires `effectiveFrom`..."; "DESIGN-ONLY ... Save control stays disabled". `createRetailPrice` exists in api but no screen calls it |
| Pricing home KPI tiles | `pricing/home/MarketPricingHomeScreen.tsx`: "236 / 182 / 24 / 17 the mock-up shows were sample data" (replaced by dashes) |
| Pricing filter fields Current/Scheduled/Historical | `PricingFilterSheet.tsx`: "no API filter (drawn disabled)" |
| Purchase order create | `purchase.order.create` exists in rbac.json; `api/purchaseOrders.ts` exports only list/detail; no create screen |
| Manual journal entry | `finance/AddManualJournalEntryScreen.tsx`: "no journal or general-ledger write endpoint ... Post is drawn unavailable" |
| Payment methods configuration | `finance/PaymentMethodsScreen.tsx`: no api import, local state only (`payment.method.configure`; no route) |
| GST Accounting hub values / GSTR-1 JSON export | `GSTAccountingScreen.tsx` no api; `GSTFilingReportDetailScreen`: "No GST amount, rate or split is computed ... dashed. The GSTR-1 JSON export has no endpoint" |
| Daily cash reconcile variance save | `wallet-cashtopup/DailyCashSummaryScreen.tsx`: "Reconcile Cash variance save were fixtures" (cash-close API exists under Finance and is covered there) |
| Payout approval detail values | `dashboard/ApprovalDetailPayoutScreen.tsx`: no payout read in screen; every row dashed, buttons live only when host passes handlers (approve action is covered via `PayoutProcessingScreen`) |
| Generate Invoice wizard (3 screens) | `warehouse/availability.ts` `EXCLUDED_BILLING_ROUTES`: "no create-invoice route ... these screens only hold sample data" |
| Order delivery prep / dispatch to delivery partner | `AREAS_WITHOUT_API: ['orderDelivery']` (pickup only, BR-21 open contradiction 3) |
| Stock movement detail | `inventory/MovementDetailScreen.tsx`: "GET /admin/stock-ledger/{id} exists in the API but is not wired yet" |
| System configuration (session, fees, thresholds) | `system-settings/SystemConfigurationScreen.tsx`: "no endpoint ... every field dashed, every control disabled". NOTE spec gap: `/admin/system-config` exists in openapi.yaml (lines 25598, 25622) and `api/systemConfig.ts` wraps it, but the screen does not use it |
| Integration keys | `IntegrationKeysScreen.tsx`: `system.integration_key.manage` has no route; empty state only |
| Emergency DB export | `EmergencyExportScreen.tsx`: `system.db_export.raw` has no route; Export disabled |
| Zone create / deactivate / farmer assign (single, bulk) / export / locations / manager assign / archive | `AdminZoneManagementScreen.tsx` ~L492: handlers are `notifyUnavailable` |
| Application FMB verify toggle, KYC completeness column | `registration/detail/FarmSection.tsx`: "verifying an FMB has no endpoint" (API client has `/fmb-review` but the UI does not call it); `AdminPendingApplicationsScreen`: "DESIGN-ONLY: no endpoint yet" |
| Farmer detail: plot/soil verify, flag, rating edit save, request correction | `farmers/detail/*`: "DESIGN-ONLY: no endpoint yet ... Confirm never succeeds" |
| Audit report fallback sample | `audits/AuditReportScreen.tsx`: `DEFAULT_REPORT` sample, never sent to server (the real path is `GenerateAuditReportScreen`) |
| Wallet flow doc claims "sample screens" (Top-Up History, Needs Attention) | `WalletFlow.tsx` docblock says sample; code in both screens calls `walletAdmin` with "No sample fallback". Docblock is stale; cases written against the code |
| Audit report history list | `AuditReportHistoryScreen`: "SPEC GAP: docs/openapi.yaml defines no endpoint for listing audit report history" |
| Customer-directory fixtures | `warehouse/customers/fixtures.ts`, `storage-ops/fixtures.ts` (out of requested scope) |

### 1.3 Counts (module-level)

| Class | Count |
|---|---|
| REAL modules (section 1.1) | 24 |
| PARTIAL (real core + not-testable parts, tracked in both tables) | 9: pricing, purchase orders, finance, GST, cash top-up, payouts, zones, settings, farmer applications |
| NOT TESTABLE items (section 1.2) | 22 |

(File-level totals: about 470 admin screen/component `.tsx` files were scanned; role shells all wired through `App.tsx` `AdminMain`.)

---

## 2. Conventions

- Priority: P0 = money, authorization, data-integrity; P1 = core workflow; P2 = display/edge.
- "API check" = verify the HTTP result directly (curl/Postman) with the role's token in addition to the UI.
- Mutations marked **[IDEM]** need an `Idempotency-Key` header; **[AUDIT]** must write an `audit_log` row in the same transaction (query `GET /admin/audit-log`, `auditlog.view`).
- Seed assumption: dev seed gives one user per role; FA user is linked to a farmer account that owns a listing ("own listing").

---

## 3. RBAC matrix (from `docs/rbac.json`)

A = all, O = own, V = view only (read-only), C = conditional (predicate), - = denied.

| Module / permission code | SA | TA | FA | MWA | SWA |
|---|---|---|---|---|---|
| Applications list/view `farmer.application.list_pending/view` | A | A | V | - | - |
| Application approve `farmer.application.approve` | A | A | V (no mutation) | - | - |
| Application reject/request_info/verify_document/verify_fmb/advance/add_note | A | A | - | - | - |
| Certification `certification.view/manage_any/mark_verified/verify_via_portal` | A | A | - | - | - |
| Audit view `audit.view` | A | A | C (OWN_ZONE_ONLY) | - | - |
| Audit schedule/findings/red-flag/score | A | A | - | - | - |
| Audit conduct `audit.conduct` | A | A | C (SUPPORT_ONLY) | - | - |
| Audit report `audit.report.generate` | A | A | A | - | - |
| Audit tier thresholds `audit.tier.configure_thresholds` | A | - | - | - | - |
| Listing queue `listing.queue.view_pending` | A | A | O | V | V |
| Listing approve/reject/counter `listing.approve/reject/counter_offer.send` | A | A | C (NOT_OWN_LISTING) | - | - |
| Fair price view `pricing.fair_price.view` | A | A | A | V | V |
| Fair price set/bulk `pricing.fair_price.set/bulk_update` | A | - | - | - | - |
| Retail view `pricing.retail_price.view` | A | A | V | V | V |
| Retail set `pricing.retail_price.set` | A | - | - | - | - |
| Purchase order view/close_short | A | A | - | A | O |
| Purchase order create | A | A | - | - | - |
| Goods receipt / QC / counter-offer `inventory.goods_receipt.record`, `quality_check.perform`, `quality.counter_offer` | A | A | - | A | A* |
| Batch view `inventory.batch.view` | A | A | - | A | O |
| Stock ledger `inventory.stock_ledger.view_own` | A | A | V | A | O |
| Stock adjustment create `inventory.stock_adjustment.create` | A | A | - | A | O |
| Stock adjustment approve/reject `inventory.stock_adjustment.approve` | A | A | - | A | - |
| Stock verification `inventory.stock_verification.perform` | A | A | - | A | O |
| Transfer view `transfer.inter_warehouse.view` | A | A | - | A | O |
| Transfer initiate `transfer.inter_warehouse.initiate` (BR-26) | A | - | - | A | - |
| Transfer receive `transfer.inter_warehouse.receive` | A | A | - | A | A* |
| Transfer high-value approve `transfer.high_value.approve` | A | - | - | - | - |
| Sales create/cancel `sales.sale.create/cancel`, `payment.record` | A | A | - | - | O |
| Sales history/dashboard/market-day/horeca/b2b view | A | A | - | O | O |
| Orders list `order.list.view_all` | A | A | - | A | O |
| Pack/dispatch/cancel `order.mark_packed/dispatch/cancel` | A | A | - | A | O |
| Pickup OTP verify `order.pickup_otp.verify` (BR-20) | A | A | - | A | A* |
| Returns `rma.request.process` | A | A | - | A | A* |
| Refund approve / wallet `rma.refund.approve/wallet_process` | A | A | - | A | O |
| Refund bank `rma.refund.bank_process` | A | A | - | - | - |
| Invoice view `invoice.view_own` | A | A | - | A | O |
| Invoice create `invoice.create` | A | A | - | A | A* |
| Cash top-up `wallet.cash_topup.process`, `fiscal_tag` | A | A | - | A | A* |
| Wallet admin ledger `wallet.admin.view` (not in the extract: verify code in rbac.json) | ? | ? | ? | ? | ? |
| Payout view/dues/initiate/mark_paid `payout.view`, `dues.view`, `farmer.initiate` | A | A | - | - | - |
| Payout approve >10k `payout.approve_above_10k` | A | - | - | - | - |
| Payout escalate `payout.escalate_above_10k` | A | A | - | - | - |
| Payout reject `payout.reject` | A | - | - | - | - |
| Expense / cash close `finance.expense.log`, `finance.cash_close.manage` | A | A | - | A | O |
| Finance dashboard `finance.dashboard.view` | A | A | - | V | O |
| P&L `finance.pnl.view` | A | A | - | - | - |
| Sales income `finance.sales_income.view` | A | A | - | O | O |
| Payment methods `payment.method.configure` | A | - | - | - | - |
| Staff list `admin.staff.list_view` | A | A | - | O | O |
| Staff manage `admin.staff.manage` | A | A | - | O | - |
| Attendance view / mark / correct | A/A/A | A/-/- | -/-/- | O/O/O | O/O/- |
| Zones view `zone.view` | A | A | O (OWN_ZONE_ONLY) | A | A |
| Zone manage `zone.manage` | A | A | - | - | - |
| Market schedule `market.schedule.manage` | A | A | - | - | - |
| System config / integration keys / raw DB export | A | - | - | - | - |
| Audit log view `auditlog.view` | A | A | - | O | O |
| Audit log export `auditlog.export` | A | - | - | - | - |
| Report export `report.export.file` | A | A | V | V | O |

`A*` = rbac.json says `all` but BR-30 scopes SWA to its own warehouse; tests AD-RBAC-020..024 assert the server behaviour and flag any mismatch as a spec gap.

### 3.1 RBAC and cross-scope cases

| ID | Title | Role | Preconditions | Steps | Expected | Type | Pri | Permission / endpoint |
|---|---|---|---|---|---|---|---|---|
| AD-RBAC-001 | Each shell opens only for its exact role code | all | Server returns role code | Login as each of 5 roles | SA->SuperAdmin shell, TA->Tohfa, FA->FarmerAdmin, MWA->MainWarehouse, SWA->SubWarehouse | Functional | P0 | `adminShellForRole`; `/auth/login` |
| AD-RBAC-002 | Unknown / aliased role code gets no admin shell | n/a | Token with role `super_admin` (case) or `ADMIN` | Login | "Unsupported" branch, never SA dashboard | Security | P0 | `adminShellForRole` returns null |
| AD-RBAC-003 | Multi-role account (TOHFA_ADMIN + FARMER_ADMIN) | TA/FA | Dev seed user 4 | Login | Opens the first admin role server lists; no role picker (known limit); no privilege of the other role leaks | Edge | P1 | `preferredRoleForSelection` |
| AD-RBAC-004 | Role switch mid-flow: sign out then sign in as lower role | SA->SWA | SA on payout screen | Sign out, sign in as SWA | Stack reset to new shell; no cached SA queries/data visible; payout screens unreachable | Security | P0 | App.tsx sign-out resets `lastAdminRole` |
| AD-RBAC-005 | Role switch mid-flow: demote account while session active | SA->TA | SA token live; admin demotes user server-side | Perform SA-only action after demotion | 403 from server; UI shows error, no partial state | Security | P0 | `payout.approve_above_10k` |
| AD-RBAC-006 | Token expiry mid-flow triggers silent refresh | any | Access token expired | Tap any list | One `/auth/refresh`, original call retried, concurrent 401s collapse to a single refresh | Functional | P0 | shell client |
| AD-RBAC-007 | Refresh token expired mid-mutation | any | Both tokens expired | Submit a mutation | Sign-out to login; mutation not applied twice; on re-login retry with same Idempotency-Key replays safely | Negative | P0 | shell client + [IDEM] |
| AD-RBAC-008 | Hidden button is not a permission (direct API) | MWA/SWA/FA/TA | Token of each | Call SA-only endpoints directly (`POST /fair-prices`, `/retail-prices`, `/admin/payouts/{id}/approve`, `/admin/system-config/{key}`) | 403 `FORBIDDEN`; no data change | Security | P0 | per code |
| AD-RBAC-009 | FA sees only own zone applications / farmers | FA | Farmers in zones Z1 (FA's) and Z2 | List audits, farmers, listing queue | Only Z1 rows; Z2 absent | Security | P0 | `audit.view` OWN_ZONE_ONLY |
| AD-RBAC-010 | FA cross-zone read by id returns empty/404, not 403 | FA | Audit id in Z2 | `GET /admin/audits/{id}` | Same 404 as unknown id (no existence leak) | Security | P0 | CLAUDE.md 2.1 |
| AD-RBAC-011 | FA cross-zone write rejected | FA | Audit/farmer in Z2 | Attempt support action on Z2 audit | 403 per predicate `onViolation: reject_403` (writes), nothing changed | Security | P0 | `audit.conduct` SUPPORT_ONLY |
| AD-RBAC-012 | FA cannot approve own listing | FA | FA-linked farmer owns PENDING listing L1 | Open queue / `POST /admin/listings/L1/approve` | Not actionable in UI; API 403 `SELF_APPROVAL_FORBIDDEN` (BR-29a); listing state unchanged. NOTE rbac.json names predicate `NOT_OWN_LISTING` but the error code in `errors.ts` is `SELF_APPROVAL_FORBIDDEN`; there is no `NOT_OWN_LISTING` error code | Security | P0 | `listing.approve` |
| AD-RBAC-013 | FA cannot reject / counter own listing | FA | Same | `reject`, `counter-offers` on L1 | Same denial on both (BR-29c) | Security | P0 | `listing.reject`, `listing.counter_offer.send` |
| AD-RBAC-014 | Own listing auto-routed to another admin | SA/TA | L1 as above | Open SA queue | L1 present with `routed_reason: self_approval` (BR-29b) | Functional | P1 | `listing.queue.view_pending` |
| AD-RBAC-015 | FA approves another farmer's listing in own zone | FA | Listing by other farmer | Approve | Succeeds (conditional allow) + audit row | Functional | P1 | `listing.approve` |
| AD-RBAC-016 | SWA sees only own warehouse data (batches, orders, ledger, transfers, adjustments, counts, expenses, staff) | SWA | Two warehouses W1 (SWA), W2 | Browse each module; pass `warehouseId=W2` filter | W2 rows never appear; filter gives empty page, not 403 | Security | P0 | BR-30; BR-107c |
| AD-RBAC-017 | SWA direct fetch of W2 object by id | SWA | W2 batch/order/adjustment/count id | GET by id | 404 identical to unknown id | Security | P0 | BR-30 |
| AD-RBAC-018 | SWA transfers: only those touching own warehouse | SWA | Transfers W2->W3 and W2->W1 | List | Only W2->W1; W2->W3 and unknown id both 404 (BR-102h) | Security | P0 | `transfer.inter_warehouse.view` |
| AD-RBAC-019 | MWA sees all warehouses | MWA | | Open warehouse selector | All warehouses selectable | Functional | P1 | BR-24 |
| AD-RBAC-020 | SWA GRN, QC, counter-offer scoped to own warehouse despite rbac `all` | SWA | PO for W2 | `POST /admin/goods-receipts` for W2 PO | Not allowed (404/403); flag as spec gap if allowed | Security | P0 | `inventory.goods_receipt.record` |
| AD-RBAC-021 | SWA pickup OTP only for own warehouse orders | SWA | Order in W2 | `POST /admin/orders/{id}/verify-otp` | 404/403, no status change | Security | P0 | `order.pickup_otp.verify` |
| AD-RBAC-022 | SWA returns / invoices / cash top-up scoped | SWA | W2 data | Access | Own warehouse only | Security | P1 | `rma.request.process`, `invoice.create`, `wallet.cash_topup.process` |
| AD-RBAC-023 | SWA cannot approve stock adjustment (own or other) | SWA | Pending adjustment | Approve/reject UI + API | UI absent; API 403 `FORBIDDEN` at permission gate before self-approval check (BR-37a) | Security | P0 | `inventory.stock_adjustment.approve` |
| AD-RBAC-024 | SWA cannot initiate transfer | SWA | | `POST /warehouse-transfers` | 403 (BR-26b) | Security | P0 | `transfer.inter_warehouse.initiate` |
| AD-RBAC-025 | TA cannot initiate transfer | TA | | Same | 403 (BR-26a) | Security | P0 | same |
| AD-RBAC-026 | Menu per role matches matrix | all | | Open More/Dashboard per role | Rows drawn only for held codes (Settings hub, finance, payouts, audits); warehouse roles have no Payouts/Pricing-set/Zones-manage/System | Functional | P1 | `makeCan` |
| AD-RBAC-027 | Missing `can` fails closed | any | `can` undefined | Render Settings | Sensitive rows hidden/disabled | Security | P1 | TohfaAdminSettingsScreen |
| AD-RBAC-028 | UI role fallback is not authority | MWA | | Compare `FinanceManagementFlow` `role === 'SUPER_ADMIN'` fallback for payment methods | A non-SA token never succeeds against API even if UI shows the row (note: client-side role check exists) | Security | P2 | `payment.method.configure` |

---

## 4. Module test cases

### 4.1 Farmer applications (AD-APP) - SA, TA (FA view)

| ID | Title | Role | Preconditions | Steps | Expected | Type | Pri | Permission / endpoint |
|---|---|---|---|---|---|---|---|---|
| AD-APP-001 | List pending applications | SA,TA | Applications in SUBMITTED/DOCS_REVIEW | Open Applications | Rows with applicant name, status; paged | Functional | P1 | `farmer.application.list_pending` GET `/admin/farmer-applications` |
| AD-APP-002 | Status filter uses allowed values only | SA | | Apply each filter | DRAFT never offered (422 otherwise); results match status | Functional | P2 | same |
| AD-APP-003 | FA read-only list/detail | FA | | Open list and detail | Visible; approve/reject/request-info controls absent | Security | P1 | `farmer.application.view` |
| AD-APP-004 | FA direct approve | FA | | `POST .../approve` | 403, status unchanged | Security | P0 | `farmer.application.approve` |
| AD-APP-005 | SWA/MWA denied | MWA,SWA | | List via API | 403 | Security | P0 | list_pending |
| AD-APP-006 | Open detail | SA | | Tap application | Applicant, farm, documents, tracking sections load from API by id (no fixture phone) | Functional | P1 | `farmer.application.view` |
| AD-APP-007 | Approve application | SA | Status eligible | Approve, confirm | Status APPROVED; farmer account created per server; toast; list updates [IDEM][AUDIT] | Functional | P0 | `farmer.application.approve` POST `.../approve` |
| AD-APP-008 | Approve double-tap / replay | SA | | Tap twice / replay key | One approval; same response; one audit row | Edge | P0 | [IDEM] |
| AD-APP-009 | Concurrent approve by two admins | SA,TA | Same application | Both approve at once | Exactly one 200; other gets 409 `INVALID_STATE_TRANSITION` (or idempotent same result); one audit row | Edge | P0 | same |
| AD-APP-010 | Approve already approved | SA | APPROVED | Approve | 409, no change | Negative | P1 | same |
| AD-APP-011 | Reject with reason code | SA | | Choose reason (DOCUMENTS_INVALID etc.), submit | REJECTED; reason persisted [IDEM][AUDIT] | Functional | P0 | `farmer.application.reject` |
| AD-APP-012 | Reject without reason / OTHER without text | SA | | Submit | Validation error, nothing sent | Negative | P1 | same |
| AD-APP-013 | Request more info with items | SA | | Select items (e.g. FMB_SKETCH), note, submit | INFO_REQUESTED; farmer notified [IDEM][AUDIT] | Functional | P1 | `farmer.application.request_info` |
| AD-APP-014 | Request info with no items | SA | | Submit | Blocked | Negative | P1 | same |
| AD-APP-015 | Document review (verify/reject a doc) | SA,TA | Doc uploaded | Review doc | Doc status updates via API; tracking section reflects | Functional | P1 | `farmer.application.verify_document` |
| AD-APP-016 | KYC / FMB verify toggle | SA | | Tap FMB status | NOT TESTABLE (no endpoint wired in UI); API `/locations/{loc}/fmb-review` testable directly: API check only | Functional | P2 | `farmer.application.verify_fmb` |
| AD-APP-017 | Add note | SA | | Add note | Saved; appears in tracking [IDEM] | Functional | P2 | `farmer.application.add_note` |
| AD-APP-018 | Mutation audit rows | SA | | Do 007, 011, 013 | One `audit_log` row each, same transaction, actor and application id masked of PII | Security | P0 | `auditlog.view` |
| AD-APP-019 | Network failure on approve | SA | Offline | Approve | Visible retry; retry uses same Idempotency-Key; no duplicate | Negative | P1 | [IDEM] |
| AD-APP-020 | Rejected application cannot be approved without re-open | SA | REJECTED | Approve | 409 | Negative | P1 | approve |

### 4.2 Certification verification (AD-CERT) - SA, TA

| ID | Title | Role | Preconditions | Steps | Expected | Type | Pri | Permission / endpoint |
|---|---|---|---|---|---|---|---|---|
| AD-CERT-001 | List certifications | SA,TA | PGS/NPOP/OTHER records | Open Certification Verification | Items with farmer name, type, status UNVERIFIED/VERIFIED/REJECTED | Functional | P1 | `certification.view` GET `/admin/certifications` |
| AD-CERT-002 | Verify a certification | SA | UNVERIFIED | Verify | Status VERIFIED; list refresh [AUDIT] | Functional | P0 | `certification.mark_verified` POST `/admin/certifications/{id}/verify` |
| AD-CERT-003 | Reject / unverify | SA | VERIFIED | Unverify | UNVERIFIED/REJECTED; listing block rules (certification.block_listings) apply | Functional | P1 | same |
| AD-CERT-004 | OTHER type needs custom name | SA | | View OTHER cert | `customTypeName` shown; null for PGS/NPOP (BR-48i if present in rules.md) | Edge | P2 | `certification.view` |
| AD-CERT-005 | FA/MWA/SWA denied | FA,MWA,SWA | | API call | 403 | Security | P0 | `certification.view` |
| AD-CERT-006 | Admin payload never reaches customer | n/a | | Check customer catalog response | No `farmerId` (BR-16) | Security | P0 | allow-list serializer |
| AD-CERT-007 | Compliance tiers screen | SA,TA | | Open tiers | Tier summary loads from farmer summary API | Functional | P2 | `farmer.rating.view` |

### 4.3 Audits (AD-AUD) - SA, TA (FA scoped)

| ID | Title | Role | Preconditions | Steps | Expected | Type | Pri | Permission / endpoint |
|---|---|---|---|---|---|---|---|---|
| AD-AUD-001 | Audit list / calendar | SA,TA | | Open Audits | Rows from server, calendar markers | Functional | P1 | `audit.view` GET `/admin/audits` |
| AD-AUD-002 | Schedule an audit | SA,TA | Farmer without audit this quarter | Fill form, submit | Audit SCHEDULED [IDEM?][AUDIT] | Functional | P0 | `audit.schedule` POST `/admin/audits` |
| AD-AUD-003 | Second audit same quarter | SA | Quarter taken | Schedule | 409 `AUDIT_QUARTER_TAKEN` (BR-03a) shown | Negative | P0 | same |
| AD-AUD-004 | Reschedule single / bulk | SA | | Edit date; bulk reschedule | Dates updated; conflicts reported | Functional | P1 | `audit.schedule` PATCH, POST bulk-reschedule |
| AD-AUD-005 | Cancel audit | SA | SCHEDULED | Cancel | CANCELLED [AUDIT] | Functional | P1 | POST `.../cancel` |
| AD-AUD-006 | Start inspection | SA,TA | SCHEDULED | Start | IN_PROGRESS | Functional | P1 | `audit.conduct` POST `.../start` |
| AD-AUD-007 | Score 10 categories x 10 points | SA,TA | In progress | Enter scores, save | Total 0-100; tier from config (BR-06, BR-04b: 0-49 POOR, 50-69 MODERATE, 70-84 GOOD, 85-100 EXCELLENT) | Functional | P0 | `audit.score.categories` PUT `.../scores` |
| AD-AUD-008 | Score out of range | SA | | Enter 11 or -1 | Rejected client and server | Negative | P1 | same |
| AD-AUD-009 | Log / edit finding | SA,TA | | Add finding, edit | Saved; major count persisted (BR-05a) | Functional | P1 | `audit.findings.log` |
| AD-AUD-010 | Complete audit | SA,TA | Scores + findings | Complete | COMPLETED; farm rating/tier updated; report available | Functional | P0 | `audit.conduct` POST `.../complete` |
| AD-AUD-011 | Complete with missing scores | SA | | Complete | Server validation error, state unchanged | Negative | P1 | same |
| AD-AUD-012 | Red flag / clear | SA,TA | | Raise, clear | Only by explicit action (BR-05b); [AUDIT] | Functional | P1 | `audit.red_flag.manage` |
| AD-AUD-013 | Generate / view report | SA,TA,FA | Completed audit | Generate | Server-rendered report opens in viewer; fresh signed URL each tap | Functional | P1 | `audit.report.generate` GET `.../report` |
| AD-AUD-014 | No fake download | SA | | Open preview with no audit id | Sample report never sent / no success without file | Negative | P1 | audit_report_no_fake_download test |
| AD-AUD-015 | Tier thresholds edit | SA | | Change thresholds, save | Persisted; BR-04a mapping changes | Functional | P1 | `audit.tier.configure_thresholds` PATCH |
| AD-AUD-016 | TA cannot edit thresholds | TA | | UI + API | Hidden; 403 | Security | P0 | same |
| AD-AUD-017 | FA sees only own-zone audits | FA | | List | Own zone only | Security | P0 | `audit.view` OWN_ZONE_ONLY |
| AD-AUD-018 | FA support-only: cannot score/log/finalise | FA | Own-zone audit | Score, log finding, complete via API | 403 (SUPPORT_ONLY); actor stored as support_user_id | Security | P0 | `audit.score.categories` |
| AD-AUD-019 | MWA/SWA denied | MWA,SWA | | API | 403 | Security | P0 | `audit.view` |
| AD-AUD-020 | Concurrent complete by two admins | SA,TA | Same audit | Both complete | One wins; other 409; one audit row | Edge | P0 | complete |
| AD-AUD-021 | Audit mutation logged | SA | | Schedule, cancel, complete | audit_log row each | Security | P0 | `auditlog.view` |
| AD-AUD-022 | Report history list | SA | | Open report history | NOT TESTABLE (spec gap) | n/a | P2 | n/a |

### 4.4 Listing approval queue and counter-offers (AD-LST)

| ID | Title | Role | Preconditions | Steps | Expected | Type | Pri | Permission / endpoint |
|---|---|---|---|---|---|---|---|---|
| AD-LST-001 | Queue shows PENDING_APPROVAL only | SA,TA | Mixed statuses | Open queue | Only pending rows | Functional | P1 | `listing.queue.view_pending` GET `/admin/listings` |
| AD-LST-002 | Approve | SA,TA | Price <= ceiling | Approve | APPROVED, goes live; stores fair_price_id (BR-07b) [IDEM][AUDIT] | Functional | P0 | `listing.approve` |
| AD-LST-003 | Approve price above ceiling | SA | Ceiling lowered after submission (admin edits) | Approve | 422 `PRICE_ABOVE_CEILING` shown (BR-07) | Negative | P0 | same |
| AD-LST-004 | Reject with reason | SA,TA | | Reject sheet, reason | REJECTED; `rejection_reason_code` persisted (BR-29d) [IDEM][AUDIT] | Functional | P0 | `listing.reject` |
| AD-LST-005 | Counter-offer | SA,TA | | Enter price/kg + qty + message | Offer created, 24h window (BR-10) [IDEM][AUDIT] | Functional | P0 | `listing.counter_offer.send` POST `.../counter-offers` |
| AD-LST-006 | Counter-offer above ceiling | SA | | Price > ceiling | 422 `PRICE_ABOVE_CEILING` (BR-07d) | Negative | P0 | same |
| AD-LST-007 | Counter-offer missing price/qty | SA | | Submit | Blocked (spec requires both) | Negative | P1 | same |
| AD-LST-008 | Farmer counter-back limit | SA | Farmer countered 3 times | Farmer attempts 4th | 409 `COUNTER_LIMIT_REACHED` (BR-11a) | Edge | P1 | server |
| AD-LST-009 | Response after expiry | n/a | offer expired | Farmer responds at +1s | 409 `COUNTER_OFFER_EXPIRED` (BR-10a) | Edge | P1 | server |
| AD-LST-010 | Concurrent approval by two admins | SA,TA | Same listing | Both approve | One 200; second 409 or idempotent; single audit and single state change | Edge | P0 | approve |
| AD-LST-011 | Approve vs reject race | SA,TA | | Approve and reject simultaneously | Exactly one terminal state | Edge | P0 | approve/reject |
| AD-LST-012 | Replay approve key | SA | | Replay | Same response, one change | Edge | P0 | [IDEM] |
| AD-LST-013 | FA own listing (approve/reject/counter) | FA | Own listing | Each action | 403 `SELF_APPROVAL_FORBIDDEN`; unchanged (see AD-RBAC-012/013) | Security | P0 | `listing.*` |
| AD-LST-014 | FA queue is own scope | FA | | Open | Own-scope rows only (`O`) | Security | P1 | `listing.queue.view_pending` |
| AD-LST-015 | MWA/SWA read-only | MWA,SWA | | Open queue; approve via API | View allowed; approve 403 | Security | P0 | `listing.approve` |
| AD-LST-016 | Pending listing not visible to customers | n/a | | Check catalog | Absent; no farm data (BR-16) | Security | P0 | catalog |
| AD-LST-017 | Approval inbox aggregation | SA | | Open Approvals inbox | Kinds shown only where role holds read+decide code | Functional | P2 | `admin.approvals.view` |

### 4.5 Pricing (AD-PRC)

| ID | Title | Role | Preconditions | Steps | Expected | Type | Pri | Permission / endpoint |
|---|---|---|---|---|---|---|---|---|
| AD-PRC-001 | View fair price ceilings | SA,TA,FA,MWA,SWA | | Open ceiling screen | List by crop/grade | Functional | P1 | `pricing.fair_price.view` GET `/fair-prices` |
| AD-PRC-002 | Price history requires crop | SA | | Open history | cropId passed; otherwise 4xx | Functional | P2 | GET `/fair-prices/history` |
| AD-PRC-003 | Set fair price (SA) | SA | | Enter price, save | New ceiling; effective for new listings; old accepted listings unaffected (BR-07c) [IDEM][AUDIT] | Functional | P0 | `pricing.fair_price.set` POST `/fair-prices` |
| AD-PRC-004 | Money precision | SA | | Enter 100.10, 0.1+0.2 style values | Stored as integer paise, no float drift | Edge | P0 | Money type |
| AD-PRC-005 | Negative / zero / non-numeric price | SA | | Save | Blocked | Negative | P1 | same |
| AD-PRC-006 | Bulk update preview and apply | SA | | Load bulk screen, preview, apply | Preview matches applied result; atomic [IDEM][AUDIT] | Functional | P0 | `pricing.fair_price.bulk_update` POST `/fair-prices/bulk` |
| AD-PRC-007 | TA/FA/MWA/SWA cannot set | TA,FA,MWA,SWA | | Controls + API | Absent; 403 | Security | P0 | `pricing.fair_price.set` |
| AD-PRC-008 | Retail price list | SA,TA,FA,MWA,SWA | | Open retail | Items; retail <= ceiling (BR-09) | Functional | P1 | `pricing.retail_price.view` GET `/retail-prices` |
| AD-PRC-009 | Retail price Save | SA | | Open drawer | NOT TESTABLE (Save disabled). API check: `POST /retail-prices` above ceiling -> 422 (BR-09) | Negative | P0 | `pricing.retail_price.set` |
| AD-PRC-010 | Retail set denied to TA | TA | | API | 403 | Security | P0 | same |
| AD-PRC-011 | Replay set key | SA | | Replay | One row | Edge | P0 | [IDEM] |
| AD-PRC-012 | Concurrent ceiling change vs listing approval | SA,TA | | Lower ceiling while TA approves | Approve validated against ceiling in effect; consistent result | Edge | P1 | BR-07 |

### 4.6 Purchase orders (AD-PO) - SA, TA, MWA, SWA(own)

| ID | Title | Role | Preconditions | Steps | Expected | Type | Pri | Permission / endpoint |
|---|---|---|---|---|---|---|---|---|
| AD-PO-001 | List purchase orders | SA,TA,MWA | | Open | Rows with status | Functional | P1 | `purchase.order.view` GET `/admin/purchase-orders` |
| AD-PO-002 | SWA sees own warehouse POs only | SWA | POs W1,W2 | Open | Only W1 | Security | P0 | BR-30 |
| AD-PO-003 | PO detail | SA | | Open | Lines, expected qty, received qty; no farm identity beyond admin context | Functional | P1 | GET `.../{id}` |
| AD-PO-004 | Close short | MWA | PARTIALLY_RECEIVED | Close short with reason | Order closed; shortfall recorded (BR-310) [IDEM?][AUDIT] | Functional | P1 | `purchase.order.close_short` POST `.../close-short` |
| AD-PO-005 | Close short without reason | MWA | | Submit | Validation error | Negative | P1 | same |
| AD-PO-006 | SWA close short other warehouse | SWA | W2 PO | API | 404 | Security | P0 | same |
| AD-PO-007 | FA denied | FA | | API | 403 | Security | P0 | `purchase.order.view` |
| AD-PO-008 | Create PO | SA,TA | | n/a | NOT TESTABLE - no create screen or client | n/a | P2 | `purchase.order.create` |
| AD-PO-009 | PO payout screen loads PO | SA | | Open | Payout data from payouts API | Functional | P1 | `payout.view` |

### 4.7 Goods receiving and QC (AD-GRN)

| ID | Title | Role | Preconditions | Steps | Expected | Type | Pri | Permission / endpoint |
|---|---|---|---|---|---|---|---|---|
| AD-GRN-001 | Incoming shipments list | MWA,SWA,SA,TA | | Open | PO-backed list | Functional | P1 | `inventory.goods_receipt.record` |
| AD-GRN-002 | Record goods receipt | MWA | PO open | Wizard: qty, storage, submit | Receipt created; stock via ledger (BR-37) [IDEM][AUDIT] | Functional | P0 | POST `/admin/goods-receipts` |
| AD-GRN-003 | Replay receipt | MWA | | Replay key | One receipt, one ledger row | Edge | P0 | [IDEM] |
| AD-GRN-004 | Over-receive vs PO | MWA | | Qty > ordered | Per server rule: rejected or flagged; no negative remaining | Negative | P1 | same |
| AD-GRN-005 | Short receipt | MWA | | Receive less | PO PARTIALLY_RECEIVED, reason (BR-310) | Functional | P1 | same |
| AD-GRN-006 | Package count/unit pair | MWA | | Count without unit | 422 (BR-123a) | Negative | P2 | same |
| AD-GRN-007 | Quality check pass/fail with photos | MWA,SWA | Receipt | Submit QC | QC stored; EXIF-stripped uploads | Functional | P0 | `inventory.quality_check.perform` POST `.../quality-check` |
| AD-GRN-008 | QC counter-offer | MWA | QC fail | Send counter-offer | Offer to farmer; ceiling rule (BR-07d); 24h window | Functional | P1 | `inventory.quality.counter_offer` |
| AD-GRN-009 | Upload failure midway | MWA | | Kill network during photo upload | Retry visible; no partial QC | Negative | P1 | qcPhotoUpload |
| AD-GRN-010 | SWA other warehouse receipt | SWA | W2 PO | API | Denied | Security | P0 | BR-30 |
| AD-GRN-011 | FA denied | FA | | API | 403 | Security | P0 | same |
| AD-GRN-012 | Concurrent receipt on same PO line | MWA,SWA | | Two submit | Totals never exceed rule; ledger consistent | Edge | P0 | same |

### 4.8 Inventory, stock ledger, verification, adjustments, transfers (AD-INV)

| ID | Title | Role | Preconditions | Steps | Expected | Type | Pri | Permission / endpoint |
|---|---|---|---|---|---|---|---|---|
| AD-INV-001 | Batch list/detail | SA,TA,MWA,SWA(own) | | Open | Batches with qty, cost; no farm identity beyond admin | Functional | P1 | `inventory.batch.view` GET `/admin/batches` |
| AD-INV-002 | Stock ledger view | SA,TA,MWA,SWA(own),FA(view) | | Open | Append-only rows | Functional | P1 | `inventory.stock_ledger.view_own` GET `/admin/stock-ledger` |
| AD-INV-003 | Ledger has no edit/delete | all | | Look for edit; API PATCH/DELETE; SQL UPDATE | No UI control; API 404/405; DB rejects UPDATE/DELETE (CLAUDE.md 2.3) | Security | P0 | stock_ledger |
| AD-INV-004 | Balance cache not directly writable | n/a | | Attempt direct `inventory_batches.qty_available` update | Trigger/DB rejects or recomputes | Security | P0 | CLAUDE.md 2.3 |
| AD-INV-005 | Allocation dashboard | SA,TA,MWA(view),SWA(view) | | Open | Reads | Functional | P2 | `allocation.dashboard.view` |
| AD-INV-006 | Stock movement detail | any | | Open | NOT TESTABLE (not wired) | n/a | P2 | n/a |
| AD-INV-007 | Record physical count | MWA,SWA | Batch | Enter counted qty | Variance = counted - ledger balance; no ledger row, no adjustment (BR-107b) [IDEM] | Functional | P0 | `inventory.stock_verification.perform` POST `/admin/stock-verifications` |
| AD-INV-008 | Matching count | MWA | | Counted = system | RECONCILED | Functional | P1 | same |
| AD-INV-009 | Raise adjustment from variance | MWA | RECORDED count | Raise | PENDING COUNT_CORRECTION equal to variance, count reconciled (BR-107d) | Functional | P0 | POST `.../{id}/adjustment` |
| AD-INV-010 | Raise from zero-variance/already-linked count | MWA | | Raise | 409 `INVALID_STATE_TRANSITION`, nothing written | Negative | P1 | same |
| AD-INV-011 | Negative count / non-decimal | MWA | | Enter -1, "abc" | Rejected | Negative | P1 | BR-107a |
| AD-INV-012 | Create adjustment (positive) | SWA,MWA | | Create with reason | PENDING; qty unchanged until approval (BR-37b) [IDEM][AUDIT] | Functional | P0 | `inventory.stock_adjustment.create` POST `/admin/stock-adjustments` |
| AD-INV-013 | Negative adjustment greater than available | MWA | Batch has 10 kg | Adjust -15 kg and approve | Rejected (stock cannot go negative): `STOCK_UNAVAILABLE`/validation; ledger unchanged | Negative | P0 | create/approve |
| AD-INV-014 | Negative adjustment exactly equals available | MWA | 10 kg | Adjust -10, approve | Balance 0, one ledger row | Edge | P1 | same |
| AD-INV-015 | Approve adjustment | MWA,SA,TA | Pending by other user | Approve | One ledger row inserted (not mutated); balance updated [IDEM][AUDIT] | Functional | P0 | `inventory.stock_adjustment.approve` POST `.../approve` |
| AD-INV-016 | Self-approval blocked | MWA | Adjustment raised by self | Approve | 403 `SELF_APPROVAL_FORBIDDEN` | Security | P0 | same |
| AD-INV-017 | Reject adjustment needs reason | MWA | | Reject blank | Validation; with reason -> REJECTED, no ledger row | Negative | P1 | POST `.../reject` |
| AD-INV-018 | Concurrent approve by two admins | SA,MWA | Same adjustment | Both approve | Exactly one ledger row; second 409 | Edge | P0 | approve |
| AD-INV-019 | Replay approve | SA | | Replay | One ledger row | Edge | P0 | [IDEM] |
| AD-INV-020 | SWA own adjustments only | SWA | W2 adjustment | GET by id | 404 | Security | P0 | BR-37 note |
| AD-INV-021 | Transfers list | SA,TA,MWA,SWA(own) | | Open | Rows with status | Functional | P1 | `transfer.inter_warehouse.view` |
| AD-INV-022 | Initiate below threshold | MWA,SA | Stock available | Select batches, qty, destination | IN_TRANSIT; TRANSFER_OUT ledger rows (BR-102b) [IDEM][AUDIT] | Functional | P0 | `transfer.inter_warehouse.initiate` POST `/warehouse-transfers` |
| AD-INV-023 | Initiate at/above high-value threshold | MWA | Value >= system_config threshold (seed Rs 50,000, UNCONFIRMED) | Create | PENDING_APPROVAL; no ledger row (BR-102c) | Edge | P0 | same |
| AD-INV-024 | Transfer to same warehouse | MWA,SA | | Source = destination | 422, nothing created (BR-102a) | Negative | P0 | same |
| AD-INV-025 | Qty over free shelf | MWA | | Qty > available | 409 `STOCK_UNAVAILABLE`, nothing written | Negative | P0 | same |
| AD-INV-026 | Duplicate lines / > 50 lines | MWA | | Submit | 422 | Negative | P2 | BR-102a |
| AD-INV-027 | Replay create / key reuse with other body | MWA | | Replay; same key different body | Same transfer; 409 `IDEMPOTENCY_KEY_REUSED` | Edge | P0 | [IDEM] |
| AD-INV-028 | Approve high-value (SA only) | SA | PENDING_APPROVAL, initiator is another user | Approve | Dispatches, IN_TRANSIT [IDEM][AUDIT] | Functional | P0 | `transfer.high_value.approve` |
| AD-INV-029 | Initiator approves own | SA | SA initiated | Approve | 403 `SELF_APPROVAL_FORBIDDEN` (BR-102d) | Security | P0 | same |
| AD-INV-030 | MWA/TA approve high-value | MWA,TA | | API | 403 | Security | P0 | same |
| AD-INV-031 | Receive at destination | SWA(dest),MWA | IN_TRANSIT | Enter received qty per line | TRANSFER_IN rows to new batch [IDEM][AUDIT] | Functional | P0 | `transfer.inter_warehouse.receive` |
| AD-INV-032 | Short receipt needs note; over-receipt rejected | SWA | | Receive less no note / more | Note required; over -> 422 (BR-102e) | Negative | P1 | same |
| AD-INV-033 | Source SWA tries to receive | SWA(src) | | Receive | 403 `WAREHOUSE_SCOPE_VIOLATION` (BR-102f); unrelated SWA 404 | Security | P0 | same |
| AD-INV-034 | Cancel pending / in transit | MWA,SA | | Cancel PENDING with reason; cancel IN_TRANSIT | First OK; second 409 `INVALID_STATE_TRANSITION` (BR-102g) | Negative | P1 | `.../cancel` |
| AD-INV-035 | Receive twice | SWA | RECEIVED | Receive | 409, no duplicate ledger rows | Edge | P0 | same |

### 4.9 Warehouse sales (AD-SAL)

| ID | Title | Role | Preconditions | Steps | Expected | Type | Pri | Permission / endpoint |
|---|---|---|---|---|---|---|---|---|
| AD-SAL-001 | Product list for sale | SWA,SA,TA | Stock available | Open New Sale | Own warehouse products with stock | Functional | P1 | `sales.sale.create` GET `/admin/sales/products` |
| AD-SAL-002 | Customer lookup | SWA | | Search phone | Match or not found | Functional | P1 | GET `/admin/sales/customers/lookup` |
| AD-SAL-003 | Quote then create sale | SWA | | Add items, quote, confirm | Totals from server quote; stock decremented via ledger [IDEM][AUDIT] | Functional | P0 | POST `/admin/sales/quote`, `/admin/sales` |
| AD-SAL-004 | Replay create | SWA | | Replay | One sale | Edge | P0 | [IDEM] |
| AD-SAL-005 | Qty over stock | SWA | | Exceed | `STOCK_UNAVAILABLE` | Negative | P0 | same |
| AD-SAL-006 | UPI confirm | SWA | Pending UPI | Confirm | PAID once [IDEM] | Functional | P1 | `payment.record` POST `.../payments/upi/confirm` |
| AD-SAL-007 | Cancel sale | SWA,SA | | Cancel | Stock restored via ledger; one cancel [IDEM][AUDIT] | Functional | P1 | `sales.sale.cancel` |
| AD-SAL-008 | Sales history/detail scoped | SWA | W2 sale | List/id | Own only; id 404 | Security | P0 | `sales.history.view` |
| AD-SAL-009 | Market day / dashboard | SWA,MWA | | Open | Figures match history | Functional | P2 | `sales.market_day.view`, `sales.dashboard.view` |
| AD-SAL-010 | Horeca/B2B read-only | SA,TA,MWA,SWA | | Open; try mutate | No edit; mutate API absent | Functional | P2 | `sales.horeca.view`, `sales.b2b.view` |
| AD-SAL-011 | MWA cannot create sale | MWA | | API | 403 (rbac `-`) | Security | P0 | `sales.sale.create` |
| AD-SAL-012 | FA denied | FA | | API | 403 | Security | P0 | same |

### 4.10 Fulfilment: pack, ready for pickup, pickup OTP (AD-FUL)

| ID | Title | Role | Preconditions | Steps | Expected | Type | Pri | Permission / endpoint |
|---|---|---|---|---|---|---|---|---|
| AD-FUL-001 | Orders list/detail | MWA,SWA,SA,TA | | Open | Scoped list; SWA own | Functional | P1 | `order.list.view_all` GET `/admin/orders` |
| AD-FUL-002 | Stock check | MWA | Order | Open stock check | Shortage shown (BR-309) | Functional | P1 | GET `.../stock-check` |
| AD-FUL-003 | Pack order | MWA,SWA | CONFIRMED | Pack | PACKED; ledger/hist row [IDEM][AUDIT] | Functional | P0 | `order.mark_packed` POST `.../pack` |
| AD-FUL-004 | Pack invalid state | MWA | DELIVERED | Pack | 409 `INVALID_STATE_TRANSITION` | Negative | P1 | same |
| AD-FUL-005 | Ready for pickup | MWA,SWA | PACKED | Mark ready | READY_FOR_PICKUP; customer notified | Functional | P0 | `order.dispatch` POST `.../dispatch` |
| AD-FUL-006 | Delivery dispatch UI | any | | Look for delivery prep/dispatch | NOT TESTABLE (hidden, pickup only) | n/a | P2 | `orderDelivery` |
| AD-FUL-007 | Pickup OTP correct | MWA,SWA | READY | Enter 4-digit OTP | Order PICKED_UP/COMPLETED; OTP never shown (BR-20b) [IDEM][AUDIT] | Functional | P0 | `order.pickup_otp.verify` |
| AD-FUL-008 | Wrong OTP | MWA | | Enter wrong | 422 `OTP_INVALID`, status unchanged (BR-20a) | Negative | P0 | same |
| AD-FUL-009 | OTP lockout / brute force | MWA | | Many wrong attempts | Locked per server (`OTP_LOCKED`) | Security | P0 | same |
| AD-FUL-010 | OTP non-numeric / wrong length | MWA | | Enter 12a | Blocked client-side, server 422 | Negative | P1 | same |
| AD-FUL-011 | Replay verify | MWA | | Replay | One status change | Edge | P0 | [IDEM] |
| AD-FUL-012 | Cancel order | MWA,SA | | Cancel with reason | CANCELLED; stock released via ledger; refund path [IDEM][AUDIT] | Functional | P1 | `order.cancel` |
| AD-FUL-013 | Report order issue | MWA | | Submit | Issue recorded | Functional | P2 | `warehouse.issue.manage` |
| AD-FUL-014 | Order status history append-only | all | | View history; try edit | Read-only; DB rejects update/delete | Security | P0 | order_status_history |
| AD-FUL-015 | SWA other warehouse order | SWA | W2 | pack/verify via API | 404 | Security | P0 | BR-30 |
| AD-FUL-016 | TA/FA | FA | | API | 403 | Security | P0 | `order.mark_packed` |

### 4.11 Returns / RMA (AD-RMA)

| ID | Title | Role | Preconditions | Steps | Expected | Type | Pri | Permission / endpoint |
|---|---|---|---|---|---|---|---|---|
| AD-RMA-001 | Return queue | MWA,SWA,SA,TA | | Open | Scoped list | Functional | P1 | `rma.request.process` GET `/admin/returns` |
| AD-RMA-002 | Inspect | MWA,SWA | PENDING | Record condition/qty | INSPECTED | Functional | P0 | `inventory.quality_check.perform` POST `.../inspect` |
| AD-RMA-003 | Approve before inspection | MWA | PENDING | Approve | 409 `INVALID_STATE_TRANSITION` (BR-61a) | Negative | P0 | `rma.refund.approve` |
| AD-RMA-004 | Approve after inspection | MWA | INSPECTED | Approve | APPROVED; items RETURNED [AUDIT] | Functional | P0 | POST `.../approve` |
| AD-RMA-005 | Reject with reason 1..300 chars | MWA | | Blank / 301 chars / valid | Validation / REJECTED | Negative | P1 | POST `.../reject` |
| AD-RMA-006 | Wallet refund | MWA,SA,TA | APPROVED | Refund to wallet | REFUNDED; wallet credited once [IDEM][AUDIT] | Functional | P0 | `rma.refund.wallet_process` |
| AD-RMA-007 | Replay / double tap refund | MWA | | Replay with same and different key | Same wallet txn id; no second credit (BR-61d) | Edge | P0 | same |
| AD-RMA-008 | Refund when not APPROVED | MWA | PENDING | Refund | 409, no wallet txn (BR-61b) | Negative | P0 | same |
| AD-RMA-009 | Bank refund | SA,TA | | Open | Not offered to MWA/SWA; no mobile client (`refund/bank` not exported) | Security | P1 | `rma.refund.bank_process` |
| AD-RMA-010 | Wallet ledger append-only | all | | View wallet txns | No edit/delete | Security | P0 | wallet_transactions |
| AD-RMA-011 | SWA other warehouse | SWA | | API | 404 | Security | P0 | BR-30 |
| AD-RMA-012 | Refund failed state | MWA | Provider failure | Open | Shows failure, retry safe | Negative | P2 | refund |
| AD-RMA-013 | Return history timeline | MWA | | Open | Entries ordered | Functional | P2 | GET `.../history` |

### 4.12 Invoices (AD-INVC)

| ID | Title | Role | Preconditions | Steps | Expected | Type | Pri | Permission / endpoint |
|---|---|---|---|---|---|---|---|---|
| AD-INVC-001 | List and summary | SA,TA,MWA,SWA(own) | | Open | Scoped; totals match | Functional | P1 | `invoice.view_own` GET `/invoices`, `/invoices/summary` |
| AD-INVC-002 | Detail and download | MWA | | Open, download | Document opens; GST lines integer paise | Functional | P1 | GET `/invoices/{id}`, `/download` |
| AD-INVC-003 | Invoice excludes farm identity | n/a | | Inspect payload | No farmerId/farm data on customer-facing invoice (BR-16) | Security | P0 | same |
| AD-INVC-004 | SWA cross-warehouse id | SWA | W2 invoice | GET | 404 | Security | P0 | BR-30 |
| AD-INVC-005 | FA denied | FA | | API | 403 | Security | P0 | same |
| AD-INVC-006 | Order invoice hidden when order has none | MWA | | Open order | Entry absent | Edge | P2 | availability |
| AD-INVC-007 | Generate Invoice wizard | any | | Open | NOT TESTABLE (excluded) | n/a | P2 | n/a |
| AD-INVC-008 | Admin create invoice (API only) | MWA | | `POST /admin/invoices` without key | 422 `VALIDATION_FAILED` | Negative | P1 | `invoice.create` [IDEM] |

### 4.13 Cash top-up (AD-CASH)

| ID | Title | Role | Preconditions | Steps | Expected | Type | Pri | Permission / endpoint |
|---|---|---|---|---|---|---|---|---|
| AD-CASH-001 | Customer lookup | SWA,MWA,SA,TA | | Search | Match | Functional | P1 | `wallet.cash_topup.process` GET `.../customers/lookup` |
| AD-CASH-002 | Top-up Rs 5,000 | SWA | | Create | Wallet credited once [IDEM][AUDIT]; fiscal tag applied | Functional | P0 | POST `/admin/wallets/{customerId}/cash-topup` |
| AD-CASH-003 | Top-up exactly Rs 10,000 | SWA | | Create | Accepted (BR-19b) | Edge | P0 | same |
| AD-CASH-004 | Top-up Rs 10,000.01 | SWA | | Create | Blocked client; API 422 `CASH_LIMIT_EXCEEDED` (BR-19a) | Edge | P0 | same |
| AD-CASH-005 | Two consecutive Rs 10,000 | SWA | | Both | Both accepted (no daily cap, BR-19b) | Edge | P1 | same |
| AD-CASH-006 | Zero, negative, non-numeric, more than 2 decimals | SWA | | Enter | `INVALID_AMOUNT` | Negative | P0 | BR-19c |
| AD-CASH-007 | Replay | SWA | | Replay | One credit | Edge | P0 | [IDEM] |
| AD-CASH-008 | Cap comes from config | n/a | `cash_topup_cap` changed | Re-check | Server reads config, no literal fallback; bad config -> 500 nothing written (BR-19d). Mobile constant `CASH_TOPUP_CAP_PAISE` must equal seed | Edge | P1 | businessThresholds test |
| AD-CASH-009 | Top-up history, flagged wallets, summary | SA,TA | | Open | Live data; failure shows error, no fake rows | Functional | P1 | GET `/admin/wallets/transactions|flagged|summary` |
| AD-CASH-010 | FA denied; MWA/SWA no admin wallet views | FA,MWA,SWA | | API | 403 where rbac `-` | Security | P0 | |
| AD-CASH-011 | Wallet ledger immutability | all | | Edit/delete | Not possible | Security | P0 | CLAUDE.md 2.3 |

### 4.14 Payouts (AD-PAY) - SA, TA only

| ID | Title | Role | Preconditions | Steps | Expected | Type | Pri | Permission / endpoint |
|---|---|---|---|---|---|---|---|---|
| AD-PAY-001 | Payout dues | SA,TA | | Open Dues | Per-farmer dues, integer paise | Functional | P1 | `payout.dues.view` GET `/admin/payout-dues` |
| AD-PAY-002 | Initiate payout (bulk) | SA,TA | Dues | Select 1..50, confirm | Payouts created, unique numbers [IDEM][AUDIT] | Functional | P0 | `payout.farmer.initiate` POST `/admin/payouts/bulk` |
| AD-PAY-003 | Payout Rs 10,000 exactly | TA | | Initiate+release | Single-approval path; released without dual (BR-31c) | Edge | P0 | same |
| AD-PAY-004 | Payout Rs 10,001 by TA | TA | | Release/approve | 403 `DUAL_APPROVAL_REQUIRED`; stays pending (BR-31a); TA path is escalation | Edge | P0 | `payout.escalate_above_10k` |
| AD-PAY-005 | Rs 10,001 approved by second SA | SA | Initiated by other user | Approve | Fully approved; APPROVED then PROCESSING/PAID [IDEM][AUDIT] | Functional | P0 | `payout.approve_above_10k` POST `.../approve` |
| AD-PAY-006 | Same SA initiator approves own Rs 10,001 | SA | | Approve | 403 `SAME_ACTOR_APPROVAL` (BR-31b) | Security | P0 | same |
| AD-PAY-007 | Rs 10,000.01 (1 paisa above) | SA | | Approve | Treated as above threshold (boundary `> 10000`, integer paise) | Edge | P0 | BR-31 |
| AD-PAY-008 | Threshold from config | n/a | | Read threshold | Not a mobile constant (note: screen text "Dual approval required above Rs 10,000" is hard-coded string, see gaps) | Edge | P2 | CLAUDE.md 2.7 |
| AD-PAY-009 | Idempotent replay of approve | SA | | Replay same key | Original 200, one approval, one audit row (BR-72h) | Edge | P0 | [IDEM] |
| AD-PAY-010 | Same key, changed request | SA | | Replay with other body | 409 (BR-72c) | Edge | P0 | same |
| AD-PAY-011 | Missing / blank / >255 char key | SA | API | Omit header | 422 `VALIDATION_FAILED`, nothing created (BR-72a) | Negative | P0 | same |
| AD-PAY-012 | Keys per admin | SA,TA | | Same key by two admins | Independent (BR-72e) | Edge | P1 | same |
| AD-PAY-013 | Racing approvers | SA | Two SAs | Both approve same payout | One succeeds, one 409 (BR-72i) | Edge | P0 | same |
| AD-PAY-014 | Parallel creation | SA | | 20 concurrent | Distinct payout numbers (BR-72j) | Edge | P1 | bulk |
| AD-PAY-015 | Reject payout with reason 5-500 chars | SA | | Reject 4 chars / 5 chars | Validation / REJECTED [IDEM][AUDIT] | Negative | P0 | `payout.reject` |
| AD-PAY-016 | TA reject | TA | | API | 403 | Security | P0 | same |
| AD-PAY-017 | Intimate farmer | SA,TA | APPROVED/PROCESSING/PAID | Intimate | Notification sent; invalid states refused | Functional | P2 | `payout.farmer.initiate` |
| AD-PAY-018 | Bulk atomicity | SA | 1 invalid of 5 | Submit | All-or-nothing (no BR ID in rules.md; confirm rule) | Edge | P0 | bulk |
| AD-PAY-019 | Bulk > 50 items | SA | | Submit 51 | 422 | Negative | P1 | same |
| AD-PAY-020 | Create payout batch | SA | Approved payouts | Select, create | Batch created; 1-200 unique ids [IDEM] | Functional | P1 | `payout.approve_above_10k` POST `/admin/payout-batches` (note: codes differ from list) |
| AD-PAY-021 | Batch list/detail/transaction detail | SA | | Open | Breakdown sums = batch total, integer paise | Functional | P1 | `payout.view` |
| AD-PAY-022 | Payout not editable/deletable after approval | SA | | Look for edit | None; ledger append-only | Security | P0 | CLAUDE.md 2.3 |
| AD-PAY-023 | MWA/SWA/FA denied | MWA,SWA,FA | | Menu + API | Absent; 403 | Security | P0 | `payout.view` |
| AD-PAY-024 | Token expiry during approve | SA | | Token expires then approve | Refresh then single approval, or retry with same key; no double approval | Edge | P0 | [IDEM] |
| AD-PAY-025 | Role switch SA->TA mid-approve | SA/TA | | Approve after demotion | 403 | Security | P0 | approve |
| AD-PAY-026 | Payout audit rows | SA | | Initiate, approve, reject | One audit row each, same transaction | Security | P0 | `auditlog.view` |
| AD-PAY-027 | Payout approval detail screen values | SA | | Open | NOT TESTABLE (dashes) | n/a | P2 | n/a |
| AD-PAY-028 | Mark paid | SA,TA | Dual approval done | Mark paid | PAID once | Functional | P1 | `payout.mark_paid` |

### 4.15 Finance: expenses, GST, P&L (AD-FIN)

| ID | Title | Role | Preconditions | Steps | Expected | Type | Pri | Permission / endpoint |
|---|---|---|---|---|---|---|---|---|
| AD-FIN-001 | Log expense | MWA,SWA,SA,TA | Category exists | Add expense (amount, category, method) | Saved for caller's own warehouse; voucher id [IDEM][AUDIT] (BR-62) | Functional | P0 | `finance.expense.log` POST `/admin/expenses` |
| AD-FIN-002 | Replay | SWA | | Replay | One expense | Edge | P0 | [IDEM] |
| AD-FIN-003 | Invalid amount / date | SWA | | 0, negative, future date | Rejected | Negative | P1 | same |
| AD-FIN-004 | Expenses list, detail, voucher | MWA,SWA | | Open | Scoped; voucher loads (BR-75) | Functional | P1 | GET `/admin/expenses*` |
| AD-FIN-005 | SWA other warehouse expense | SWA | W2 | GET id | 404 | Security | P0 | BR-63 |
| AD-FIN-006 | Expense immutability | all | | Look for edit/delete | None | Security | P1 | audit principle |
| AD-FIN-007 | Revenue list/detail | SA,TA,MWA,SWA | | Open | From completed paid orders only (BR-63) | Functional | P1 | `finance.sales_income.view` |
| AD-FIN-008 | Revenue/expense reports by range | SA,TA | | Pick range | Totals equal sum of rows | Functional | P1 | GET `/admin/finance/reports/*` |
| AD-FIN-009 | P&L statement | SA,TA | | Open | Revenue - expenses, integer paise, no float rounding; matches reports | Functional | P0 | derived from revenue+expense reports (`finance.pnl.view` has no dedicated endpoint) |
| AD-FIN-010 | P&L denied to warehouse roles | MWA,SWA | | Menu + API | Absent | Security | P0 | `finance.pnl.view` |
| AD-FIN-011 | Financial dashboard | SA,TA,MWA(view),SWA(own) | | Open | KPIs scoped | Functional | P1 | `finance.dashboard.view` |
| AD-FIN-012 | Daily summary and cash close | MWA,SWA | | Close day | One close per day; replay safe (BR-74) [IDEM][AUDIT] | Functional | P0 | `finance.cash_close.manage` |
| AD-FIN-013 | Second close same day | SWA | | Close again | 409 or same result; no duplicate | Edge | P0 | same |
| AD-FIN-014 | GST filing report | SA,TA | B2B invoices | Open | Lists SALE_B2B invoices; GST figures dashed; no phone-side GST calc | Functional | P1 | `invoice.gst.generate` / GET `/invoices?type=SALE_B2B` |
| AD-FIN-015 | GSTR-1 export | SA | | Export | NOT TESTABLE | n/a | P2 | n/a |
| AD-FIN-016 | Manual journal entry | SA | | Post | NOT TESTABLE (disabled with reason) | n/a | P2 | n/a |
| AD-FIN-017 | Payment methods | SA | | Toggle | NOT TESTABLE (local state, no API) | n/a | P2 | `payment.method.configure` |
| AD-FIN-018 | Reports and export (CSV) | SA,TA,MWA(view),SWA | | Export | CSV served directly; no request history; needs `report.export.file` | Functional | P2 | GET `/admin/exports/*` |
| AD-FIN-019 | Basic ledger view | SA,TA | | Open | Recent entries, read-only | Functional | P2 | finance api |
| AD-FIN-020 | Wallet deduction flow | MWA,SA,TA | Customer | Deduct with reason | Ledger row appended; replay safe | Functional | P1 | `wallet.manual_credit_debit` |
| AD-FIN-021 | FA denied all finance | FA | | API | 403 | Security | P0 | |

### 4.16 Staff and attendance (AD-STF)

| ID | Title | Role | Preconditions | Steps | Expected | Type | Pri | Permission / endpoint |
|---|---|---|---|---|---|---|---|---|
| AD-STF-001 | Staff roster scope | SA,TA(all),MWA(own),SWA(own) | | Open | Own warehouse; limited fields without manage (BR-84r) | Functional | P1 | `admin.staff.list_view` GET `/admin/warehouse-staff` |
| AD-STF-002 | Other warehouse staff by id | MWA,SWA | | GET | 404 | Security | P0 | same |
| AD-STF-003 | Create staff | SA,TA,MWA | | Fill form, submit | Created in scope [AUDIT] | Functional | P1 | `admin.staff.manage` POST |
| AD-STF-004 | SWA cannot create/edit/deactivate | SWA | | API | 403 | Security | P0 | same |
| AD-STF-005 | Edit / deactivate (soft, idempotent) | MWA | | Deactivate twice | Second is no-op | Edge | P1 | PATCH, POST `.../deactivate` |
| AD-STF-006 | Roll-call and summary | MWA,SWA | | Open attendance | Today's list, counts | Functional | P1 | `admin.staff.attendance.view` |
| AD-STF-007 | Mark attendance one staff | MWA,SWA | | Mark Present | One row per staff per day; history appended (BR-84) | Functional | P0 | `admin.staff.attendance.mark` PUT |
| AD-STF-008 | Mark twice same day | SWA | | Change status | Same row updated, history appended, no duplicate row | Edge | P0 | same |
| AD-STF-009 | Mark whole date (bulk) | MWA | | Bulk | Atomic | Functional | P1 | PUT `.../dates/{date}` |
| AD-STF-010 | Future date / invalid status | SWA | | Mark | Rejected | Negative | P1 | same |
| AD-STF-011 | Correction (MWA only; SWA none) | MWA,SWA | | Edit past day | MWA OK with history; SWA denied | Security | P0 | `admin.staff.attendance.correct` |
| AD-STF-012 | Attendance history immutable | all | | View history | Append-only | Security | P0 | BR-84 |
| AD-STF-013 | TA cannot mark (view only) | TA | | API mark | 403 per rbac (`-`) | Security | P1 | `admin.staff.attendance.mark` |
| AD-STF-014 | FA denied | FA | | API | 403 | Security | P0 | |
| AD-STF-015 | Spec drift | n/a | | Compare `availability.ts` comment (SWA staff `none`) with rbac.json (SWA `own`) | Behaviour follows rbac.json; flag stale comment | Edge | P2 | |

### 4.17 Zones (AD-ZON)

| ID | Title | Role | Preconditions | Steps | Expected | Type | Pri | Permission / endpoint |
|---|---|---|---|---|---|---|---|---|
| AD-ZON-001 | Zone list/detail | SA,TA,MWA,SWA | | Open | All zones; FA own zone only | Functional | P1 | `zone.view` GET `/admin/zones` |
| AD-ZON-002 | FA other-zone id | FA | Z2 id | GET | 404/empty | Security | P0 | OWN_ZONE_ONLY |
| AD-ZON-003 | Edit zone | SA,TA | | Change name/warehouse/taluks | Saved; strict body (district/manager rejected 400) [AUDIT] | Functional | P1 | `zone.manage` PATCH `/admin/zones/{id}` |
| AD-ZON-004 | Transfer farmers | SA,TA | | Select target zone | Farmers move; counts updated [AUDIT] | Functional | P1 | POST `/admin/zones/{id}/transfer-farmers` |
| AD-ZON-005 | Transfer to same zone / empty selection | SA | | Submit | Rejected | Negative | P1 | same |
| AD-ZON-006 | Create zone / deactivate / assign / export / archive | SA | | Tap | NOT TESTABLE (shows "not available", changes nothing) | n/a | P2 | n/a |
| AD-ZON-007 | MWA/SWA/FA cannot manage | MWA,SWA,FA | | API | 403 | Security | P0 | `zone.manage` |
| AD-ZON-008 | Concurrent edits | SA,TA | | Both edit | Last write wins or conflict; audit both | Edge | P2 | |

### 4.18 Settings (AD-SET)

| ID | Title | Role | Preconditions | Steps | Expected | Type | Pri | Permission / endpoint |
|---|---|---|---|---|---|---|---|---|
| AD-SET-001 | Settings hub opens for all admins | all | | Open | Profile, security, notifications, help | Functional | P1 | `auth.principal.view_own` |
| AD-SET-002 | Change own password | all | | Change | Success; wrong current -> error | Functional | P1 | `auth.password.change_own` |
| AD-SET-003 | Session / sign out | all | | Sign out | Server session revoked; lands on role selection | Functional | P0 | `auth.session.revoke_own` |
| AD-SET-004 | Audit log list/filter | SA,TA,MWA(own),SWA(own) | | Open | Entries only from API; scope applied | Functional | P1 | `auditlog.view` GET `/admin/audit-log` |
| AD-SET-005 | Audit log tamper | all | | Look for edit; DB update | None; DB rejects | Security | P0 | append-only |
| AD-SET-006 | Audit log export | SA | | Export | Only SA; others 403 | Security | P1 | `auditlog.export` |
| AD-SET-007 | System configuration screen | SA | | Open | NOT TESTABLE (controls disabled). API check: `PATCH /admin/system-config/{key}` SA 200, TA 403 | Security | P1 | `system.config.manage` |
| AD-SET-008 | Integration keys / emergency DB export | SA | | Open | NOT TESTABLE | n/a | P2 | |
| AD-SET-009 | Market open/close schedule | SA,TA | | Schedule | Effective state matches customer card | Functional | P1 | `market.schedule.manage` |
| AD-SET-010 | Admin account hierarchy | SA | | Create admin | Only lower roles creatable (BR-28 / LOWER_ROLES_ONLY) | Security | P0 | |

### 4.19 Cross-cutting audit-log checks (AD-AUD-LOG)

| ID | Title | Role | Preconditions | Steps | Expected | Type | Pri | Permission / endpoint |
|---|---|---|---|---|---|---|---|---|
| AD-LOG-001 | Every mutation writes exactly one audit row | SA | One action of each: application approve/reject, listing approve/reject/counter, fair price set, GRN, adjustment approve, transfer approve/receive, sale cancel, order pack/verify, refund, payout approve/reject, expense, attendance mark, zone edit | Run, then read audit log | One row per action, same transaction id/time, actor correct | Security | P0 | `auditlog.view` |
| AD-LOG-002 | Failed mutation writes no row | SA | | Trigger 409/422 | No audit row, no partial data | Security | P0 | |
| AD-LOG-003 | Replay writes no extra row | SA | | Replay any [IDEM] call | Still one row | Edge | P0 | |
| AD-LOG-004 | Audit payload is masked | SA | | Inspect | No notes/free text/PII (e.g. BR-102 item 8) | Security | P1 | |

---

## 5. Gaps and notes

1. `docs/rbac.json` predicate `NOT_OWN_LISTING` has no matching error code; `errors.ts` and BR-29a use `SELF_APPROVAL_FORBIDDEN`. rbac says `onViolation: auto_route_to_other_admin`, BR-29 says 403 plus routing. Cases accept 403 + routing.
2. `OWN_ZONE_ONLY` says `reject_403` while CLAUDE.md 2.1 requires empty/404 for cross-scope reads. Cases: reads empty/404, writes 403.
3. rbac `all` for SWA on goods receipt, pickup OTP, returns, invoice create, cash top-up, transfer receive vs BR-30 own-warehouse scoping: needs owner clarification (cases AD-RBAC-020..022).
4. `warehouse/availability.ts` comment says SWA staff `none`; rbac.json says `own`.
5. Payout approval threshold text "Dual approval required above Rs 10,000" in `PayoutProcessingScreen.tsx` is a hard-coded English string and the Rs 10,000 figure is not read from `system_config` (CLAUDE.md 2.7). Mobile has no `POST /admin/payouts` single-create client; creation is bulk only.
6. `payout.view` etc.: batch create is gated by `payout.approve_above_10k` in the client docblock, which looks like a code mismatch; verify in openapi.
7. `/admin/system-config` exists in openapi.yaml and in `api/systemConfig.ts`, but the System Configuration screen is not wired to it.
8. `finance.pnl.view` has no dedicated endpoint; P&L is derived client-side from revenue and expense reports.
9. `wallet.admin.view` was not in the rbac extract used for the matrix (row marked `?`); confirm its grants.
10. `WalletFlow.tsx` docblock calls Top-Up History and Needs Attention "sample"; code uses live API.
11. Seed threshold for high-value transfer (Rs 50,000) is UNCONFIRMED in BR-102.
12. Rules cited only where found in `docs/rules.md`: BR-03,04,05,06,07,09,10,11,19,20,26,28,29,30,31,37,61,62,63,72,84,102,107,123,309,310. Others quoted from code docblocks (BR-48i, BR-74, BR-75, BR-84r only; BR-228..230 were removed because they did not match rules.md) were not individually re-verified in rules.md.
13. No test was executed; this is a specification-level case document.


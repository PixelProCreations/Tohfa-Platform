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

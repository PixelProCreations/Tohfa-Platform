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

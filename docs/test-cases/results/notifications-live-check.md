# In-app notifications: live end-to-end check (mobile)

Date: 2026-12-22. Tester: QA agent (client-style, live). Report only, no source changed.

Environment: API http://localhost:3000 (watch mode), Postgres `tohfa-postgres`, Metro :8081,
emulator-5554 (driven), user's phone d913c055 (read-only).
Evidence folder: `C:\Users\ansif\AppData\Local\Temp\claude\s\459686533766\scratchpad\notif-evidence\`

Method: recipient logged into the emulator app, event triggered through the real API as the
actor role (curl with that role's real token), then checked: DB `notifications` row, recipient's
`GET /v1/notifications`, and the emulator screen.

Status: COMPLETE.

Summary: Farmer event checks 11 PASS (4 with text differences), 3 FAIL, 1 NOT RUN, plus Tamil, BR-52, mark-read,
mark-all, cross-user and replay checks all PASS · Customer event checks 10 PASS (transfer-received on DB+API only),
0 FAIL, order.cancelled confirmed to deliver nothing, READY_FOR_PICKUP sends nothing as expected · Admin roles: no
event notifications (as expected); tasks, alerts and system messages PASS with 3 differences. 19 defects/differences below.

## Code observations made before the live run (to be confirmed live)

- In-app rows are created by `notifications.service.ts handleDomainEvent` with dedupe key
  `<event>:<userId>:<first of intimationId|applicationId|orderId|listingId|payoutId|grnNumber|reference>`
  stored in `notifications.provider_message_id`.
- The farmer Notifications screen (`roles/farmer/screens/notifications/NotificationsScreen.tsx`)
  "Mark all read" calls `POST /notifications/{id}/read` once per unread item, not `POST /notifications/read-all`.
- Farmer screen categorises by `data.eventName` / `data.category`, but the event payload stored in
  `data` carries neither, so categories fall back to text keyword matching.

## Farmer

Recipient: F-OK Mahalingam Bellie `[phone 1]` (user `6d516e86-78ee-594c-9986-4fe5d2633252`), signed in on emulator-5554. Baseline: 0 notifications (`02-farmer-notif-empty.png`).

| Notification | Triggered how | DB row | API list | On screen | Text/locale | Tap behaviour | RESULT | Notes |
|---|---|---|---|---|---|---|---|---|
| counter_offer.received (listing, round 1) | F-OK `POST /listings` (LST-2026-0037 Potato 50 kg @30) → Farmer Admin `POST /admin/listings/{id}/counter-offers` @26 | IN_APP `adf84ae8…` DELIVERED en, key `in_app:counter_offer.received:<user>:<listingId>`; also PUSH (status DELIVERED at insert) + EMAIL QUEUED | yes, unreadCount 1 | yes, newest first, unread dot, "Approvals 1" badge (`03-farmer-counteroffer.png`) | title ok; body shows the listing **UUID** `67a67b8c-…` instead of `LST-2026-0037` | opens the Counter-Offer screen for that listing (Potato, 26 vs 30, admin reason) and marks read (`read_at` set) (`04-farmer-counteroffer-tap.png`) | PASS (DIFFERS on text) | D-03 |
| counter_offer.received (listing, admin round 3 after farmer counter-back) | F-OK `POST /listings/{id}/counter-offers/{offerId}/counter` @28.50 → Farmer Admin counters again @27 (round 3 created, PENDING) | **none** (no IN_APP/PUSH/EMAIL row) | not listed | not shown | - | - | **FAIL** → **PASS on re-verification** | D-01: deduped by listingId. Fixed (BR-319), see Re-verification 2026-12-22 |
| counter_offer.received (goods receipt) | Listing LST-2026-0038 (Cabbage 40 kg @20): admin counter @18 (notified), then admin approved → PO-2026-000030; Main WH admin GRN-2026-000022, then `POST /admin/goods-receipts/{id}/counter-offer` @17 (offer `059b411b…` round 2 PENDING) | **none** | not listed | not shown | - | - | **FAIL** → **PASS on re-verification** | D-01: same listingId key as the earlier listing counter-offer, silently dropped. Fixed (BR-319), see Re-verification 2026-12-22 |
| goods.received | Main WH admin `POST /admin/goods-receipts` PO-2026-000030, 35 kg | IN_APP DELIVERED en "Goods Received (GRN)", key `…:GRN-2026-000022`; PUSH row | yes | yes (`05-farmer-grn.png`) | "GRN GRN-2026-000022 generated for 35 kg of Cabbage." (double "GRN" prefix) | marks read only, no navigation (`06-farmer-grn-tapped.png`) | PASS | D-04 (text), D-06 (shown under Reminders tab, not Success) |
| goods.receipt.short | same GRN, 35 of 40 kg, `shortfallReason=TRANSIT_LOSS`, `shortfallNote="ADMIN-PRIVATE-NOTE do not show farmer"` | IN_APP DELIVERED en "Delivery received short"; `data` = grnNumber, produceName, shortfallKg, reasonCode only | yes | yes (`05-farmer-grn.png`) | "...short by 5.000 kg (reason: TRANSIT_LOSS)". Admin note absent from title, body and data (privacy OK). Reason shown as raw enum code | marks read only | PASS | D-04 (raw reason code) |
| payout.released (single approval) | TOHFA Admin `POST /admin/payouts` 500.00 UPI (≤ Rs 10,000 threshold → APPROVED at once) PO-2026-000001 | IN_APP DELIVERED en "Payout Released", key `…:payout.released:<user>:<payoutId>`; PUSH; EMAIL QUEUED | yes | yes (`07-farmer-payouts.png`) | "Payout of ₹500.00 released to your bank account (Ref: PO-2026-000001)." | marks read only | PASS | D-07: says "released to your bank account" when the payout is only APPROVED (paidAt null); D-08: payout numbers use the same `PO-` prefix as purchase orders |
| payout.released (dual approval, approve step) | TOHFA Admin creates 12,000.00 NEFT (PENDING_APPROVAL, no notification, verified 0 rows) → Super Admin `POST /admin/payouts/{id}/approve` PO-2026-000002 | IN_APP DELIVERED en, only after approval | yes | yes | ok ("₹12000.00", no digit grouping) | marks read only | PASS | |
| payout.released (batch) | TOHFA Admin `POST /admin/payouts/bulk` 1 item 250.00 PO-2026-000004 | IN_APP DELIVERED en | yes | yes | ok | marks read only | PASS | |
| payout.rejected (en only) | TOHFA Admin creates 11,000.00 → Super Admin `POST /admin/payouts/{id}/reject` PO-2026-000003 | IN_APP DELIVERED en "Payout Rejected" (+PUSH from its own PUSH template; no EMAIL, not in the email map) | yes | yes, red warning icon, Alerts tab badge (`07-farmer-payouts.png`) | "…was rejected. Reason: QA test rejection reason" | marks read only (`08-farmer-payout-reject-tap.png`) | PASS | |
| payout.intimated (en only) | TOHFA Admin `POST /admin/payouts/{id}/intimate` on PO-2026-000001 | IN_APP DELIVERED en "Payout Update" (+PUSH +EMAIL) | yes | yes | "…has been intimated. QA intimation note" | marks read only | PASS | each intimation is a new notification (key includes intimation timestamp), by design |
| Tamil locale | Settings > App Language > தமிழ் (users.preferred_locale = ta), then: new listing LST (Beans) counter-offer, payout 300.00, payout 10,500 rejected, intimation on PO-2026-000002 | counter_offer.received and payout.released rows `locale=ta` with Tamil text; payout.rejected and payout.intimated `locale=en` (English fallback, no ta template) | yes | yes, Tamil renders correctly (`16-farmer-notif-tamil.png`) | ok; English fallback confirmed | - | PASS | D-05: in Tamil the header "Mark all read" overlaps the title and is clipped; relative time "Just now" stays English; Tamil items fall to the Reminders tab (calendar icon) because categorisation is English keyword matching |
| BR-52 category opt-out | Settings > Notifications: Marketing OFF and Payroll OFF (rows in `notification_preferences`), then same triggers as the Tamil row | IN_APP rows still created; **no PUSH and no EMAIL rows** for counter_offer.received / payout.* while off | yes | yes | - | - | PASS | push-only suppression as specified (`14-farmer-prefs-off.png`) |
| Weather / Farm / Community toggles | code + DB | no event maps to WEATHER/FARM/COMMUNITY (`EVENT_CATEGORY_MAP`); toggles only store a preference | - | - | - | - | PASS (no effect, as expected) | nothing can be triggered for these categories |
| Mark one read (tap) | tap item | `read_at` set | readAt set | unread dot and green border removed, tab badge decremented | - | - | PASS | |
| Mark all read | header "Mark all read" | 10 → 0 unread IN_APP rows | unreadCount 0 | all cards read (`17-farmer-markall.png`) | - | - | PASS | implemented as one `POST /notifications/{id}/read` per item, not `POST /notifications/read-all` (D-09) |
| Unread indicator on dashboard bell | Home | - | unreadCount from `GET /notifications?limit=1` | red dot on the bell (no number) (`09-farmer-dashboard-badge.png`) | - | opens Notifications | PASS | |
| Order newest-first | - | - | newest first | newest first, grouped TODAY | - | - | PASS | |
| Cross-user leak | other farmer Nanjammal `[phone 3]` | all 28 rows created during the run belong to F-OK only | Nanjammal unreadCount 0; `GET/POST /notifications/{F-OK id}` as Nanjammal → 404 | - | - | - | PASS | |
| Duplicate trigger / replay | same `Idempotency-Key` sent twice on `POST /admin/payouts` 100.00 (PO-2026-000007) | exactly one IN_APP/PUSH/EMAIL set | one item | - | - | - | PASS | replay body has a different field set from the first response (noted, outside scope) |
| farmer.application.approved | Application `b847515b…` ([phone 8] "QA Farmer One", no account, was a DRAFT): public `POST /farmers/applications/{id}/submit` → Super Admin request-info → public resubmit → verify both documents → advance FARM_VERIFICATION → verify FMB → `POST /admin/farmer-applications/{id}/approve` → user `266a605e…` created, TOHFA-F-2026-0007 | IN_APP DELIVERED en "Application Approved" for the NEW user (+PUSH, EMAIL QUEUED) | yes | yes after OTP sign-in + "Create Your Password" (`57-newfarmer-notifs.png`) | body shows the application UUID, not APP code; shown under "Approvals" with a shopping-cart icon | marks read only (`58-newfarmer-tap.png`) | PASS | D-03 |
| farmer.application.info_requested (applicant WITH an account) | QA Cust Only `[phone 4]` (customer, user `c89db440…`) created application `05c67205…` (APP-2026-84A7) while signed in, steps 1-4, submit → Super Admin `POST …/request-info` (FARMER_ADMIN gets 403: no `farmer.application.request_info`) | IN_APP DELIVERED en "Information Requested" (+PUSH, EMAIL) | yes | yes in the **customer** app Notifications (`50-qacust-notifs.png`) | body: "…for application 05c67205-…: QA please upload a clearer patta copy." (UUID; list truncates to 2 lines) | marks read only, no detail view | PASS | D-03 |
| farmer.application.info_requested (2nd request, same application) | applicant resubmits → Super Admin requests info again ("QA second request: aadhaar copy") | **none** | not listed | not shown | - | - | **FAIL** → **PASS on re-verification** | D-02: deduped by applicationId; the second request is never notified. Fixed (BR-319), see Re-verification 2026-12-22 |
| farmer.application.info_requested (applicant WITHOUT an account) | request-info on `b847515b…` before approval | none (0 rows) | - | - | - | - | AS DESIGNED (BR-217) | DIFFERS from the expected list: a normal new applicant (signs up from the Welcome screen, no account) never gets info_requested or rejected in-app, because there is no user to notify until approval |
| farmer.application.rejected | Super Admin `POST …/reject` DOCUMENTS_INVALID on `05c67205…` | IN_APP DELIVERED en "Application Rejected" (+PUSH, EMAIL) | yes | yes (customer app) | reason text included but cut off in the 2-line list | tap marks read, no navigation, full text unreachable (`51-qacust-tap-rejected.png`) | PASS (DIFFERS on text) | same BR-217 limitation for account-less applicants |
| Payout mark-paid | Super Admin `POST /admin/payouts/{id}/mark-paid` PO-2026-000001 → PAID | no notification | - | - | - | - | NOT IN LIST (as expected by the code audit) | farmer is never told when money actually lands (D-07) |

## Customer

Recipient A: E2E Customer 809682 `[phone 11]` (user `45f57fc6-c62a-4f8f-a485-78d0abd763af`, customer `f243d22d…`, wallet `e9daad5f…`). Recipient B (transfer receiver): E2E Customer B 809682 `[phone 12]` (user `f505def3…`). Both signed in by the customer OTP flow (dev `_mockCode`).
Screen column is filled in after the emulator session (see below the table).

| Notification | Triggered how | DB row | API list | On screen | Text/locale | Tap behaviour | RESULT | Notes |
|---|---|---|---|---|---|---|---|---|
| wallet.credited (cash top-up) | Main WH admin `POST /admin/wallets/{customerId}/cash-topup` 2000.00, fiscal tag QA-NOTIF-CASH-001 | IN_APP DELIVERED en "Wallet Credited", key `…:QA-NOTIF-CASH-001`; also PUSH, SMS (mock, DELIVERED), EMAIL QUEUED | yes | see screen section | "₹2000.00 credited to your wallet (Ref: QA-NOTIF-CASH-001). Current balance: ₹2848.00." | see screen section | see below | |
| wallet.credited (digital top-up) | Customer A `POST /wallets/me/topups` 500.00 UPI → Razorpay `payment.captured` webhook to `POST /v1/webhooks/razorpay`, signed with the dev mock webhook secret (dev has no real Razorpay; this is the call Razorpay makes) | IN_APP DELIVERED en, Ref = gateway payment id `pay_qanotif1797915760` | yes | see below | ok | | see below | |
| wallet.credited (transfer received) | Customer A `POST /wallets/me/transfers/otp` → `POST /wallets/me/transfers` 150.00 to B (OTP from `_mockCode`) | IN_APP DELIVERED en for **B** "Wallet Credited ₹150.00 … Ref: 5c6a357c-…" | yes (B) | not viewed on screen (B) | Ref is the transfer UUID, not the `TXN-2B64CC189B` code the app shows; sender name and note are not in the text | - | PASS (DB+API only) | D-10 |
| wallet.debited (transfer sender) | same transfer | IN_APP DELIVERED en for **A** "Money sent ₹150.00 … Current balance: ₹3198.00" | yes | see below | same Ref issue | | see below | D-10 |
| order.confirmed (wallet checkout) | Customer A cart (Carrot 1 kg, Coonoor) → `POST /orders` DELIVERY, slot 2026-12-23 MORNING, WALLET → TOH-2026-000007 CONFIRMED | IN_APP DELIVERED "Order Confirmed: Order #TOH-2026-000007 confirmed for ₹116.00." + PUSH + SMS + EMAIL | yes | see below | ok | | see below | |
| order.confirmed (gateway payment confirmed) | `POST /orders` PICKUP UPI → TOH-2026-000008 PENDING_PAYMENT (no row) → `POST /orders/{id}/payment/verify` with the dev mock checkout signature (the app's dev path) → CONFIRMED | IN_APP DELIVERED only after verify | yes | see below | ok | | see below | |
| order.dispatched (DELIVERY → OUT_FOR_DELIVERY) | Sub WH admin Coonoor `POST /admin/orders/{id}/pack` → `POST /admin/orders/{id}/dispatch` with a delivery partner (created one: none existed) | IN_APP DELIVERED "Order Dispatched: Order #TOH-2026-000007 is on its way." | yes | see below | ok | | see below | |
| pickup READY_FOR_PICKUP | TOH-2026-000008 pack → dispatch → READY_FOR_PICKUP | **no row** (as expected) | - | - | - | - | PASS (nothing, as expected) | D-11: the customer is never told a pickup order is ready |
| order.delivered (delivery OTP) | Sub WH admin `POST /admin/orders/{id}/verify-otp` with the handover OTP (dev OTP is only printed to the API console; recovered by matching the stored SHA-256 hash, 4 digits) → DELIVERED | IN_APP DELIVERED "Order Delivered: Order #TOH-2026-000007 has been delivered." | yes | see below | ok | | see below | |
| order.delivered (pickup OTP) | same on TOH-2026-000008 → PICKED_UP | IN_APP "Order Delivered … has been delivered." | yes | see below | says "delivered" for a counter pickup | | see below | minor wording |
| order.confirmed + wallet.credited in Tamil | Customer A set Tamil in My Profile (users.preferred_locale=ta), then cash top-up 300.00 (QA-NOTIF-CASH-TA1) and wallet order TOH-2026-000011 | IN_APP `locale=ta` Tamil title/body for both | yes | yes after pull-to-refresh (`43-cust-notifs-ta-refresh.png`) | Tamil renders; header "Mark all as read" clipped in Tamil | - | PASS | D-05, D-14 (screen opened with a stale list until pulled) |
| order.cancelled | TOH-2026-000009 cancelled by customer (`POST /orders/{id}/cancel`), TOH-2026-000010 cancelled by Sub WH admin (`POST /admin/orders/{id}/cancel`) | **no row on any channel** (event published, no ORDER_CANCELLED template) | not listed | not shown | - | - | CONFIRMED: NOTHING DELIVERED (known suspect) | D-12. Also the wallet refund of TOH-2026-000009 (ORDER_REFUND 76.00) sends no wallet.credited |

### Customer screen results (emulator, signed in as Customer A by customer OTP)

Entry point: there is no bell or unread badge on the customer Home; Notifications is reached only via
Account > Notifications, and that row shows no count (`31-cust-account.png`, D-13).

- List (`33-cust-notifs.png`): all 10 A rows visible, newest first, red unread dots, correct titles/bodies:
  Order Confirmed ×4 (000007, 000008, 000009, 000010), Order Dispatched (000007), Order Delivered (000007, 000008),
  Money sent, Wallet Credited ×2 (digital, cash). → wallet.credited cash/digital, wallet.debited, order.confirmed
  (wallet + gateway), order.dispatched, order.delivered (delivery + pickup): **PASS** (DB + API + screen).
- Cancelled orders 000009/000010 still show only "Order Confirmed"; no cancellation item ever appears (D-12).
- Tap "Order Dispatched" → opens "Your Order" detail for TOH-2026-000007 and sets `read_at` (`34-cust-tap-dispatched.png`). PASS.
- Tap "Money sent" → opens My Wallet (`35-cust-tap-moneysent.png`). PASS.
- "Mark all as read" → 13 → 0 unread in DB, dots cleared, header action hidden (`36-cust-markall.png`). PASS.
- Transfer receiver B was not opened on screen (DB + API only).

## Admin roles

| Check | Role | How | Result | Notes |
|---|---|---|---|---|
| No event notifications to admins | all 5 | DB: every row created during the whole run belongs to F-OK, QA Farmer One, QA Cust Only, Customer A or B. Bell > Notifications list is empty ("All caught up") for SUB_WH (`62-swa-notifs.png`), MAIN_WH (`77-mwa-notifs.png`), SUPER_ADMIN (`80-sa-notifs.png`) | PASS | |
| Tasks (pull) | SUB_WH_ADMIN Coonoor | `GET /admin/tasks` → 1 ORDER_PACK (TOH-2026-000011, created by this run); dashboard "Needs Attention 1: Packing · TOH-2026-000011" with Done button (`68-swa-home-scroll.png`) | PASS (dashboard) / DIFFERS | D-17: More > "Notifications & Tasks" ("alerts, notifications and assigned tasks") shows no task at all (`71-swa-notif-tasks.png`) |
| Tasks + Alerts (pull) | MAIN_WH_ADMIN | API: 5 tasks (ORDER_PACK, ORDER_PICKUP_OTP…) and 5 alerts (BATCH_NEAR_EXPIRY). Dashboard "Alerts & Pending Actions: Ooty: Batch near expiry — BATCH-2026-000010 expires 28 Dec 2026 · 120 kg left" and activity "Order to pack · Coonoor" (`76-mwa-home-scroll.png`) | PASS | LOW_STOCK and CAPACITY_NEAR_FULL alerts: none existed, not forced (see Not verified) |
| Tasks + Alerts | TOHFA_ADMIN, SUPER_ADMIN | API: same 5 tasks / 5 alerts. SA dashboard opened (`79-sa-home.png`) | PASS (API); SA screen seen, TOHFA_ADMIN screen not opened | |
| Tasks + Alerts | FARMER_ADMIN | `GET /admin/tasks` and `/admin/alerts` → 403 (`task.own.view` / `alert.own.view` not granted) | AS rbac.json | FARMER_ADMIN has no pull worklist at all |
| Announcement, WAREHOUSE target (Coonoor) | posted by SUPER_ADMIN `POST /admin/announcements` | `GET /system-messages`: visible to SUB_WH Coonoor, MAIN_WH, TOHFA_ADMIN, SUPER_ADMIN; NOT visible to FARMER_ADMIN, SUB_WH Kotagiri (demo `[phone 13]`), farmer, customer | PASS (audience correct) | |
| Announcement, SYSTEM_WIDE | posted by SUPER_ADMIN | visible to every admin role tested and, via API, to farmer F-OK and customer A | PASS for admins / DIFFERS for farmer+customer | D-15: farmer and customer apps have no System Messages screen, so a system-wide announcement is never shown to them |
| System Messages on screen | SUB_WH_ADMIN | Notifications > System Messages lists both with unread dots (`63-swa-sysmsgs.png`); tap opens a sheet; "Mark as read" → API `isRead:true` (`64-swa-sysmsg-tap.png`, `65-swa-sysmsg-read.png`) | PASS | D-16: "Message Type: —" and "Message ID: —" although the API returns `type` (GENERAL/MAINTENANCE) and `id` |
| Announcements retired | SUPER_ADMIN `POST /admin/announcements/{id}/retire` both | no longer listed | done | |

## Push channel (secondary)

- Every PUSH row is inserted with `status='DELIVERED'` and `sent_at=now()` by `notifications.repo.ts createNotification`
  before any dispatch happens (only EMAIL starts QUEUED). The status column is therefore not evidence of delivery (D-18).
- The BullMQ worker (`pnpm dev:worker`) is **not running**: Redis `bull:tohfa:wait` holds 1,194 jobs; the last completed
  job is from about 2026-11-25. No push/SMS/email job of this run was processed. I did not start the worker because
  it would also flush ~1,200 old jobs (SMS/push/email for real users, Ganesh included) and run every sweep.
- `device_tokens` is empty and no session has an `fcm_token`; `FCM_SERVER_KEY` is blank. Even with the worker running,
  pushes would end SKIPPED ("No registered device tokens for user.").
- BR-52: with Marketing/Payroll off, no PUSH (and no non-transactional EMAIL) row was created; IN_APP still was. PASS.

## Defects and differences

Suggested fixes are proposals only; nothing was changed.

- **D-01 (FAIL, FIXED 2026-12-22, BR-319) Repeat counter-offers on the same listing are silently dropped.** Dedupe key is
  `counter_offer.received:<user>:<listingId>` (`notifications.service.ts` handleDomainEvent, dedupeEntityId falls to
  `listingId`). Evidence: LST-2026-0037 admin round 3 (offer `fdfc2ab6…`) → 0 rows; GRN-2026-000022 quality
  counter-offer (`059b411b…`) on LST-2026-0038, which had an earlier listing counter-offer → 0 rows, while the farmer
  dashboard banner does show "Admin offered ₹17.00/kg for your Cabbage" (`10-farmer-dashboard-grn-offer-banner.png`).
  Fix: put the offer id in the payload (`offerId`) and use it first in the dedupe key; same for `counter_offer.expiring`.
- **D-02 (FAIL, FIXED 2026-12-22, BR-319) A second info request on the same application is never notified.** Same dedupe pattern
  (`applicationId`). Fix: include the status-history/request id in the payload and key.
- **D-03 Raw UUIDs in farmer-facing text.** COUNTER_OFFER_* bodies show `listingId` UUID instead of LST number;
  FARMER_APP_* bodies show the application UUID instead of `APP-2026-xxxx`. Fix: publish `listingNumber` /
  `applicationCode` and use them in the templates (en + ta).
- **D-04 GRN text.** "GRN GRN-2026-000022 …" (template prefixes "GRN" to a number that already has it); shortfall
  reason shown as raw code `TRANSIT_LOSS`. Fix: drop the literal prefix; map reason codes to localised labels.
- **D-05 Tamil UI on the notification screens.** Header "Mark all read" overlaps/clips the title in Tamil (farmer and
  customer); relative time ("Just now", "12 min ago") stays English. Fix: wrap/shrink the header action; localise time strings.
- **D-06 Farmer tab categories are wrong.** The payload stored in `data` has no `eventName`/`category`, so the screen
  falls back to English keyword matching: Goods Received and Delivery Short land in Reminders, Application Approved
  shows a shopping-cart icon, and all Tamil items fall to Reminders. Fix: store `eventName` in `data` (server) and
  categorise on it.
- **D-07 "Payout released to your bank account" is sent at approval** (status APPROVED, `paidAt` null), and nothing is
  sent when the payout is actually marked PAID. Fix: reword to "approved" or move the event to mark-paid/settlement.
- **D-08** Payout numbers `PO-2026-00000x` share the `PO-` prefix with purchase orders (`PO-2026-000030`) in farmer text.
- **D-09** Farmer "Mark all read" fires one `POST /notifications/{id}/read` per item instead of `POST /notifications/read-all` (works, but N calls).
- **D-10** Transfer texts use the transfer UUID as Ref instead of the `TXN-…` code shown in the wallet; the receiver is not told who sent it or the note.
- **D-11** Pickup orders: READY_FOR_PICKUP sends nothing (as expected by the code), so a pickup customer is never told the order is ready; PICKED_UP sends "has been delivered".
- **D-12 (confirmed) order.cancelled delivers nothing** on any channel: there is no ORDER_CANCELLED template, so
  handleDomainEvent logs "template not found" and returns. The cancelled orders keep showing only "Order Confirmed".
  The wallet refund (ORDER_REFUND) also sends no wallet.credited. Fix: add ORDER_CANCELLED templates (en/ta, IN_APP,
  PUSH, EMAIL) and add it to KNOWN_TEMPLATE_PLACEHOLDERS.
- **D-13** Customer app: no bell or unread count anywhere (the `NotificationBell` component exists but is not used);
  Notifications only via Account. Customer list rows are 2 lines with no detail view, so a long rejection reason cannot be read.
- **D-14** Customer Notifications opens with a cached list; new items appear only after pull-to-refresh.
- **D-15** System-wide announcements reach farmer/customer through the API but their apps have no screen for them.
- **D-16** Admin System Messages show "Message Type: —" / "Message ID: —" (mapper assumes the API has no type).
- **D-17** Admin More > "Notifications & Tasks" shows no tasks; tasks/alerts appear only on the dashboard.
- **D-18** PUSH rows are marked DELIVERED at insert; worker not running; no device tokens (see Push section).
- **D-19 (FIXED 2026-12-22, BR-319) counter_offer.expiring guard never matches.** The sweep's "notify once" check looks for
  `provider_message_id = 'co-expiring-<offerId>'`, but rows are stored as `in_app:counter_offer.expiring:<user>:<listingId>`.
  Only the listingId dedupe stops repeats, so a later offer on the same listing never gets a reminder. Code reading only (sweep not run).
- **Incidental (not notifications, worth a separate look):**
  - Admin cancel of a WALLET-paid order (TOH-2026-000010 by Sub WH admin) left `payment_status=PAID` and created **no
    ORDER_REFUND** ledger row; the customer cancel (TOH-2026-000009) was refunded. Customer A is out ₹76.
  - A listing accepted by the farmer after a counter-offer (LST-2026-0037, ACCEPTED) cannot be approved
    (`LISTING_NOT_PENDING`) and no purchase order is ever raised for it.
  - Application `0c8c89ad…` (F-PEND, SUBMITTED) has `user_id` = Super Admin: drafts created while any token is
    attached bind to that user, so its info-request/reject/approve notifications would go to the Super Admin.
  - FARMER_ADMIN gets 403 on request-info (`farmer.application.request_info`).

## Dev data created

All on test accounts; nothing for Ganesh.

- Listings (F-OK): LST-2026-0037 `67a67b8c-c337-41d8-b43a-332ebc4c1ddc` (ACCEPTED, offers `aff69e25…`, `6d451eb9…`, `fdfc2ab6…`);
  LST-2026-0038 `65860ed7-d20f-4e26-9922-6d[phone 14]` (approved, PO-2026-000030 `172f3294-b2fe-4609-9ca8-84203be20881`,
  GRN-2026-000022 `5daf3383-ede7-4e0c-ae01-108f2bc03470` AWAITING_QC, GRN offer `059b411b…` PENDING);
  Beans listing `5d4ba533-866a-4afd-be02-decc03cebdf2` (COUNTER_OFFERED, offer `0eb13d83…`).
- Payouts (F-OK, farmer `d0af54c3…`): PO-2026-000001 `012111f2…` (PAID, UTR QAUTR0001, 2 intimations),
  -000002 `e66283d4…` (APPROVED, intimated), -000003 `70f622df…` (REJECTED), -000004 `520fa46f…` (bulk batch
  `b796569b…`), -000005 `d3f00f14…`, -000006 `dde417e7…` (REJECTED), -000007 `9c17569b…`.
- F-OK settings: language switched ta → back to en; Marketing/Payroll toggled off → back on (rows in `notification_preferences`).
- Applications: `05c67205-1ec2-4397-a9ea-af9fd54584a7` (APP-2026-84A7, by QA Cust Only, REJECTED);
  `b847515b-5ecc-4450-967e-659e29d4ad5d` (existing draft → APPROVED) → new farmer user `266a605e-871b-4b84-b088-99b176660d53`
  "QA Farmer One" `[phone 8]`, TOHFA-F-2026-0007, password set to `[password 1]` in the app.
- Customer A (`[phone 11]`): address `b9c64792-12bb-49af-884c-9672892c67f4`; cash top-ups 2000.00 (QA-NOTIF-CASH-001) and
  300.00 (QA-NOTIF-CASH-TA1); digital top-up `5d23d0f6…` 500.00 (mock webhook, pay_qanotif1797915760); transfer
  `5c6a357c…` 150.00 to Customer B; orders TOH-2026-000007 `215c528c…` (DELIVERED), -000008 `3d65aa10…` (PICKED_UP),
  -000009 `57a55865…` (CANCELLED by customer, refunded), -000010 `d7038d22…` (CANCELLED by admin, NOT refunded),
  -000011 `d8d673d1…` (CONFIRMED, open ORDER_PACK task at Coonoor). Locale ta → back to en.
- Delivery partner `1dd8ed25-790b-4472-99c6-1ebd3f63d78e` "QA Notif Rider".
- Announcements `4e97a40d…` (WAREHOUSE Coonoor) and `96ff898c…` (SYSTEM_WIDE): both RETIRED.
- Sessions: curl logins with deviceId `qa-notif-curl-*` for the accounts above; emulator left signed in as F-OK.

## Phone check (d913c055, read-only)

- At start the phone was awake with WhatsApp in front (screenshot deleted unviewed, private). At the end it was
  locked/dozing (`isKeyguardShowing=true`, `mWakefulness=Dozing`), so no further screenshots were taken.
- TOHFA app (`in.tohfa.mobile`, pid 12143) is running; it was the top activity until about 10:49 IST, then the OS froze
  it when the screen went off (OplusHansManager "LcdOff"). No ReactNativeJS lines in logcat (nothing to read for
  network errors). `adb reverse` 3000/8081 still active.
- DB: Ganesh's last session (created 07:59 IST) was **logged out at 09:59:35 IST (USER_LOGOUT)**, before this run.
  A Super Administrator session from `TohfaMobile/1.0.0` started 8 seconds later (09:59:43 IST) and is still active,
  so the phone is most likely signed in as Super Admin now, not as Ganesh. Ganesh's account received no new
  notifications during this run (his last rows are from 17 Dec).
- No FCM token is registered for any session or device, so the phone cannot receive push notifications.

## Not verified

- **counter_offer.expiring: NOT RUN here; run on re-verification 2026-12-22 (sweep function called directly, PASS).** It is produced only by the `counter-offer-expiry-sweep` repeatable job in the
  BullMQ worker, which is not running; the window is 24 h (`system_config.counter_offer_window_hours`) so no offer of
  this run is within 4 h of expiry. Starting the worker was rejected (would flush ~1,200 queued jobs for real users and
  run every sweep); changing system_config was rejected (affects everyone).
- Push/SMS/email actual delivery (worker down, no device tokens).
- LOW_STOCK and CAPACITY_NEAR_FULL alerts (none present; not forced by moving stock).
- Transfer receiver B and TOHFA_ADMIN / FARMER_ADMIN screens not opened on the emulator (API checked).
- Customer cancellation/refund behaviour beyond the notification check.

## Re-verification 2026-12-22 (D-01, D-02, counter_offer.expiring)

Fix: BR-319 (`docs/rules.md`, spec-gap addition, not yet owner-reviewed). The dedupe key is now
`<channel>:<event>:<user>:<occurrence>`, where the occurrence is `counterOfferId` (counter_offer.received /
.expiring) or `infoRequestId` (the audit_log row of that info request) when the payload carries one; every other
event keeps its earlier key. The expiry sweep now selects reminders through `counterOffersRepo.findOffersDueExpiryReminder`,
which skips offers whose in-app row with that key exists. Root cause found on the way: the old inline reminder query
filtered on `co.offered_by`, a column that does not exist (it is `actor`), so it threw on every run and the error was
swallowed: **counter_offer.expiring had never been sent at all.**

Method: same as above, on the running dev API (watch mode, restarted with the fix), new test records only, recipient
F-OK on emulator-5554. Evidence: `notif-evidence/br319-01-farmer-notifications.png`, `br319-02-farmer-notifications-scrolled.png`.

| Flow | Triggered how | DB rows (IN_APP key) | API list | On screen | RESULT |
|---|---|---|---|---|---|
| D-01 listing counter-offer, admin round 3 | F-OK LST-2026-0040 `83ee5cc6-5d11-45c9-ad7c-ef85fae5a035` (Potato 30 kg @30) → Farmer Admin round 1 @26 (`fc1e0c3c…`) → F-OK counter-back @28.50 (`8c6d8db2…`) → Farmer Admin round 3 @27 (`b116eb55…`) → round 3 replayed with the same Idempotency-Key | 2 IN_APP (+PUSH, EMAIL each): `…:fc1e0c3c-604b-41db-8087-2879f9f8115c`, `…:b116eb55-686f-43c9-97b6-dc501bc17633`; replay added none | both listed (₹26.00 and ₹27.00) | both shown once | **PASS** |
| D-01 goods-receipt counter-offer after a listing offer | F-OK LST-2026-0041 `b537a3ff-6ece-4c28-9344-a9a9644d3a94` (Cabbage 40 kg @20) → Farmer Admin offer @18 (`4252b182…`) → approved → PO `688f86bb-7248-48fb-8ea8-d78cfcd10d24` → Main WH admin GRN-2026-000023 `29ab8c18-68fb-432b-9375-949cc036892d` → quality counter-offer @17 (`e7af08dc…`, round 2) → replayed with the same key | 2 IN_APP: `…:4252b182-4f5f-47d0-a643-95948068cca2`, `…:e7af08dc-cf6a-46f6-8ab2-c4e65263fe19`; replay added none | both listed (₹18.00, ₹17.00) | both shown once | **PASS** |
| D-02 second info request | QA Cust Only (`c89db440…`, OTP login) new application `4810cabc-697c-4eab-8db7-a3c5687de1dc` (draft → steps → submit) → Super Admin request-info #1 → applicant resubmit → request-info #2 → #2 replayed with the same key | 2 IN_APP: `…:7e56489b-c489-41e8-8772-977d2edb19ba`, `…:93abefbc-f0ed-4ac6-a2b7-e24cca9734fd` (= the two audit_log rows); replay added none | both listed for the applicant ("first request", "second request") | not checked (applicant is not the emulator account) | **PASS** (DB + API) |
| Re-publish of the same events | scratch tsx script published counter_offer.received for `b116eb55…` twice and info_requested for `93abefbc…` once more, through the real subscriber | row counts unchanged (3 → 3 each) | - | - | **PASS** |
| counter_offer.expiring | Only `b116eb55…` (F-OK's round 3) had its `expires_at` moved to now + 3 h (one UPDATE on that test row). `sweepExpiredOffers()` called twice in one scratch tsx run against the dev DB; worker NOT started | sweep 1 published 1 event (`counterOfferId` b116eb55, hoursRemaining 3); sweep 2 published none. Exactly one IN_APP (+1 PUSH, +1 EMAIL) row `in_app:counter_offer.expiring:<F-OK>:b116eb55-686f-43c9-97b6-dc501bc17633` | listed | shown once: "Counter-Offer Expiring Soon … expires in 3 hours." | **PASS** |

Still open (unchanged by this fix): D-03 raw UUIDs in the text; PUSH rows marked DELIVERED at insert and the queued
PUSH/EMAIL jobs created by these flows stay in the BullMQ queue (worker not running); BR-217 applicants without an
account are still not notified (by design).

Dev data created by the re-verification (test accounts only, nothing for Ganesh): listings LST-2026-0040, LST-2026-0041
and their offers above, PO `688f86bb…`, GRN-2026-000023, application `4810cabc…` (INFO_REQUESTED, QA Cust Only),
F-OK and QA Cust Only notifications above; `counter_offers.expires_at` of `b116eb55…` changed to now + 3 h.

## Fixes 2026-12-22 (API)

Scope: `apps/api` and `db/` only (no mobile change). Spec-gap rules added to `docs/rules.md` (not yet
owner-reviewed): BR-163 amendment (order.cancelled), BR-319 rule 4 amendment (config window), BR-320
(payout wording / payout.paid), BR-321 (human codes and labels), BR-322 (honest row status).
Migration `0259_notification_text_labels_and_cancel.sql` (applied to `tohfa_farmland_test` and to dev `tohfa`;
the runner applied only 0259). Seed `001_reference.sql` updated to the same texts (it re-applies them).
Every new test was run and seen failing before the implementation.

| Defect | Root cause | Fix |
|---|---|---|
| D-12 order.cancelled sends nothing | no `ORDER_CANCELLED` template; the admin cancel did not publish at all; the customer refund published no wallet.credited | templates en+ta; `cancelledBy` code (CUSTOMER / ADMIN / PAYMENT_EXPIRED / STOCK_UNAVAILABLE) on every publish, shown via label; admin cancel publishes after commit (not on replay); customer cancel publishes `wallet.credited` for the ORDER_REFUND (Ref = order number) |
| D-07 payout wording | `payout.released` fires at APPROVAL with "released to your bank account"; nothing on PAID | text now "approved and is being processed"; new `payout.paid` (mark-paid, settlement poll) + `PAYOUT_PAID` en+ta; Tamil added for PAYOUT_REJECTED / PAYOUT_INTIMATED |
| D-03 / D-04 text | payloads had only UUIDs; templates prefixed "GRN"; reason shown as code | payloads carry `listingNumber` / `applicationCode`; templates use them; "Goods receipt GRN-…"; `reasonLabel` from new `notification_labels` table (en/ta) |
| goods.receipt.short deep link | no resolver | same resolver as goods.received; PAYOUT_PAID resolver too; test asserts the real count (17) |
| 4-hour reminder window | literal in the sweep | `system_config.counter_offer_expiry_reminder_hours` = 4; invalid value = no reminders, lapse still runs |
| D-18 push DELIVERED at insert | repo inserted every non-EMAIL row DELIVERED | IN_APP DELIVERED; PUSH/SMS/EMAIL QUEUED; PUSH SKIPPED `provider_not_configured` / `no_device_token` at once (no job); worker does the same checks |

Live evidence (dev API, curl, worker NOT started; evidence JSON in `notif-fix-live\` in the scratchpad):

| Flow | Result |
|---|---|
| Customer A cancels TOH-2026-000011 (WALLET, CONFIRMED) | 200 CANCELLED; ORDER_REFUND 76.00, balance 3230.00 -> 3306.00. `GET /v1/notifications`: "Order Cancelled: Order #TOH-2026-000011 has been cancelled. You cancelled this order." and "Wallet Credited: ₹76.00 credited to your wallet (Ref: TOH-2026-000011). Current balance: ₹3306.00." Rows: IN_APP DELIVERED, PUSH SKIPPED provider_not_configured, EMAIL/SMS QUEUED |
| F-OK counter-back on LST-2026-0039 (offer `e6045b3c…`), Farmer Desk Admin round 3 @36 (`d0d834dd…`) | F-OK list: "A counter-offer of ₹36.00/kg was received for your listing LST-2026-0039 (original: ₹40.00/kg)." PUSH SKIPPED provider_not_configured |
| Super Admin creates payout PO-2026-000008 (50.00, single approval) | "Payout Approved: Your payout PO-2026-000008 of ₹50.00 has been approved and is being processed to your bank account." |
| Super Admin mark-paid PO-2026-000002 (UTR QAUTR0002), replayed with the same key | "Payout Paid: Your payout PO-2026-000002 of ₹12000.00 has been paid to your bank account." exactly once |

Not live-verified (DB tests only): application APP-code texts, goods texts/labels, Tamil texts, admin-cancel
notification, payment-expiry/stock cancel texts, the settlement poll, the reminder window. `orders.gateway-payment.test.ts`
cannot run today (fixture clock 2026-12-15 vs real time: CART_LOCK_EXPIRED in every checkout, failing before this change too).

Still open (outside notifications, reported): admin cancel `POST /admin/orders/{id}/cancel` moves no money and
restocks nothing (`fulfilment.service.ts cancelOrder` only updates status + audit): TOH-2026-000010 is CANCELLED,
`payment_status` PAID, 0 ORDER_REFUND rows, 1 stock_ledger row (TOH-2026-000009, customer cancel: 1 refund, 2 ledger rows).
Push: `fcm.push.ts` posts to the legacy `https://fcm.googleapis.com/fcm/send` with a server key; that API was retired
by Google (2024), so a configured `FCM_SERVER_KEY` would still not deliver: an HTTP v1 transport with a service
account is needed (credentials are the owner's).

Dev data created/changed: TOH-2026-000011 CANCELLED + refund 76.00 to Customer A; LST-2026-0039 offers `e6045b3c…`
(farmer round 2, COUNTERED) and `d0d834dd…` (admin round 3, PENDING); payout PO-2026-000008 `de326519…` (APPROVED 50.00);
PO-2026-000002 PAID (UTR QAUTR0002); notifications for F-OK and Customer A above; curl sessions `qa-notif-fix-curl`;
`notification_labels` table and the 0259 template/config rows. Their EMAIL/SMS jobs were enqueued to the (stopped) BullMQ queue.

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

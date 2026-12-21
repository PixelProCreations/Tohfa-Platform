# Demo seed (`pnpm seed:demo`)

A ledger-correct demo dataset, built by driving the real API services (not by writing rows the
services would never write). It replaces nothing: `004_demo.js` and `007_customer_products.js`
are untouched and are **not** used or extended (they write balances directly and double stock).

Code: `apps/api/src/seed/demo/` (`index.ts` orchestrator, `stageA.ts` ... `stageF.ts`
with their `*.data.ts` fixtures, `cli.ts`). It is not a `db/seed` file, so `pnpm db:seed` never runs it.

```bash
# opt-in, refused when NODE_ENV=production; prints the target host:port/db first
SEED_DEMO=true DATABASE_URL=postgres://USER:PASS@localhost:5432/<db> pnpm seed:demo
SEED_DEMO=true DATABASE_URL=... pnpm seed:demo -- --stage A   # one stage only
```

Without `DATABASE_URL` on the command line it falls back to the root `.env` (like `db:seed`).
Re-running is safe: a second run writes nothing. A run that stopped part-way (for example after
stage A) is resumed by running the whole seed again: every stage skips what it already did.

### Loading into a database that already has data

The seed adapts to what is already there and never overwrites or ends it:

- **Prices.** A fair-price ceiling or retail price already in effect today for a crop x grade is
  kept, even when it differs from the plan (the log says `using the ceiling already in effect`). A
  new retail price is the planned one lowered to that ceiling (BR-09); every listing asking price is
  lowered to the ceiling (BR-07) and to today's retail price, and a planned counter-offer keeps its
  ratio to the asking price. New ceiling/retail windows start after every existing one, so no
  existing row is shortened. A future-dated ceiling or retail price with none in effect today stops
  the seed with a message (it would have to overlap a row it did not set).
- **Accounts.** A demo mobile or email already held by a different live user stops the seed with a
  message; existing accounts are never taken over.
- **Config.** `cash_topup_cap`, `payout_dual_approval_threshold`, delivery fee and allocation shares
  are read, never written. The `invoice_seller_*` keys are filled with DEMO placeholders only while
  empty (stage D).
- Pre-existing farmers, customers, zones, warehouses and crops are left alone; the demo rows are
  found again by their own deterministic ids and natural keys.

The counts below are for an empty database; on a database with its own data, prices for the
affected crop x grades differ by design.

## Logins (password for all: `Password@123`)

New identities, deliberately separate from the `004_demo.js` farmers (`farmer1..12@tohfa.demo`,
`+919870000001..12`) and the `003_dev_users.sql` staff (`*@tohfa.test`, `+9198000000xx`).

| Role | Name | Email | Mobile | Where |
|---|---|---|---|---|
| FARMER | Mahalingam Bellie | nilgiris.farmer1@tohfa.demo | +919871100001 | Kotagiri (Kotagiri taluk) |
| FARMER | Nanjammal Krishnan | nilgiris.farmer2@tohfa.demo | +919871100002 | Coonoor |
| FARMER | Joseph Varghese | nilgiris.farmer3@tohfa.demo | +919871100003 | Gudalur |
| FARMER | Kamala Jogi | nilgiris.farmer4@tohfa.demo | +919871100004 | Kil Kotagiri (Kotagiri taluk) |
| TOHFA_ADMIN | Demo Field Verifier | demo.verifier@tohfa.demo | +919871100090 | approves farmers and listings, counter-offers |
| SUPER_ADMIN | Demo Super Admin | demo.superadmin@tohfa.demo | +919871100091 | fair-price ceilings, retail prices, crop display |
| MAIN_WH_ADMIN | Demo Main Warehouse Admin (Ooty) | demo.mainwh@tohfa.demo | +919871100092 | receives at WH-OOTY, approves sub-WH adjustments |
| SUB_WH_ADMIN | Demo Sub Warehouse Admin (Kotagiri) | demo.kotagiriwh@tohfa.demo | +919871100093 | receives at WH-KOTA |
| CUSTOMER (RETAIL) | Priya Raghavan | nilgiris.customer1@tohfa.demo | +919871100101 | Fernhill, Ooty (home) + Charring Cross (office) |
| CUSTOMER (RETAIL) | Arun Kumar Subramaniam | nilgiris.customer2@tohfa.demo | +919871100102 | Bedford, Coonoor |
| CUSTOMER (RETAIL) | Fathima Begum | nilgiris.customer3@tohfa.demo | +919871100103 | Kotagiri |
| CUSTOMER (RETAIL) | Senthil Nathan | nilgiris.customer4@tohfa.demo | +919871100104 | R.S. Puram, Coimbatore + Lovedale, Ooty |
| CUSTOMER (RETAIL) | Lakshmi Narayanan | nilgiris.customer5@tohfa.demo | +919871100105 | Mettupalayam (has an open cart) |
| CUSTOMER (HORECA) | Rajesh Menon, Hillcrest Kitchen (DEMO) | nilgiris.customer6@tohfa.demo | +919871100106 | Club Road, Ooty |

Customers can also sign in by OTP on the mobile app (with `SMS_PROVIDER=mock` the code comes back
in the send response).

## What stage A creates

Each farmer: an application taken through submit → document review → FMB review → approval
(status history, review rows, audit rows), the FARMER role only (BR-135), KYC VERIFIED, zone
from the taluk, one `farms` row per land location with a PostGIS boundary in the Nilgiris and an
FMB survey number, plots with soil/irrigation, 4–5 crops (3 GROWING, 1–2 HARVESTED with actual
yield), a VERIFIED PGS/NPOP certificate valid today (market block lifted), a verified default bank
account (fake: IFSC `DEMO0NLG00n`, last 4 only), and a FARMER wallet at 0 with no ledger rows.

Every crop also carries its history, recorded by the farmer through the farm diary, crop milestone
and crop input services (fixtures in `stageA.history.data.ts`, logic in `stageA.history.ts`):
3-6 diary entries (valid category/sub-activity pairs, some with paid workers), the template
milestones completed in order (all of them, the last on the harvest day, for a HARVESTED crop; the
stages already due, never the harvest, for a GROWING one), and 1-3 organic input applications from
the farmer app's approved list (Vermicompost, Panchagavya, Jeevamrutha, Bone meal, Trichoderma; no
NPK percentages or costs, which have no real source). All dates sit inside the crop's own
planted -> harvest (or planted -> today) window. A HARVESTED crop's diary is written while it is
GROWING (BR-42b) and the crop is closed afterwards; on a database seeded before this history
existed, the plot's current GROWING crop is moved to PLANNED for those few writes and back to
GROWING straight after, and no date or yield changes. A re-run skips what is there (diary by
sub-activity, inputs by name, milestones by stage); a GROWING crop's milestones follow today, so a
re-run on a later day may complete a stage that has since fallen due.

## What stage B creates

22 fair-price ceilings and 18 retail prices (Super Admin, retail ≤ ceiling), crop display metadata
(icon key, pack size/unit, taste notes, season, origin "The Nilgiris") on empty fields only,
24 listings (18 approved into purchase orders and stocked, one negotiated, one counter accepted,
one counter pending, one rejected, one withdrawn, one pending), 19 goods receipts (one awaiting QC,
one partial delivery), 18 batches stocked through RECEIPT ledger rows and auto-allocated from
`allocation_config`, and two approved stock adjustments (one write-off to zero, one shrinkage).
The customer catalog lists 17 products in 4 categories; Beans G2 and Black Pepper G2 are low
stock, Beetroot G2 is out of stock.

Known limits (the application has no path for them, so the seed does not fake them): purchase
orders stay `ISSUED` and listings never reach `FULFILLED`; a counter-offer the farmer accepts has
no purchase order; every batch is `received_on` the day the seed ran.

All values are fake: `DEMO-` certificate numbers, "DEMO Test Bank", placeholder documents with
no file behind them (previews will not load).

## What stage C creates

Six customers, created by the TOHFA admin through the admin customer path (CUSTOMER role,
customers row, wallet) on top of the seed's own login identity, with 8 delivery addresses added by
the customers themselves. Seven cash top-ups at the warehouse counters (Rs 31,500 in all, one at
exactly the configured `cash_topup_cap`), each with a `DEMO-FCT-` fiscal cash tag and an
Idempotency-Key, credited only through `wallet_transactions`. Two delivery partners.

Eleven wallet-paid orders, each quoted and then checked out with a fixed Idempotency-Key (stock
leaves through SALE ledger rows), then moved on only by the warehouse admins' pack / dispatch /
handover-OTP services: 1 CONFIRMED, 1 PACKED, 1 READY_FOR_PICKUP, 1 OUT_FOR_DELIVERY, 3 DELIVERED,
3 PICKED_UP, 1 CANCELLED by the customer (wallet refunded, stock put back). Three returns: two
taken PENDING -> INSPECTED -> APPROVED -> REFUNDED (wallet credit), one inspected GOOD (the stock
goes back on the batch) and one inspected DAMAGED (refunded but not restocked: damaged goods are
not sold again, BR-249), and one left PENDING. One customer's cart is left
holding items (BR-22 reservation) and never checked out. Delivery orders are booked for the day
after the seed ran.

Known limits (no application path, so not faked): no order is DISPATCHED, RETURNED or
PENDING_PAYMENT; every timestamp is the time the seed ran (no service takes
a clock), so delivered orders carry tomorrow's delivery date.

## What stage D creates

Every online order above already carries its `SALE_RETAIL` invoice: checkout issues it in the
order transaction (BR-251), and stage C checks out through the real orders and invoices services,
so stage D writes no invoice. It sets the four `invoice_seller_*` system_config keys through the
Super Admin's system-config service, ONLY while they are empty, to placeholders that say `DEMO`
(legal name, GSTIN `DEMO-GSTIN-NOT-ISSUED`, address, state code `DEMO`): these are not TOHFA's
details, which the client still has to supply. It then fails the seed unless each of the 11
orders has exactly one invoice (`TOH/<fy>/R/<seq>`) whose total equals the order total.

The cancellation and the two wallet refunds each issued a `CREDIT_NOTE` (`TOH/<fy>/CN/<seq>`,
BR-252) against that order's invoice in the same transaction as the wallet credit: the full total
for the cancellation (its invoice becomes `CREDIT_NOTED`), the refunded amount for each return
(those invoices stay `ISSUED`, partly credited).

## What stage E creates

The real money model, nothing invented: TOHFA buys produce from the farmer per accepted goods
receipt and pays the farmer per receipt (BR-144). No commission, fee, TDS or revenue share exists.

- **Farmer purchase invoices.** One `PURCHASE_FARMER` invoice (`TOH/<fy>/PF/<seq>`) per accepted
  goods receipt of a demo farmer (18), issued by the TOHFA Admin through the admin invoice service
  at the purchase order's price x accepted kg, GST 0. These are TOHFA <-> farmer documents; the
  customer-facing anonymity rule (BR-16) does not apply to them.
- **Payouts.** 13 payouts, each settling whole receipts (`payout_items`), amounts read from the
  payout-dues computation (`GET /admin/payout-dues`). The TOHFA Admin initiates each one to the
  farmer's own bank account (BR-70); the payouts service decides single or dual approval from
  `system_config.payout_dual_approval_threshold` (BR-31). The Super Admin gives the second approval
  or rejects; the TOHFA Admin marks paid with a fake bank reference `DEMO-UTR-...` (BR-250, no
  wallet movement). With the shipped threshold (Rs 10,000): 7 PAID (every farmer has at least
  one; one payout settles two receipts), 3 APPROVED (awaiting the bank transfer), 2
  PENDING_APPROVAL, 1 REJECTED (its receipt is due again). Receipts with no payout stay as open dues.
- **Expenses.** 12 warehouse expenses over the last fortnight across all four warehouses and all
  seven categories (CASH, UPI and BANK), recorded by the warehouse's own admin. All are `RECORDED`:
  BR-62 has no approval workflow.
- **Cash close.** Today's daily cash close (BR-74) at WH-OOTY (counted = expected) and WH-KOTA
  (Rs 20 short, with a note), from the service's own computed figures.

The stage then reads the finance summary, the 30-day expense report and the payouts screen summary
through their services and prints them.

Known limits (no application path, so not faked): no payout is `REQUESTED` (creation moves every
payout to APPROVED or PENDING_APPROVAL in the same transaction); no expense is APPROVED or
REJECTED; no farmer notification is sent on PAID; the finance summary has no "paid out to farmers"
figure (it reports pending payouts and outstanding dues; paid totals appear only on the payouts
screen); `farmerPurchaseValue` is the ordered purchase-order value, not the accepted value.

## What stage F creates (DEMO content: replace it)

**Everything in stage F is DEMO content** so the Input Management and Pest Management screens
show realistic rows. It is not the client's catalogue: the owner replaces it with the client's real
approved-input list, the agronomist-approved crop reference values and the client's own pest
guidance. Every row is marked so it can be found and removed: input codes start `DEMO-` and their
reference note starts `DEMO DATA`; crop reference notes say `Demo value - replace with the
agronomist-approved reference`; treatment-guide safety notes end `(DEMO guide)`; weather notes end
`(DEMO)`. Fixtures: `stageF.data.ts` (its header says where every number comes from).

```bash
SEED_DEMO=true DATABASE_URL=... pnpm seed:demo -- --stage F   # needs stage A's farmers for the farmer part
```

Admin side (as the demo Super Admin, through the admin services; each write has its audit row):

- **Approved inputs (BR-304).** 13 APPROVED inputs: the 5 the farmer app shipped (Vermicompost,
  Panchagavya, Jeevamrutha, Bone meal, Trichoderma drench, with the app's own dosage text) plus Neem
  cake, Farmyard manure (cow dung), Rock phosphate, Wood ash, Seaweed extract, Fish amino acid, Neem
  oil (PESTICIDE, PHI 3 days) and Beauveria bassiana (PESTICIDE). Each has category, manufacturer
  (`Farm-made` for homemade ones), composition, dosage, a seeded application method, type, default
  unit and PHI. N/P/K % are round midpoints of commonly published typical values (P as P2O5, K as
  K2O) for Vermicompost, Bone meal, Neem cake, FYM, Rock phosphate and Wood ash; null for the
  microbial, farm-made, botanical and biostimulant inputs, which have no meaningful N/P/K.
- **Crop reference values (BR-307).** Soil pH range and N/P/K kg per hectare per crop cycle for
  Carrot, Potato, Cabbage, Beetroot and Beans (round numbers in the commonly published ranges).
  Tomato is in the fixture but is skipped while `crop_master` has no tomato.
- **Pest crop links (BR-308).** Only on a database whose pest library was loaded after migration
  0259 (seed 006 on a fresh database), a pest with crop names but no links has its own names
  re-sent through the admin service, which links them; nothing else changes. On a database that
  already has the links this does nothing.
- **Treatment guides (BR-309).** 7 guides linking real pests and crops (Aphids/Carrot, Diamondback
  Moth/Cabbage x2, Early Blight/Potato, Carrot Rust Fly/Carrot, Powdery Mildew/Beetroot,
  Damping-off/Cabbage), 4 of them linked to an approved input (Neem oil, Beauveria, Trichoderma),
  each with growing stage, frequency and restrictions. A guide whose pest is not in the library is
  skipped.
- **Weather risk notes (BR-310).** 3 notes (Nilgiris High, Kotagiri Medium, Gudalur Low), valid from
  yesterday to 7 days ahead of the run date.

Farmer side (as the stage-A farmers, on their existing GROWING plantings only):

- **Input requests (BR-305).** 2 PENDING requests: Moringa leaf extract (Kotagiri farmer) and Cow
  urine ferment (Kil Kotagiri farmer).
- **Crop input logs (BR-56).** 19 logs over the last 8 weeks on Carrot, Cabbage and Potato
  (Kotagiri) and Beans (Kil Kotagiri): FERTIGATION, PESTICIDE and one BIO_INPUT row, with purpose
  codes and target pests. Each copies the approved input's name and N/P/K % as the farmer app does,
  so the NPK contribution screen shows real totals (Carrot: N 8.75, P 4.1, K 6 kg).
- **Pest records.** 3 reports (Diamondback Moth on cabbage, Medium, resolved by the farmer as
  effective; brown spots on potato, High, Ongoing, triaged by the TOHFA Admin as Early Blight with a
  recommended treatment; Aphids on beans, Low, Ongoing), 3 treatment logs and 3 reminders (one
  overdue, one upcoming, one completed).

| Stage F row | Count on a database with stage A |
|---|---|
| approved_inputs | 15 (13 APPROVED `DEMO-*`, 2 PENDING requests) |
| crop_reference_values | 5 |
| treatment_guides | 7 |
| weather_risk_notes | 3 |
| crop_inputs | +19 |
| pest_detections / pest_treatment_logs / pest_treatment_reminders | 3 / 3 / 3 |
| pest_library_crops | +8 only where the links were missing (fresh database), else 0 |

It adapts and never overwrites: an input whose code or name exists, a crop that already has
reference values, a guide with the same pest and title, and a still-valid weather note with the same
region and text are left alone (retired or deleted ones included, so an admin's removal sticks).
Dates are relative to today (Asia/Kolkata). A re-run writes nothing; once the demo weather notes
have expired, a later re-run adds fresh ones for that week (the old ones stay as history).

